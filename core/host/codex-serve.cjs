#!/usr/bin/env node
"use strict";

/**
 * Codex for Android — Hardened Native ARM64 Extension Host (`codex-serve.cjs`)
 * Hosts the official OpenAI Codex VS Code Extension (`openai.chatgpt` v26.51123.x)
 * with zero Electron overhead, per-boot cryptographic authentication + Host/Origin
 * enforcement, async indexed `webview-bundle.pak` serving, workspace management,
 * and 1-Tap ARM64 MCP Plugins Hub (`~/.codex/config.toml`).
 */

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const zlib = require("zlib");
const dns = require("dns");
const Module = require("module");
const { promisify } = require("util");

// The Android service may be terminated without a graceful Node shutdown.
const compileCache = typeof Module.enableCompileCache === "function"
  ? Module.enableCompileCache(path.join(__dirname, "..", ".node-compile-cache")) : null;

const gunzipAsync = promisify(zlib.gunzip);
const { createVSCodeShim } = require("./vscode-shim.cjs");
const { createWorkbenchSessions } = require("./workbench-sessions.cjs");
const { createWorkbenchAgents } = require("./workbench-agents.cjs");
const { createWorkbenchTools, binaryHeader, imageType, disposition, sendRawFile } = require("./workbench-tools.cjs");

// -----------------------------------------------------------------------------
// CLI Arguments, Per-Boot Secret & Core Paths
// -----------------------------------------------------------------------------
function parseCliArgs(argv) {
  let port = Number(process.env.CE_PORT || 45197);
  let host = "127.0.0.1";
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if ((a === "--port" || a === "-p") && argv[i + 1]) {
      port = Number(argv[++i]) || port;
    } else if (a.startsWith("--port=")) {
      port = Number(a.split("=")[1]) || port;
    } else if ((a === "--host" || a === "--hostname") && argv[i + 1]) {
      host = argv[++i];
    }
  }
  return { host, port };
}

const args = parseCliArgs(process.argv);

// Capture and immediately scrub CE_AUTH_TOKEN so child processes never inherit it
const HOST_AUTH_TOKEN =
  String(process.env.CE_AUTH_TOKEN || "").trim() || crypto.randomBytes(32).toString("hex");
delete process.env.CE_AUTH_TOKEN;
const configCap=process.env.CE_CONFIG_CAP;
if(configCap)process.stdout.write("[ce-host-pid] "+process.pid+"\n");
const chromiumSocket=process.env.CE_CHROMIUM_SOCKET, surfaceCache=process.env.CE_SURFACE_CACHE;
delete process.env.CE_SURFACE_CACHE;
delete process.env.CE_CONFIG_CAP;
delete process.env.CE_CHROMIUM_SOCKET;
const HOST_AUTH_BUF = Buffer.from(HOST_AUTH_TOKEN, "utf8");

const EXTENSION_DIR = __dirname;
const RUNTIME_DIR = path.resolve(EXTENSION_DIR, "..");
const HOME_DIR = fs.realpathSync(process.env.HOME || path.resolve(RUNTIME_DIR, ".."));
const PREFIX_DIR = process.env.PREFIX || path.join(HOME_DIR, "usr");
const WEB_DIR = path.join(HOME_DIR, "web");
const codexHome = process.env.CODEX_HOME || path.join(HOME_DIR, ".codex");
fs.mkdirSync(codexHome, {recursive:true, mode:0o700});
const CODEX_DIR = fs.realpathSync(codexHome);
const HOST_STORAGE_DIR = path.join(CODEX_DIR, "android-host");
const DEFAULT_WORKSPACE = "/storage/emulated/0/Documents/Codex";
const WORKBENCH_THREAD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

process.env.HOME = HOME_DIR;
process.env.CODEX_HOME = CODEX_DIR;

function canonicalizeAndroidPath(p) {
  let s = String(p || "").trim().replace(/\\/g, "/");
  if (!s) return DEFAULT_WORKSPACE;
  s = s.replace(/^\/sdcard(?=\/|$)/, "/storage/emulated/0");
  if (s.length > 1) s = s.replace(/\/+$/, "");
  return path.resolve(s) || "/";
}

function canonicalizeExplicitPath(p) {
  const raw = String(p || "").trim();
  if (!raw) return "";
  return canonicalizeAndroidPath(raw);
}

function safeInlineJson(val) {
  return JSON.stringify(val)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function isProtectedSecretPath(absPath) {
  const norm = path.resolve(String(absPath || ""));
  const authJson = path.resolve(CODEX_DIR, "auth.json");
  const secretsJson = path.resolve(HOST_STORAGE_DIR, "secrets.json");
  const netrc = path.resolve(HOME_DIR, ".netrc");
  const adbKey = path.resolve(HOME_DIR, ".android", "adbkey");
  const sshDir = path.resolve(HOME_DIR, ".ssh");
  if (
    norm === authJson ||
    norm === secretsJson ||
    norm === path.resolve(HOST_STORAGE_DIR, "automations.json") ||
    norm === netrc ||
    norm === adbKey ||
    norm === adbKey + ".pub" ||
    norm === sshDir ||
    norm.startsWith(sshDir + path.sep)
  ) {
    return true;
  }
  return false;
}

function isProtectedWritePath(absPath) {
  if (isProtectedSecretPath(absPath)) return true;
  const norm = path.resolve(String(absPath || ""));
  const cfgToml = path.resolve(CODEX_DIR, "config.toml");
  const rtDir = path.resolve(RUNTIME_DIR);
  if (norm === cfgToml || norm === rtDir || norm.startsWith(rtDir + path.sep)) {
    return true;
  }
  return false;
}

function isAllowedWorkspacePath(absPath) {
  const norm = path.resolve(String(absPath || ""));
  if (!norm || norm === "/" || /[\x00-\x1f\x7f<>]/.test(norm)) return false;
  if (isProtectedWritePath(norm)) return false;
  const codexRoot = path.resolve(CODEX_DIR);
  if (norm === codexRoot || norm.startsWith(codexRoot + path.sep)) return false;
  return (
    norm.startsWith("/storage/") ||
    norm.startsWith(path.resolve(HOME_DIR) + path.sep)
  );
}

// -----------------------------------------------------------------------------
// Request Authentication & Loopback Host/Origin Enforcement
// -----------------------------------------------------------------------------
const ALLOWED_HOSTS = new Set([
  `127.0.0.1:${args.port}`,
  `localhost:${args.port}`,
]);
const ALLOWED_ORIGINS = new Set([
  `http://127.0.0.1:${args.port}`,
  `http://localhost:${args.port}`,
]);

function isAllowedLoopbackHost(req) {
  const h = String(req.headers.host || "").trim().toLowerCase();
  return ALLOWED_HOSTS.has(h);
}

function isAllowedOrigin(req, requireOrigin) {
  const raw = req.headers.origin;
  if (raw === undefined || raw === "") {
    return !requireOrigin;
  }
  return ALLOWED_ORIGINS.has(String(raw).trim().toLowerCase());
}

function parseCookieValue(cookieHeader, name) {
  if (!cookieHeader) return "";
  const parts = String(cookieHeader).split(";");
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i].trim();
    if (seg.startsWith(name + "=")) {
      try {
        return decodeURIComponent(seg.slice(name.length + 1).trim());
      } catch (_) {
        return seg.slice(name.length + 1).trim();
      }
    }
  }
  return "";
}

function verifyTokenConstantTime(candidate) {
  if (typeof candidate !== "string" || candidate.length === 0) return false;
  const candBuf = Buffer.from(candidate, "utf8");
  if (candBuf.length !== HOST_AUTH_BUF.length) return false;
  return crypto.timingSafeEqual(candBuf, HOST_AUTH_BUF);
}

function authorizeHttpRequest(req) {
  if (!isAllowedLoopbackHost(req)) return false;
  if (!isAllowedOrigin(req, false)) return false;
  const hdrToken = String(req.headers["x-ce-token"] || "").trim();
  if (hdrToken && verifyTokenConstantTime(hdrToken)) return true;
  const cookieToken = parseCookieValue(req.headers.cookie, "ce_auth");
  return verifyTokenConstantTime(cookieToken);
}

function authorizeUpgradeRequest(req) {
  if (!isAllowedLoopbackHost(req)) return false;
  if (!isAllowedOrigin(req, true)) return false;
  const hdrToken = String(req.headers["x-ce-token"] || "").trim();
  if (hdrToken && verifyTokenConstantTime(hdrToken)) return true;
  const cookieToken = parseCookieValue(req.headers.cookie, "ce_auth");
  return verifyTokenConstantTime(cookieToken);
}

// -----------------------------------------------------------------------------
// Android DNS Setup (Prevents Node c-ares 127.0.0.1:53 ECONNREFUSED)
// -----------------------------------------------------------------------------
function configureAndroidDns() {
  const servers = [];
  const candidates = [
    path.join(HOME_DIR, "etc", "resolv.conf"),
    path.join(PREFIX_DIR, "etc", "resolv.conf"),
  ];
  for (const rc of candidates) {
    try {
      if (!fs.existsSync(rc)) continue;
      const lines = fs.readFileSync(rc, "utf8").split(/\r?\n/);
      for (const line of lines) {
        const m = /^\s*nameserver\s+([^\s#]+)/.exec(line);
        if (m && m[1] && m[1] !== "127.0.0.1" && m[1] !== "::1" && !servers.includes(m[1])) {
          servers.push(m[1]);
        }
      }
    } catch (_) {}
  }
  for (const fb of ["8.8.8.8", "1.1.1.1"]) {
    if (!servers.includes(fb)) servers.push(fb);
  }
  try {
    dns.setServers(servers);
  } catch (_) {}
}
configureAndroidDns();

// -----------------------------------------------------------------------------
// Persistent Android Codex Configuration & Workspace Registry
// -----------------------------------------------------------------------------
const WORKSPACES_STATE_FILE = path.join(HOST_STORAGE_DIR, "workspaces.json");

function ensureAndroidCodexConfig() {
  fs.mkdirSync(CODEX_DIR, { recursive: true, mode: 0o700 });
  fs.mkdirSync(HOST_STORAGE_DIR, { recursive: true, mode: 0o700 });

  const configTomlPath = path.join(CODEX_DIR, "config.toml");
  let toml = "";
  try {
    if (fs.existsSync(configTomlPath)) {
      toml = fs.readFileSync(configTomlPath, "utf8");
    }
  } catch (_) {}

  let changed = false;
  if (!/^\s*sandbox_mode\s*=/m.test(toml)) {
    const header =
      "# Codex for Android — Native ARM64 Configuration\n" +
      "# Linux user-namespace sandboxing (bwrap) is blocked by Android SELinux.\n" +
      'sandbox_mode = "danger-full-access"\n';
    toml = header + (toml ? "\n" + toml : "");
    changed = true;
  }
  const migrated = toml
    .replace(/^\s*code_mode_host\s*=\s*false\s*$/gm, "code_mode_host = true")
    .replace(/^\s*code_mode\s*=\s*false\s*\r?\n?/gm, "")
    .replace(/^\s*code_mode_only\s*=\s*false\s*\r?\n?/gm, "");
  if (migrated !== toml) {
    toml = migrated;
    changed = true;
  }
  if (!/^\s*\[features\]/m.test(toml)) {
    const featBlock = "\n[features]\ncode_mode_host = true\n";
    const firstMcp = toml.search(/^\s*\[mcp_servers\./m);
    if (firstMcp >= 0) {
      toml = toml.slice(0, firstMcp).trimEnd() + "\n" + featBlock + "\n" + toml.slice(firstMcp);
    } else {
      toml = toml.trimEnd() + "\n" + featBlock;
    }
    changed = true;
  } else if (!/^\s*code_mode_host\s*=/m.test(toml)) {
    toml = toml.replace(/^(\s*\[features\]\s*\r?\n)/m, "$1code_mode_host = true\n");
    changed = true;
  }
  const hosted = require("./tool-host.cjs").configure(toml, {
    port: args.port, codexDir: CODEX_DIR, extensionDir: EXTENSION_DIR, node: path.join(RUNTIME_DIR,"bin","node")
  });
  if (toml !== hosted) { toml = hosted; changed = true; }
  if (changed) {
    try {
      const tmp = configTomlPath + ".tmp";
      fs.writeFileSync(tmp, toml, { mode: 0o600 });
      fs.renameSync(tmp, configTomlPath);
    } catch (_) {}
  }

  // Seed bundled skills into ~/.agents/skills/ and ~/.codex/skills/
  const bundledSkillsRoot = path.join(RUNTIME_DIR, "bundled-skills");
  if (fs.existsSync(bundledSkillsRoot)) {
    for (const targetRoot of [path.join(HOME_DIR, ".agents", "skills"), path.join(CODEX_DIR, "skills")]) {
      try {
        fs.mkdirSync(targetRoot, { recursive: true });
        for (const ent of fs.readdirSync(bundledSkillsRoot, { withFileTypes: true })) {
          if (!ent.isDirectory() || ent.name.toLowerCase() === "credentials") continue;
          const dst = path.join(targetRoot, ent.name);
          if (!fs.existsSync(dst)) {
            fs.cpSync(path.join(bundledSkillsRoot, ent.name), dst, { recursive: true });
          }
        }
      } catch (_) {}
    }
  }
}

function readWorkspacesRegistry() {
  const defaultWs = canonicalizeAndroidPath(
    process.env.CE_DEFAULT_WORKSPACE || DEFAULT_WORKSPACE
  );
  let state = { activeWorkspace: defaultWs, workspaces: [defaultWs] };
  try {
    if (fs.existsSync(WORKSPACES_STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WORKSPACES_STATE_FILE, "utf8"));
      if (parsed && typeof parsed === "object") {
        const list = Array.isArray(parsed.workspaces)
          ? parsed.workspaces.map(canonicalizeAndroidPath).filter(isAllowedWorkspacePath)
          : [];
        const candActive = canonicalizeAndroidPath(parsed.activeWorkspace || list[0] || defaultWs);
        const active = isAllowedWorkspacePath(candActive) ? candActive : defaultWs;
        if (!list.includes(active)) list.unshift(active);
        state = { activeWorkspace: active, workspaces: Array.from(new Set(list)) };
      }
    }
  } catch (_) {}
  try {
    fs.mkdirSync(state.activeWorkspace, { recursive: true });
  } catch (_) {
    const fallback = path.join(HOME_DIR, "workspace");
    try { fs.mkdirSync(fallback, { recursive: true }); } catch (_) {}
    state.activeWorkspace = fallback;
    if (!state.workspaces.includes(fallback)) state.workspaces.unshift(fallback);
  }
  return state;
}

function saveWorkspacesRegistry(state) {
  try {
    const tmp = WORKSPACES_STATE_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, WORKSPACES_STATE_FILE);
  } catch (_) {}
}

function resolveCodexBinaryPath() {
  const candidates = [
    process.env.CE_CODEX_BIN,
    path.join(RUNTIME_DIR, "bin", "codex"),
    path.join(RUNTIME_DIR, "bin", "codex.elf"),
    path.join(PREFIX_DIR, "bin", "codex"),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) {
        fs.chmodSync(c, 0o755);
        return c;
      }
    } catch (_) {}
  }
  return path.join(RUNTIME_DIR, "bin", "codex");
}

ensureAndroidCodexConfig();
let wsRegistry = readWorkspacesRegistry();
saveWorkspacesRegistry(wsRegistry);
try { process.chdir(wsRegistry.activeWorkspace); } catch (_) {}
const codexBinaryPath = resolveCodexBinaryPath();

// -----------------------------------------------------------------------------
// Indexed `webview-bundle.pak` Reader (Sync boot fallback + Async HTTP serving)
// -----------------------------------------------------------------------------
let pakFd = null;
let pakBase = 0, pakSize = 0;
let pakIndex = Object.create(null);

function initWebviewPak() {
  const pakCandidates = [
    path.join(RUNTIME_DIR, "webview-bundle.pak"),
    path.join(EXTENSION_DIR, "webview-bundle.pak"),
  ];
  const idxCandidates = [
    path.join(EXTENSION_DIR, "webview-index.json"),
    path.join(RUNTIME_DIR, "webview-index.json"),
  ];
  const apk = process.env.CE_WEB_APK;
  const start = Number(process.env.CE_WEB_START);
  const size = Number(process.env.CE_WEB_SIZE);
  delete process.env.CE_WEB_APK;
  delete process.env.CE_WEB_START;
  delete process.env.CE_WEB_SIZE;
  const pakFile = apk || pakCandidates.find((p) => fs.existsSync(p));
  const idxFile = idxCandidates.find((p) => fs.existsSync(p));
  if (apk && !idxFile) throw Error("Missing WebView asset index");
  if (!pakFile || !idxFile) return;
  try {
    pakIndex = Object.assign(Object.create(null), JSON.parse(fs.readFileSync(idxFile, "utf8")));
    const length = fs.statSync(pakFile).size;
    pakBase = apk ? start : 0;
    pakSize = apk ? size : length;
    if (!Number.isSafeInteger(pakBase) || pakBase < 0 ||
        !Number.isSafeInteger(pakSize) || pakSize <= 0 || pakBase > length - pakSize)
      throw Error("Invalid web bundle bounds");
    pakFd = fs.openSync(pakFile, "r");
  } catch (err) {
    if (apk) throw err;
    console.error("[codex-host] failed to open webview-bundle.pak:", err.message);
  }
}
initWebviewPak();

function pakPosition(offset, length) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) ||
      length < 0 || offset > pakSize - length) throw Error("Invalid web asset bounds");
  return pakBase + offset;
}

function readPakBuffer(relPath, gunzipIfCompressed = false) {
  if (pakFd === null) return null;
  const clean = String(relPath || "").replace(/^\/+/, "");
  const meta = pakIndex[clean];
  if (!meta) return null;
  const [offset, length, isGz] = meta;
  const pos = pakPosition(offset, length);
  const buf = Buffer.allocUnsafe(length);
  const bytesRead = fs.readSync(pakFd, buf, 0, length, pos);
  const slice = bytesRead === length ? buf : buf.subarray(0, bytesRead);
  if (gunzipIfCompressed && isGz === 1) {
    try { return zlib.gunzipSync(slice); } catch (_) { return slice; }
  }
  return slice;
}

function readPakSliceAsync(offset, length) {
  return new Promise((resolve, reject) => {
    const pos = pakPosition(offset, length);
    const buf = Buffer.allocUnsafe(length);
    fs.read(pakFd, buf, 0, length, pos, (err, bytesRead) => {
      if (err) return reject(err);
      resolve(bytesRead === length ? buf : buf.subarray(0, bytesRead));
    });
  });
}

async function servePakAsset(req, res, relPath) {
  if (pakFd === null) return false;
  const clean = String(relPath || "").replace(/^\/+/, "");
  const meta = pakIndex[clean];
  if (!meta) return false;
  const [offset, length, isGz, mime] = meta;
  const patched = /(?:43646|290654|613960|658077|386956|698949|431217|276539|408433|563505|118137|414724|464700|143703|237775|759087|210724)\.[a-f0-9]+\.js$/.test(clean);
  const version = patched ? 'W/"' + offset + '-' + length + '-265121552"' : null;
  if (version && req.headers["if-none-match"] === version) {
    res.writeHead(304, {"ETag":version, "Cache-Control":"no-cache"});
    res.end();
    return true;
  }
  let slice;
  try {
    slice = await readPakSliceAsync(offset, length);
  } catch (_) {
    return false;
  }
  const acceptGz = /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""));

  const headers = {
    "Content-Type": mime || "application/octet-stream",
    "Cache-Control": clean === "index.html" || patched ? "no-cache" : "public, max-age=31536000, immutable",
    ...(version ? {"ETag":version} : {}),
    "X-Content-Type-Options": "nosniff",
  };

  if (isGz === 1) {
    if (acceptGz) {
      headers["Content-Encoding"] = "gzip";
      headers["Content-Length"] = slice.length;
      res.writeHead(200, headers);
      res.end(slice);
      return true;
    }
    const raw = await gunzipAsync(slice);
    headers["Content-Length"] = raw.length;
    res.writeHead(200, headers);
    res.end(raw);
    return true;
  }

  headers["Content-Length"] = slice.length;
  res.writeHead(200, headers);
  res.end(slice);
  return true;
}

// -----------------------------------------------------------------------------
// RFC-6455 Pure Node.js WebSocket Framing (Mask-enforced, O(n) buffered, leak-free)
// -----------------------------------------------------------------------------
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_WS_MESSAGE_BYTES = 16 * 1024 * 1024;

function acceptWebSocket(req, socket, onMessage, onClose) {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return null;
  }
  const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);

  let closing = false;
  let onCloseFired = false;
  let buffer = Buffer.alloc(0);
  let fragOpcode = 0;
  let fragChunks = [];
  let fragBytes = 0;

  function fireOnClose() {
    if (onCloseFired) return;
    onCloseFired = true;
    closing = true;
    fragChunks = [];
    fragBytes = 0;
    buffer = Buffer.alloc(0);
    if (onClose) {
      try { onClose(wsConn); } catch (_) {}
    }
  }

  function sendFrame(opcode, payloadBuf) {
    if (closing || socket.destroyed) return;
    const len = payloadBuf.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      if(opcode===2){
        socket.cork();
        try{socket.write(header);socket.write(payloadBuf);}finally{socket.uncork();}
      }else socket.write(Buffer.concat([header, payloadBuf]));
    } catch (_) {}
  }

  function stringifyForWs(obj) {
    return JSON.stringify(obj, (_k, v) => {
      if (v instanceof Uint8Array) {
        return { __ce_u8__: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64") };
      }
      if (v && typeof v === "object" && v.type === "Buffer" && Array.isArray(v.data)) {
        return { __ce_u8__: Buffer.from(v.data).toString("base64") };
      }
      return v;
    });
  }

  const wsConn = {
    sendBinary(data) { sendFrame(0x02,data); },
    sendText(str) {
      sendFrame(0x01, Buffer.from(String(str), "utf8"));
    },
    sendJson(obj) {
      sendFrame(0x01, Buffer.from(stringifyForWs(obj), "utf8"));
    },
    close() {
      if (!closing) {
        try { sendFrame(0x08, Buffer.alloc(0)); } catch (_) {}
        closing = true;
        try { socket.end(); } catch (_) {}
      }
      fireOnClose();
    },
  };

  socket.on("data", (chunk) => {
    if (closing) return;
    if (buffer.length + chunk.length > MAX_WS_MESSAGE_BYTES) {
      wsConn.close();
      socket.destroy();
      return;
    }
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const b0 = buffer[0];
      const b1 = buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      if (!masked) {
        // RFC 6455 §5.1: client-to-server frames MUST be masked
        wsConn.close();
        socket.destroy();
        return;
      }
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_WS_MESSAGE_BYTES)) {
          wsConn.close();
          socket.destroy();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_WS_MESSAGE_BYTES) {
        wsConn.close();
        socket.destroy();
        return;
      }

      const frameTotal = offset + 4 + payloadLen;
      if (buffer.length < frameTotal) return;

      const mask = buffer.subarray(offset, offset + 4);
      const rawPayload = buffer.subarray(offset + 4, frameTotal);
      const payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = rawPayload[i] ^ mask[i & 3];
      }
      buffer = frameTotal === buffer.length ? Buffer.alloc(0) : buffer.subarray(frameTotal);

      if (opcode === 0x08) {
        wsConn.close();
        return;
      } else if (opcode === 0x09) {
        sendFrame(0x0a, payload);
      } else if (opcode === 0x01 || opcode === 0x02) {
        if (fin) {
          onMessage(payload, opcode === 0x02);
        } else {
          fragOpcode = opcode;
          fragChunks = [payload];
          fragBytes = payload.length;
        }
      } else if (opcode === 0x00 && fragChunks.length > 0) {
        fragBytes += payload.length;
        if (fragBytes > MAX_WS_MESSAGE_BYTES) {
          wsConn.close();
          socket.destroy();
          return;
        }
        fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(fragChunks, fragBytes);
          const isBin = fragOpcode === 0x02;
          fragChunks = [];
          fragBytes = 0;
          fragOpcode = 0;
          onMessage(full, isBin);
        }
      }
    }
  });

  socket.on("close", fireOnClose);
  socket.on("error", fireOnClose);

  return wsConn;
}

// -----------------------------------------------------------------------------
// Activate Official OpenAI Codex Extension (`openai.chatgpt`)
// -----------------------------------------------------------------------------
const uiClients = new Set(); // { ws, panelId }
const pendingOpenDialogs = new Map(); // reqId -> resolve(paths[])
let openDialogSeq = 0;

function broadcastHostEvent(eventType, payload = {}) {
  const frame = { __ce_host_event: eventType, ...payload };
  for (const c of uiClients) {
    if (eventType === "terminal_events" || c.panelId === "sidebar" || !c.panelId) {
      c.ws.sendJson(frame);
    }
  }
}

const workbenchSessions = createWorkbenchSessions({
  codexDir: CODEX_DIR,
  storageDir: HOST_STORAGE_DIR,
  normalizeWorkspace: canonicalizeExplicitPath,
  isAllowedWorkspace: isAllowedWorkspacePath,
});
const workbenchAgents = createWorkbenchAgents({
  listHistory: (id) => workbenchSessions.listChildren(id),
});
const workbenchAutomations = require("./workbench-automations.cjs")({
  storage: HOST_STORAGE_DIR, binary: codexBinaryPath,
  projects: () => wsRegistry.workspaces.filter(isAllowedWorkspacePath),
  session: id => workbenchSessions.get(id),
  allSessions: () => workbenchSessions.list(true),
  workspace: () => shim.getWorkspaceDirectory(), allowed: isAllowedWorkspacePath,
});
const processMonitor = require("./process-monitor.cjs").monitor({
  installed() {
    const packages = new Map();
    try {
      const state = JSON.parse(fs.readFileSync(path.join(CODEX_DIR,"android-plugins.json"),"utf8"));
      for (const item of readMcpCatalog().plugins) {
        const version = state.plugins?.[item.name]?.version;
        if (typeof version==="string" && /^[0-9][.0-9a-z-]*$/i.test(version)) packages.set(item.name,version);
      }
    } catch {}
    return packages;
  }
});
const accountId = () => require("./tool-host.cjs").account(CODEX_DIR);
const chatScope = key => key ? require("node:crypto").createHash("sha256").update(key).digest("hex") : null;
const linuxHome=process.env.CE_LINUX_HOME;
delete process.env.CE_LINUX_HOME;
const terminalHost=require("./terminal.cjs")({auth:configCap,linuxHome,accountId,requestCore,
  storage:HOST_STORAGE_DIR,readSession:workbenchSessions.sessionRows,changed:()=>broadcastHostEvent("terminal_events"),
  session:async id=>await workbenchSessions.get(id)||workbenchAgents.lookup(id)});
const toolRegistry = new Map([
  ["android_automations",require("./automation-mcp.cjs")(workbenchAutomations)],
  ["terminal",terminalHost],
]);
const browserHost=require("./browser-host.cjs").createBrowserHost({
  directory:CODEX_DIR,registry:toolRegistry,socket:chromiumSocket,surfaceCache,
  prepare:ctx=>terminalHost.prepareBrowser(ctx),
  session:async id=>await workbenchSessions.get(id)||workbenchAgents.lookup(id),accountId
});
const toolHost = require("./tool-host.cjs").createToolHost({
  registry:toolRegistry, session:id=>workbenchSessions.get(id),accountId,monitor:processMonitor
});
const workbenchTools = createWorkbenchTools({
  getWorkspace: () => shim.getWorkspaceDirectory(),
  isAllowedWorkspace: isAllowedWorkspacePath,
});
const documentsDir=path.join(HOME_DIR,"Documents");
const fileRoots=new Map();
const deviceDirs=[["shared",process.env.CE_SHARED_ROOT],["root","/"],
  ["data",process.env.CE_INTERNAL_ROOT],["external",process.env.CE_EXTERNAL_ROOT]];
function pathWithin(root,target){
  const rel=path.relative(root,target);
  return rel===""||(rel!==".."&&!rel.startsWith(".."+path.sep)&&!path.isAbsolute(rel));
}
function isBrowsableSystemEntry(file){
  // procfs, sysfs and devfs are not regular storage, even when stat reports a regular file.
  return !/^\/(?:proc|sys|dev)(?:\/|$)/.test(file)&&!isProtectedSecretPath(file);
}
function allowedDevicePath(candidate){
  const target=path.resolve(candidate);
  if(target==="/")return true;
  if(isProtectedWritePath(target))return false;
  if(isAllowedWorkspacePath(target))return true;
  return deviceDirs.some(([kind,root])=>kind!=="root"&&root&&pathWithin(path.resolve(root),target));
}
async function ensureFileRoot(candidate){
  const requested=canonicalizeExplicitPath(candidate);
  if(!requested||!allowedDevicePath(requested))throw Object.assign(Error("Workspace is not accessible."),{statusCode:403});
  // The Android app process can enumerate `/` while realpath/access checks on
  // that mount point are rejected by SELinux.  Root is an explicit read-only
  // location, so preserve the canonical root and let the entry filter police
  // its children.
  const real=requested==="/"?requested:await fs.promises.realpath(requested);
  if(real!==requested)throw Object.assign(Error("Workspace links cannot be opened."),{statusCode:403});
  if(real!=="/"&&!(await fs.promises.stat(real)).isDirectory())throw Object.assign(Error("Workspace is not a directory."),{statusCode:409});
  const readOnly=real==="/";
  const tools=createWorkbenchTools({
    getWorkspace:()=>fileRoots.has(real)?real:null,
    isAllowedWorkspace:dir=>dir===real&&allowedDevicePath(dir),
    readOnly,
    isAllowedEntry:readOnly?isBrowsableSystemEntry:undefined
  });
  fileRoots.set(real,tools);
  return real;
}
async function fileProjects(){
  const roots=new Set([...wsRegistry.workspaces,shim.getWorkspaceDirectory(),...await discoverSessionWorkspaceDirs()].map(canonicalizeAndroidPath));
  await fs.promises.mkdir(documentsDir,{recursive:true,mode:0o700});
  roots.add(documentsDir);
  const projects=[];
  for(const dir of roots){
    if(!isAllowedWorkspacePath(dir)||dir.split("/").some(s=>/^\.(?:codex|ssh|gnupg|git|ce-browser)/i.test(s)))continue;
    try{
      if(await fs.promises.realpath(dir)!==dir || !(await fs.promises.stat(dir)).isDirectory())continue;
      projects.push({path:dir,name:path.basename(dir),internal:dir===documentsDir});
    }catch(e){if(e.code!=="ENOENT"&&e.code!=="EACCES")throw e;}
  }
  const items=[];
  for(const [kind,root] of deviceDirs){
    let dir=root;
    const readOnly=kind==="root";
    try{
      if(!root||!path.isAbsolute(root))throw Error();
      dir=kind==="root"&&root==="/"?"/":await fs.promises.realpath(root);
      if((dir==="/")!==readOnly||!(await fs.promises.stat(dir)).isDirectory())throw Error();
      // Android can deny access(2) on the filesystem root while allowing
      // opendir/stat through the app's mount namespace. Root is read-only and
      // each child is filtered by isBrowsableSystemEntry during enumeration.
      if(!readOnly)await fs.promises.access(dir,fs.constants.R_OK|fs.constants.X_OK);
      items.push({path:dir,kind,name:path.basename(dir)||dir,readOnly});
    }catch{
      // Keep the root entry usable when Android rejects a metadata probe.  The
      // file tool itself performs the safe read-only enumeration.
      if(kind==="root"&&root==="/") items.push({path:"/",kind,name:"/",readOnly:true});
      else items.push({path:root||"",kind,unavailable:true,readOnly});
    }
  }
  const systemLocations=new Set(items.map(x=>x.path).filter(Boolean));
  items.push(...projects.filter(x=>!systemLocations.has(x.path)));
  for(const dir of fileRoots.keys())if(!items.some(x=>!x.unavailable&&x.path===dir))fileRoots.delete(dir);
  for(const {path:dir,unavailable,readOnly} of items)if(!unavailable&&!fileRoots.has(dir))fileRoots.set(dir,createWorkbenchTools({
    getWorkspace:()=>fileRoots.has(dir)?dir:null,isAllowedWorkspace:real=>dir===real&&(systemLocations.has(dir)||isAllowedWorkspacePath(real)),
    readOnly,isAllowedEntry:readOnly?isBrowsableSystemEntry:undefined
  }));
  return items;
}
async function filesFor(dir){
  if(!dir||dir===shim.getWorkspaceDirectory())return workbenchTools;
  if(!fileRoots.has(dir))await ensureFileRoot(dir);
  if(!fileRoots.has(dir))throw Object.assign(Error("Unknown project"),{statusCode:403});
  return fileRoots.get(dir);
}
async function locateDevicePath(raw, active){
  if(!path.isAbsolute(raw)||raw.length>4096)throw Object.assign(Error("Invalid path"),{statusCode:400});
  const target=canonicalizeExplicitPath(raw);
  if(!isBrowsableSystemEntry(target))throw Object.assign(Error("Workspace entry is not accessible."),{statusCode:403});
  // Keep the active view when possible, including the read-only system root.
  // A cross-project jump uses the closest known root, never an arbitrary
  // writable parent inferred from the supplied file name.
  const root=canonicalizeExplicitPath(active);
  const matches=dir=>dir && pathWithin(dir,target) && allowedDevicePath(dir);
  const known=[shim.getWorkspaceDirectory(),...wsRegistry.workspaces,documentsDir,
    ...deviceDirs.map(([,dir])=>dir),...fileRoots.keys()].filter(Boolean).map(canonicalizeAndroidPath);
  const base=matches(root)?root:known.filter(matches).sort((a,b)=>b.length-a.length)[0]||"/";
  try {
    const result=await (await filesFor(base)).entryInfo(path.relative(base,target));
    return {...result,workspace:base};
  } catch (e) {
    // Parent directory handles may require more access than a direct read.
    if (base==="/" || !(e.statusCode===403 || e.statusCode===404 || e.code==="ENOENT" || e.code==="EACCES" || e.code==="EPERM")) throw e;
    const entry=await (await filesFor("/")).entryInfo(path.relative("/",target));
    return {...entry,workspace:"/"};
  }
}
function announcePanel(payload) {
  broadcastHostEvent("open_preview", payload);
}

const shim = createVSCodeShim({
  port: args.port,
  extensionPath: EXTENSION_DIR,
  storageDir: HOST_STORAGE_DIR,
  initialWorkspace: wsRegistry.activeWorkspace,
  codexBinaryPath,
  readPakBuffer,
  log: (...a) => console.log(...a),
  onPanelCreated(panel) {
    if (panel && panel.isSubPanel) {
      setImmediate(() => {
        announcePanel({
          kind: "subpanel",
          panelId: panel.id,
          title: panel.title || "Codex",
        });
      });
    }
  },
  onPanelDisposed(panelId) {
    broadcastHostEvent("panel_disposed", { panelId });
  },
  onPanelMessage(panelId, message) {
    if (panelId === "sidebar" && message?.type === "mcp-response" &&
        hostRequests.has(message.message?.id)) {
      hostRequests.get(message.message.id)(message.message);
      return;
    }
    if (panelId === "sidebar" || shim.getPanels().get(panelId)?.viewType === "chatgpt.conversationEditor") {
      toolHost.observe(message);
      terminalHost.observe(message);
      workbenchAgents.observePanelMessage(message);
      workbenchAutomations.observePanelMessage(message);
    }
    for (const c of uiClients) {
      if (c.panelId === panelId) {
        c.ws.sendJson({ __ce_panel_msg: true, panelId, message });
      }
    }
  },
  onOpenExternal(urlStr) {
    if (uiClients.size > 0) {
      broadcastHostEvent("open_external", { url: urlStr });
      return true;
    }
    return false;
  },
  onShowMessage(level, text) {
    broadcastHostEvent("toast", { level, text: String(text || "") });
  },
  onOpenPreview(previewPayload) {
    announcePanel(previewPayload);
  },
  onShowOpenDialog(options = {}) {
    if (uiClients.size === 0) return Promise.resolve([]);
    const reqId = "dlg_" + (++openDialogSeq) + "_" + Date.now();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pendingOpenDialogs.has(reqId)) {
          pendingOpenDialogs.delete(reqId);
          resolve([]);
        }
      }, 180000);
      pendingOpenDialogs.set(reqId, (paths) => {
        clearTimeout(timer);
        resolve(Array.isArray(paths) ? paths : []);
      });
      broadcastHostEvent("show_open_dialog", {
        reqId,
        canSelectFiles: options.canSelectFiles !== false,
        canSelectFolders: Boolean(options.canSelectFolders),
        canSelectMany: Boolean(options.canSelectMany),
        filters: options.filters || null,
        title: options.title || "",
      });
    });
  },
});

const origLoad = Module._load;
Module._load = function patchedLoad(request, parent) {
  if ((request === "child_process" || request === "node:child_process") &&
      parent?.filename === path.join(EXTENSION_DIR, "extension.js")) {
    const cp = origLoad.apply(this, arguments);
    return {...cp,spawn(file,argv,options) {
      if (file !== codexBinaryPath || !Array.isArray(argv) || !argv.includes("app-server")) {
        return cp.spawn(file,argv,options);
      }
      const child = cp.spawn(file,require("./tool-host.cjs").interactiveArgs(argv),{...options,env:{...options.env,...toolHost.environment()}});
      processMonitor.own(child, "codex.elf");
      return child;
    }};
  }
  if (request === "vscode") {
    return shim.vscodeApi;
  }
  return origLoad.apply(this, arguments);
};

let extensionActivated = false;
let extModuleRef = null;
let extContextRef = null;

const hostRequests = new Map();
function requestCore(method,params) {
  const panel = shim.getPanels().get("sidebar");
  if (!panel) return Promise.reject(Error("Core unavailable"));
  const id = "ce-host-" + crypto.randomUUID();
  return new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>{
      hostRequests.delete(id);
      reject(Error("No response from Codex"));
    },15000);
    hostRequests.set(id,message=>{
      clearTimeout(timer);
      hostRequests.delete(id);
      if (message.error) reject(Error("Request declined by Codex"));
      else resolve(message.result);
    });
    panel.webview._receiveFromClient({type:"mcp-request",hostId:"local",request:{id,method,params}});
  });
}
const reloadCodexMcpServers = require("./tool-host.cjs").reloader({
  contents:()=>fs.readFileSync(path.join(CODEX_DIR,"config.toml")),
  send:()=>requestCore("config/mcpServer/reload",{})
});

function switchActiveWorkspace(targetPath) {
  const cand = canonicalizeExplicitPath(targetPath);
  if (!cand || !isAllowedWorkspacePath(cand)) {
    throw new Error("Invalid workspace directory");
  }
  const resolved = shim.setWorkspaceDirectory(cand);
  try { process.chdir(resolved); } catch (_) {}
  wsRegistry.activeWorkspace = resolved;
  if (!wsRegistry.workspaces.includes(resolved)) {
    wsRegistry.workspaces.unshift(resolved);
  }
  saveWorkspacesRegistry(wsRegistry);
  broadcastHostEvent("workspace_changed", { workspace: resolved });
  return resolved;
}

async function bootExtensionHost() {
  try {
    extModuleRef = require(path.join(EXTENSION_DIR, "extension.js"));
    const ctx = shim.createExtensionContext();
    extContextRef = ctx;
    await Promise.resolve(extModuleRef.activate(ctx));
    await shim.resolvePrimarySidebarView("chatgpt.sidebarView");
    extensionActivated = true;
    if (compileCache?.directory && typeof Module.flushCompileCache === "function") {
      setImmediate(() => {
        try { Module.flushCompileCache(); }
        catch (err) { console.warn("[codex-host] cannot persist compile cache", err.message); }
      });
    }
    console.log(
      `[codex-host] openai.chatgpt activated; panels=${shim.getPanels().size}; workspace=${shim.getWorkspaceDirectory()}`
    );
  } catch (err) {
    console.error("[codex-host] activation failed:", err && err.stack ? err.stack : err);
  }
}

// -----------------------------------------------------------------------------
// Transform Webview HTML for Mobile Android WebView + WebSocket Bridge
// -----------------------------------------------------------------------------
function sanitizeHttpUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol === "http:" || u.protocol === "https:") {
      return u.toString();
    }
  } catch (_) {}
  return "";
}

function readAuthSummary() {
  const authPath = path.join(CODEX_DIR, "auth.json");
  let hasChatGptTokens = false;
  let hasApiKey = false;
  let email = null;
  let planType = null;
  try {
    if (fs.existsSync(authPath)) {
      const a = JSON.parse(fs.readFileSync(authPath, "utf8"));
      if (a && typeof a === "object") {
        if (typeof a.OPENAI_API_KEY === "string" && a.OPENAI_API_KEY.trim().length > 0) {
          hasApiKey = true;
        }
        if (a.tokens && (a.tokens.access_token || a.tokens.refresh_token || a.tokens.id_token)) {
          hasChatGptTokens = true;
          try {
            const parts = String(a.tokens.id_token || "").split(".");
            if (parts.length >= 2) {
              const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
              email = claims.email || null;
              const authClaim = claims["https://api.openai.com/auth"] || {};
              planType = authClaim.chatgpt_plan_type || null;
            }
          } catch (_) {}
        }
      }
    }
  } catch (_) {}

  let customBaseUrl = "";
  try {
    const cfgFile = path.join(CODEX_DIR, "config.toml");
    if (fs.existsSync(cfgFile)) {
      const txt = fs.readFileSync(cfgFile, "utf8");
      const m = /^\s*openai_base_url\s*=\s*"([^"]*)"/m.exec(txt);
      if (m) customBaseUrl = sanitizeHttpUrl(m[1]);
    }
  } catch (_) {}

  return {
    authenticated: hasChatGptTokens || hasApiKey,
    mode: hasChatGptTokens ? "chatgpt" : (hasApiKey ? "apikey" : "none"),
    email,
    planType,
    customBaseUrl,
  };
}

function normalizeLocaleTag(raw) {
  const s = String(raw || "").trim().replace(/_/g, "-");
  if (!s) return "";
  const primary = s.split(",")[0].split(";")[0].trim();
  if (/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(primary)) {
    return primary;
  }
  return "";
}

function isRtlLocale(localeTag) {
  return /^(ar|he|iw|fa|ur|ps|sd|ug|yi)(?:-|$)/i.test(String(localeTag || "").trim());
}

// SettingsLayout and GeneralSettings imports in the pinned webview.
const settingsModules = Object.keys(pakIndex)
  .filter(key => /^assets\/async\/(?:759087|658077|237775|143703)\.[0-9a-f]+\.js$/.test(key))
  .map(key => "/ext/webview/" + key);

const homeModules = Object.keys(pakIndex)
  .filter(key => /^assets\/async\/(?:512906|386956|552380|118137|644022|563505|414724|742986|462367)\.[0-9a-f]+\.js$/.test(key));
const chineseMessages = Object.keys(pakIndex).find(key => /^assets\/async\/1561\.[0-9a-f]+\.js$/.test(key));

function renderPanelHtml(panel, themeHint, isSubPanelView, localeHint) {
  const panelId = String(panel.id || "sidebar");
  let html = panel.webview.html || "";
  const auth = readAuthSummary();
  const resolvedLocale =
    normalizeLocaleTag(localeHint) ||
    normalizeLocaleTag(typeof shim.getUiLocale === "function" ? shim.getUiLocale() : "") ||
    "en";
  if (typeof shim.setUiLocale === "function") {
    shim.setUiLocale(resolvedLocale);
  }
  const textDir = isRtlLocale(resolvedLocale) ? "rtl" : "ltr";

  // Strip embedded HTML comment inside <html data-build="<!-- PROD_BUILD_TAG_HERE -->"> BEFORE tag regexes
  html = html.replace(/<!--\s*PROD_BUILD_TAG_HERE\s*-->/g, "prod");
  html = html.replace(
    /<meta\s+name="vscode-language"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="vscode-language" content="${resolvedLocale}">`
  );

  // Replace strict VS Code CSP with local loopback + OpenAI asset/auth policy
  html = html.replace(
    /<meta\s+http-equiv="Content-Security-Policy"[^>]*>/i,
    `<meta http-equiv="Content-Security-Policy" content="default-src 'self' http://127.0.0.1:${args.port} http://localhost:${args.port} ws://127.0.0.1:${args.port} ws://localhost:${args.port} https: data: blob:; style-src 'self' 'unsafe-inline' http://127.0.0.1:${args.port} http://localhost:${args.port}; script-src 'self' 'unsafe-inline' 'unsafe-eval' http://127.0.0.1:${args.port} http://localhost:${args.port} blob:; img-src 'self' data: blob: http://127.0.0.1:${args.port} http://localhost:${args.port} https:; media-src 'self' data: blob: http://127.0.0.1:${args.port} http://localhost:${args.port} https:; font-src 'self' data: http://127.0.0.1:${args.port} http://localhost:${args.port}; connect-src 'self' http://127.0.0.1:${args.port} http://localhost:${args.port} ws://127.0.0.1:${args.port} ws://localhost:${args.port} https:; worker-src 'self' blob: http://127.0.0.1:${args.port} http://localhost:${args.port}; frame-src 'self' http://127.0.0.1:${args.port} http://localhost:${args.port} https://*.openai.com https://*.chatgpt.com;">`
  );

  html = html.replace(
    /<meta\s+name="viewport"[^>]*>/i,
    `<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">`
  );

  const resolvedTheme = themeHint === "light" ? "light" : "dark";
  const bodyClass =
    (resolvedTheme === "light" ? "vscode-light" : "vscode-dark") +
    (auth.authenticated ? " ce-authed" : "") +
    (isSubPanelView ? " ce-subpanel" : "");

  html = html.replace(/<html([^>]*)>/i, (_m, attrs) => {
    const cleaned = String(attrs || "")
      .replace(/\s+lang="[^"]*"/gi, "")
      .replace(/\s+dir="[^"]*"/gi, "");
    return `<html${cleaned} lang="${resolvedLocale}" dir="${textDir}" data-ce-theme="${resolvedTheme}" data-vscode-theme-kind="${resolvedTheme === "light" ? "vscode-light" : "vscode-dark"}">`;
  });
  html = html.replace(/<body([^>]*)>/i, `<body$1 class="${bodyClass}">`);

  const useWorkbench = !isSubPanelView || panel.viewType === "chatgpt.conversationEditor";
  const workbenchTags = useWorkbench ? `
    <link rel="stylesheet" href="/__ce_automations.css">
    <link rel="stylesheet" href="/__ce_workbench.css">
    <link rel="stylesheet" href="/__ce_file_explorer.css">
    <script src="/__ce_file_explorer.js" defer></script>
    <script src="/__ce_thread_menu.js" defer></script>
    <script src="/__ce_recover_fork.js" defer></script>
    <script src="/__ce_automations.js" defer></script>
    <script src="/__ce_browser.js" defer></script>
    <script src="/__ce_workbench.js" defer></script>` : "";
  const hints = panel.title === "Codex Settings" ? settingsModules.map(src =>
    `<link rel="modulepreload" href="${src}">`).join("") : "";
  const bootTag = `${hints}${workbenchTags}
    <script src="/__ce_processes.js" defer></script>
    <script src="/__ce_selection.js" data-ce-host="${useWorkbench}" defer></script>
    <script src="/__ce_android_boot.js" defer></script>`;

  const bridgeScript = `
    <link rel="stylesheet" href="/ext/codex-theme.css">
    <script>
      (function() {
        var PANEL_ID = ${safeInlineJson(panelId)};
        if (PANEL_ID === "sidebar") {
          window.addEventListener("load", function() {
            if (!window.requestIdleCallback) return;
            requestIdleCallback(function() {
              if (document.hidden) return;
              ${safeInlineJson(settingsModules)}.forEach(function(src) {
                var hint = document.createElement("link");
                hint.rel = "prefetch";
                hint.as = "script";
                hint.href = src;
                document.head.appendChild(hint);
              });
            });
          }, {once:true});
        }
        window.__CE_PANEL_ID__ = PANEL_ID;
        window.__CE_IS_SUBPANEL__ = ${Boolean(isSubPanelView)};
        window.__CE_WORKBENCH_ENABLED__ = ${useWorkbench};
        window.__CE_HOST_THEME__ = ${safeInlineJson(resolvedTheme)};
        window.__CE_HOST_LOCALE__ = ${safeInlineJson(resolvedLocale)};
        window.__CE_INITIAL_WORKSPACE__ = ${safeInlineJson(canonicalizeAndroidPath(shim.getWorkspaceDirectory()))};
        window.__CE_INITIAL_AUTH__ = ${safeInlineJson(auth)};
        window.__CE_CHAT_SCOPE__ = ${safeInlineJson(chatScope(accountId()))};
        // initializeSync uses the SDK's own account-scoped storage and defaults.
        window.__ceStartHomeFlags = function(client) {
          if (client.loadingStatus !== "Uninitialized") return;
          client.initializeSync({disableBackgroundCacheRefresh:true});
          if (client.loadingStatus !== "Ready") return;
          const identity = () => {
            const user = client.getContextHandle().user;
            return JSON.stringify([user.userID, user.customIDs, user.custom?.auth_method]);
          };
          const initial = identity();
          function refresh() {
            if (client.loadingStatus !== "Ready" || identity() !== initial) return;
            // Applying a new flag snapshot remounts the conversation and its open panels.
            const root=window.document?.getElementById("root");
            if(root?.dataset.ceActiveThread){
              const watch=new MutationObserver(()=>{
                if(root.dataset.ceActiveThread)return;
                watch.disconnect();
                schedule();
              });
              watch.observe(root,{attributes:true,attributeFilter:["data-ce-active-thread"]});
              return;
            }
            client.refreshValuesAsync().catch(() => console.warn("Flag refresh unavailable"));
          }
          function schedule() {
            clearTimeout(timer);
            window.removeEventListener("ce:interactive", schedule);
            if (window.requestIdleCallback) requestIdleCallback(refresh, {timeout:2500});
            else setTimeout(refresh, 0);
          }
          const timer = setTimeout(schedule, 6000);
          window.addEventListener("ce:interactive", schedule, {once:true});
        };
        var STATE_KEY = "__ce_vscode_state_" + PANEL_ID;
        var MAX_OUT_QUEUE = 200;
        var outQueue = [];
        var ws = null;
        var reconnectTimer = null;
        var reconnectAttempt = 0;
        var everOpened = false;

        function u8ToB64(u8) {
          var CHUNK = 0x8000;
          var parts = [];
          for (var i = 0; i < u8.length; i += CHUNK) {
            parts.push(String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK)));
          }
          return btoa(parts.join(""));
        }
        function b64ToU8(b64) {
          var bin = atob(b64);
          var out = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
          return out;
        }
        function parseWsJson(raw) {
          return JSON.parse(raw, function(_k, v) {
            if (v && typeof v === "object" && typeof v.__ce_u8__ === "string") {
              return b64ToU8(v.__ce_u8__);
            }
            return v;
          });
        }
        function stringifyWsJson(obj) {
          return JSON.stringify(obj, function(_k, v) {
            if (v instanceof Uint8Array) {
              return { __ce_u8__: u8ToB64(v) };
            }
            return v;
          });
        }

        function scheduleReconnect() {
          if (reconnectTimer || document.visibilityState === "hidden") return;
          var base = Math.min(15000, 500 * Math.pow(1.8, reconnectAttempt));
          reconnectAttempt = Math.min(reconnectAttempt + 1, 10);
          var delay = Math.round(base + Math.random() * 250);
          reconnectTimer = setTimeout(function() {
            reconnectTimer = null;
            connectWs();
          }, delay);
        }

        function connectWs() {
          if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
          var proto = location.protocol === "https:" ? "wss:" : "ws:";
          var url = proto + "//" + location.host + "/ws?panel=" + encodeURIComponent(PANEL_ID);
          ws = new WebSocket(url);
          ws.onopen = function() {
            window.dispatchEvent(new Event("ce:host-connected"));
            var isReconnect = everOpened;
            everOpened = true;
            reconnectAttempt = 0;
            if (isReconnect && ws.readyState === 1) {
              ws.send(JSON.stringify({ panelId: PANEL_ID, message: { type: "ready" } }));
            }
            while (outQueue.length > 0 && ws.readyState === 1) {
              ws.send(outQueue.shift());
            }
          };
          ws.onmessage = function(ev) {
            try {
              var pkt = parseWsJson(ev.data);
              if (pkt && pkt.__ce_panel_msg) {
                window.dispatchEvent(new MessageEvent("message", { data: pkt.message, origin: window.location.origin }));
              } else if (pkt && pkt.__ce_host_event) {
                window.dispatchEvent(new CustomEvent("ce:host-event", { detail: pkt }));
              }
            } catch (err) {
              console.error("[ce-ws] parse error:", err);
            }
          };
          ws.onclose = function() {
            ws = null;
            scheduleReconnect();
          };
        }

        document.addEventListener("visibilitychange", function() {
          if (document.visibilityState === "visible" && (!ws || ws.readyState > 1)) {
            if (reconnectTimer) {
              clearTimeout(reconnectTimer);
              reconnectTimer = null;
            }
            reconnectAttempt = 0;
            connectWs();
          }
        });
        connectWs();

        var apiInstance = {
          postMessage: function(msg) {
            if (msg && msg.type === "set-telemetry-user") {
              window.dispatchEvent(new CustomEvent("ce:telemetry-user", { detail: msg }));
            }
            var raw = stringifyWsJson({ panelId: PANEL_ID, message: msg });
            if (ws && ws.readyState === 1) {
              ws.send(raw);
            } else {
              if (outQueue.length >= MAX_OUT_QUEUE) outQueue.shift();
              outQueue.push(raw);
            }
          },
          getState: function() {
            try {
              var s = sessionStorage.getItem(STATE_KEY);
              return s ? JSON.parse(s) : undefined;
            } catch (_) {
              return undefined;
            }
          },
          setState: function(nextState) {
            try {
              sessionStorage.setItem(STATE_KEY, JSON.stringify(nextState));
            } catch (_) {}
            return nextState;
          }
        };

        window.__CE_VSCODE_API__ = apiInstance;
        window.acquireVsCodeApi = function() {
          return apiInstance;
        };
      })();
    </script>${bootTag}
  `;

  if (panelId === "sidebar" && !isSubPanelView && auth.authenticated) {
    const modules = homeModules.slice();
    if (chineseMessages && /^zh(?:-CN|-Hans)?$/i.test(resolvedLocale)) modules.push(chineseMessages);
    const preload = modules.map(key => `<link rel="modulepreload" href="/ext/webview/${key}">`).join("");
    html = html.replace(/<head\b[^>]*>/i, head => head + preload);
  }
  if (useWorkbench) html = html.replace(/<head\b[^>]*>/i, '$&<script src="/__ce_paste.js"></script>');
  const headClose = html.indexOf("</head>");
  if (headClose !== -1) {
    html = html.slice(0, headClose) + bridgeScript + html.slice(headClose);
  } else {
    html = bridgeScript + html;
  }
  return html;
}

// -----------------------------------------------------------------------------
// Async Cached Recent Session Workspaces Discovery (`~/.codex/sessions`)
// -----------------------------------------------------------------------------
const rolloutCwdCache = new Map(); // filePath -> { mtimeMs, cwd }
let cachedSessionCwds = { expiresAt: 0, cwds: [] };

async function readRolloutCwdAsync(filePath, mtimeMs) {
  const hit = rolloutCwdCache.get(filePath);
  if (hit && hit.mtimeMs === mtimeMs) return hit.cwd;

  let fh = null;
  let cwd = "";
  try {
    fh = await fsp.open(filePath, "r");
    const sample = Buffer.allocUnsafe(8192);
    const { bytesRead } = await fh.read(sample, 0, sample.length, 0);
    const lines = sample.subarray(0, bytesRead).toString("utf8").split(/\r?\n/);
    for (let i = 0; i < Math.min(lines.length, 8); i++) {
      const ln = lines[i].trim();
      if (!ln.startsWith("{")) continue;
      try {
        const obj = JSON.parse(ln);
        if (obj.type === "session_meta" && obj.payload && obj.payload.cwd) {
          cwd = canonicalizeAndroidPath(obj.payload.cwd);
          break;
        }
      } catch (_) {}
    }
  } catch (_) {
  } finally {
    if (fh) {
      try { await fh.close(); } catch (_) {}
    }
  }
  if (rolloutCwdCache.size > 120) {
    const oldestKey = rolloutCwdCache.keys().next().value;
    if (oldestKey) rolloutCwdCache.delete(oldestKey);
  }
  rolloutCwdCache.set(filePath, { mtimeMs, cwd });
  return cwd;
}

async function discoverSessionWorkspaceDirs() {
  const now = Date.now();
  if (now < cachedSessionCwds.expiresAt) {
    return cachedSessionCwds.cwds;
  }
  const sessionsRoot = path.join(CODEX_DIR, "sessions");
  const files = [];

  async function walk(dir, depth) {
    if (depth > 4) return;
    let ents;
    try {
      ents = await fsp.readdir(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const e of ents) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(full, depth + 1);
      } else if (e.isFile() && e.name.endsWith(".jsonl")) {
        try {
          const st = await fsp.stat(full);
          files.push({ full, mtimeMs: st.mtimeMs });
        } catch (_) {}
      }
    }
  }

  await walk(sessionsRoot, 0);
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const cwds = [];
  const seen = new Set();
  for (const item of files.slice(0, 40)) {
    const cwd = await readRolloutCwdAsync(item.full, item.mtimeMs);
    if (cwd && isAllowedWorkspacePath(cwd) && !seen.has(cwd)) {
      seen.add(cwd);
      cwds.push(cwd);
    }
  }
  cachedSessionCwds = { expiresAt: now + 15000, cwds };
  return cwds;
}

// -----------------------------------------------------------------------------
// MCP Servers TOML Manager (`~/.codex/config.toml`)
// -----------------------------------------------------------------------------
function readMcpCatalog() {
  const candidates = [
    path.join(WEB_DIR, "__ce_plugins_catalog.json"),
    path.resolve(EXTENSION_DIR, "..", "..", "web", "__ce_plugins_catalog.json"),
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return JSON.parse(fs.readFileSync(c, "utf8"));
    } catch (_) {}
  }
  return { plugins: [] };
}

function readConfiguredMcpIds() {
  const cfgPath = path.join(CODEX_DIR, "config.toml");
  const enabled = new Set();
  try {
    if (fs.existsSync(cfgPath)) {
      const txt = fs.readFileSync(cfgPath, "utf8");
      const re = /^\s*\[mcp_servers\.([A-Za-z0-9_-]+)\]/gm;
      let m;
      while ((m = re.exec(txt)) !== null) {
        enabled.add(m[1]);
      }
    }
  } catch (_) {}
  return enabled;
}

// -----------------------------------------------------------------------------
// Attachment Temp Directory Housekeeping (`~/.codex/attachments`)
// -----------------------------------------------------------------------------
let lastAttachmentPruneMs = 0;

async function pruneOldAttachments(attDir) {
  const now = Date.now();
  if (now - lastAttachmentPruneMs < 300000) return;
  lastAttachmentPruneMs = now;
  const maxAgeMs = 24 * 60 * 60 * 1000;
  try {
    const ents = await fsp.readdir(attDir, { withFileTypes: true });
    for (const e of ents) {
      if (!e.isFile()) continue;
      const full = path.join(attDir, e.name);
      try {
        const st = await fsp.stat(full);
        if (now - st.mtimeMs > maxAgeMs) {
          await fsp.unlink(full);
        }
      } catch (_) {}
    }
  } catch (_) {}
}

// -----------------------------------------------------------------------------
// HTTP + WebSocket Loopback Server
// -----------------------------------------------------------------------------
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

const SAFE_INLINE_RAW_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico",
  ".mp3", ".wav", ".mp4", ".webm",
]);

function sendJson(res, status, obj) {
  const raw = Buffer.from(JSON.stringify(obj), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": raw.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(raw);
}

function readJsonBody(req,limit=16*1024*1024) {
  return new Promise((resolve, reject) => {
    const ct = String(req.headers["content-type"] || "").toLowerCase();
    if (!ct.includes("application/json")) {
      const err = new Error("Unsupported Content-Type");
      err.statusCode = 415;
      reject(err);
      return;
    }
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > limit) {
        const err = new Error("Body too large");
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks, total).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        e.statusCode = 400;
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

async function serveStaticFileAsync(res, filePath, cacheImmutable = false, extraHeaders = null) {
  try {
    const st = await fsp.stat(filePath);
    if (!st.isFile()) return false;
    const ext = path.extname(filePath).toLowerCase();
    const buf = await fsp.readFile(filePath);
    const headers = {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Content-Length": buf.length,
      "Cache-Control": cacheImmutable ? "public, max-age=31536000, immutable" : "no-cache",
      "X-Content-Type-Options": "nosniff",
      ...(extraHeaders || {}),
    };
    res.writeHead(200, headers);
    res.end(buf);
    return true;
  } catch (_) {
    return false;
  }
}

const NORM_EXT_DIR = path.resolve(EXTENSION_DIR);
const NORM_EXT_WEBVIEW_DIR = path.resolve(EXTENSION_DIR, "webview");

const server = http.createServer(async (req, res) => {
  try {
    if (!isAllowedLoopbackHost(req)) {
      return sendJson(res, 403, { ok: false, error: "Forbidden host" });
    }

    const parsed = new URL(req.url || "/", `http://127.0.0.1:${args.port}`);
    const pathname = parsed.pathname;

    // 1. Cryptographic HMAC Health Check probed by Android CoreReadyProbe
    if (pathname === "/__ce_health" || pathname === "/healthz") {
      const nonce = String(parsed.searchParams.get("nonce") || "").trim();
      const hmac = nonce
        ? crypto.createHmac("sha256", HOST_AUTH_TOKEN).update(nonce, "utf8").digest("hex")
        : undefined;
      return sendJson(res, extensionActivated ? 200 : 503, {
        ok: extensionActivated,
        ...(hmac ? { hmac } : {}),
      });
    }

    if (pathname.startsWith("/ce-tools/")) {
      if (!toolHost.authorized(req)) return sendJson(res,403,{error:"Forbidden"});
      if (req.method !== "POST") {res.writeHead(405,{Allow:"POST"});return res.end();}
      const service = pathname.slice("/ce-tools/".length);
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once("close",cancel);
      try {
        const body = await readJsonBody(req);
        if (res.destroyed) return;
        const reply = await toolHost.rpc(service,body,req.headers["mcp-protocol-version"],controller.signal);
        if (res.destroyed) return;
        if (!reply) { res.writeHead(202); return res.end(); }
        return sendJson(res,200,reply);
      } finally {
        res.off("close",cancel);
      }
    }

    // Gate EVERY remaining endpoint behind per-boot secret + Origin validation
    if (!authorizeHttpRequest(req)) {
      return sendJson(res, 403, { ok: false, error: "Unauthorized" });
    }

    if (pathname === "/api/info" && req.method === "GET") {
      const ws = canonicalizeAndroidPath(shim.getWorkspaceDirectory());
      return sendJson(res, 200, {
        ok: true,
        workspace: ws,
        auth: readAuthSummary(),
      });
    }

    if(pathname==="/api/native/site-item"&&req.method==="POST"){
      if(!configCap||req.headers["x-ce-config"]!==configCap||req.headers.origin)return sendJson(res,403,{ok:false});
      return sendJson(res,200,await browserHost.localCookie(await readJsonBody(req)));
    }
    if(pathname==="/api/native/file-roots" && req.method==="GET"){
      if(!configCap||req.headers["x-ce-config"]!==configCap||req.headers.origin)return sendJson(res,403,{ok:false});
      return sendJson(res,200,{items:await fileProjects()});
    }
    if(pathname==="/api/native/recipients" && req.method==="GET"){
      if(!configCap||req.headers["x-ce-config"]!==configCap||req.headers.origin)return sendJson(res,403,{ok:false});
      const owner=accountId();
      const rows=owner?(await workbenchSessions.list(true)).sessions:[];
      const items=rows.filter(s=>!s.isSubagent&&s.workspace).map(s=>({thread:s.id,title:s.title,project:s.workspace,owner}));
      if(owner&&parsed.searchParams.get("home")==="1")items.unshift({owner,thread:"all",project:"*",title:"全部对话"});
      return sendJson(res,200,{items});
    }
    if (pathname === "/api/subpanel/close" && req.method === "POST") {
      const body = await readJsonBody(req);
      const pid = String(body.panelId || "");
      if (pid && pid !== "sidebar") {
        const p = shim.getPanels().get(pid);
        if (p && typeof p.dispose === "function") p.dispose();
      }
      return sendJson(res, 200, { ok: true });
    }

    // 2. Main Codex UI & Sub-panel HTML
    if (pathname === "/" || pathname === "/index.html") {
      if (!extensionActivated) {
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Starting Codex host...");
        return;
      }
      const reqPanelId = parsed.searchParams.get("panel") || "sidebar";
      const isSubPanel = parsed.searchParams.get("subpanel") === "1" || reqPanelId !== "sidebar";
      const themeHint = parsed.searchParams.get("theme") || "dark";
      const localeHint =
        parsed.searchParams.get("lang") ||
        String(req.headers["accept-language"] || "");
      let panel = shim.getPanels().get(reqPanelId);
      if (!panel && reqPanelId === "sidebar") {
        panel = await shim.resolvePrimarySidebarView("chatgpt.sidebarView");
      }
      if (!panel) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Panel not found");
        return;
      }
      const html = renderPanelHtml(panel, themeHint, isSubPanel, localeHint);
      const buf = Buffer.from(html, "utf8");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": buf.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(buf);
      return;
    }

    // 3. Indexed Webview Assets (`/ext/webview/*`) + Extension Assets (`/ext/*`)
    if (pathname.startsWith("/ext/webview/")) {
      const rel = decodeURIComponent(pathname.slice("/ext/webview/".length));
      if (await servePakAsset(req, res, rel)) return;
      const diskFallback = path.resolve(NORM_EXT_WEBVIEW_DIR, rel);
      if (
        diskFallback.startsWith(NORM_EXT_WEBVIEW_DIR + path.sep) &&
        (await serveStaticFileAsync(res, diskFallback, true))
      ) {
        return;
      }
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    if (pathname.startsWith("/ext/")) {
      const rel = decodeURIComponent(pathname.slice("/ext/".length));
      const full = path.resolve(NORM_EXT_DIR, rel);
      if (
        full.startsWith(NORM_EXT_DIR + path.sep) &&
        (await serveStaticFileAsync(res, full, false))
      ) {
        return;
      }
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    // Fallback for root-relative webview assets (/assets/*, /images/*, /fonts/*, /audio/*)
    if (
      pathname.startsWith("/assets/") ||
      pathname.startsWith("/images/") ||
      pathname.startsWith("/fonts/") ||
      pathname.startsWith("/audio/")
    ) {
      const rel = decodeURIComponent(pathname.slice(1));
      if (await servePakAsset(req, res, rel)) return;
    }

    // 4. Android Mobile UI Assets (`/__ce_android_boot.js`, `/__ce_plugins_catalog.json`, `/codex-icon.png`)
    if (
      pathname === "/__ce_android_boot.js" ||
      pathname === "/__ce_selection.js" ||
      pathname === "/__ce_processes.js" ||
      pathname === "/__ce_browser.js" ||
      pathname === "/__ce_workbench.js" ||
      pathname === "/__ce_recover_fork.js" ||
      pathname === "/__ce_automations.js" ||
      pathname === "/__ce_workbench.css" ||
      pathname === "/__ce_automations.css" ||
      pathname === "/__ce_editor.js" ||
      pathname === "/__ce_file_explorer.js" ||
      pathname === "/__ce_file_explorer.css" ||
      pathname === "/__ce_paste.js" ||
      pathname === "/__ce_thread_menu.js" ||
      pathname === "/__ce_plugins_catalog.json" ||
      pathname === "/codex-icon.png"
    ) {
      const cleanName = pathname.slice(1);
      for (const base of [WEB_DIR, path.resolve(EXTENSION_DIR, "..", "..", "web")]) {
        if (await serveStaticFileAsync(res, path.join(base, cleanName), false)) return;
      }
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    // 5. Workspaces & New Chat API
    if (pathname === "/api/workspaces" && req.method === "GET") {
      const sessionCwds = await discoverSessionWorkspaceDirs();
      const wsSet = new Set(wsRegistry.workspaces.map(canonicalizeAndroidPath).filter(isAllowedWorkspacePath));
      for (const cwd of sessionCwds) wsSet.add(cwd);
      const activeWs = canonicalizeAndroidPath(shim.getWorkspaceDirectory());
      wsSet.add(activeWs);

      const workspaces = Array.from(wsSet).map((wsPath) => ({
        path: wsPath,
        name: path.basename(wsPath) || wsPath,
        active: wsPath === activeWs,
      }));

      return sendJson(res, 200, {
        ok: true,
        activeWorkspace: activeWs,
        workspaces,
      });
    }

    if (pathname === "/api/workspaces/select" && req.method === "POST") {
      const body = await readJsonBody(req);
      const rawWs = String(body.workspace || "").trim();
      if (!rawWs) return sendJson(res, 400, { ok: false, error: "Missing workspace" });
      const resolved = switchActiveWorkspace(rawWs);
      return sendJson(res, 200, { ok: true, activeWorkspace: resolved });
    }

    if (pathname === "/api/workspaces/create" && req.method === "POST") {
      const body = await readJsonBody(req);
      const rawName = path.basename(String(body.name || "").trim()).replace(/[\x00-\x1f\x7f<>]/g, "");
      const parentDir = body.parentDir
        ? canonicalizeExplicitPath(body.parentDir)
        : DEFAULT_WORKSPACE;
      const target = body.fullPath
        ? canonicalizeExplicitPath(body.fullPath)
        : canonicalizeExplicitPath(path.join(parentDir || DEFAULT_WORKSPACE, rawName || "NewProject"));
      const resolved = switchActiveWorkspace(target);
      return sendJson(res, 200, { ok: true, activeWorkspace: resolved });
    }

    if (pathname === "/api/sessions/new" && req.method === "POST") {
      await shim.vscodeApi.commands.executeCommand("chatgpt.newChat");
      return sendJson(res, 200, { ok: true });
    }

    if (pathname.startsWith("/api/workbench/")) {
      if (req.method === "POST" && (!isAllowedOrigin(req, true) ||
          req.headers.origin !== `http://${req.headers.host}`)) {
        return sendJson(res, 403, { ok: false, error: "Forbidden origin" });
      }
      const route = pathname.slice("/api/workbench/".length);
      if(route==="mark-scope"&&req.method==="GET"){
        const key=accountId()||"local";
        return sendJson(res,200,{scope:chatScope(key)});
      }
      if (route==="browser"&&req.method==="POST") {
        const input=await readJsonBody(req);
        const result=await browserHost.ui(input);
        if(input.action==="frame"&&input.binary===true&&result.image){
          const {image,...meta}=result;
          const data=Buffer.from(image,"base64");
          const header=Buffer.from(JSON.stringify(meta));
          res.writeHead(200,{"Content-Type":"application/octet-stream","Cache-Control":"no-store",
            "X-Content-Type-Options":"nosniff","X-Frame-Meta":String(header.length),
            "Content-Length":header.length+data.length});
          res.write(header);
          return res.end(data);
        }
        return sendJson(res,200,result);
      }
      if (route === "idle" && req.method === "GET") {
        const id=parsed.searchParams.get("id");
        const views=[...uiClients].filter(c=>c.panelId==="sidebar" ||
          shim.getPanels().get(c.panelId)?.viewType==="chatgpt.conversationEditor");
        const activity=workbenchAutomations.runningThreads();
        const eligible=views.length===1 && WORKBENCH_THREAD_ID.test(id) && !activity.active.includes(id) &&
          !activity.scheduled.includes(id) && !!(await workbenchSessions.get(id))?.updatedAt;
        return sendJson(res,200,{eligible});
      }
      if (route === "processes" && req.method === "GET") {
        return sendJson(res,200,await processMonitor.sample());
      }
      if (route === "running" && req.method === "GET") {
        return sendJson(res, 200, workbenchAutomations.runningThreads());
      }
      if (route === "paste" && req.method === "POST") {
        if (!/^text\/plain(?:;|$)/i.test(req.headers["content-type"] || "")) {
          return sendJson(res, 415, {error:"Plain text required"});
        }
        const dir = path.join(HOST_STORAGE_DIR, "pastes");
        const name = "paste-" + crypto.randomUUID() + ".txt";
        const file = path.join(dir, name);
        let handle;
        try {
          await fs.promises.mkdir(dir, {recursive:true, mode:0o700});
          if (!(await fs.promises.lstat(dir)).isDirectory()) throw Error();
          handle = await fs.promises.open(file, "wx", 0o600);
          for await (const chunk of req) await handle.writeFile(chunk);
          await handle.close();
          return sendJson(res, 200, {path:file, name});
        } catch {
          if (handle) {
            await handle.close().catch(() => {});
            await fs.promises.unlink(file).catch(() => {});
          }
          return sendJson(res, 500, {error:"Attachment write failed"});
        }
      }
      if (route === "automations" && req.method === "GET") {
        return sendJson(res, 200, await workbenchAutomations());
      }
      if (route === "automations" && req.method === "POST") {
        const input = await readJsonBody(req);
        if (!input || typeof input !== "object") return sendJson(res, 400, {error:"Invalid request"});
        return sendJson(res, 200, await workbenchAutomations(input));
      }
      if (req.method === "GET") {
        if (route === "sessions") {
          return sendJson(res, 200, await workbenchSessions.list(parsed.searchParams.get("all") === "1"));
        }
        if (route === "session") {
          const id = parsed.searchParams.get("id") || "";
          if (!WORKBENCH_THREAD_ID.test(id)) return sendJson(res, 400, { error: "Invalid thread ID" });
          const session = workbenchAgents.withParent(await workbenchSessions.get(id),id);
          return session
            ? sendJson(res, 200, session)
            : sendJson(res, 404, { error: "Session not found" });
        }
        if (route === "agents") {
          const id = parsed.searchParams.get("threadId") || "";
          if (!WORKBENCH_THREAD_ID.test(id)) return sendJson(res, 400, { error: "Invalid thread ID" });
          return sendJson(res, 200, await workbenchAgents.list(id));
        }
        if (route === "terminal-events") {
          const id=parsed.searchParams.get("threadId")||"";
          if(!WORKBENCH_THREAD_ID.test(id))return sendJson(res,400,{error:"Invalid thread ID"});
          return sendJson(res,200,{events:terminalHost.terminalEvents(id)});
        }
        if (route === "background-tasks") {
          const thread=parsed.searchParams.get("threadId");
          if(thread!==null&&!WORKBENCH_THREAD_ID.test(thread))return sendJson(res,400,{error:"Invalid thread ID"});
          return sendJson(res, 200, { tasks: await terminalHost.listBackground(thread) });
        }
        if(route==="file-roots")return sendJson(res,200,{items:await fileProjects()});
        const relative = parsed.searchParams.get("path") || "";
        if(route==="file-location")return sendJson(res,200,await locateDevicePath(relative,parsed.searchParams.get("workspace")));
        const browserFiles=await filesFor(parsed.searchParams.get("workspace"));
        if (route === "files") return sendJson(res, 200, await browserFiles.listFiles(relative));
        if (route === "image") {
          await browserFiles.streamImage(relative, parsed.searchParams.get("workspace"), res);
          return;
        }
        if (route === "file") return sendJson(res, 200, await browserFiles.readFile(relative,parsed.searchParams.get("asText")==="1"));
      }
      if (req.method === "POST" && route === "background-tasks") {
        const body = await readJsonBody(req);
        if (!body || typeof body.id !== "string") return sendJson(res, 400, {error:"Invalid background task"});
        if(body.threadId!=null&&!WORKBENCH_THREAD_ID.test(body.threadId))return sendJson(res,400,{error:"Invalid thread ID"});
        if (body.action === "output") return sendJson(res, 200, await terminalHost.backgroundOutput(body.id,body.cursor,body.threadId));
        if (body.action === "cancel") return sendJson(res, 200, await terminalHost.cancelBackground(body.id,body.threadId));
        return sendJson(res, 400, {error:"Unknown background task action"});
      }
      if (req.method === "POST" && ["pin", "open", "new", "save", "window", "refresh"].includes(route)) {
        const body = await readJsonBody(req,route==="save"?102*1024*1024:undefined);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          return sendJson(res, 400, { error: "Invalid request" });
        }
        if (route === "save") {
          if (typeof body.path !== "string" || isProtectedWritePath(path.resolve(body.workspace||shim.getWorkspaceDirectory(), body.path))) {
            return sendJson(res, 403, { error: "Forbidden path" });
          }
          return sendJson(res, 200, await (await filesFor(body.workspace)).saveFile(body));
        }
        if (route === "pin") return sendJson(res, 200, await workbenchSessions.setPinned(body.id, body.pinned));
        if (route === "refresh") {
          await workbenchSessions.invalidate(body.id, body.removed === true);
          return sendJson(res, 200, {ok:true});
        }
        if (route === "open" || route === "window") {
          if (typeof body.id !== "string" || !WORKBENCH_THREAD_ID.test(body.id)) {
            return sendJson(res, 400, { error: "Invalid thread ID" });
          }
          const session = await workbenchSessions.get(body.id);
          // A just-started child can be known to the live event stream before its rollout appears.
          if (!session) {
            const parent = typeof body.parentId === "string" && WORKBENCH_THREAD_ID.test(body.parentId)
              ? await workbenchAgents.list(body.parentId) : null;
            if (!parent?.agents.some((agent) => agent.id === body.id)) {
              return sendJson(res, 404, { error: "Session not found" });
            }
          }
          if (route === "window") {
            await shim.vscodeApi.commands.executeCommand("vscode.openWith",
              "openai-codex://route/local/" + body.id, "chatgpt.conversationEditor");
            return sendJson(res, 200, {ok:true});
          }
          if (session?.workspace) switchActiveWorkspace(session.workspace);
          await shim.dispatchUri(`vscode://openai.chatgpt/local/${body.id}`);
          return sendJson(res, 200, { ok: true, workspace: shim.getWorkspaceDirectory(), session });
        }
        if (body.workspace !== undefined) {
          if (typeof body.workspace !== "string" || !isAllowedWorkspacePath(body.workspace)) {
            return sendJson(res, 400, { error: "Invalid workspace" });
          }
          switchActiveWorkspace(body.workspace);
        }
        await shim.vscodeApi.commands.executeCommand("chatgpt.newChat");
        return sendJson(res, 200, { ok: true, workspace: shim.getWorkspaceDirectory() });
      }
      return sendJson(res, 404, { error: "Workbench route not found" });
    }

    // 6. Sandboxed File Preview, Editor & Attachment API
    if (["/api/fs/raw","/api/fs/read","/api/fs/stat"].includes(pathname) && req.method === "GET") {
      const target = canonicalizeExplicitPath(parsed.searchParams.get("path") || "");
      if (!target || !isBrowsableSystemEntry(target)) return sendJson(res,403,{ok:false,error:"Forbidden path"});
      let handle;
      try {
        handle=await fsp.open(target,fs.constants.O_RDONLY|fs.constants.O_NONBLOCK|fs.constants.O_NOFOLLOW);
        const stat=await handle.stat();
        if(!stat.isFile())return sendJson(res,404,{ok:false,error:"Not a file"});
        const ext=path.extname(target).toLowerCase(),size=stat.size;
        if(pathname==="/api/fs/raw"){
          const headers={
            "Content-Type":MIME_TYPES[ext]||"application/octet-stream",
            "Content-Length":size,"Cache-Control":"no-store",
            "X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox",
            "Cross-Origin-Resource-Policy":"same-origin"
          };
          if(!SAFE_INLINE_RAW_EXTS.has(ext)||parsed.searchParams.get("download")==="1")
            headers["Content-Disposition"]=disposition(target);
          await sendRawFile(handle,size,res,headers);
          return;
        }
        const head=Buffer.alloc(Math.min(8192,size));
        const {bytesRead}=await handle.read(head,0,head.length,0);
        const bytes=head.subarray(0,bytesRead);
        const binary=binaryHeader(bytes)||!!imageType(bytes)||bytes.includes(0);
        if(pathname==="/api/fs/stat")return sendJson(res,200,{ok:true,size,ext,binary});
        // Only the legacy textarea uses this route. Workbench has its own
        // encoding-aware reader and save conflict detection.
        if(size>2*1024*1024)return sendJson(res,413,{ok:false,error:"File larger than 2 MB"});
        if(binary)return sendJson(res,415,{ok:false,error:"Binary file"});
        const data=Buffer.alloc(size);
        bytes.copy(data);
        let pos=bytesRead;
        while(pos<size){
          const part=await handle.read(data,pos,size-pos,pos);
          if(!part.bytesRead)return sendJson(res,409,{ok:false,error:"File changed"});
          pos+=part.bytesRead;
        }
        if(data.includes(0)||!require("node:buffer").isUtf8(data))return sendJson(res,415,{ok:false,error:"Not UTF-8 text"});
        return sendJson(res,200,{ok:true,path:target,content:data.toString("utf8")});
      }catch(e){
        if(res.headersSent||res.destroyed){res.destroy();return;}
        if(e.code==="ENOENT")return sendJson(res,404,{ok:false,error:"File not found"});
        throw e;
      }finally{await handle?.close();}
    }

    if (pathname === "/api/fs/write" && req.method === "POST") {
      const body = await readJsonBody(req);
      const target = canonicalizeExplicitPath(body.path || "");
      if (!target) return sendJson(res, 400, { ok: false, error: "Missing path" });
      if (isProtectedWritePath(target)) return sendJson(res, 403, { ok: false, error: "Forbidden path" });
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, String(body.content ?? ""), "utf8");
      return sendJson(res, 200, { ok: true, path: target });
    }

    if (pathname === "/api/dialog/resolve" && req.method === "POST") {
      const body = await readJsonBody(req);
      const reqId = String(body.reqId || "");
      const paths = Array.isArray(body.paths)
        ? body.paths
            .map((p) => canonicalizeExplicitPath(p))
            .filter((p) => p && !isProtectedSecretPath(p))
        : [];
      const fn = pendingOpenDialogs.get(reqId);
      if (fn) {
        pendingOpenDialogs.delete(reqId);
        fn(paths);
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/fs/upload-attachment" && req.method === "POST") {
      const body = await readJsonBody(req);
      const rawName = path.basename(String(body.name || "attachment.bin")).replace(/[^A-Za-z0-9._-]/g, "_");
      const b64 = String(body.dataBase64 || "");
      const attDir = path.join(CODEX_DIR, "attachments");
      await fsp.mkdir(attDir, { recursive: true });
      pruneOldAttachments(attDir).catch(() => {});
      const dest = path.join(attDir, `${Date.now()}-${rawName}`);
      await fsp.writeFile(dest, Buffer.from(b64, "base64"));
      return sendJson(res, 200, { ok: true, path: dest });
    }

    if (pathname === "/api/fs/dir" && req.method === "GET") {
      const rawQuery = parsed.searchParams.get("path");
      const dir = rawQuery ? canonicalizeExplicitPath(rawQuery) : canonicalizeAndroidPath(shim.getWorkspaceDirectory());
      if (!dir) return sendJson(res, 400, { ok: false, error: "Invalid directory" });
      const parent = path.dirname(dir);
      const items = [];
      try {
        const ents = await fsp.readdir(dir, { withFileTypes: true });
        for (const e of ents) {
          if (e.name.startsWith(".")) continue;
          if (e.isDirectory()) {
            items.push({ name: e.name, path: path.join(dir, e.name), type: "directory" });
          }
        }
        items.sort((a, b) => a.name.localeCompare(b.name));
      } catch (_) {}
      return sendJson(res, 200, { ok: true, directory: dir, parent, items });
    }

    // 7. 1-Tap ARM64 MCP Plugins Hub (`~/.codex/config.toml` + `~/.codex/android-plugins.json`)
    if (pathname === "/api/plugins" && req.method === "GET") {
      const cat = readMcpCatalog();
      const enabledMcp = readConfiguredMcpIds();
      let hubMeta = {};
      try {
        const stateFile = path.join(CODEX_DIR, "android-plugins.json");
        if (fs.existsSync(stateFile)) {
          const parsedState = JSON.parse(fs.readFileSync(stateFile, "utf8"));
          hubMeta = (parsedState && parsedState.plugins) || {};
        }
      } catch (_) {}
      const hubRoot = path.join(CODEX_DIR, "plugins-hub");
      const list = (cat.plugins || []).map((p) => {
        const key = p.name || p.id;
        const dirExists = fs.existsSync(path.join(hubRoot, key));
        const meta = hubMeta[key] || null;
        const installed = Boolean(dirExists || meta);
        let enabled = enabledMcp.has(p.id);
        if (!enabled && meta && Array.isArray(meta.servers) && meta.servers.length > 0) {
          enabled = meta.servers.some((srv) => enabledMcp.has(String(srv).replace(/[^A-Za-z0-9_-]/g, "")));
        } else if (!p.mcp && meta && typeof meta.enabled === "boolean") {
          enabled = installed && meta.enabled;
        }
        return {
          ...p,
          installed,
          installedVersion: meta?.version||null,
          services:meta?.servers||[],
          enabled,
        };
      });
      return sendJson(res, 200, { ok: true, plugins: list, enabledIds: Array.from(enabledMcp) });
    }

    if (pathname === "/api/plugins/reload" && req.method === "POST") {
      if(!configCap||req.headers["x-ce-config"]!==configCap||req.headers.origin)return sendJson(res,403,{ok:false});
      await readJsonBody(req);
      const result = await reloadCodexMcpServers();
      return sendJson(res, result.ok ? 200 : 503, {
        ...result,
        enabledIds: Array.from(readConfiguredMcpIds()),
      });
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  } catch (err) {
    const code = err && typeof err.statusCode === "number" ? err.statusCode : 500;
    console.error("[codex-host] HTTP error:", err && err.stack ? err.stack : err);
    if (!res.headersSent) {
      sendJson(res, code, { ok: false, error: String(err && err.message ? err.message : err) });
    } else {
      res.destroy();
    }
  }
});

server.on("upgrade", (req, socket) => {
  try {
    if (!authorizeUpgradeRequest(req)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    const parsed = new URL(req.url || "/", `http://127.0.0.1:${args.port}`);
    if(parsed.pathname==="/ws/browser"){
      if(req.headers.origin!=="http://"+req.headers.host)return socket.destroy();
      const stream=require("./browser-host.cjs").screenStream(browserHost);
      const ws=acceptWebSocket(req,socket,b=>stream.receive(b,ws),stream.stop);
      return;
    }
    if (parsed.pathname === "/ws") {
      const panelId = parsed.searchParams.get("panel") || "sidebar";
      let clientRec = null;
      const ws = acceptWebSocket(
        req,
        socket,
        (buf) => {
          try {
            const pkt = JSON.parse(buf.toString("utf8"), (_k, v) => {
              if (v && typeof v === "object" && typeof v.__ce_u8__ === "string") {
                const b = Buffer.from(v.__ce_u8__, "base64");
                return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
              }
              return v;
            });
            const targetId = pkt.panelId || panelId;
            const panel = shim.getPanels().get(targetId);
            if (panel && panel.webview && pkt.message) {
              panel.webview._receiveFromClient(browserHost.forTurn(terminalHost.forTurn(pkt.message)));
            }
          } catch (_) {}
        },
        () => {
          if (clientRec) uiClients.delete(clientRec);
        }
      );
      if (!ws) return;
      clientRec = { ws, panelId };
      uiClients.add(clientRec);
      return;
    }
    socket.destroy();
  } catch (_) {
    socket.destroy();
  }
});

// Prevent unhandled stream/async errors from crashing the host daemon
process.on("uncaughtException", (err) => {
  console.error("[codex-host] uncaughtException:", err && err.stack ? err.stack : err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[codex-host] unhandledRejection:", reason);
});

let shuttingDown = false;
function gracefulShutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    if (extModuleRef && typeof extModuleRef.deactivate === "function") {
      Promise.resolve(extModuleRef.deactivate()).catch(() => {});
    }
  } catch (_) {}
  for (const c of uiClients) {
    try { c.ws.close(); } catch (_) {}
  }
  uiClients.clear();
  try {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  } catch (_) {
    process.exit(0);
  }
}

process.on("SIGTERM", gracefulShutdown);
process.on("SIGINT", gracefulShutdown);
process.on("SIGHUP", gracefulShutdown);

// Start listening immediately so /__ce_health responds while extension activates
server.listen(args.port, args.host, () => {
  console.log(`[codex-host] listening on http://${args.host}:${args.port}`);
  bootExtensionHost();
});
