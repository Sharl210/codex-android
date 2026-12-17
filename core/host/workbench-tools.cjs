"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");

const MAX_ENTRIES = 500;
const MAX_SCANNED = 2000;
const MAX_PREVIEW_BYTES = 128 * 1024;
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

function createWorkbenchTools({ getWorkspace, isAllowedWorkspace } = {}) {
  if (typeof getWorkspace !== "function") throw new TypeError("getWorkspace must be a function");

  async function workspace() {
    const selected = getWorkspace();
    if (typeof selected !== "string" || !path.isAbsolute(selected)) throw error(409, "No active workspace.");
    try {
      const real = await fsp.realpath(selected);
      if (real === path.parse(real).root || real.split(path.sep).some(isSensitiveName) ||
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
  async function withEntry(input, type, use) {
    const parts = segments(input);
    if (type === "file" && !parts.length) throw error(400, "Select a file to preview.");
    const root = await workspace();
    let current = root.real;
    const handles = [];
    try {
      if (HAS_FD_PATHS) {
        const rootHandle = await fsp.open(current, DIR_FLAGS);
        handles.push(rootHandle);
        await checkReal(fdPath(rootHandle), current);
      }

      for (let i = 0; i < parts.length; i++) {
        const name = parts[i];
        const parent = HAS_FD_PATHS ? fdPath(handles[handles.length - 1]) : current;
        const candidate = path.join(parent, name);
        const wantFile = type === "file" && i === parts.length - 1;
        current = path.join(current, name);
        const stat = await fsp.lstat(candidate);
        if (stat.isSymbolicLink()) throw error(403, "Workspace links cannot be opened.");
        if (wantFile ? !stat.isFile() : !stat.isDirectory()) {
          throw error(400, wantFile ? "Workspace entry is not a regular file." : "Workspace entry is not a directory.");
        }

        if (wantFile || HAS_FD_PATHS) {
          const handle = await fsp.open(candidate, wantFile ? FILE_FLAGS : DIR_FLAGS);
          handles.push(handle);
          const actual = await handle.stat();
          if (stat.dev !== actual.dev || stat.ino !== actual.ino || (wantFile && (!actual.isFile() || actual.nlink > 1))) {
            throw error(403, "Workspace entry cannot be opened safely.");
          }
          await checkReal(HAS_FD_PATHS ? fdPath(handle) : candidate, current);
        } else {
          await checkReal(candidate, current);
        }
      }

      const handle = handles[handles.length - 1];
      const result = await use(HAS_FD_PATHS ? fdPath(handle) : current, handle, parts.join("/"));
      if (getWorkspace() !== root.selected) throw error(409, "Active workspace changed. Try again.");
      return result;
    } catch (err) {
      throw pathError(err);
    } finally {
      await Promise.allSettled(handles.map(handle => handle.close()));
    }
  }

  async function listFiles(relativePath = "") {
    return withEntry(relativePath, "directory", async (absolute, _handle, displayPath) => {
      const directory = await fsp.opendir(absolute);
      const entries = [];
      let scanned = 0;
      let truncated = false;
      for await (const entry of directory) {
        if (++scanned > MAX_SCANNED) { truncated = true; break; }
        if (!safeName(entry.name) || (!entry.isDirectory() && !entry.isFile())) continue;
        if (entries.length === MAX_ENTRIES) { truncated = true; break; }
        entries.push({
          name: entry.name,
          path: displayPath ? `${displayPath}/${entry.name}` : entry.name,
          type: entry.isDirectory() ? "directory" : "file",
        });
      }
      entries.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
      return { path: displayPath, entries, truncated };
    });
  }

  async function readFile(relativePath) {
    return withEntry(relativePath, "file", async (_absolute, handle, displayPath) => {
      const stat = await handle.stat();
      const sample = Buffer.allocUnsafe(MAX_PREVIEW_BYTES + 1);
      let length = 0;
      while (length < sample.length) {
        const { bytesRead } = await handle.read(sample, length, sample.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      const truncated = length > MAX_PREVIEW_BYTES;
      const preview = sample.subarray(0, Math.min(length, MAX_PREVIEW_BYTES));
      let text = "";
      let binary = false;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(preview, { stream: truncated });
        binary = /[\x00-\x08\x0b\x0e-\x1f]/.test(text);
      } catch (_err) {
        binary = true;
      }
      return { path: displayPath, text: binary ? "" : text, size: Math.max(stat.size, length), truncated, binary };
    });
  }

  return { listFiles, readFile };
}

module.exports = { createWorkbenchTools };
