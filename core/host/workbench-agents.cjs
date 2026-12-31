"use strict";

const THREAD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_TRACKED_THREADS = 500;

function threadId(value) {
  return typeof value === "string" && THREAD_ID.test(value) ? value.toLowerCase() : null;
}

function label(value) {
  return typeof value === "string" ? value.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 140) : "";
}

function threadStatus(value) {
  switch (value?.type) {
    case "active": return "running";
    case "idle": return "idle";
    case "systemError": return "failed";
    case "notLoaded": return "unknown";
    default: return null;
  }
}

function collabStatus(value) {
  switch (value?.status ?? value) {
    case "pendingInit": return "idle";
    case "running": return "running";
    case "completed": return "completed";
    case "errored": return "failed";
    case "interrupted":
    case "shutdown": return "stopped";
    case "notFound": return "unknown";
    default: return null;
  }
}

function timestamp(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === "string") return Date.parse(value) || 0;
  return 0;
}

function createWorkbenchAgents({ listHistory } = {}) {
  const threads = new Map();
  const pendingInputs=new Map();
  const keyFor=(parent,id)=>parent+":"+id;

  function update(value, patch, live, at) {
    const id = threadId(value);
    if (!id) return;
    const record = threads.get(id) || { id, updatedAt: 0, status: "unknown" };
    if (patch.parentThreadId && patch.parentThreadId !== id) {
      record.parentThreadId ||= patch.parentThreadId;
      const key=keyFor(record.parentThreadId,id);
      if(pendingInputs.has(key)){
        record.receivedAt=Math.max(record.receivedAt||0,pendingInputs.get(key));
        pendingInputs.delete(key);
      }
    }
    for (const field of ["title", "role"]) {
      if (patch[field] && (live || !record[field])) record[field] = patch[field];
    }
    // A generic idle/not-loaded snapshot should not erase a completed or interrupted task.
    const preserveStatus = patch.generic &&
      (patch.status === "idle" || patch.status === "unknown") &&
      ["completed", "failed", "stopped"].includes(record.status);
    if (patch.status && !preserveStatus && (live || (!record.live && at >= record.updatedAt))) {
      record.status = patch.status;
    }
    record.updatedAt = Math.max(record.updatedAt, at);
    if(patch.receivedAt)record.receivedAt=Math.max(record.receivedAt||0,patch.receivedAt);
    record.live ||= live;
    threads.delete(id);
    threads.set(id, record);
    if (threads.size > MAX_TRACKED_THREADS) threads.delete(threads.keys().next().value);
  }

  function recordItem(item, owner, live, at, inputAt=at, completed=false) {
    if(item?.type==="userMessage"&&owner){
      if(completed&&item.id&&threads.get(owner)?.lastUserItem===item.id)return;
      update(owner,{receivedAt:inputAt},live,at);
      if(item.id)threads.get(owner).lastUserItem=item.id;
      return;
    }
    if (item?.type === "collabAgentToolCall") {
      const parent = threadId(item.senderThreadId) || owner;
      const receivers = Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds : [];
      for (const value of receivers) {
        const id = threadId(value);
        if (!id || !parent || parent !== owner || parent === id) continue;
        const spawn = item.tool === "spawnAgent";
        const message=["sendInput","sendMessage","followupTask"].includes(item.tool);
        const knownParent=threads.get(id)?.parentThreadId;
        if(knownParent&&knownParent!==parent)continue;
        if(message&&item.status!=="completed")continue;
        if(!spawn&&!knownParent){
          // A message to another agent does not establish a parent-child relationship.
          if(message){
            const key=keyFor(parent,id);
            pendingInputs.set(key,Math.max(pendingInputs.get(key)||0,inputAt));
            if(pendingInputs.size>MAX_TRACKED_THREADS)pendingInputs.delete(pendingInputs.keys().next().value);
          }
          continue;
        }
        const closed = item.tool === "closeAgent" && item.status === "completed";
        const status = collabStatus(item.agentsStates?.[id]) || (closed ? "stopped" : null);
        const receivedAt=(message||spawn)&&item.status==="completed"?inputAt:0;
        update(id, { parentThreadId: parent, status, receivedAt }, live, at);
      }
      return;
    }
    if (item?.type !== "subAgentActivity" || !owner) return;
    const id = threadId(item.agentThreadId);
    const path = typeof item.agentPath === "string" ? item.agentPath.trim() : "";
    if (!id || id === owner || /^\/root\/?$/.test(path)) return;
    // Replies and completions can target a parent or a sibling.
    const parent = threads.get(id)?.parentThreadId;
    if (parent ? parent !== owner : item.kind !== "started") return;
    const seen = new Set([id]);
    for (let cursor = owner; cursor; cursor = threads.get(cursor)?.parentThreadId) {
      if (seen.has(cursor)) return;
      seen.add(cursor);
    }
    const status = {
      started: "running",
      completed: "completed",
      interrupted: "stopped",
    }[item.kind];
    const title = label(path.split(/[./]/).at(-1));
    const receivedAt=item.kind==="started"||item.kind==="interacted"?inputAt:0;
    update(id, { parentThreadId: owner, title, status, receivedAt }, live, at);
  }

  function recordThread(thread, live, at) {
    const id = threadId(thread?.id);
    if (!id) return;
    const source = thread.source?.subAgent ?? thread.source?.subagent;
    const spawn = source?.thread_spawn ?? source?.threadSpawn;
    const parentThreadId = threadId(thread.parentThreadId ?? thread.parent_thread_id ?? spawn?.parent_thread_id ?? spawn?.parentThreadId);
    const title = label(thread.agentNickname ?? spawn?.agent_nickname ?? spawn?.agentNickname ?? thread.name);
    const role = label(thread.agentRole ?? spawn?.agent_role ?? spawn?.agent_type);
    const status = threadStatus(thread.status);
    if (parentThreadId || status) {
      const receivedAt=parentThreadId?timestamp(thread.createdAt):0;
      update(id, { parentThreadId, title, role, status, generic: true, receivedAt }, live, at);
    }
    if (Array.isArray(thread.turns)) {
      for (const turn of thread.turns) {
        if (!Array.isArray(turn?.items)) continue;
        for (const item of turn.items) recordItem(item,id,live,at,item.startedAtMs||timestamp(turn.startedAt));
      }
    }
  }

  function observeThread(thread) {
    recordThread(thread, false, timestamp(thread?.updatedAt));
  }

  function observePanelMessage(message) {
    if (message?.type !== "mcp-notification" || message.hostId !== "local") return;
    const { method, params } = message;
    if (!params || typeof params !== "object") return;
    const id = threadId(params.threadId);
    const at = Date.now();
    switch (method) {
      case "thread/started":
        recordThread(params.thread, true, at);
        break;
      case "thread/name/updated":
        if (threads.has(id)) update(id, { title: label(params.threadName) }, true, at);
        break;
      case "thread/status/changed":
        update(id, { status: threadStatus(params.status), generic: true }, true, at);
        break;
      case "item/started":
      case "item/completed":
        recordItem(params.item,id,true,at,params.startedAtMs||params.completedAtMs||at,method==="item/completed");
        break;
      case "turn/started":
        update(id, { status: "running" }, true, at);
        break;
      case "turn/completed": {
        const status = {
          completed: "completed",
          failed: "failed",
          interrupted: "stopped",
        }[params.turn?.status];
        if (status) update(id, { status }, true, at);
        break;
      }
      default:
        break;
    }
  }

  async function list(value) {
    const parentThreadId = threadId(value);
    if (!parentThreadId) {
      const error = new Error("Invalid parent thread ID");
      error.statusCode = 400;
      throw error;
    }
    let disk = [];
    let historyAvailable = false;
    if (typeof listHistory === "function") {
      try {
        const rows = await listHistory(parentThreadId);
        if (Array.isArray(rows)) {
          disk = rows;
          historyAvailable = true;
        }
      } catch {
        // Keep live tasks visible if the rollout index is temporarily unreadable.
      }
    }
    const agents = new Map();
    for (const row of disk) {
      const id = threadId(row?.id);
      if (!id || id === parentThreadId || threadId(row.parentThreadId) !== parentThreadId) continue;
      agents.set(id, {
        id,
        parentThreadId,
        title: label(row.agentNickname ?? row.title),
        role: label(row.agentRole),
        status: "unknown",
        updatedAt: timestamp(row.updatedAt),
        receivedAt: Math.max(row.receivedAt||0,pendingInputs.get(keyFor(parentThreadId,id))||0),
      });
    }
    let liveAvailable = false;
    for (const record of threads.values()) {
      if (record.parentThreadId !== parentThreadId) continue;
      const fromDisk = agents.get(record.id);
      if (record.live) liveAvailable = true;
      else historyAvailable = true;
      agents.set(record.id, {
        id: record.id,
        parentThreadId,
        title: fromDisk?.title || record.title || "",
        role: fromDisk?.role || record.role || "",
        status: record.status,
        updatedAt: Math.max(fromDisk?.updatedAt ?? 0, record.updatedAt),
        receivedAt:Math.max(fromDisk?.receivedAt||0,record.receivedAt||0),
      });
    }
    const source = liveAvailable ? (historyAvailable ? "live+history" : "live")
      : (historyAvailable ? "history" : "unavailable");
    return {
      parentThreadId,
      agents: Array.from(agents.values()).sort((a, b) =>
        b.receivedAt-a.receivedAt || a.id.localeCompare(b.id)),
      source,
    };
  }

  // Newly spawned agents can be navigated to before their rollout has been written.
  function withParent(session,id) {
    if (session?.isSubagent === false && !session.parentThreadId) return session;
    const current=threads.get(threadId(id));
    const parentThreadId=threadId(session?.parentThreadId)||current?.parentThreadId;
    if(!parentThreadId||parentThreadId===id)return session;
    return {...session,id,isSubagent:true,parentThreadId,
      agentNickname:session?.agentNickname||current?.title||"",
      agentRole:session?.agentRole||current?.role||""};
  }

  return { observePanelMessage, observeThread, list, withParent, lookup:id=>threads.get(id) };
}

module.exports = { createWorkbenchAgents };
