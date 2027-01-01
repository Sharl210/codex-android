"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createInterface } = require("node:readline");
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

async function* streamRows(filename) {
  let file;
  try {
    if (!(await fsp.lstat(filename)).isFile()) return;
    file = await fsp.open(filename, NOFOLLOW_READ);
    if (!(await file.stat()).isFile()) return;
    const lines = createInterface({ input: file.createReadStream(), crlfDelay: Infinity });
    for await (const line of lines) {
      try { yield JSON.parse(line); } catch {}
    }
  } catch (error) {
    if (!["ENOENT", "ELOOP", "ENOTDIR"].includes(error.code)) throw error;
  } finally {
    if (file) await file.close();
  }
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
      if (stat?.isFile()) yield { id, filename, updatedAt: stat.mtimeMs, size:stat.size };
    }
  }
}

function activityTime(event) {
  const item=event?.payload;
  if (!(event?.type==="event_msg" && ["user_message","agent_message","task_started","task_complete",
      "turn_started","turn_complete","turn_aborted"].includes(item?.type)) &&
      !(event?.type==="response_item" && item?.type==="message" &&
        ["user","assistant"].includes(item.role))) return 0;
  const v=event.timestamp;
  const stamp=typeof v==="number" ? (v<1e12?v*1000:v) : Date.parse(v);
  return Number.isFinite(stamp) && stamp>0 ? stamp : 0;
}

async function lastActivity(filename) {
  const tail=jsonLines(await readWindow(filename,MAX_ROLLOUT_HEADER,true));
  let last=tail.reduce((t,event)=>Math.max(t,activityTime(event)),0);
  if (!last) for await (const event of streamRows(filename)) last=Math.max(last,activityTime(event));
  return last;
}

function createWorkbenchSessions({ codexDir, storageDir, normalizeWorkspace, isAllowedWorkspace }) {
  const sessionsRoot = path.join(codexDir, "sessions");
  const pinsPath = path.join(storageDir, "workbench-pins.json");
  const indexPath = path.join(codexDir, "session_index.jsonl");
  const headers = new Map();
  const inbound = new Map();
  const recent = {};
  const full = {};
  let pinWrite = Promise.resolve();

  async function readPins() {
    const raw = await readWindow(pinsPath, 16 * 1024);
    if (!raw) return [];
    const result = JSON.parse(raw);
    if (!Array.isArray(result)) throw new Error("Invalid session pin store");
    return Array.from(new Set(result.map(sessionId).filter(Boolean))).slice(0, MAX_PINS);
  }

  async function readTitles(all) {
    const titles = new Map();
    const rows = all ? streamRows(indexPath) : jsonLines(await readWindow(indexPath, MAX_INDEX_TAIL, true));
    for await (const row of rows) {
      const id = sessionId(row?.id);
      const label = shortLabel(row?.thread_name);
      if (id && label) titles.set(id, label);
    }
    return titles;
  }

  async function refresh(all = false) {
    const cache = all ? full : recent;
    if (cache.value && Date.now() < cache.value.expires) return cache.value;
    if (cache.pending) return cache.pending;
    const flight = (async () => {
      const [pins, titles] = await Promise.all([readPins(), readTitles(all)]);
      const pinned = new Set(pins);
      const rows = new Map();
      let recentFiles = [];
      for await (const row of rollouts(sessionsRoot)) {
        if (all || pinned.has(row.id)) {
          const previous = rows.get(row.id);
          if (!previous || row.updatedAt > previous.updatedAt) rows.set(row.id, row);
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
      for (const row of recentFiles) {
        if (!rows.has(row.id)) rows.set(row.id, row);
      }
      return cache.value = { expires: Date.now() + CACHE_MS, pins, titles, rows };
    })();
    cache.pending = flight;
    try {
      return await flight;
    } finally {
      if (cache.pending === flight) cache.pending = null;
    }
  }

  async function readSession(row, state) {
    let metadata = headers.get(row.filename);
    if (!metadata || metadata.updatedAt !== row.updatedAt || metadata.size!==row.size) {
      metadata = { updatedAt: row.updatedAt, size: row.size, meta: null, preview: "", activity:await lastActivity(row.filename) };
      const events = jsonLines(await readWindow(row.filename, MAX_ROLLOUT_HEADER));
      // Large initial instructions can push the first line beyond our preview window.
      if (!events.length) {
        for await (const first of streamRows(row.filename)) {
          events.push(first);
          break;
        }
      }
      for (const event of events) {
        const payload = event?.payload;
        if (event?.type === "session_meta" && sessionId(payload?.id) === row.id) {
          metadata.meta = {cwd:payload.cwd,source:payload.source,thread_name:payload.thread_name};
        }
        if (event?.type === "event_msg" && payload?.type === "user_message") {
          metadata.preview = shortLabel(payload.message);
          if (metadata.meta && metadata.preview) break;
        }
      }
      headers.delete(row.filename);
      if (state === full.value && !state.pruned) {
        state.pruned=true;
        const keep=new Set(Array.from(state.rows.values(),v=>v.filename));
        for(const name of headers.keys()) if(!keep.has(name)) headers.delete(name);
      }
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
      updatedAt: metadata.activity,
      pinned: state.pins.includes(row.id),
      isSubagent: Boolean(source || meta.source === "subagent"),
      parentThreadId,
      agentNickname: shortLabel(spawn?.agent_nickname ?? spawn?.agentNickname),
      agentRole: shortLabel(spawn?.agent_role ?? spawn?.agentRole),
    };
  }

  async function list(all = false) {
    const state = await refresh(all);
    const sessions = [];
    let recentCount = 0;
    // Read bounded chunks to avoid a spike in open descriptors on Android.
    const rows = Array.from(state.rows.values());
    for (let i = 0; i < rows.length; i += 12) {
      const batch = await Promise.all(rows.slice(i, i + 12).map((row) => readSession(row, state)));
      for (const session of batch) {
        if (!session || session.isSubagent) continue;
        if (all || session.pinned) sessions.push(session);
        else if (recentCount++ < RECENT_LIMIT) sessions.push(session);
      }
      if (!all && recentCount >= RECENT_LIMIT && i + 12 >= state.pins.length) break;
    }
    sessions.sort((a, b) => b.updatedAt - a.updatedAt);
    return { sessions };
  }

  async function locate(id) {
    const normalized = sessionId(id);
    if (!normalized) return null;
    const state = await refresh();
    if (state.rows.has(normalized)) return {row:state.rows.get(normalized),state};
    for await (const row of rollouts(sessionsRoot)) {
      if (row.id === normalized) return {row,state};
    }
    return null;
  }

  async function get(id) {
    const found=await locate(id);
    return found?readSession(found.row,found.state):null;
  }

  async function* sessionRows(id) {
    const found=await locate(id);
    if (!found) return;
    let confirmed=false;
    for await (const event of streamRows(found.row.filename)) {
      if (event.type==="session_meta") {
        if (sessionId(event.payload?.id)!==found.row.id) return;
        confirmed=true;
      }
      if (confirmed) yield event;
    }
  }

  // Index only the displayed family. Resume on a complete JSONL boundary after appends.
  async function received(row){
    const old=inbound.get(row.filename);
    if(old?.mtime===row.updatedAt&&old.size===row.size)return old;
    const file=await fsp.open(row.filename,NOFOLLOW_READ);
    try{
      const stat=await file.stat();
      if(!stat.isFile())return null;
      const resume=old&&old.ino===stat.ino&&old.size<stat.size;
      const state={ino:stat.ino,mtime:stat.mtimeMs,size:stat.size,offset:resume?old.offset:0,
        direct:resume?old.direct:0,created:resume?old.created:0,to:new Map(resume?old.to:[])};
      let pieces=[];
      if(state.offset<stat.size)for await(const chunk of file.createReadStream({start:state.offset,end:stat.size-1,autoClose:false})){
        let pos=0,end;
        while((end=chunk.indexOf(10,pos))!==-1){
          const part=chunk.subarray(pos,end);
          const line=pieces.length?Buffer.concat([...pieces,part]):part;
          pieces=[];
          state.offset+=line.length+1;
          pos=end+1;
          if(!/user_message|session_meta|collab_agent_(interaction|spawn)_end|sub_agent_activity|"role"\s*:\s*"user"/.test(line))continue;
          let event;
          try{event=JSON.parse(line);}catch{continue;}
          const p=event?.payload;
          const at=typeof event.timestamp==="number"?(event.timestamp<1e12?event.timestamp*1000:event.timestamp):Date.parse(event.timestamp);
          if(!Number.isFinite(at)||at<=0||!p)continue;
          if(event.type==="session_meta"&&sessionId(p.id)===row.id)state.created=at;
          if(event.type==="event_msg"&&p.type==="user_message"||
              event.type==="response_item"&&p.type==="message"&&p.role==="user"&&
                !p.content?.some?.(part=>/^\s*<(?:subagent_notification|environment_context|turn_aborted|permissions instructions)\b/.test(part?.text))){
            state.direct=Math.max(state.direct,at);
          }
          if(event.type!=="event_msg"||p.error||p.sender_thread_id&&sessionId(p.sender_thread_id)!==row.id)continue;
          if(p.type==="collab_agent_interaction_end"||p.type==="collab_agent_spawn_end"||
             p.type==="sub_agent_activity"&&["started","interacted"].includes(p.kind)){
            const targets=Array.isArray(p.receiver_thread_ids)?p.receiver_thread_ids:[p.receiver_thread_id||p.new_thread_id||p.agent_thread_id];
            for(const target of targets){
              const id=sessionId(target);
              if(id)state.to.set(id,Math.max(state.to.get(id)||0,at));
            }
          }
        }
        if(pos<chunk.length)pieces.push(chunk.subarray(pos));
      }
      inbound.set(row.filename,state);
      return state;
    }finally{await file.close();}
  }

  async function listChildren(parentThreadId) {
    const normalized = sessionId(parentThreadId);
    if (!normalized) return [];
    const state = await refresh(true);
    const sessions = [];
    const rows = Array.from(state.rows.values());
    if(!state.inboundPruned){
      const keep=new Set(rows.map(r=>r.filename));
      for(const file of inbound.keys())if(!keep.has(file))inbound.delete(file);
      state.inboundPruned=true;
    }
    for (let i = 0; i < rows.length; i += 12) {
      const batch = await Promise.all(rows.slice(i, i + 12).map((row) => readSession(row, state)));
      sessions.push(...batch.filter((session) => session?.parentThreadId === normalized));
    }
    const lookup=async id=>{
      const row=state.rows.get(id);
      if(!row)return;
      try{return await received(row);}
      catch(error){if(!["ENOENT","ELOOP","ENOTDIR"].includes(error.code))throw error;}
    };
    const parent=sessions.length?await lookup(normalized):null;
    for(let i=0;i<sessions.length;i+=12){
      await Promise.all(sessions.slice(i,i+12).map(async session=>{
        const input=await lookup(session.id);
        session.receivedAt=Math.max(input?.direct||0,parent?.to.get(session.id)||0,input?.created||0);
      }));
    }
    return sessions.sort((a,b)=>b.receivedAt-a.receivedAt||a.id.localeCompare(b.id));
  }

  async function invalidate(id, removed) {
    const key = sessionId(id);
    if (removed && key) {
      await changePins(key, false, true);
    } else {
      await Promise.allSettled([recent.pending, full.pending]);
      recent.value = full.value = null;
    }
  }

  function changePins(id, pinned, removed = false) {
    const normalized = sessionId(id);
    const update = pinWrite.then(async () => {
      const session = !removed && normalized && await get(normalized);
      if (!removed && (!session || session.isSubagent)) {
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
      await Promise.allSettled([recent.pending, full.pending]);
      recent.value = full.value = null;
      return { ...session, pinned };
    });
    pinWrite = update.catch(() => {});
    return update;
  }

  return { list, get, sessionRows, listChildren, invalidate, setPinned: (id,pinned) => changePins(id,pinned) };
}

module.exports = { createWorkbenchSessions };
