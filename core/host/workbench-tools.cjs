"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const MAX_ENTRIES = 500;
const MAX_SCANNED = 2000;
const MAX_PREVIEW_BYTES = 16 * 1024 * 1024;
const HAS_FD_PATHS = process.platform === "linux" || process.platform === "android";
const DIR_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY || 0) | (fs.constants.O_NOFOLLOW || 0);
const FILE_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);

function error(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function isSensitiveName(name) {
  return /^(?:\.git|\.codex|\.ssh|\.gnupg|\.netrc|\.npmrc|\.pypirc|\.env(?:\..*)?|auth\.json|credentials(?:\.json)?)$/i.test(name);
}

function safeName(name) {
  return typeof name === "string" && name.length > 0 && name !== "." && name !== ".." &&
    !/[/\\:\x00-\x1f\x7f]/.test(name) && !isSensitiveName(name);
}

function segments(input) {
  if (typeof input !== "string" || input.length > 4096) throw error(400, "Invalid workspace path.");
  if (input === "") return [];
  const pieces = input.split("/");
  if (pieces.length > 48 || !pieces.every(safeName)) throw error(400, "Invalid workspace path.");
  return pieces;
}

function pathError(err) {
  if (err.statusCode) return err;
  if (err.code === "ENOENT" || err.code === "ENOTDIR") return error(404, "Workspace entry not found.");
  if (["EACCES", "EPERM", "ELOOP"].includes(err.code)) return error(403, "Workspace entry is not accessible.");
  return error(503, "Workspace entry could not be opened.");
}

function samePath(a, b) {
  return path.relative(a, b) === "";
}

function fdPath(handle) {
  return `/proc/self/fd/${handle.fd}`;
}

function createWorkbenchTools({ getWorkspace, isAllowedWorkspace, readOnly = false, isAllowedEntry } = {}) {
  if (typeof getWorkspace !== "function") throw new TypeError("getWorkspace must be a function");

  async function workspace() {
    const selected = getWorkspace();
    if (typeof selected !== "string" || !path.isAbsolute(selected)) throw error(409, "No active workspace.");
    try {
      const rootSelection = readOnly && selected === path.parse(selected).root;
      const real = rootSelection ? selected : await fsp.realpath(selected);
      if ((real === path.parse(real).root && !readOnly) || real.split(path.sep).some(isSensitiveName) ||
          (isAllowedWorkspace && !isAllowedWorkspace(real))) {
        throw error(403, "Workspace is not accessible.");
      }
      if (!(await fsp.stat(real)).isDirectory()) throw error(409, "No active workspace.");
      if (getWorkspace() !== selected) throw error(409, "Active workspace changed. Try again.");
      return { selected, real };
    } catch (err) {
      throw pathError(err);
    }
  }

  async function checkReal(source, expected) {
    if (!samePath(await fsp.realpath(source), expected)) throw error(403, "Workspace links cannot be opened.");
  }

  // Walk pinned parent directory handles on Android. No workspace-relative operation
  // follows a symbolic link, including one inserted between the checks and open.
  async function withEntry(input, type, use, writable = false) {
    const parts = segments(input);
    if (type === "file" && !parts.length) throw error(400, "Select a file to preview.");
    const root = await workspace();
    let current = root.real;
    const handles = [];
    // Android's /proc/self/fd symlink can be denied for the filesystem root
    // even while direct stat/opendir/open calls are permitted.  Keep the root
    // read-only and use direct paths there.  Descendant paths remain pinned by
    // the normal descriptor walk everywhere else.
    const useFdPaths = HAS_FD_PATHS && root.real !== path.parse(root.real).root;
    try {
      if (useFdPaths) {
        const rootHandle = await fsp.open(current, DIR_FLAGS);
        handles.push(rootHandle);
        await checkReal(fdPath(rootHandle), current);
      }

      for (let i = 0; i < parts.length; i++) {
        const name = parts[i];
        const parent = useFdPaths ? fdPath(handles[handles.length - 1]) : current;
        const candidate = path.join(parent, name);
        current = path.join(current, name);
        if (isAllowedEntry && !isAllowedEntry(current)) throw error(403, "Workspace entry is not accessible.");
        const stat = await fsp.lstat(candidate);
        const wantFile = i === parts.length - 1 && (type === "file" || (type === "entry" && stat.isFile()));
        if (stat.isSymbolicLink()) throw error(403, "Workspace links cannot be opened.");
        if (wantFile ? !stat.isFile() : !stat.isDirectory()) {
          throw error(400, wantFile ? "Workspace entry is not a regular file." : "Workspace entry is not a directory.");
        }

        if (wantFile || useFdPaths) {
          const flags = writable ? FILE_FLAGS | fs.constants.O_RDWR : FILE_FLAGS;
          const handle = await fsp.open(candidate, wantFile ? flags : DIR_FLAGS);
          handles.push(handle);
          const actual = await handle.stat();
          if (stat.dev !== actual.dev || stat.ino !== actual.ino || (wantFile && (!actual.isFile() || actual.nlink > 1))) {
            throw error(403, "Workspace entry cannot be opened safely.");
          }
          await checkReal(useFdPaths ? fdPath(handle) : candidate, current);
        } else {
          await checkReal(candidate, current);
        }
      }

      const handle = handles[handles.length - 1];
      const result = await use(useFdPaths ? fdPath(handle) : current, handle, parts.join("/"));
      if (getWorkspace() !== root.selected) throw error(409, "Active workspace changed. Try again.");
      return result;
    } catch (err) {
      throw pathError(err);
    } finally {
      await Promise.allSettled(handles.map(handle => handle.close()));
    }
  }

  async function entryInfo(relativePath = "") {
    return withEntry(relativePath, "entry", async (absolute, handle, displayPath) => {
      const stat = handle ? await handle.stat() : await fsp.lstat(absolute);
      return { path: displayPath, type: stat.isDirectory() ? "directory" : "file" };
    });
  }

  async function listFiles(relativePath = "", include = "") {
    return withEntry(relativePath, "directory", async (absolute, _handle, displayPath) => {
      const directory = await fsp.opendir(absolute);
      const entries = [];
      let scanned = 0;
      let truncated = false;
      for await (const entry of directory) {
        if (++scanned > MAX_SCANNED) { truncated = true; break; }
        if (!safeName(entry.name) || (!entry.isDirectory() && !entry.isFile())) continue;
        if (isAllowedEntry && !isAllowedEntry(path.resolve(getWorkspace(), displayPath, entry.name))) continue;
        if (entries.length === MAX_ENTRIES) { truncated = true; break; }
        entries.push({
          name: entry.name,
          path: displayPath ? `${displayPath}/${entry.name}` : entry.name,
          type: entry.isDirectory() ? "directory" : "file",
        });
      }
      const withExtra = truncated && safeName(include) && !entries.some(entry => entry.name === include) &&
          (!isAllowedEntry || isAllowedEntry(path.resolve(getWorkspace(), displayPath, include)));
      if (withExtra) {
        entries.push({name:include, path:displayPath ? `${displayPath}/${include}` : include});
      }
      const result = [];
      for (let i=0; i<entries.length; i+=32) {
        const batch = await Promise.all(entries.slice(i,i+32).map(async entry => {
          try {
            const stat = await fsp.lstat(path.join(absolute, entry.name));
            const type = stat.isDirectory() ? "directory" : stat.isFile() ? "file" : null;
            if (!type || (entry.type && entry.type !== type)) return null;
            return {...entry, type, mtimeMs:stat.mtimeMs};
          } catch (e) {
            if (e.code === "ENOENT") return null;
            if (["EACCES","EPERM"].includes(e.code)) {
              return withExtra && entry.name === include ? null : {...entry, mtimeMs:null};
            }
            throw e;
          }
        }));
        result.push(...batch.filter(Boolean));
      }
      result.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
      return { path: displayPath, entries: result, truncated };
    });
  }

  function digest(data) {
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  function imageType(data) {
    if (data.length < 12) return null;
    if (data.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"))) return "image/png";
    if (data[0] === 255 && data[1] === 216 && data[2] === 255) return "image/jpeg";
    if (/^GIF8[79]a$/.test(data.toString("latin1",0,6))) return "image/gif";
    if (data.toString("latin1",0,4) === "RIFF" && data.toString("latin1",8,12) === "WEBP") return "image/webp";
    if (data.toString("latin1",0,2) === "BM" && data.readUInt32LE(6) === 0) return "image/bmp";
    return null;
  }

  async function streamImage(relativePath, expected, res) {
    return withEntry(relativePath, "file", async (_, handle) => {
      const header = Buffer.alloc(12);
      const {bytesRead} = await handle.read(header,0,header.length,0);
      const mime = imageType(header.subarray(0,bytesRead));
      if (!mime) throw error(415, "Unsupported image.");
      const {size} = await handle.stat();
      if (getWorkspace() !== expected) throw error(409, "Workspace changed.");
      res.writeHead(200, {
        "Content-Type":mime, "Content-Length":size, "Cache-Control":"no-store",
        "X-Content-Type-Options":"nosniff", "Cross-Origin-Resource-Policy":"same-origin"
      });
      const { pipeline } = require("node:stream/promises");
      await pipeline(handle.createReadStream({start:0, end:size-1, autoClose:false}), res);
    });
  }

  async function readFile(relativePath) {
    return withEntry(relativePath, "file", async (_absolute, handle, displayPath) => {
      const stat = await handle.stat();
      // Probe before allocating a text buffer. Image bytes travel on the streaming route.
      const header=Buffer.allocUnsafe(12);
      const probe=await handle.read(header,0,header.length,0);
      const image=imageType(header.subarray(0,probe.bytesRead));
      if (image) return {path:displayPath, image, binary:true, size:stat.size, workspace:getWorkspace()};
      const sample = Buffer.allocUnsafe(Math.min(stat.size,MAX_PREVIEW_BYTES) + 1);
      let length = 0;
      while (length < sample.length) {
        const { bytesRead } = await handle.read(sample, length, Math.min(sample.length-length,256*1024), length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      const truncated = length > MAX_PREVIEW_BYTES;
      const preview = sample.subarray(0, Math.min(length, MAX_PREVIEW_BYTES));
      if (length !== Math.min(stat.size,sample.length)) throw error(409,"File changed.");
      let text = "";
      let binary = false;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(preview, { stream: truncated });
        binary = /[\x00-\x08\x0b\x0e-\x1f]/.test(text);
      } catch (_err) {
        binary = true;
      }
      return { path: displayPath, text: binary ? "" : text, size: Math.max(stat.size, length), truncated, binary,
        workspace: getWorkspace(), revision: readOnly || binary || truncated ? null : digest(preview) };
    });
  }

  const saving = new Set();
  async function saveFile({ workspace: expected, path: relative, text, revision }) {
    if (readOnly) throw error(403, "This location is read-only.");
    if (!expected || expected !== getWorkspace() || saving.has(relative)) throw error(409, "Workspace or file changed.");
    if (typeof text !== "string" || typeof revision !== "string" || text.includes("\0")) throw error(400, "Invalid edit.");
    saving.add(relative);
    try {
      return await withEntry(relative, "file", async (_, handle) => {
        if ((await handle.stat()).size > MAX_PREVIEW_BYTES) throw error(409, "File changed.");
        const before = await handle.readFile();
        if (digest(before) !== revision || expected !== getWorkspace()) throw error(409, "File changed.");
        const bom = before.subarray(0, 3).equals(Buffer.from([239,187,191])) ? "\ufeff" : "";
        const data = Buffer.from(bom + text);
        if (data.length > MAX_PREVIEW_BYTES) throw error(413, "File too large.");
        async function replace(buffer) {
          let offset = 0;
          while (offset < buffer.length) {
            const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset, offset);
            if (!bytesWritten) throw error(503, "Write failed.");
            offset += bytesWritten;
          }
          await handle.truncate(offset);
          await handle.sync();
        }
        try { await replace(data); }
        catch (err) { await replace(before); throw err; }
        return { revision: digest(data) };
      }, true);
    } finally { saving.delete(relative); }
  }
  return { listFiles, entryInfo, readFile, saveFile, streamImage };
}

module.exports = { createWorkbenchTools };
