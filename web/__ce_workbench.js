(function () {
  "use strict";

  const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const COPY = {
    en: ["Chats", "New chat", "Projects", "Pinned", "Recent", "Agents", "Tools", "Terminal", "Files", "Side chat", "Android plugins", "Close", "Refresh", "Loading…", "No conversations yet", "No child agents in this conversation", "Open a conversation to see its agents", "Pin", "Unpin", "Parent folder", "Empty folder", "Text preview unavailable", "Preview truncated", "Close side chat", "Running", "Idle", "Completed", "Failed", "Stopped", "Unknown", "New chat in project", "Could not load. Try again.", "Untitled", "Agent status unavailable"],
    zh: ["会话", "新聊天", "项目", "置顶", "最近", "子代理", "工具", "终端", "文件", "侧边聊天", "Android 原生插件", "关闭", "刷新", "加载中…", "暂无会话", "此会话暂无子代理", "打开会话后可查看子代理", "置顶", "取消置顶", "上一级", "空文件夹", "无法预览此文件", "预览已截断", "结束侧边聊天", "运行中", "空闲", "已完成", "失败", "已停止", "未知", "在项目中开始新聊天", "无法加载，请重试。", "未命名", "暂时无法读取子代理状态"],
    ar: ["المحادثات", "محادثة جديدة", "المشاريع", "المثبّتة", "الأخيرة", "الوكلاء", "الأدوات", "الطرفية", "الملفات", "محادثة جانبية", "إضافات أندرويد", "إغلاق", "تحديث", "جارٍ التحميل…", "لا توجد محادثات بعد", "لا يوجد وكلاء فرعيون في هذه المحادثة", "افتح محادثة لعرض وكلائها", "تثبيت", "إلغاء التثبيت", "المجلد الأعلى", "مجلد فارغ", "لا تتوفر معاينة نصية", "تم اقتطاع المعاينة", "إغلاق المحادثة الجانبية", "قيد التشغيل", "خامل", "مكتمل", "فشل", "متوقف", "غير معروف", "محادثة جديدة في المشروع", "تعذّر التحميل. حاول مجددًا.", "بلا عنوان", "حالة الوكلاء غير متوفرة"]
  };
  const ICONS = {
    chats: "M3 4h18v16H3z M9 4v16",
    tools: "M3 4h18v16H3z M15 4v16",
    agents: "M9 6h12 M9 12h12 M9 18h12 M3 6h2 M3 12h2 M3 18h2",
    plus: "M12 5v14 M5 12h14",
    folder: "M3 20V5h7l2 3h9v12z",
    pin: "m9 3 6 0 0 4 3 5v2H6v-2l3-5z M12 14v7",
    close: "m6 6 12 12 M18 6 6 18",
    refresh: "M20 8a8 8 0 1 0 0 8 M20 4v4h-4",
    terminal: "M3 4h18v16H3z M7 8l4 4-4 4 M13 16h4",
    file: "M6 3h8l4 4v14H6z M14 3v5h4",
    chat: "M3 4h18v13H9l-5 4v-4H3z",
    plugins: "M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M17 13v8 M13 17h8"
  };

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  function icon(name) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    const path = document.createElementNS(namespace, "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", ICONS[name]);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }

  function button(label, handler, glyph, style = "row") {
    const el = element("button", "ce-wb-" + style);
    el.type = "button";
    if (glyph) el.append(icon(glyph));
    if (style === "icon") {
      el.setAttribute("aria-label", label);
      el.title = label;
    } else {
      el.append(element("span", "ce-wb-ellip", label));
    }
    el.addEventListener("click", handler);
    return el;
  }

  async function request(route, data) {
    const response = await fetch(route, data === undefined ? { credentials: "same-origin" } : {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }
  const api = (route, body) => request("/api/workbench/" + route, body);
  const labelFor = path => (path || "").split("/").filter(Boolean).pop() || "Codex";
  const localThread = value => {
    const match = /(?:^|#)\/local\/([^/?#]+)(?:[/?#]|$)/.exec(String(value || ""));
    return match && UUID.test(match[1]) ? match[1].toLowerCase() : null;
  };

  function mount(options) {
    const root = document.getElementById("root");
    if (!root || document.body.classList.contains("ce-wb-mounted")) return null;
    const locale = options.locale.split(/[-_]/)[0].toLowerCase();
    const [chats, newChat, projectsLabel, pinnedLabel, recent, agents, tools, terminal, files, sideChat,
      plugins, close, refresh, loading, noThreads, noAgents, openThread, pin, unpin, parent, empty,
      binary, truncated, endSideChat, running, idle, done, failed, stopped, unknown, projectChat, error,
      untitled, unavailable] = COPY[locale] || COPY.en;
    const statuses = { running, idle, completed: done, failed, stopped, unknown };
    const wide = matchMedia("(min-width: 840px)");
    let drawer = null;
    let backEntry = false;
    let rightView = null;
    let tool = null;
    let threadId = null;
    let workspaceSync = Promise.resolve();
    let workspaceSwitching = false;
    let workspaceFailed = false;
    let workspace = options.workspace;
    let sessions = [];
    let projects = [];
    let sessionEpoch = 0;
    let agentRequest = null;
    let lastAgentRender = "";
    let refreshTimer;
    let agentTimer;
    let toastTimer;
    const openProjects = new Set([workspace]);

    const leading = element("span", "ce-wb-actions");
    const trailing = element("span", "ce-wb-actions");
    const chatToggle = button(chats, () => activate("left"), "chats", "icon");
    const agentsToggle = button(agents, () => activate("agents"), "agents", "icon");
    const toolsToggle = button(tools, () => activate("tools"), "tools", "icon");
    leading.append(chatToggle);
    trailing.append(agentsToggle, toolsToggle);
    const scrim = element("div", "ce-wb ce-wb-scrim");
    scrim.addEventListener("click", () => closeDrawer());
    const left = panel(chats, "left");
    const right = panel(tools, "right");
    const sessionBody = element("div", "ce-wb-scroll");
    const agentBody = element("div", "ce-wb-scroll");
    const fileBody = element("div", "ce-wb-file-body");
    const explorer = window.__ceCreateFileExplorer({
      container: fileBody, request: api, workspace, locale,
      chooseViewer: (ws, path) => options.chooseViewer(ws, path) || showError()
    });
    const chatBody = element("div", "ce-wb-chat");
    const toolBody = element("div", "ce-wb-tools");
    const toast = element("div", "ce-wb ce-wb-toast");
    toast.setAttribute("role", "status");
    toast.hidden = true;
    const toolButtons = {
      terminal: button(terminal, async () => {
        if (!await whenWorkspaceReady(true)) return showError();
        options.openTerminal(workspace) || showError();
      }, "terminal", "tool"),
      files: button(files, () => setTool("files"), "folder", "tool"),
      chat: button(sideChat, () => setTool("chat"), "chat", "tool")
    };
    toolBody.append(...Object.values(toolButtons));
    left.header.insertBefore(button(refresh, () => loadSessions(), "refresh", "icon"), left.header.lastChild);
    right.header.insertBefore(button(refresh, () => {
      if (rightView === "agents") pollAgents();
      if (rightView === "tools" && tool === "files") void refreshFiles();
    }, "refresh", "icon"), right.header.lastChild);
    left.outer.append(sessionBody);
    right.outer.append(toolBody, agentBody, fileBody, chatBody);
    document.body.append(scrim, left.outer, right.outer, toast);
    document.body.classList.add("ce-wb-mounted");
    chatToggle.setAttribute("aria-controls", left.outer.id);
    agentsToggle.setAttribute("aria-controls", right.outer.id);
    toolsToggle.setAttribute("aria-controls", right.outer.id);
    window.__ceInstallThreadMenu?.({
      getPinned: async id => (await api("session?id=" + encodeURIComponent(id))).pinned,
      setPinned: changePin,
      label: { pin, unpin },
      onError: showError
    });
    updatePanels();

    function sync() {
      const activeId = root.dataset.ceActiveThread;
      if (activeId !== undefined) setThread(UUID.test(activeId) ? activeId.toLowerCase() : null);
      else {
        const composer = [...root.querySelectorAll("textarea[data-conversation-id]")]
          .find(node => node.getClientRects().length && !node.closest('[inert],[aria-hidden="true"]'));
        if (composer) setThread(UUID.test(composer.dataset.conversationId)
          ? composer.dataset.conversationId.toLowerCase() : null);
      }
      const visible = node => node.getClientRects().length && !node.closest('[inert],[aria-hidden="true"]');
      const anchor = [...root.querySelectorAll("[data-ce-history], [data-ce-settings]"),
        ...[...root.querySelectorAll(".sr-only[aria-live=polite]")].map(el => el.closest("button")).filter(Boolean)]
        .find(node => visible(node) && node.getBoundingClientRect().top < 80);
      let row = anchor?.parentElement;
      while (row && row !== root) {
        const box = row.getBoundingClientRect();
        if (box.height > 76) { row = null; break; }
        if (box.width >= root.clientWidth * .7 && getComputedStyle(row).display.includes("flex")) break;
        row = row.parentElement;
      }
      const header = (row !== root && row) || [...root.querySelectorAll("[data-app-shell-main-titlebar], [data-app-shell-header-toolbar], [data-app-shell-titlebar]")].find(visible);
      if (header) {
        header.classList.add("ce-wb-embedded");
        const start = header.querySelector('[data-app-shell-header-slot="start"]') || header;
        const end = header.querySelector('[data-app-shell-header-slot="end"]') || header;
        if (leading.parentElement !== start) start.prepend(leading);
        if (trailing.parentElement !== end) end.append(trailing);
      } else if (anchor) {
        if (leading.parentElement !== anchor.parentElement) anchor.before(leading);
        if (trailing.parentElement !== anchor.parentElement) anchor.after(trailing);
      }
    }

    function panel(title, edge) {
      const outer = element("aside", "ce-wb ce-wb-panel ce-wb-" + edge);
      outer.id = "ce-wb-" + edge;
      const header = element("div", "ce-wb-head");
      const heading = element("strong", "", title);
      heading.id = outer.id + "-heading";
      outer.setAttribute("aria-labelledby", heading.id);
      header.append(heading, button(close, () => closeDrawer(edge), "close", "icon"));
      outer.append(header);
      return { outer, header, heading };
    }

    function showError() {
      toast.textContent = error;
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
      return false;
    }

    function updatePanels() {
      const leftOpen = wide.matches ? drawer === "left" || drawer === "both" : drawer === "left";
      const rightOpen = Boolean(rightView) && (wide.matches || drawer === "right");
      setPanelVisible(left.outer, leftOpen);
      setPanelVisible(right.outer, rightOpen);
      scrim.classList.toggle("ce-wb-visible", !wide.matches && (leftOpen || rightOpen));
      document.body.classList.toggle("ce-wb-left-open", leftOpen);
      document.body.classList.toggle("ce-wb-right-open", rightOpen);
      chatToggle.setAttribute("aria-expanded", String(leftOpen));
      agentsToggle.setAttribute("aria-expanded", String(rightOpen && rightView === "agents"));
      toolsToggle.setAttribute("aria-expanded", String(rightOpen && rightView === "tools"));
      right.heading.textContent = rightView === "agents" ? agents : tools;
      agentBody.hidden = rightView !== "agents";
      toolBody.hidden = rightView !== "tools";
      updateFileVisibility();
      chatBody.hidden = rightView !== "tools" || tool !== "chat";
      if (rightOpen && rightView === "agents") {
        if (!agentTimer) agentTimer = setInterval(() => { if (!document.hidden) pollAgents(); }, 2000);
      } else {
        clearInterval(agentTimer);
        agentTimer = null;
        agentRequest = null;
      }
    }

    function setPanelVisible(panel, visible) {
      panel.classList.toggle("ce-wb-visible", visible);
      panel.inert = !visible;
      panel.setAttribute("aria-hidden", String(!visible));
    }

    function activate(kind) {
      const edge = kind === "left" ? "left" : "right";
      if ((edge === "left" && !left.outer.inert) || (edge === "right" && !right.outer.inert && rightView === kind)) {
        closeDrawer(edge);
        return;
      }
      if (!wide.matches && !backEntry) {
        options.pushBack();
        backEntry = true;
      }
      if (edge === "left") {
        drawer = wide.matches && rightView ? "both" : "left";
        loadSessions();
      } else {
        drawer = wide.matches && !left.outer.inert ? "both" : "right";
        rightView = kind;
        if (kind === "agents") pollAgents();
      }
      updatePanels();
      if (kind === "tools" && tool === "files") void refreshFiles();
      (edge === "left" ? left : right).header.lastChild.focus({ preventScroll: true });
    }

    function closeDrawer(edge, fromBack) {
      const returnFocus = edge === "left" ? chatToggle : rightView === "agents" ? agentsToggle : toolsToggle;
      if (!wide.matches || !edge) {
        drawer = null;
        rightView = null;
      } else if (edge === "left") {
        drawer = rightView ? "right" : null;
      } else {
        drawer = left.outer.inert ? null : "left";
        rightView = null;
      }
      if (backEntry) {
        backEntry = false;
        if (!fromBack) options.popBack();
      }
      updatePanels();
      if (!fromBack && edge) returnFocus.focus({ preventScroll: true });
      return true;
    }

    function updateWorkspace(path) {
      if (!path || path === workspace) return;
      workspace = path;
      openProjects.add(path);
      if (!left.outer.inert) loadSessions();
      explorer.setWorkspace(path);
    }

    function setThread(id, followWorkspace = true) {
      if (id === threadId) return;
      threadId = id;
      if (tool === "chat") {
        chatBody.replaceChildren();
        if (sideChats.has(id)) chatBody.append(sideChats.get(id).view);
        else setTool(null);
      }
      lastAgentRender = "";
      agentRequest = null;
      if (!left.outer.inert) renderSessions();
      if (rightView === "agents") pollAgents();
      if (id && followWorkspace) focusWorkspace(id);
      else {
        workspaceFailed = false;
        updateFileVisibility();
      }
    }

    function focusWorkspace(id) {
      workspaceSwitching = true;
      workspaceFailed = false;
      const sync = workspaceSync.then(async () => {
        if (workspaceSync !== sync || threadId !== id) return;
        const session = await api("session?id=" + encodeURIComponent(id));
        if (workspaceSync !== sync || threadId !== id) return;
        if (!session.workspace) throw new Error("Workspace unavailable");
        const result = await request("/api/workspaces/select", { workspace: session.workspace });
        updateWorkspace(result.activeWorkspace);
      }).catch(() => {
        if (workspaceSync === sync && threadId === id) {
          workspaceFailed = true;
          if (rightView === "tools" && tool === "files") showError();
        }
      }).finally(() => {
        if (workspaceSync !== sync) return;
        workspaceSwitching = false;
        updateFileVisibility();
      });
      workspaceSync = sync;
      updateFileVisibility();
    }

    async function whenWorkspaceReady(retry = false) {
      if (retry && workspaceFailed && threadId) focusWorkspace(threadId);
      let pending;
      do {
        pending = workspaceSync;
        await pending;
      } while (pending !== workspaceSync);
      return !workspaceFailed;
    }

    function updateFileVisibility() {
      const selected = rightView === "tools" && tool === "files";
      fileBody.hidden = !selected || workspaceSwitching || workspaceFailed;
      toolButtons.files.setAttribute("aria-busy", String(selected && workspaceSwitching));
    }

    async function refreshFiles() {
      if (await whenWorkspaceReady(true) && rightView === "tools" && tool === "files" && !right.outer.inert) {
        await explorer.refresh();
      }
    }

    function onRoute(path) {
      if (typeof path !== "string") return;
      const local = localThread(path);
      if (local || /^(?:\/|\/#?\/|#\/)(?:\?|$)/.test(path) || /^\/(remote|archive)(?:\/|$)/.test(path)) {
        setThread(local);
      }
    }

    async function openSession(id, parentId) {
      try {
        await whenWorkspaceReady();
        const result = await api("open", { id, parentId });
        updateWorkspace(result.workspace);
        setThread(id, false);
        if (!wide.matches) closeDrawer();
      } catch (_) { showError(); }
    }

    async function createSession(path) {
      try {
        await whenWorkspaceReady();
        const result = await api("new", path ? { workspace: path } : {});
        updateWorkspace(result.workspace);
        setThread(null);
        if (!wide.matches) closeDrawer();
      } catch (_) { showError(); }
    }

    function section(into, label) {
      const el = element("section", "ce-wb-section");
      el.append(element("h3", "", label));
      into.append(el);
      return el;
    }

    function note(into, message) {
      into.append(element("p", "ce-wb-note", message));
    }

    async function changePin(id, pinned) {
      await api("pin", { id, pinned });
      await loadSessions();
    }

    function threadRow(entry) {
      const line = element("div", "ce-wb-line");
      const row = button(entry.title || untitled, () => openSession(entry.id), null);
      row.title = entry.title || untitled;
      if (entry.id === threadId) row.setAttribute("aria-current", "true");
      const togglePin = button(entry.pinned ? unpin : pin, async () => {
        togglePin.disabled = true;
        try {
          await changePin(entry.id, !entry.pinned);
        } catch (_) { showError(); }
        finally { togglePin.disabled = false; }
      }, "pin", "icon");
      togglePin.setAttribute("aria-pressed", String(entry.pinned));
      line.append(row, togglePin);
      return line;
    }

    function renderSessions() {
      const list = document.createDocumentFragment();
      list.append(
        button(newChat, () => createSession(workspace), "plus", "action"),
        button(plugins, () => {
          if (!wide.matches) closeDrawer();
          options.openPlugins();
        }, "plugins", "action")
      );
      const pinned = sessions.filter(entry => entry.pinned);
      if (pinned.length) {
        const box = section(list, pinnedLabel);
        box.append(...pinned.map(threadRow));
      }
      const group = section(list, projectsLabel);
      for (const project of projects) {
        const line = element("div", "ce-wb-line");
        const expanded = openProjects.has(project.path);
        const folder = button(project.name || labelFor(project.path), () => {
          if (expanded) openProjects.delete(project.path);
          else openProjects.add(project.path);
          renderSessions();
          document.getElementById(folder.id)?.focus({ preventScroll: true });
        }, "folder");
        folder.id = "ce-wb-project-" + group.childElementCount;
        folder.title = project.path;
        folder.setAttribute("aria-expanded", String(expanded));
        if (project.path === workspace) folder.classList.add("ce-wb-current-project");
        line.append(folder, button(projectChat, () => createSession(project.path), "plus", "icon"));
        group.append(line);
        if (!expanded) continue;
        const children = element("div", "ce-wb-project-threads");
        const groupSessions = sessions.filter(entry => entry.workspace === project.path);
        if (groupSessions.length) children.append(...groupSessions.map(threadRow));
        else note(children, noThreads);
        group.append(children);
      }
      const latest = section(list, recent);
      if (!sessions.length) note(latest, noThreads);
      else latest.append(...sessions.map(threadRow));
      sessionBody.replaceChildren(list);
    }

    async function loadSessions() {
      const epoch = ++sessionEpoch;
      if (!sessionBody.hasChildNodes()) {
        renderSessions();
        note(sessionBody, loading);
      }
      try {
        const [history, registry] = await Promise.all([api("sessions"), request("/api/workspaces")]);
        if (epoch !== sessionEpoch) return;
        sessions = (history.sessions || []).filter(entry => !entry.isSubagent);
        const directoryMap = new Map((registry.workspaces || []).map(item => [item.path, item]));
        for (const entry of sessions) {
          if (entry.workspace && !directoryMap.has(entry.workspace)) {
            directoryMap.set(entry.workspace, { path: entry.workspace });
          }
        }
        projects = [...directoryMap.values()];
        renderSessions();
      } catch (_) {
        if (epoch !== sessionEpoch) return;
        renderSessions();
        note(sessionBody, error);
      }
    }

    async function pollAgents() {
      const id = threadId;
      if (!id) {
        agentBody.replaceChildren();
        note(agentBody, openThread);
        return;
      }
      if (agentRequest) return;
      const pending = agentRequest = {};
      if (!lastAgentRender) {
        agentBody.replaceChildren();
        note(agentBody, loading);
      }
      try {
        const model = await api("agents?threadId=" + encodeURIComponent(id));
        if (agentRequest !== pending) return;
        const hash = JSON.stringify(model);
        if (hash === lastAgentRender) return;
        lastAgentRender = hash;
        agentBody.replaceChildren();
        const entries = model.agents || [];
        if (model.source === "unavailable") note(agentBody, unavailable);
        else if (!entries.length) note(agentBody, noAgents);
        for (const agent of entries) {
          const row = button(agent.title || agent.role || untitled, () => openSession(agent.id, id), "agents");
          const state = element("span", "ce-wb-agent-state", statuses[agent.status] || unknown);
          state.dataset.status = agent.status;
          row.append(state);
          if (agent.role) row.title = agent.role;
          agentBody.append(row);
        }
      } catch (_) {
        if (agentRequest !== pending) return;
        lastAgentRender = "";
        agentBody.replaceChildren();
        note(agentBody, error);
      } finally {
        if (agentRequest === pending) agentRequest = null;
      }
    }

    const sideChats = new Map();
    const sideRequests = new Map();

    function rpc(method, params) {
      const id = "android-side-" + crypto.getRandomValues(new Uint32Array(4)).join("-");
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          sideRequests.delete(id);
          reject(new Error(error));
        }, 45000);
        sideRequests.set(id, response => {
          clearTimeout(timer);
          sideRequests.delete(id);
          if (response.error) reject(new Error(response.error.message || error));
          else resolve(response.result);
        });
        window.__CE_VSCODE_API__.postMessage({type:"mcp-request", hostId:"local", request:{id, method, params}});
      });
    }

    function sideEvent(msg) {
      if (msg.type === "mcp-response") return sideRequests.get(String(msg.message?.id))?.(msg.message);
      if (msg.type !== "mcp-notification") return;
      const p = msg.params;
      if (!p?.threadId) return;
      const chat = [...sideChats.values()].find(c => c.id === p.threadId);
      if (!chat) return;
      if (msg.method === "item/agentMessage/delta") chat.answer(p.itemId, p.delta, true);
      if (msg.method === "item/completed" && p.item?.type === "agentMessage") chat.answer(p.item.id, p.item.text, false);
      if (msg.method === "turn/started") { chat.turn = p.turn?.id; chat.update(); }
      if (msg.method === "turn/completed") chat.finish(p.turn?.error?.message);
    }

    async function startSideChat() {
      const parentId = threadId;
      const existing = sideChats.get(parentId);
      if (existing) {
        if (existing.view.parentNode !== chatBody) chatBody.replaceChildren(existing.view);
        return;
      }
      chatBody.replaceChildren();
      if (!parentId) return note(chatBody, locale === "zh" ? "先打开一个本地会话，再从这里追问。" : openThread);
      const view = element("div", "ce-side-view");
      const chat = {view, id:null, turn:null};
      sideChats.set(parentId, chat);
      chatBody.append(view);
      note(view, loading);
      try {
        if (!await whenWorkspaceReady(true) || sideChats.get(parentId) !== chat) throw Error(error);
        const {thread} = await rpc("thread/fork", {
          threadId: parentId, ephemeral:true, excludeTurns:true, threadSource:"side_chat",
          developerInstructions:"This is a temporary side chat attached to the source conversation. Use its inherited context. Only answer the new side question. Do not continue work from the parent unless explicitly asked."
        });
        if (!thread?.id || thread.id === parentId || !thread.ephemeral) throw Error(error);
        chat.id = thread.id;
        if (sideChats.get(parentId) !== chat) {
          await rpc("thread/unsubscribe", {threadId: chat.id});
          return;
        }
      } catch (e) {
        sideChats.delete(parentId);
        view.replaceChildren(button(refresh, startSideChat, "refresh"));
        note(view, e.message || error);
        return;
      }
      const header = element("div", "ce-side-heading");
      const title = sessions.find(s => s.id === parentId)?.title || sideChat;
      const log = element("div", "ce-side-log");
      log.setAttribute("role","log");
      const status = element("div","ce-side-status");
      status.setAttribute("role", "status");
      const input = element("textarea", "ce-side-input");
      input.rows = 2;
      input.placeholder = locale === "zh" ? "在这里追问…" : "Ask a side question…";
      const send = button(locale === "zh" ? "发送" : "Send", submit, null, "send");
      send.disabled = true;
      const stop = button(locale === "zh" ? "停止" : "Stop", interrupt, "close", "icon");
      stop.hidden = true;
      const composer = element("div","ce-side-composer");
      composer.append(input, send, stop);
      header.append(element("strong", "ce-wb-ellip", title), button(endSideChat, async () => {
        if (chat.turn) await interrupt();
        sideChats.delete(parentId);
        rpc("thread/unsubscribe", {threadId:chat.id}).catch(showError);
        if (threadId === parentId) { chatBody.replaceChildren(); setTool(null); }
      }, "close", "icon"));
      view.replaceChildren(header, log, status, composer);
      const answers = new Map();
      let busy = false;
      function update() {
        send.disabled = busy || !input.value.trim();
        send.hidden = busy;
        stop.hidden = !busy;
        stop.disabled = !chat.turn;
      }
      chat.update = update;
      input.addEventListener("input",update);
      input.addEventListener("keydown", e => {
        if (!e.isComposing && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          submit();
        }
      });
      chat.answer = (id, text, append) => {
        if (!text) return;
        if (!answers.has(id)) {
          const message = element("div","ce-side-answer");
          answers.set(id,message);
          log.append(message);
        }
        const message = answers.get(id);
        message.textContent = append ? message.textContent + text : text;
        log.scrollTop = log.scrollHeight;
      };
      chat.finish = message => {
        busy = false;
        chat.turn = null;
        status.textContent = message || "";
        update();
      };
      async function interrupt() {
        if (!chat.turn) return;
        try { await rpc("turn/interrupt", {threadId:chat.id,turnId:chat.turn}); }
        catch (e) { status.textContent = e.message; }
      }
      async function submit() {
        const text = input.value.trim();
        if (busy || !text || sideChats.get(parentId) !== chat || threadId !== parentId) return;
        busy = true;
        input.value = "";
        update();
        const question = element("div","ce-side-question", text);
        log.append(question);
        log.scrollTop = log.scrollHeight;
        status.textContent = running;
        try {
          const {turn} = await rpc("turn/start", {threadId:chat.id, input:[{type:"text", text, text_elements:[]}]});
          if (busy) { chat.turn = turn.id; update(); }
        } catch (e) {
          question.remove();
          if (!input.value) input.value = text;
          chat.finish(e.message);
        }
      }
    }

    function setTool(kind) {
      tool = kind;
      toolButtons.files.setAttribute("aria-pressed", String(kind === "files"));
      toolButtons.chat.setAttribute("aria-pressed", String(kind === "chat"));
      updatePanels();
      if (kind === "files") void refreshFiles();
      if (kind === "chat") startSideChat();
    }

    function handleMessage(event) {
      if (event.source && event.source !== window) return;
      if (event.origin !== location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      sideEvent(msg);
      if (msg.type === "navigate-to-route") onRoute(msg.path);
      if (msg.type === "mcp-notification" && msg.method === "thread/started") {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => { if (!left.outer.inert) loadSessions(); }, 500);
      }
    }
    window.addEventListener("message", handleMessage);
    onRoute(location.pathname + location.search + location.hash);
    const onWidthChange = () => {
      if (!wide.matches && drawer === "both") drawer = "right";
      if (!wide.matches && drawer && !backEntry) {
        options.pushBack();
        backEntry = true;
      }
      updatePanels();
    };
    if (wide.addEventListener) wide.addEventListener("change", onWidthChange);
    else if (wide.addListener) wide.addListener(onWidthChange);
    document.addEventListener("keydown", event => {
      if (event.ctrlKey && event.altKey && event.code === "KeyS") {
        event.preventDefault();
        if (rightView !== "tools" || right.outer.inert) activate("tools");
        setTool("chat");
        return;
      }
      if (event.key !== "Escape" || event.defaultPrevented || wide.matches || !drawer) return;
      closeDrawer();
      event.preventDefault();
    });

    return {
      sync,
      closeIfOpen() {
        if (!drawer) return false;
        return closeDrawer();
      },
      setWorkspace: updateWorkspace,
      onRoute,
      onBack() {
        if (!backEntry) return false;
        if (rightView === "tools" && tool === "files" && explorer.back()) {
          options.pushBack();
          return true;
        }
        closeDrawer(null, true);
        return true;
      },
    };
  }

  window.__ceMountWorkbench = mount;
})();
