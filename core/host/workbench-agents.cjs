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

  function update(value, patch, live, at) {
    const id = threadId(value);
    if (!id) return;
    const record = threads.get(id) || { id, updatedAt: 0, status: "unknown" };
    if (patch.parentThreadId && patch.parentThreadId !== id) {
      record.parentThreadId ||= patch.parentThreadId;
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
    record.live ||= live;
    threads.delete(id);
    threads.set(id, record);
    if (threads.size > MAX_TRACKED_THREADS) threads.delete(threads.keys().next().value);
  }

  function recordItem(item, owner, live, at) {
    if (item?.type === "collabAgentToolCall") {
      const parent = threadId(item.senderThreadId) || owner;
      const receivers = Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds : [];
      for (const value of receivers) {
        const id = threadId(value);
        if (!id || !parent || parent !== owner || parent === id) continue;
        const spawn = item.tool === "spawnAgent";
        if (!spawn && threads.get(id)?.parentThreadId !== parent) continue;
        const closed = item.tool === "closeAgent" && item.status === "completed";
        const status = collabStatus(item.agentsStates?.[id]) || (closed ? "stopped" : null);
        update(id, { parentThreadId: parent, status }, live, at);
      }
      return;
    }
    if (item?.type !== "subAgentActivity" || !owner) return;
    const status = {
      started: "running",
      completed: "completed",
      interrupted: "stopped",
    }[item.kind];
    const title = typeof item.agentPath === "string" ? label(item.agentPath.split(".").at(-1)) : "";
    update(item.agentThreadId, { parentThreadId: owner, title, status }, live, at);
  }

  function recordThread(thread, live, at) {
    const id = threadId(thread?.id);
    if (!id) return;
    const spawn = thread.source?.subAgent?.thread_spawn ?? thread.source?.subagent?.thread_spawn;
    const parentThreadId = threadId(thread.parentThreadId ?? spawn?.parent_thread_id);
    const title = label(thread.agentNickname ?? spawn?.agent_nickname ?? thread.name);
    const role = label(thread.agentRole ?? spawn?.agent_role ?? spawn?.agent_type);
    const status = threadStatus(thread.status);
    if (parentThreadId || status) {
      update(id, { parentThreadId, title, role, status, generic: true }, live, at);
    }
    if (Array.isArray(thread.turns)) {
      for (const turn of thread.turns) {
        if (!Array.isArray(turn?.items)) continue;
        for (const item of turn.items) recordItem(item, id, live, at);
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
        recordItem(params.item, id, true, at);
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
      });
    }
    const source = liveAvailable ? (historyAvailable ? "live+history" : "live")
      : (historyAvailable ? "history" : "unavailable");
    return {
      parentThreadId,
      agents: Array.from(agents.values()).sort((a, b) =>
        Number(b.status === "running") - Number(a.status === "running") || b.updatedAt - a.updatedAt),
      source,
    };
  }

  return { observePanelMessage, observeThread, list, lookup:id=>threads.get(id) };
}

module.exports = { createWorkbenchAgents };
