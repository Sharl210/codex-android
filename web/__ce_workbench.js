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
    let sidePanel = null;
    let sidePending = null;
    let sideFrame;
    let sideLoadTimer;
    let toastTimer;
    const openProjects = new Set([workspace]);

    const bar = element("header", "ce-wb-titlebar");
    const title = element("strong", "ce-wb-ellip", labelFor(workspace));
    bar.hidden = true;
    root.before(bar);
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
      openEditor: options.openEditor, chooseViewer: (ws, path) => options.chooseViewer(ws, path) || showError()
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
      const selectors = ["[data-app-shell-main-titlebar]", "[data-app-shell-header-toolbar]", "[data-app-shell-titlebar]"];
      const header = selectors.flatMap(selector => [...root.querySelectorAll(selector)])
        .find(node => node.getClientRects().length && !node.closest('[inert],[aria-hidden="true"]'));
      bar.hidden = Boolean(header);
      document.body.classList.toggle("ce-wb-own-bar", !header);
      if (header) {
        const start = header.querySelector('[data-app-shell-header-slot="start"]') || header;
        const end = header.querySelector('[data-app-shell-header-slot="end"]') || header;
        if (leading.parentElement !== start) start.prepend(leading);
        if (trailing.parentElement !== end) end.append(trailing);
      } else {
        if (leading.parentElement !== bar || trailing.parentElement !== bar) {
          bar.replaceChildren(leading, title, trailing);
        }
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
      title.textContent = labelFor(path);
      openProjects.add(path);
      if (!left.outer.inert) loadSessions();
      explorer.setWorkspace(path);
    }

    function setThread(id, followWorkspace = true) {
      if (id === threadId) return;
      threadId = id;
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
        if (project.path === workspace) folder.setAttribute("aria-current", "true");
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

    async function disposeSideChat() {
      const id = sidePanel;
      sidePanel = null;
      sideFrame = null;
      clearTimeout(sideLoadTimer);
      chatBody.replaceChildren();
      if (id) await request("/api/subpanel/close", { panelId: id });
    }

    function startSideChat() {
      if (sidePanel || sidePending) return;
      chatBody.replaceChildren();
      note(chatBody, loading);
      sidePending = whenWorkspaceReady(true).then(ready => {
        if (!ready) throw new Error("Workspace unavailable");
        return api("side-chat", {});
      }).then(result => {
        if (!result.panelId) throw new Error("Missing panel");
        sidePanel = result.panelId;
        sideFrame = element("iframe");
        sideFrame.title = sideChat;
        const frame = sideFrame;
        frame.addEventListener("load", () => {
          if (sideFrame !== frame) return;
          const doc = frame.contentDocument;
          if (!doc) return;
          const observer = new MutationObserver(check);
          function check() {
            if (frame !== sideFrame) return observer.disconnect();
            if (doc.querySelector('[data-composer-leading-controls], textarea[data-conversation-id], .ProseMirror[contenteditable]')) {
              clearTimeout(sideLoadTimer);
              chatBody.querySelectorAll(".ce-wb-recovery").forEach(node => node.remove());
              observer.disconnect();
            }
          }
          observer.observe(doc, { childList: true, subtree: true });
          check();
        });
        sideFrame.src = "/?" + new URLSearchParams({
          panel: sidePanel, subpanel: "1", ceSideChat: "1", theme: options.theme(), lang: options.locale
        });
        chatBody.replaceChildren(button(endSideChat, async () => {
          try { await disposeSideChat(); } catch (_) { showError(); }
          setTool(null);
        }, "close"), sideFrame);
        sideLoadTimer = setTimeout(() => {
          if (sideFrame?.isConnected) {
            const retry = button(refresh, async () => {
              try { await disposeSideChat(); } catch (_) { showError(); }
              startSideChat();
            }, "refresh");
            retry.classList.add("ce-wb-recovery");
            chatBody.prepend(retry);
          }
        }, 20000);
      }).catch(() => {
        chatBody.replaceChildren(button(refresh, startSideChat, "refresh"));
        note(chatBody, error);
      }).finally(() => { sidePending = null; });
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
        closeDrawer(null, true);
        return true;
      },
      applyTheme(theme) {
        try { sideFrame?.contentWindow?.__ceApplyThemeFromParent?.(theme); } catch (_) {}
      },
      panelDisposed(id) {
        if (id !== sidePanel) return;
        sidePanel = null;
        sideFrame = null;
        clearTimeout(sideLoadTimer);
        chatBody.replaceChildren();
        setTool(null);
      }
    };
  }

  window.__ceMountWorkbench = mount;
})();
