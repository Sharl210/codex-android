"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ROLLOUT = /^rollout-.+-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/i;
const MAX_ROLLOUT_HEADER = 96 * 1024;
const MAX_INDEX_TAIL = 512 * 1024;
const MAX_PINS = 200;
const RECENT_LIMIT = 100;
const CANDIDATE_LIMIT = 200;
const CACHE_MS = 3000;
const NOFOLLOW_READ = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)
  | (fs.constants.O_NONBLOCK || 0);

function sessionId(value) {
  return typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null;
}

function shortLabel(value) {
  return typeof value === "string"
    ? value.replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140)
    : "";
}

function jsonLines(text) {
  return text.split(/\r?\n/).flatMap((line) => {
    if (!line) return [];
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

async function readWindow(filename, limit, fromEnd = false) {
  let file;
  try {
    if (!(await fsp.lstat(filename)).isFile()) return "";
    file = await fsp.open(filename, NOFOLLOW_READ);
    const stat = await file.stat();
    if (!stat.isFile() || !stat.size) return "";
    const offset = fromEnd ? Math.max(0, stat.size - limit) : 0;
    const buffer = Buffer.alloc(Math.min(stat.size, limit));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, offset);
    let text = buffer.subarray(0, bytesRead).toString("utf8");
    if (offset > 0) {
      const start = text.indexOf("\n");
      if (start < 0) return "";
      text = text.slice(start + 1);
    }
    if (offset + bytesRead < stat.size) {
      const end = text.lastIndexOf("\n");
      if (end < 0) return "";
      text = text.slice(0, end);
    }
    return text;
  } catch (error) {
    if (["ENOENT", "ELOOP", "ENOTDIR"].includes(error.code)) return "";
    throw error;
  } finally {
    if (file) await file.close();
  }
}

async function* rollouts(directory, depth = 0) {
  // Codex uses sessions/YYYY/MM/DD. One extra level accommodates migrated data.
  if (depth > 4) return;
  let dir;
  try {
    if (!(await fsp.lstat(directory)).isDirectory()) return;
    dir = await fsp.opendir(directory);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  for await (const entry of dir) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* rollouts(filename, depth + 1);
    } else if (entry.isFile()) {
      const id = sessionId(ROLLOUT.exec(entry.name)?.[1]);
      if (!id) continue;
      const stat = await fsp.lstat(filename).catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (stat?.isFile()) yield { id, filename, updatedAt: stat.mtimeMs };
    }
  }
}

function createWorkbenchSessions({ codexDir, storageDir, normalizeWorkspace, isAllowedWorkspace }) {
  const sessionsRoot = path.join(codexDir, "sessions");
  const pinsPath = path.join(storageDir, "workbench-pins.json");
  const indexPath = path.join(codexDir, "session_index.jsonl");
  const headers = new Map();
  let catalog;
  let pendingCatalog;
  let pinWrite = Promise.resolve();

  async function readPins() {
    const raw = await readWindow(pinsPath, 16 * 1024);
    if (!raw) return [];
    const result = JSON.parse(raw);
    if (!Array.isArray(result)) throw new Error("Invalid session pin store");
    return Array.from(new Set(result.map(sessionId).filter(Boolean))).slice(0, MAX_PINS);
  }

  async function readTitles() {
    const titles = new Map();
    for (const row of jsonLines(await readWindow(indexPath, MAX_INDEX_TAIL, true))) {
      const id = sessionId(row?.id);
      const label = shortLabel(row?.thread_name);
      if (id && label) titles.set(id, label);
    }
    return titles;
  }

  async function refresh() {
    if (catalog && Date.now() < catalog.expires) return catalog;
    if (pendingCatalog) return pendingCatalog;
    const flight = (async () => {
      const [pins, titles] = await Promise.all([readPins(), readTitles()]);
      const pinned = new Set(pins);
      const pinnedFiles = new Map();
      let recentFiles = [];
      for await (const row of rollouts(sessionsRoot)) {
        if (pinned.has(row.id)) {
          const previous = pinnedFiles.get(row.id);
          if (!previous || row.updatedAt > previous.updatedAt) pinnedFiles.set(row.id, row);
        } else {
          recentFiles.push(row);
          if (recentFiles.length >= CANDIDATE_LIMIT * 2) {
            recentFiles.sort((a, b) => b.updatedAt - a.updatedAt);
            recentFiles.length = CANDIDATE_LIMIT;
          }
        }
      }
      recentFiles.sort((a, b) => b.updatedAt - a.updatedAt);
      recentFiles = recentFiles.slice(0, CANDIDATE_LIMIT);
      const rows = new Map();
      for (const row of [...pinnedFiles.values(), ...recentFiles]) {
        if (!rows.has(row.id)) rows.set(row.id, row);
      }
      catalog = { expires: Date.now() + CACHE_MS, pins, titles, rows };
      return catalog;
    })();
    pendingCatalog = flight;
    try {
      return await flight;
    } finally {
      if (pendingCatalog === flight) pendingCatalog = null;
    }
  }

  async function readSession(row, state) {
    let metadata = headers.get(row.filename);
    if (!metadata || metadata.updatedAt !== row.updatedAt) {
      metadata = { updatedAt: row.updatedAt, meta: null, preview: "" };
      for (const event of jsonLines(await readWindow(row.filename, MAX_ROLLOUT_HEADER))) {
        const payload = event?.payload;
        if (event?.type === "session_meta" && sessionId(payload?.id) === row.id) {
          metadata.meta = payload;
        }
        if (event?.type === "event_msg" && payload?.type === "user_message") {
          metadata.preview = shortLabel(payload.message);
          if (metadata.meta && metadata.preview) break;
        }
      }
      headers.delete(row.filename);
      if (headers.size >= CANDIDATE_LIMIT + MAX_PINS) headers.delete(headers.keys().next().value);
      headers.set(row.filename, metadata);
    }
    const meta = metadata.meta;
    if (!meta) return null;
    const cwd = typeof meta.cwd === "string" && path.isAbsolute(meta.cwd) ? meta.cwd : "";
    const normalized = cwd ? normalizeWorkspace(cwd) : "";
    const workspace = normalized && isAllowedWorkspace(normalized) ? normalized : "";
    const source = meta.source?.subagent ?? meta.source?.subAgent;
    const spawn = source?.thread_spawn ?? source?.threadSpawn;
    const parentThreadId = sessionId(spawn?.parent_thread_id ?? spawn?.parentThreadId);
    const title = state.titles.get(row.id) || metadata.preview
      || shortLabel(meta.thread_name) || path.basename(workspace) || "Codex";
    return {
      id: row.id,
      title,
      workspace,
      updatedAt: row.updatedAt,
      pinned: state.pins.includes(row.id),
      isSubagent: Boolean(source || meta.source === "subagent"),
      parentThreadId,
      agentNickname: shortLabel(spawn?.agent_nickname ?? spawn?.agentNickname),
      agentRole: shortLabel(spawn?.agent_role ?? spawn?.agentRole),
    };
  }

  async function list() {
    const state = await refresh();
    const sessions = [];
    let recentCount = 0;
    // Read bounded chunks to avoid a spike in open descriptors on Android.
    const rows = Array.from(state.rows.values());
    for (let i = 0; i < rows.length; i += 12) {
      const batch = await Promise.all(rows.slice(i, i + 12).map((row) => readSession(row, state)));
      for (const session of batch) {
        if (!session || session.isSubagent) continue;
        if (session.pinned) sessions.push(session);
        else if (recentCount++ < RECENT_LIMIT) sessions.push(session);
      }
      if (recentCount >= RECENT_LIMIT && i + 12 >= state.pins.length) break;
    }
    sessions.sort((a, b) => b.updatedAt - a.updatedAt);
    return { sessions };
  }

  async function get(id) {
    const normalized = sessionId(id);
    if (!normalized) return null;
    const state = await refresh();
    if (state.rows.has(normalized)) return readSession(state.rows.get(normalized), state);
    for await (const row of rollouts(sessionsRoot)) {
      if (row.id === normalized) return readSession(row, state);
    }
    return null;
  }

  async function listChildren(parentThreadId) {
    const normalized = sessionId(parentThreadId);
    if (!normalized) return [];
    const state = await refresh();
    const sessions = [];
    const rows = Array.from(state.rows.values());
    for (let i = 0; i < rows.length; i += 12) {
      const batch = await Promise.all(rows.slice(i, i + 12).map((row) => readSession(row, state)));
      sessions.push(...batch.filter((session) => session?.parentThreadId === normalized));
    }
    return sessions.sort((a, b) => a.updatedAt - b.updatedAt);
  }

  function setPinned(id, pinned) {
    const normalized = sessionId(id);
    const update = pinWrite.then(async () => {
      const session = normalized && await get(normalized);
      if (!session || session.isSubagent) {
        const error = new Error("Session not found");
        error.statusCode = 404;
        throw error;
      }
      if (typeof pinned !== "boolean") {
        const error = new Error("Pinned must be a boolean");
        error.statusCode = 400;
        throw error;
      }
      let pins = (await readPins()).filter((pin) => pin !== normalized);
      if (pinned) {
        if (pins.length >= MAX_PINS) {
          const error = new Error("Too many pinned sessions");
          error.statusCode = 400;
          throw error;
        }
        pins = [normalized, ...pins];
      }
      await fsp.mkdir(storageDir, { recursive: true, mode: 0o700 });
      const temp = pinsPath + "." + randomUUID() + ".tmp";
      try {
        await fsp.writeFile(temp, JSON.stringify(pins) + "\n", { mode: 0o600, flag: "wx" });
        await fsp.rename(temp, pinsPath);
      } finally {
        await fsp.unlink(temp).catch((error) => {
          if (error.code !== "ENOENT") throw error;
        });
      }
      if (pendingCatalog) await pendingCatalog.catch(() => {});
      catalog = null;
      return { ...session, pinned };
    });
    pinWrite = update.catch(() => {});
    return update;
  }

  return { list, get, listChildren, setPinned };
}

module.exports = { createWorkbenchSessions };
