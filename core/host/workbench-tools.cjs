"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const MAX_PREVIEW_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_BYTES = 100 * 1024 * 1024;

function imageType(data) {
  if (data.length < 12) return null;
  if (data.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"))) return "image/png";
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return "image/jpeg";
  if (/^GIF8[79]a$/.test(data.toString("latin1",0,6))) return "image/gif";
  if (data.toString("latin1",0,4) === "RIFF" && data.toString("latin1",8,12) === "WEBP") return "image/webp";
  if (data.toString("latin1",0,2) === "BM" && data.readUInt32LE(6) === 0) return "image/bmp";
  return null;
}

// A file name alone is not evidence: users can open text saved as .apk or .bin.
function binaryHeader(data){
  const magic=data.toString("hex",0,8);
  return /^(?:504b(?:0304|0506|0708)|7f454c46|1f8b08|377abcaf271c|526172211a07|fd377a585a00|255044462d|6465780a|53514c6974652066|0061736d)/.test(magic);
}

function disposition(filename){
  const name=path.basename(filename);
  const ascii=name.replace(/[^a-zA-Z0-9_. -]/g,"_");
  const utf=encodeURIComponent(name).replace(/['()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
  return 'attachment; filename="'+ascii+'"; filename*=UTF-8\'\''+utf;
}

async function sendRawFile(handle,size,res,headers){
  if(!size){res.writeHead(200,headers);res.end();return;}
  const {pipeline}=require("node:stream/promises");
  const stream=handle.createReadStream({start:0,end:size-1,highWaterMark:65536,autoClose:false});
  res.writeHead(200,headers);
  await pipeline(stream,res);
}

function textEncoding(bytes){
  if(bytes[0]===255 && bytes[1]===254)return "utf-16le";
  if(bytes[0]===254 && bytes[1]===255)return "utf-16be";
  return "utf-8";
}

function decodePreview(bytes,path,force=false){
  const named=/\.(?:md|markdown|mdown|mkd|txt|log|csv|json|xml|html?|py|c|h|cpp|hpp|cs|css|java|js|ts|rs|go|sh|yaml|yml)$/i.test(path);
  let encoding=textEncoding(bytes);
  // A regular pattern of zero high bytes can identify UTF-16 without a BOM.
  if(encoding==="utf-8"&&bytes.length%2===0&&bytes.length>=6&&bytes.includes(0)){
    let even=0,odd=0;
    for(let i=0;i<Math.min(bytes.length,8192);i+=2){
      if(bytes[i]===0)even++;
      if(bytes[i+1]===0)odd++;
    }
    if(Math.max(even,odd)>=3&&Math.max(even,odd)>8*Math.min(even,odd))
      encoding=odd>even?"utf-16le":"utf-16be";
  }
  const inferred=encoding!==textEncoding(bytes);
  const binary={binary:true,text:""};
  let text,lossy=false;
  try{
    text=new TextDecoder(encoding,{fatal:true}).decode(bytes);
  }catch{
    if(named&&encoding==="utf-8"&&!bytes.includes(0)){
      try{
        const gb=new TextDecoder("gb18030",{fatal:true}).decode(bytes);
        if(/[\u3400-\u9fff]/.test(gb)&&!/[\x00-\x08\x0e-\x1a\x1c-\x1f]/.test(gb))
          return {text:gb,encoding:"gb18030",binary:false,readOnly:true};
      }catch{}
    }
    if(!named&&!force)return binary;
    text=new TextDecoder(encoding).decode(bytes);
    lossy=true;
  }
  if(lossy||text.includes("\0")||/[\x01-\x08\x0e-\x1a\x1c-\x1f]/.test(text)){
    if(!force){
      if(!named)return binary;
      let bad=0;
      const limit=Math.max(1,Math.floor(text.length/100));
      for(const match of text.matchAll(/[\x00-\x08\x0e-\x1a\x1c-\x1f\ufffd]/g))
        if(++bad>limit)return binary;
      if(!/[^\x00-\x1f\ufffd\s]/.test(text))return binary;
    }
    if(text.includes("\0")){
      text=text.replaceAll("\0","␀");
      lossy=true;
    }
  }
  return {text,binary:false,encoding,readOnly:inferred||lossy};
}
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

  async function listFiles(relativePath = "") {
    return withEntry(relativePath, "directory", async (absolute, _handle, displayPath) => {
      const directory = await fsp.opendir(absolute);
      const entries = [];
      const batch = [];
      async function inspect(entry) {
        const name=entry.name;
        const relative=displayPath ? `${displayPath}/${name}` : name;
        try {
          const stat=await fsp.lstat(path.join(absolute,name));
          const type=stat.isDirectory()?"directory":stat.isFile()?"file":null;
          if(type) return {name,path:relative,type,mtimeMs:stat.mtimeMs};
        } catch (e) {
          if(e.code==="ENOENT")return;
          if(!["EACCES","EPERM"].includes(e.code))throw e;
          const type=entry.isDirectory()?"directory":entry.isFile()?"file":null;
          if(type)return {name,path:relative,type,mtimeMs:null};
        }
      }
      async function flush() {
        const rows=await Promise.all(batch.map(inspect));
        for(const row of rows)if(row)entries.push(row);
        batch.length=0;
      }
      // Directory enumeration order has no relation to the selected sort order.
      for await (const entry of directory) {
        if (!safeName(entry.name) || entry.isSymbolicLink()) continue;
        if (isAllowedEntry && !isAllowedEntry(path.resolve(getWorkspace(),displayPath,entry.name))) continue;
        batch.push(entry);
        if(batch.length===32)await flush();
      }
      if(batch.length)await flush();
      return {path:displayPath,entries,truncated:false};
    });
  }

  function digest(data) {
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  async function streamImage(relativePath, expected, res) {
    return withEntry(relativePath, "file", async (_, handle) => {
      const header = Buffer.alloc(12);
      const {bytesRead} = await handle.read(header,0,header.length,0);
      const mime = imageType(header.subarray(0,bytesRead));
      if (!mime) throw error(415, "Unsupported image.");
      const {size} = await handle.stat();
      if (size > MAX_IMAGE_BYTES) throw error(413, "Image too large.");
      if (getWorkspace() !== expected) throw error(409, "Workspace changed.");
      res.writeHead(200, {
        "Content-Type":mime, "Content-Length":size, "Cache-Control":"no-store",
        "X-Content-Type-Options":"nosniff", "Cross-Origin-Resource-Policy":"same-origin"
      });
      const { pipeline } = require("node:stream/promises");
      await pipeline(handle.createReadStream({start:0, end:size-1, autoClose:false}), res);
    });
  }

  async function readFile(relativePath,forceText=false) {
    return withEntry(relativePath, "file", async (_absolute, handle, displayPath) => {
      const stat = await handle.stat();
      // Probe before allocating a text buffer. Image bytes travel on the streaming route.
      const header=Buffer.allocUnsafe(12);
      const probe=await handle.read(header,0,header.length,0);
      const signature=header.subarray(0,probe.bytesRead);
      if(!forceText&&binaryHeader(signature))
        return {path:displayPath,binary:true,size:stat.size,workspace:getWorkspace(),revision:null};
      const image=forceText?null:imageType(signature);
      if(stat.size>(image?MAX_IMAGE_BYTES:MAX_PREVIEW_BYTES)){
        return {path:displayPath,size:stat.size,workspace:getWorkspace(),revision:null,tooLarge:image?"image":"text"};
      }
      if (image) return {path:displayPath, image, binary:true, size:stat.size, workspace:getWorkspace()};
      const sample = Buffer.allocUnsafe(Math.min(stat.size,MAX_PREVIEW_BYTES) + 1);
      let length = 0;
      while (length < sample.length) {
        const { bytesRead } = await handle.read(sample, length, Math.min(sample.length-length,256*1024), length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if(length!==stat.size)throw error(409,"File changed.");
      const preview=sample.subarray(0,length);
      const decoded=decodePreview(preview,displayPath,forceText);
      return {path:displayPath,...decoded,size:length,truncated:false,workspace:getWorkspace(),
        revision:readOnly||decoded.binary||decoded.readOnly?null:digest(preview)};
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
        const encoding=textEncoding(before);
        const bom=encoding!=="utf-8"||before.subarray(0,3).equals(Buffer.from([239,187,191]));
        const data=Buffer.from((bom?"\ufeff":"")+text,encoding==="utf-8"?"utf8":"utf16le");
        if(encoding==="utf-16be")data.swap16();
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

module.exports = { createWorkbenchTools, binaryHeader, imageType, disposition, sendRawFile };
