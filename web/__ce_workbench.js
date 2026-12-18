(function () {
  "use strict";

  const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const COPY = {
    en: ["Chats", "New chat", "Projects", "Pinned", "Recent", "Agents", "Tools", "Terminal", "Files", "Side chat", "Extensions", "Close", "Refresh", "Loading…", "No conversations yet", "No child agents in this conversation", "Open a conversation to see its agents", "Pin", "Unpin", "Parent folder", "Empty folder", "Text preview unavailable", "Preview truncated", "Close side chat", "Running", "Idle", "Completed", "Failed", "Stopped", "Unknown", "New chat in project", "Could not load. Try again.", "Untitled", "Agent status unavailable"],
    zh: ["会话", "新聊天", "项目", "置顶", "最近", "子代理", "工具", "终端", "文件", "侧边聊天", "拓展功能", "关闭", "刷新", "加载中…", "暂无会话", "此会话暂无子代理", "打开会话后可查看子代理", "置顶", "取消置顶", "上一级", "空文件夹", "无法预览此文件", "预览已截断", "结束侧边聊天", "运行中", "空闲", "已完成", "失败", "已停止", "未知", "在项目中开始新聊天", "无法加载，请重试。", "未命名", "暂时无法读取子代理状态"],
    ar: ["المحادثات", "محادثة جديدة", "المشاريع", "المثبّتة", "الأخيرة", "الوكلاء", "الأدوات", "الطرفية", "الملفات", "محادثة جانبية", "الإضافات", "إغلاق", "تحديث", "جارٍ التحميل…", "لا توجد محادثات بعد", "لا يوجد وكلاء فرعيون في هذه المحادثة", "افتح محادثة لعرض وكلائها", "تثبيت", "إلغاء التثبيت", "المجلد الأعلى", "مجلد فارغ", "لا تتوفر معاينة نصية", "تم اقتطاع المعاينة", "إغلاق المحادثة الجانبية", "قيد التشغيل", "خامل", "مكتمل", "فشل", "متوقف", "غير معروف", "محادثة جديدة في المشروع", "تعذّر التحميل. حاول مجددًا.", "بلا عنوان", "حالة الوكلاء غير متوفرة"]
  };
  const ICONS = {
    chats: "M3 4h18v16H3z M9 4v16",
    tools: "M3 4h18v16H3z M15 4v16",
    agents: "M9 6h12 M9 12h12 M9 18h12 M3 6h2 M3 12h2 M3 18h2",
    plus: "M12 5v14 M5 12h14",
    folder: "M3 20V5h7l2 3h9v12z",
    pin: "M14 3l7 7-3 1-4 4-.5 4.5-9-9L9 10l4-4z M9 15l-6 6",
    pinned: "M8 3h8v2l-1 1v4l3 4v1H6v-1l3-4V6L8 5z M12 15v6",
    send: "M12 20V4m-7 7 7-7 7 7",
    close: "m6 6 12 12 M18 6 6 18",
    refresh: "M20 8a8 8 0 1 0 0 8 M20 4v4h-4",
    terminal: "M3 4h18v16H3z M7 8l4 4-4 4 M13 16h4",
    file: "M6 3h8l4 4v14H6z M14 3v5h4",
    chat: "M3 4h18v13H9l-5 4v-4H3z",
    automation: "M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0 M12 6v6l4 2",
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
      notify,
      attachFile(file) {
        if (!window.__ceAttachFile || !root.querySelector('[contenteditable="true"],textarea[data-conversation-id]')) {
          throw Error(error);
        }
        window.__ceAttachFile(file);
        closeDrawer("right");
      },
      chooseViewer: (ws, path) => options.chooseViewer(ws, path) || showError()
    });
    window.__ceRenameConversation = title => {
      const id = threadId;
      if (!id || !window.__ceSetTitle) return showError();
      options.rename(title, async value => {
        if (!await window.__ceSetTitle(id,value)) throw Error(error);
        await loadSessions();
      });
    };
    const parents = [];
    const terminalBody = element("div", "ce-terminal-slot");
    let terminalFrame = 0;
    let placed = "";
    const chatBody = element("div", "ce-wb-chat");
    const toolBody = element("div", "ce-wb-tools");
    const toast = element("div", "ce-wb ce-wb-toast");
    toast.setAttribute("role", "status");
    toast.hidden = true;
    const toolButtons = {
      terminal: button(terminal, () => setTool("terminal"), "terminal", "tool"),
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
    right.outer.append(toolBody, agentBody, fileBody, chatBody, terminalBody);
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

    function layoutTerminal() {
      cancelAnimationFrame(terminalFrame);
      const visible = !right.outer.inert && rightView === "tools" && tool === "terminal"
        && !workspaceSwitching && !workspaceFailed;
      terminalBody.hidden = !visible;
      if (!visible) {
        if (placed) options.positionTerminal("", 0, 0, 0, 0);
        placed = "";
        return;
      }
      terminalFrame = requestAnimationFrame(() => {
        const box = terminalBody.getBoundingClientRect();
        const fraction = (n, size) => Math.round(10000 * Math.min(1, Math.max(0, n / size)));
        const x = fraction(box.left, innerWidth), y = fraction(box.top, innerHeight);
        const w = fraction(box.right, innerWidth) - x, h = fraction(box.bottom, innerHeight) - y;
        const key = JSON.stringify([workspace,x,y,w,h]);
        if (w <= 0 || h <= 0 || placed === key) return;
        if (options.positionTerminal(workspace, x, y, w, h)) placed = key;
        else showError();
      });
    }
    new ResizeObserver(layoutTerminal).observe(terminalBody);
    window.addEventListener("resize", layoutTerminal);
    right.outer.addEventListener("transitionend", layoutTerminal);
    window.addEventListener("ce:terminal-close", () => { if (tool === "terminal") setTool(null); });
    window.addEventListener("pagehide", () => options.positionTerminal("",0,0,0,0));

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
      return notify(error);
    }

    function notify(message) {
      toast.textContent = message;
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

    function closeDrawer(edge, fromBack, confirmed = false) {
      if (!confirmed && edge !== "left" && rightView === "tools" && tool === "files") {
        explorer.closePanel(() => closeDrawer(edge, fromBack, true));
        return true;
      }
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
      layoutTerminal();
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
      layoutTerminal();
      const selected = rightView === "tools" && tool === "files";
      fileBody.hidden = !selected || workspaceSwitching || workspaceFailed;
      toolButtons.files.setAttribute("aria-busy", String(selected && workspaceSwitching));
    }

    async function refreshFiles() {
      if (await whenWorkspaceReady(true) && rightView === "tools" && tool === "files" && !right.outer.inert) {
        await explorer.refresh();
      }
    }

    function navigate(path) {
      if (window.__ceNavigate) return window.__ceNavigate(path);
      window.dispatchEvent(new MessageEvent("message", {
        origin:location.origin, data:{type:"navigate-to-route",path}
      }));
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
        if (parentId) parents.push({id, parentId});
        else parents.length = 0;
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
        parents.length = 0;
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
      }, entry.pinned ? "pinned" : "pin", "icon");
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
        }, "plugins", "action"),
        button(locale === "zh" ? "自动化" : locale === "ar" ? "الأتمتة" : "Automations", () => {
          options.openAutomations(threadId);
        }, "automation", "action")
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
        const groupSessions = sessions.filter(entry => !entry.pinned && entry.workspace === project.path);
        if (groupSessions.length) children.append(...groupSessions.map(threadRow));
        else note(children, noThreads);
        group.append(children);
      }
      const other = sessions.filter(entry => !entry.pinned && !entry.workspace);
      if (other.length || !sessions.length) {
        const latest = section(list, recent);
        if (!sessions.length) note(latest, noThreads);
        else latest.append(...other.map(threadRow));
      }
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
    // Resolve the current scope at dispatch, including after an extension reconnect.
    async function rpc(method, params) {
      if (!window.__ceSideRequest) throw Error(locale === "zh" ? "聊天页面尚未加载完成，请重新打开对话。" : "Open the conversation after it loads.");
      return window.__ceSideRequest(method, params);
    }

    function sideEvent(msg) {
      if (msg.type !== "mcp-notification" || msg.hostId !== "local") return;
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
      const current = () => sideChats.get(parentId) === chat;
      const tr = (zh, en, ar) => locale === "zh" ? zh : locale === "ar" ? ar : en;
      const header = element("div","ce-side-heading");
      const save = button(tr("存为对话","Save as chat","حفظ كمحادثة"), persist);
      const discard = button(tr("丢弃对话","Discard","تجاهل"), dispose);
      save.disabled = true;
      const status = element("div","ce-side-status",loading);
      status.setAttribute("role","status");
      const log = element("div","ce-side-log");
      log.setAttribute("role","log");
      const source = element("details","ce-side-history");
      const title = element("summary","ce-wb-ellip", sideChat);
      source.append(title);
      log.append(source);
      header.append(discard, save);
      view.append(header, log, status);
      sideChats.set(parentId, chat);
      chatBody.append(view);
      const messages = [];
      let busy = false, saving = false, boundary, fork, settings, savedId;
      const model = element("select");
      const effort = element("select");
      const input = element("textarea", "ce-side-input");
      const attachments = element("div","ce-side-attachments");
      const files = element("input");
      files.type = "file";
      files.multiple = true;
      files.accept = "image/png,image/jpeg,image/webp";
      files.hidden = true;
      const attach = button(tr("添加图片","Add images","إضافة صور"), () => files.click(), "plus", "icon");
      const send = button(tr("发送","Send","إرسال"), submit, "send", "icon");
      const stop = button(tr("停止","Stop","إيقاف"), interrupt, "close", "icon");
      const composer = element("div","ce-side-composer");
      const controls = element("div","ce-side-controls");
      const answers = new Map();
      let images = [], reading = false;
      chat.update = update;
      chat.finish = message => {
        busy = false;
        chat.turn = null;
        status.textContent = message || "";
        update();
      };
      chat.answer = (id, text, append) => {
        if (!text) return;
        if (!answers.has(id)) {
          const item = {type:"message",role:"assistant",content:[{type:"output_text",text:""}]};
          const node = element("div","ce-side-answer");
          answers.set(id,{node,item});
          messages.push(item);
          log.append(node);
        }
        const {node,item} = answers.get(id);
        node.textContent = append ? node.textContent + text : text;
        item.content[0].text = node.textContent;
        log.scrollTop = log.scrollHeight;
      };

      try {
        title.textContent = sessions.find(s => s.id === parentId)?.title || sideChat;
        // Snapshot immediately. Model selection is per turn, independent of the fork.
        const snapshot = rpc("thread/turns/list",{threadId:parentId,limit:2,sortDirection:"desc",itemsView:"full"})
          .then(r => r.data, () => null);
        const creating = rpc("thread/fork",{threadId:parentId, ephemeral:true, excludeTurns:true, threadSource:"side_chat",
          developerInstructions:"This is a temporary side chat. Answer the new side question using inherited context. Do not continue the parent task unless asked."});
        const sourceSettings = window.__ceSourceSettings?.(parentId)?.catch(() => null);
        const initial = Promise.resolve(sourceSettings).then(value => {
          if (value) settings = value;
        });
        fork = await creating;
        if (!fork.thread?.id || fork.thread.id === parentId || !fork.thread.ephemeral) {
          throw Error(tr("无法创建独立的临时会话。","Could not start a temporary chat.","تعذر بدء محادثة مؤقتة."));
        }
        chat.id = fork.thread.id;
        if (!current()) return release();
        // Reading the visible transcript is separate from inheriting model context.
        settings ||= {};
        if (settings.title) title.textContent = settings.title;
        boundary = settings.lastTurnId;
        chat.snapshot = snapshot.then(turns => {
          const latest = turns?.[0];
          if (!current()) return;
          boundary = latest?.id || boundary;
          if (!boundary) throw Error(tr("未能读取原会话记录。","Original messages unavailable.","السجل غير متاح."));
          if (latest?.status === "inProgress") {
            chat.prefix = visibleItems(latest);
            boundary = turns[1]?.id || null;
          }
          chat.canSave = true;
          update();
        }).catch(e => {
          chat.historyError = e.message;
          save.title = e.message;
          status.textContent = e.message;
        });
        let selected = settings.model || fork.model;
        let selectedEffort = settings.effort || fork.reasoningEffort;
        model.setAttribute("aria-label",tr("模型","Model","النموذج"));
        effort.setAttribute("aria-label",tr("推理强度","Reasoning","التفكير"));
        model.add(new Option(selected,selected));
        const labels = locale === "zh" ? {none:"无",minimal:"最低",low:"轻度",medium:"中等",high:"高",xhigh:"极高"} : {};
        function setEfforts(values, value) {
          effort.replaceChildren();
          const choices = new Set(values);
          if (value) choices.add(value);
          for (const key of choices) effort.add(new Option(labels[key] || key,key,false,key === value));
          effort.hidden = !choices.size;
        }
        setEfforts([],selectedEffort);
        const models = new Map();
        const refreshEffort = value => {
          const m = models.get(model.value);
          setEfforts((m?.supportedReasoningEfforts || []).map(e => e.reasoningEffort), value || m?.defaultReasoningEffort);
        };
        let explicit = false;
        effort.onchange = () => { explicit = true; };
        model.onchange = () => {
          explicit = true;
          refreshEffort(model.value === selected ? selectedEffort : null);
        };
        initial.then(() => {
          if (!current() || explicit || messages.length) return;
          if (settings.title) title.textContent = settings.title;
          selected = settings.model || selected;
          selectedEffort = settings.effort || selectedEffort;
          if (![...model.options].some(o => o.value === selected)) model.add(new Option(selected, selected));
          model.value = selected;
          refreshEffort(selectedEffort);
        });
        async function loadModels() {
          let cursor;
          do {
            const page = await rpc("model/list",{cursor});
            for (const m of page.data) {
              const id = m.model || m.id;
              if (m.hidden || models.has(id)) continue;
              models.set(id,m);
              const option = [...model.options].find(o => o.value === id);
              if (option) option.text = m.displayName || id;
              else model.add(new Option(m.displayName || id,id));
            }
            cursor = page.nextCursor;
          } while (cursor && current());
          refreshEffort(explicit ? effort.value : selectedEffort);
        }
        status.textContent = "";
        loadModels().catch(e => { status.textContent = e.message; });
      } catch (e) {
        if (!current()) return;
        sideChats.delete(parentId);
        release();
        view.replaceChildren(button(refresh, startSideChat, "refresh"));
        note(view, e.message || error);
        return;
      }

      input.rows = 2;
      input.placeholder = tr("提出后续要求","Ask a follow-up","اطرح سؤالاً آخر");
      controls.append(attach,model,effort,send,stop);
      composer.append(element("div","ce-side-project",labelFor(settings.cwd || fork.cwd || workspace)), attachments, files, input, controls);
      view.append(composer);
      input.addEventListener("input", () => {
        input.style.height = "auto";
        input.style.height = input.scrollHeight + "px";
        update();
      });
      input.addEventListener("keydown", e => {
        if (!e.isComposing && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          submit();
        }
      });
      files.onchange = async () => {
        reading = true;
        update();
        try {
          for (const file of files.files) {
            if (!/^image\/(png|jpeg|webp)$/.test(file.type)) continue;
            const url = await new Promise((resolve,reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(file);
            });
            images.push(url);
          }
        } catch (e) { status.textContent = e.message; }
        finally { files.value = ""; reading = false; renderImages(); }
      };
      function renderImages() {
        attachments.replaceChildren();
        images.forEach((url,index) => {
          const remove = button(close, () => { images.splice(index,1); renderImages(); }, "close","icon");
          const img = element("img");
          img.src = url;
          remove.prepend(img);
          attachments.append(remove);
        });
        update();
      }
      function update() {
        send.disabled = saving || reading || busy || (!input.value.trim() && !images.length);
        send.hidden = busy;
        stop.hidden = !busy;
        stop.disabled = !chat.turn;
        save.disabled = busy || saving || !messages.length || !chat.canSave;
        discard.disabled = saving;
        attach.disabled = saving || reading;
        model.disabled = effort.disabled = saving;
      }
      update();

      function visibleItems(turn) {
        const items = [];
        for (const item of turn.items || []) {
          if (item.type === "agentMessage" && item.text) {
            items.push({type:"message", role:"assistant",content:[{type:"output_text",text:item.text}]});
          } else if (item.type === "userMessage") {
            const content = item.content.flatMap(part => {
              if (part.type === "text") return [{type:"input_text",text:part.text}];
              if (part.type === "image") return [{type:"input_image",image_url:part.url}];
              return part.path ? [{type:"input_text",text:part.path}] : [];
            });
            if (content.length) items.push({type:"message",role:"user",content});
          }
        }
        return items;
      }
      source.ontoggle = async () => {
        if (!source.open || source.childElementCount > 1) return;
        const history = element("div","ce-side-source",loading);
        source.append(history);
        try {
          await chat.snapshot;
          if (chat.historyError) throw Error(chat.historyError);
          let cursor, found = !boundary;
          const groups = [];
          while (boundary && current()) {
            const page = await rpc("thread/turns/list",{threadId:parentId,limit:10,sortDirection:"desc",itemsView:"full",cursor});
            for (const turn of page.data) {
              if (turn.id === boundary) found = true;
              if (found) groups.push(visibleItems(turn));
            }
            cursor = page.nextCursor;
            if (!cursor) break;
          }
          history.replaceChildren();
          if (!found) throw Error(error);
          for (const group of [...groups.reverse(),chat.prefix || []]) {
            for (const item of group) {
              const row = element("div",item.role === "user" ? "ce-side-question" : "ce-side-answer");
              for (const part of item.content) {
                if (part.text) row.append(document.createTextNode(part.text));
                if (part.image_url?.startsWith("data:image/")) {
                  const image = element("img");
                  image.src = part.image_url;
                  row.append(image);
                }
              }
              history.append(row);
            }
          }
        } catch (e) { history.textContent = e.message; }
      };
      async function interrupt() {
        if (!chat.turn) return;
        try { await rpc("turn/interrupt",{threadId:chat.id,turnId:chat.turn}); }
        catch (e) { status.textContent = e.message; }
      }
      function release() {
        if (chat.id) rpc("thread/unsubscribe",{threadId:chat.id}).catch(showError);
      }
      function dispose() {
        if (!current() || saving) return;
        sideChats.delete(parentId);
        if (chat.turn) interrupt().finally(release);
        else release();
        if (chatBody.contains(view)) {
          view.remove();
          if (tool === "chat") setTool(null);
        }
      }
      async function persist() {
        if (!current() || save.disabled) return;
        saving = true;
        update();
        status.textContent = loading;
        try {
          if (!savedId) {
            const params = {model:model.value, cwd:settings.cwd || fork.cwd, ephemeral:false, threadSource:"user"};
            const result = boundary
              ? await rpc("thread/fork",{...params,threadId:parentId,lastTurnId:boundary,excludeTurns:true})
              : await rpc("thread/start",params);
            savedId = result.thread.id;
            if (!savedId || savedId === parentId || savedId === chat.id || result.thread.ephemeral) {
              savedId = null;
              throw Error(error);
            }
          }
          await rpc("thread/inject_items",{threadId:savedId,items:[...(chat.prefix || []),...messages]});
          saving = false;
          dispose();
          const name = messages[0].content.find(item => item.text)?.text.split("\n")[0] || title.textContent;
          await rpc("thread/name/set",{threadId:savedId,name:sideChat + " · " + name}).catch(showError);
          await loadSessions();
          if (threadId === parentId && !right.outer.inert && rightView === "tools" && !tool) {
            closeDrawer("right");
            navigate("/local/" + savedId);
          }
        } catch (e) {
          saving = false;
          status.textContent = e.message;
          update();
        }
      }
      async function submit() {
        const text = input.value.trim();
        if (!current() || send.disabled || threadId !== parentId) return;
        const urls = images;
        const parts = urls.map(url => ({type:"image",url}));
        if (text) parts.push({type:"text",text,text_elements:[]});
        const content = urls.map(image_url => ({type:"input_image",image_url}));
        if (text) content.push({type:"input_text",text});
        const message = {type:"message", role:"user", content};
        messages.push(message);
        busy = true;
        images = [];
        input.value = "";
        input.style.height = "";
        renderImages();
        const question = element("div","ce-side-question",text);
        for (const url of urls) {
          const img = element("img");
          img.src = url;
          question.prepend(img);
        }
        log.append(question);
        log.scrollTop = log.scrollHeight;
        status.textContent = running;
        try {
          const {turn} = await rpc("turn/start",{threadId:chat.id,input:parts,model:model.value,effort:effort.value || undefined});
          if (!current()) {
            chat.turn = turn.id;
            await interrupt();
          } else if (busy) {
            chat.turn = turn.id;
            update();
          }
        } catch (e) {
          messages.splice(messages.indexOf(message),1);
          question.remove();
          input.value = text + input.value;
          images.unshift(...urls);
          chat.finish(e.message);
          renderImages();
        }
      }
    }

    function setTool(kind) {
      tool = kind;
      toolButtons.terminal.setAttribute("aria-pressed", String(kind === "terminal"));
      if (kind === "terminal") whenWorkspaceReady(true).then(ok => {
        if (ok) layoutTerminal();
        else if (tool === "terminal") showError();
      });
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
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector(".ce-fx-confirm[open],.ce-fx-menu[open]") || wide.matches || !drawer) return;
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
      cancelExit:explorer.cancelExit,
      systemBack() {
        if (drawer || rightView) {
          if (rightView === "tools" && tool) {
            if (tool !== "files" || !explorer.back()) setTool(null);
          } else closeDrawer(rightView ? "right" : "left");
          return;
        }
        const route = root.dataset.ceRoute || location.hash.slice(1).split("?")[0] || location.pathname;
        const home = ["/","/index.html","/extension/panel/new"].includes(route);
        if (threadId || !home) {
          const source = parents.at(-1);
          if (source && source.id === threadId) {
            parents.pop();
            navigate("/local/" + source.parentId);
          } else {
            parents.length = 0;
            navigate("/");
          }
          return;
        }
        return "home";
      },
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
