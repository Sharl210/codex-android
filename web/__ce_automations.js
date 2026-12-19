(() => {
  "use strict";

  const endpoint = "/api/workbench/automations";
  const zh = /^zh/i.test(window.__CE_HOST_LOCALE__ || document.documentElement.lang || navigator.language || "zh");
  const tr = (cn, en) => zh ? cn : en;
  const weekdays = zh ? [..."日一二三四五六"] : ["Su","Mo","Tu","We","Th","Fr","Sa"];
  const days = [1,2,3,4,5,6,0];
  const intervals = {daily:days, workdays:days.slice(0,5)};
  const states = {
    ready:tr("待运行","Scheduled"), running:tr("运行中","Running"),
    done:tr("已完成","Completed"), failed:tr("失败","Failed"), interrupted:tr("已中断","Interrupted")
  };
  const icons = {
    back:"M19 12H5m7-7-7 7 7 7", add:"M12 5v14M5 12h14",
    refresh:"M20 4v6h-6m6 0a8.3 8.3 0 1 0-.5 6",
    clock:"M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18m0 5v5l3 2",
    repeat:"M4 11V9a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 13v2a3 3 0 0 1-3 3H5m3-3-3 3 3 3",
    arrow:"m10 6 6 6-6 6", play:"M6 4v16l13-8z", pause:"M8 5v14M16 5v14"
  };

  function node(parent, tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = "cea-" + cls;
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }

  function icon(parent, name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    const p = document.createElementNS(svg.namespaceURI,"path");
    p.setAttribute("d",icons[name]);
    svg.append(p);
    parent.prepend(svg);
  }

  function button(parent, label, fn, cls, glyph) {
    const b = node(parent,"button",cls,cls === "icon" ? "" : label);
    b.type = "button";
    b.setAttribute("aria-label",label);
    if (glyph) icon(b,glyph);
    b.onclick = fn;
    return b;
  }

  function dateText(ms) {
    return new Date(ms).toLocaleString(zh ? "zh-CN" : undefined, {
      year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false
    });
  }
  function localTime(ms) {
    const d = new Date(ms);
    return new Date(ms - d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  }
  function frequency(t) {
    if (t.minutes) return "interval";
    if (!t.days?.length) return "once";
    for (const [name, group] of Object.entries(intervals)) {
      if (group.length === t.days.length && group.every(i => t.days.includes(i))) return name;
    }
    return "weekly";
  }
  const labels = {
    once:tr("仅一次","Once"), daily:tr("每天","Daily"), workdays:tr("工作日","Weekdays"),
    weekly:tr("每周","Weekly"), interval:tr("按间隔","Interval")
  };
  function schedule(t) {
    const type = frequency(t);
    if (type === "interval") return tr("每 " + t.minutes + " 分钟","Every " + t.minutes + " min");
    let text = labels[type];
    if (type === "weekly") text += " " + days.filter(d => t.days.includes(d)).map(d => weekdays[d]).join("、");
    return t.days?.length ? text + " " + t.time : text;
  }

  let back, pickerId = 0;
  window.__ceAutomationBack = skip => back?.(skip) ?? false;
  window.__ceOpenAutomations = (opts = {}) => {
    if (back) return;
    const root = node(document.body,"dialog","app");
    const header = node(root,"header","header");
    const alert = node(root,"div","alert");
    alert.setAttribute("role","alert");
    const page = node(root,"div","page");
    root.setAttribute("aria-label",tr("自动化","Automations"));
    root.showModal();
    opts.pushBack?.();

    let data, selected, editing = false, dirty = false, busy = false, confirmBox;
    let timer, requestId = 0, filter = "all", listPosition = 0;
    const find = () => data?.tasks.find(t => t.id === selected);

    let picker;
    function updatePicker(next) {
      picker?.dispose?.();
      picker = window.__ceTaskPicker = next;
      window.dispatchEvent(new Event("ce-task-picker"));
    }
    function updateAlarm() {
      if (!root.open || document.hidden) return;
      const row = page.querySelector(".cea-alarm");
      if (!row) return;
      const mode = opts.alarmStatus?.() || "unavailable";
      if (row.dataset.mode === mode) return;
      row.dataset.mode = mode;
      row.replaceChildren();
      icon(row,"clock");
      node(row,"span",null,mode === "exact" ? tr("系统定时唤醒已允许","Exact alarms allowed") :
        mode === "approximate" ? tr("当前为非精确定时，任务可能延迟","Inexact alarms may delay tasks") :
        tr("系统唤醒不可用，服务在线时仍会调度","Wake unavailable. Keep the service running."));
      if (mode === "approximate") button(row,tr("允许精确闹钟","Allow exact alarms"),
        () => opts.requestAlarm?.(),"soft");
    }
    function alarm(parent) {
      node(parent,"div","alarm").setAttribute("role","status");
      updateAlarm();
    }
    window.addEventListener("focus",updateAlarm);
    document.addEventListener("visibilitychange",updateAlarm);

    function top(title) {
      if (picker) updatePicker(null);
      clearTimeout(timer);
      alert.textContent = "";
      header.replaceChildren();
      button(header,tr("返回","Back"),() => back(),"icon","back");
      node(header,"h2",null,title);
      page.replaceChildren();
      page.scrollTop = 0;
    }

    function ask(title, message, label, action) {
      const box = confirmBox = node(root,"dialog","confirm");
      node(box,"h3",null,title);
      node(box,"p",null,message);
      const row = node(box,"div","row");
      button(row,tr("取消","Cancel"),dismiss,"soft");
      button(row,label,() => { dismiss(); action(); },"danger");
      box.oncancel = e => { e.preventDefault(); dismiss(); };
      box.showModal();
    }

    function dismiss() {
      confirmBox.close();
      confirmBox.remove();
      confirmBox = null;
    }

    function endEdit() {
      editing = dirty = false;
      render();
    }

    back = skip => {
      if (picker?.closeMenu) picker.closeMenu();
      else if (confirmBox) dismiss();
      else if (busy) alert.textContent = tr("正在提交，请稍候…","Please wait for this change to finish…");
      else if (editing) {
        if (dirty) ask(tr("放弃修改？","Discard changes?"),tr("未保存的修改将丢失。","Your unsaved changes will be lost."),tr("放弃","Discard"),endEdit);
        else endEdit();
      } else if (selected) {
        selected = null;
        render();
      } else {
        clearTimeout(timer);
        requestId++;
        window.removeEventListener("focus",updateAlarm);
        document.removeEventListener("visibilitychange",updateAlarm);
        back = null;
        root.close();
        root.remove();
        if (!skip) opts.popBack?.();
        return true;
      }
      if (skip) opts.pushBack?.();
      return true;
    };
    root.oncancel = e => { e.preventDefault(); back(); };
    root.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      back();
    });

    function watch() {
      clearTimeout(timer);
      if (!root.open || editing || !data) return;
      const delay = data.tasks.some(t => t.state === "running") ? 3500 : 30000;
      timer = setTimeout(() => {
        if (!confirmBox && !document.hidden && !busy) load(null,true);
        else watch();
      },delay);
    }

    async function load(payload, silent = false) {
      if (busy) return;
      clearTimeout(timer);
      const id = ++requestId;
      const writing = !!payload;
      if (writing) {
        busy = true;
        page.inert = header.inert = true;
      }
      if (!silent) alert.textContent = tr("请稍候…","Working…");
      try {
        const response = await fetch(endpoint, {
          method: writing ? "POST" : "GET", credentials:"same-origin", cache:"no-store",
          ...(writing && {headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)})
        });
        const result = await response.json();
        if (id !== requestId) return;
        if (result.error) throw new Error(result.error);
        if (!response.ok || !Array.isArray(result.tasks)) throw new Error();
        alert.textContent = "";
        if (!writing && confirmBox) return;
        if (silent && (editing || JSON.stringify(result.tasks) === JSON.stringify(data.tasks))) return;
        if (silent && selected) {
          const before = find();
          data = result;
          if (before && JSON.stringify(before) === JSON.stringify(find())) return;
        } else data = result;
        if (writing) {
          editing = dirty = false;
          if (payload.action === "create") { filter = "all"; listPosition = 0; }
        }
        if (!find()) selected = null;
        render();
      } catch (error) {
        if (id !== requestId) return;
        alert.textContent = error instanceof SyntaxError || error instanceof TypeError || !error.message
          ? tr("暂时无法连接，请刷新后重试。","Connection unavailable. Please refresh.") : error.message;
        if (!data) page.replaceChildren();
      } finally {
        if (writing) {
          busy = false;
          page.inert = header.inert = false;
        }
        if (id === requestId) watch();
      }
    }

    function render() {
      selected ? detail(find()) : list();
      watch();
    }
    function refreshButton() {
      button(header,tr("刷新","Refresh"),() => { sessionRequest = null; load(); },"icon","refresh");
    }

    // Resolve titles only for the open automations page. Tasks store the ID.
    let sessionRequest;
    function sessions() {
      if (!sessionRequest) {
        const request = fetch("/api/workbench/sessions?all=1",{credentials:"same-origin",cache:"no-store"})
          .then(async response => {
            const result = await response.json();
            if (!response.ok || !Array.isArray(result.sessions)) throw Error();
            return new Map(result.sessions.filter(chat => chat.id && !chat.isSubagent)
              .map(chat => [chat.id,chat]));
          });
        sessionRequest = request;
        request.catch(() => { if (request === sessionRequest) sessionRequest = null; });
      }
      return sessionRequest;
    }
    const standaloneLabel = tr("独立任务","Standalone");
    const resumeLabel = tr("续接同一对话","Continue in one chat");
    function chatName(id, catalog) {
      return catalog?.get(id)?.title || (id === opts.threadId && opts.title) || id;
    }
    function showTarget(el, t) {
      if (!t.threadId) {
        el.textContent = standaloneLabel;
        return;
      }
      const prefix = resumeLabel + " · ";
      el.textContent = prefix + (t.threadId === opts.threadId && opts.title || tr("正在读取…","Loading…"));
      sessions().catch(() => null).then(catalog => {
        if (el.isConnected) el.textContent = prefix + chatName(t.threadId,catalog);
      });
    }
    function list() {
      top(tr("自动化","Automations"));
      refreshButton();
      if (!data) return;
      button(header,tr("新建","New"),() => edit(),"primary","add");
      const tabs = node(page,"nav","tabs");
      const active = t => t.enabled || t.state === "running";
      const filters = [
        ["all",tr("全部","All"),() => true],
        ["on",tr("已启用","Active"),active],
        ["off",tr("未启用","Inactive"),t => !active(t)]
      ];
      for (const [key,name] of filters) {
        const b = button(tabs,name,() => { filter = key; listPosition = 0; list(); });
        b.setAttribute("aria-pressed",String(key === filter));
      }
      alarm(page);
      const items = data.tasks.filter(filters.find(f => f[0] === filter)[2]);
      const order = t => t.state === "running" ? 0 : active(t) ? t.next : Infinity;
      items.sort((a,b) => order(a) - order(b));
      if (!items.length) {
        const empty = node(page,"div","empty");
        icon(empty,"clock");
        node(empty,"h3",null,tr("暂无任务","No automations"));
        if (!data.tasks.length) {
          node(empty,"p",null,tr("点「新建」，或在聊天中告诉 Codex 何时做什么。","Create a task here or tell Codex what to do and when in chat."));
          button(empty,tr("新建自动化","Create automation"),() => edit(),"primary","add");
        }
      }
      for (const t of items) {
        const row = button(page,t.name || t.prompt,() => {
          listPosition = page.scrollTop;
          selected = t.id;
          detail(t);
        },"task");
        row.replaceChildren();
        icon(node(row,"span","glyph"),frequency(t) === "once" ? "clock" : "repeat");
        const summary = node(row,"span","summary");
        node(summary,"strong",null,t.name || t.prompt);
        node(summary,"small",null,schedule(t));
        showTarget(node(summary,"small","target-label"),t);
        if (!t.threadId) node(summary,"small","target-path",t.cwd);
        if (t.enabled && t.next) node(summary,"small",null,tr("下次 ","Next ") + dateText(t.next));
        const status = t.state === "running" ? states.running :
          !t.enabled && t.next ? tr("已暂停","Paused") :
          t.enabled && ["ready","done"].includes(t.state) ? tr("已启用","Active") : states[t.state];
        node(row,"span","state",status).dataset.state = t.state;
        icon(node(row,"span","arrow"),"arrow");
      }
      page.scrollTop = listPosition;
    }

    function detail(t) {
      top(tr("任务详情","Automation"));
      refreshButton();
      const running = t.state === "running";
      button(header,tr("编辑","Edit"),() => edit(t),"primary").disabled = running;
      node(page,"h1",null,t.name || schedule(t));
      node(page,"p","prompt",t.prompt);
      const actions = node(page,"div","row");
      const act = action => load({id:t.id, action});
      if (running) button(actions,tr("停止本次运行","Stop run"),() => act("cancel"),"soft");
      else button(actions,tr("立即运行","Run now"),() => act("run"),"primary","play")
        .disabled = data.tasks.some(item => item.state === "running");
      if (t.next) button(actions,t.enabled ? tr("暂停","Pause") : tr("恢复","Resume"),
        () => act(t.enabled ? "pause" : "resume"),"soft",t.enabled ? "pause" : "play");
      const about = node(page,"dl","about");
      function pair(key,value) {
        node(about,"dt",null,key);
        node(about,"dd",null,value);
      }
      node(about,"dt",null,tr("执行方式","Target"));
      showTarget(node(about,"dd","target-label"),t);
      node(about,"dt",null,tr("项目","Project"));
      node(about,"dd","target-path",t.cwd);
      pair(tr("计划","Schedule"),schedule(t));
      if (t.next) pair(tr("下次运行","Next run"), t.enabled ? dateText(t.next) : tr("已暂停","Paused"));
      pair(tr("模型","Model"), [t.model || tr("默认","Default"),t.effort && (efforts[t.effort] || t.effort),
        t.serviceTier === "fast" ? "Fast" : t.serviceTier === "default" ? tr("标准","Standard") : null
      ].filter(Boolean).join(" · "));
      alarm(page);
      node(page,"h3",null,tr("运行记录","Run history"));
      const history = node(page,"div");
      showHistory(history,t,running).catch(() => {
        history.textContent = tr("暂时无法读取记录，请刷新。","Cannot read history. Refresh to retry.");
      });
      button(page,tr("删除自动化","Delete automation"),() => ask(tr("删除自动化？","Delete automation?"),
        tr("任务和运行记录将一并删除。","This also deletes its run history."),tr("删除","Delete"),() => act("remove")),"remove").disabled = running;
    }

    async function showHistory(history,t,running) {
      const response = await fetch(endpoint, {method:"POST",credentials:"same-origin",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"view",id:t.id})});
      if (!history.isConnected) return;
      const {runs} = await response.json();
      if (!runs) throw Error();
      if (running) node(history,"p","hint",states.running + "…");
      if (!runs.length && !running) node(history,"p","hint",tr("尚未运行","No runs yet"));
      for (const run of [...runs].sort((a,b) => b.last - a.last)) {
        const item = node(history,"details","run");
        const summary = node(item,"summary",null,dateText(run.last));
        node(summary,"span","state",states[run.state] || run.state).dataset.state = run.state;
        node(item,"div","prompt",run.result || tr("暂无输出","No output"));
      }
    }

    const efforts = {
      "":tr("默认","Default"), none:tr("无","None"), minimal:tr("最低","Minimal"), low:tr("轻度","Low"),
      medium:tr("中等","Medium"),high:tr("高","High"),xhigh:tr("极高","Extra high"),max:"Max",ultra:"Ultra"
    };

    function edit(t) {
      requestId++;
      editing = true;
      dirty = false;
      top(t ? tr("编辑自动化","Edit automation") : tr("新建自动化","New automation"));
      const form = node(page,"form");
      form.oninput = form.onchange = () => { dirty = true; };
      button(header,tr("保存","Save"),() => form.requestSubmit(),"primary");
      function field(title,type,initial,choices) {
        const label = node(form,"label","field",title);
        const el = node(label,["select","textarea"].includes(type) ? type : "input");
        if (el.tagName === "INPUT") el.type = type;
        if (choices) for (const [key,name] of Object.entries(choices)) el.add(new Option(name,key));
        el.value = initial ?? "";
        return el;
      }

      const name = field(tr("名称","Name"),"text",t?.name);
      name.placeholder = tr("例：工作日晨报","Weekday digest");
      name.required = true;
      const prompt = field(tr("任务内容","Instructions"),"textarea",t?.prompt);
      prompt.rows = 4;
      prompt.required = true;
      prompt.placeholder = tr("希望 Codex 每次运行时做什么？","What should Codex do each time?");
      const target = {value:"standalone"};
      let bound = t?.threadId || opts.threadId || "";
      let resume = t ? !!t.threadId : !!opts.threadId;
      let catalog, fetching = false, expanded = !bound;
      const modes = node(form,"div","target-modes");
      modes.setAttribute("role","group");
      modes.setAttribute("aria-label",tr("执行方式","Target"));
      const independent = button(modes,standaloneLabel,() => switchMode(false));
      const follow = button(modes,resumeLabel,() => switchMode(true));
      const paths = [...new Set([data.cwd,...(data.projects || []),t?.cwd].filter(Boolean))];
      const projectName = p => p.split(/[\\/]/).filter(Boolean).pop() || p;
      const projects = Object.fromEntries(paths.map(p => [p,
        paths.some(other => other !== p && projectName(other) === projectName(p)) ? p : projectName(p)]));
      const cwd = field(tr("项目","Project"),"select",t?.cwd || data.cwd,projects);
      let project = cwd.value;
      const path = node(cwd.parentElement,"small","target-path");
      cwd.onchange = () => { project = path.textContent = cwd.value; };
      cwd.onchange();
      const chat = node(form,"div","target-chat");
      const selection = node(chat,"div","target-selection");
      const binding = node(selection,"div","target-binding");
      const change = button(selection,tr("更换","Change"),() => {
        expanded = !expanded;
        renderSelection();
        if (expanded) query.focus();
      },"soft");
      const targetPicker = node(chat,"div","target-picker");
      const query = node(targetPicker,"input");
      query.type = "search";
      query.autocomplete = "off";
      query.placeholder = tr("搜索对话或项目","Search chats or projects");
      query.setAttribute("aria-label",query.placeholder);
      query.oninput = query.onchange = e => {
        e.stopPropagation();
        if (e.type === "input") renderMatches();
      };
      query.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) e.preventDefault(); };
      const status = node(chat,"div","target-status");
      status.setAttribute("role","status");
      const results = node(chat,"div","target-results");

      function switchMode(value) {
        if (resume === value) return;
        resume = value;
        dirty = true;
        renderSelection();
        if (resume && !catalog) fetchChats();
      }
      function renderSelection() {
        target.value = resume ? bound : "standalone";
        if (picker && picker.target !== (resume ? bound : null)) mountPicker();
        independent.setAttribute("aria-pressed",String(!resume));
        follow.setAttribute("aria-pressed",String(resume));
        cwd.disabled = cwd.parentElement.hidden = resume;
        if (!resume) cwd.value = project;
        chat.hidden = query.disabled = !resume;
        selection.hidden = !bound;
        targetPicker.hidden = results.hidden = !expanded;
        change.setAttribute("aria-expanded",String(expanded));
        change.textContent = expanded ? tr("收起","Collapse") : tr("更换","Change");
        change.setAttribute("aria-label",change.textContent);
        query.setCustomValidity(resume && !bound ? tr("请选择要续接的对话。","Select a conversation.") : "");
        binding.replaceChildren();
        if (bound) {
          const label = bound === opts.threadId ? tr("当前对话","Current chat") : tr("已选对话","Selected chat");
          node(binding,"small",null,label);
          node(binding,"strong",null,chatName(bound,catalog));
          const workspace = catalog?.get(bound)?.workspace || (t?.threadId === bound ? t.cwd : data.cwd);
          if (workspace) {
            node(binding,"small","target-path",workspace);
            if (resume) {
              if (![...cwd.options].some(o => o.value === workspace)) cwd.add(new Option(workspace,workspace));
              cwd.value = workspace;
            }
          }
        }
        renderMatches();
      }
      function renderMatches() {
        results.replaceChildren();
        status.replaceChildren();
        if (!resume) return;
        if (fetching) {
          status.textContent = tr("正在读取对话…","Loading chats…");
          return;
        }
        if (!catalog) {
          status.textContent = tr("暂时无法读取对话。","Chats unavailable.");
          button(status,tr("重试","Retry"),fetchChats,"soft");
          return;
        }
        if (bound && !catalog.get(bound)?.workspace) {
          node(status,"span",null,tr("列表中未找到可用的已选对话。","The selected chat is unavailable in this list."));
        }
        if (!expanded) return;
        const keyword = query.value.trim().toLowerCase();
        const matches = [...catalog.values()].filter(item => item.workspace &&
          [item.title,item.workspace,item.id].some(text => text?.toLowerCase().includes(keyword)));
        if (!matches.length) {
          node(status,"span",null,keyword ? tr("没有匹配的对话。","No matching chats.") : tr("暂无可用的主对话。","No saved chats available."));
          return;
        }
        let offset = 0;
        function appendBatch() {
          const batch = matches.slice(offset,offset + 30);
          for (const item of batch) {
            const row = button(results,item.title || item.id,() => {
              if (bound !== item.id) dirty = true;
              bound = item.id;
              expanded = false;
              query.value = "";
              renderSelection();
              change.focus({preventScroll:true});
            },"target-option");
            row.replaceChildren();
            row.setAttribute("aria-pressed",String(item.id === bound));
            row.removeAttribute("aria-label");
            node(row,"span",null,item.title || item.id);
            if (item.id === opts.threadId) node(row,"small","target-current",tr("当前","Current"));
            node(row,"small","target-path",item.workspace);
          }
          offset += batch.length;
          if (offset < matches.length) {
            button(results,tr("显示更多","Show more"),e => {
              e.currentTarget.remove();
              appendBatch();
            },"soft");
          }
        }
        appendBatch();
        results.scrollTop = 0;
      }
      async function fetchChats() {
        if (fetching) return;
        fetching = true;
        renderMatches();
        catalog = await sessions().catch(() => null);
        fetching = false;
        if (form.isConnected) renderSelection();
      }
      renderSelection();
      if (resume) fetchChats();

      node(form,"h3",null,tr("运行计划","Schedule"));
      const freq = field(tr("重复","Repeat"),"select",t ? frequency(t) : "daily",labels);
      const week = node(form,"div","week");
      const picked = new Set(t?.days?.length ? t.days : [new Date().getDay()]);
      for (const i of days) {
        const b = button(week,weekdays[i],() => {
          if (!picked.delete(i)) picked.add(i);
          dirty = true;
          b.setAttribute("aria-pressed",String(picked.has(i)));
        });
        b.setAttribute("aria-pressed",String(picked.has(i)));
      }
      const time = field(tr("本地时间","Local time"),"time",t?.time || "09:00");
      const start = field(tr("下次运行","Next run"),"datetime-local",localTime(t?.next || Date.now() + 600000));
      const repeat = field(tr("间隔分钟数","Interval in minutes"),"number",t?.minutes || 60);
      repeat.min = 1;
      function show(input,display) {
        input.parentElement.hidden = input.disabled = !display;
        input.required = display;
      }
      freq.onchange = () => {
        week.hidden = freq.value !== "weekly";
        const clock = !["interval","once"].includes(freq.value);
        show(time,clock);
        show(start,!clock);
        show(repeat,freq.value === "interval");
      };
      freq.onchange();

      node(form,"h3",null,tr("模型与速度","Model and speed"));
      const slot = node(form,"div","model");
      const native = node(slot,"div");
      const modelList = node(slot,"div");
      const popup = node(page,"div","popup");
      const choice = {
        model:(t ? t.model : opts.model) || "", effort:(t ? t.effort : opts.effort) || "",
        serviceTier:t?.serviceTier || ""
      };
      function mountPicker() {
        if (!form.isConnected) return;
        let timer, loading = false, fallback = false;
        const targetId = resume ? bound : null;
        const request = {
          slot:native,popup,key:++pickerId,choice:{...choice},target:targetId,
          loading:tr("正在加载模型…","Loading models…"),
          retry:tr("重试加载模型","Reload models"),restart:mountPicker,
          defaultLabel:tr("选择模型","Choose model"),standard:tr("标准","Standard"),
          fast:tr("Fast · 消耗更多额度","Fast · Higher usage"),
          unavailable:tr("Fast 暂不可用，点按关闭","Fast unavailable. Tap to disable."),
          commit(value) {
            if (picker !== request) return;
            dirty = true;
            Object.assign(choice,value);
            request.choice = {...value};
          },
          ready() {
            if (picker !== request || fallback) return;
            clearTimeout(timer);
            modelList.replaceChildren();
            slot.removeAttribute("aria-busy");
          },
          dispose() { clearTimeout(timer); },
          async loadCatalog() {
            if (picker !== request || loading || !slot.isConnected) return;
            loading = true;
            const models = [];
            const seen = new Set();
            let cursor = null;
            try {
              const meta = targetId ? await window.__ceSideRequest("thread/read",{threadId:targetId,includeTurns:false}).catch(()=>null) : null;
              const modelProvider = meta?.thread?.modelProvider;
              do {
                if (seen.has(cursor)) throw Error();
                seen.add(cursor);
                const page = await window.__ceSideRequest("model/list",{limit:100,cursor,includeHidden:false,modelProvider});
                if (picker !== request || !slot.isConnected) return;
                models.push(...page.data.filter(m => m.model && !m.hidden && !m.disabledByAdmin));
                cursor = page.nextCursor;
              } while (cursor);
              if (!models.length) throw Error();
              if (!slot.hasAttribute("aria-busy") && native.childElementCount) return;
              fallback = true;
              native.hidden = true;
              modelList.replaceChildren();
              const select = node(modelList,"select");
              select.setAttribute("aria-label",tr("模型","Model"));
              select.add(new Option(tr("默认模型","Default model"),""));
              for (const m of models) select.add(new Option(m.displayName || m.model,m.model));
              if (choice.model && !models.some(m=>m.model === choice.model)) select.add(new Option(choice.model,choice.model));
              select.value = choice.model;
              const detail = node(modelList,"div");
              const draw = () => {
                detail.replaceChildren();
                const m = models.find(m=>m.model===choice.model) || (!choice.model && models.find(m=>m.isDefault));
                if (m?.supportedReasoningEfforts?.length) {
                  const level = node(detail,"select");
                  level.setAttribute("aria-label",tr("推理强度","Reasoning effort"));
                  level.add(new Option(efforts[""],""));
                  for (const {reasoningEffort:e} of m.supportedReasoningEfforts) {
                    if (e && (e !== "persistent" || localStorage.getItem("ce:android:persistent")==="1"))
                      level.add(new Option(efforts[e] || e,e));
                  }
                  level.value = choice.effort;
                  level.onchange = () => request.commit({...choice,effort:level.value});
                }
                const fast = m?.serviceTiers?.some(t=>t.id==="fast" || t.id==="priority");
                if (fast || choice.serviceTier==="fast") {
                  const speed = button(detail,fast ? request.fast : request.unavailable,()=>{
                    request.commit({...choice,serviceTier:choice.serviceTier==="fast" ? "default":"fast"});
                    draw();
                  },"toggle");
                  speed.setAttribute("role","switch");
                  speed.setAttribute("aria-checked",String(choice.serviceTier==="fast"));
                }
              };
              select.onchange = () => {
                request.commit({model:select.value,effort:"",serviceTier:select.value ? "default":""});
                draw();
              };
              draw();
            } catch {
              if (picker !== request || (!slot.hasAttribute("aria-busy") && native.childElementCount)) return;
              modelList.replaceChildren();
              node(modelList,"p","hint",tr("未获取到可用模型，请检查登录和模型配置。","No models. Check sign-in and model settings."));
              button(modelList,request.retry,mountPicker,"soft");
            } finally {
              if (picker === request) {
                loading = false;
                clearTimeout(timer);
                slot.removeAttribute("aria-busy");
              }
            }
          }
        };
        slot.setAttribute("aria-busy","true");
        native.hidden = false;
        modelList.textContent = request.loading;
        timer = setTimeout(() => request.loadCatalog(), 4500);
        updatePicker(request);
      }
      mountPicker();

      const enabled = button(form,tr("启用自动化","Enable automation"),() => {
        enabled.checked = !enabled.checked;
        enabled.setAttribute("aria-checked",String(enabled.checked));
        dirty = true;
      },"toggle");
      enabled.setAttribute("role","switch");
      enabled.checked = t ? t.enabled : true;
      enabled.setAttribute("aria-checked",String(enabled.checked));
      alarm(form);
      node(form,"p","hint",tr("按手机本地时间只读运行，使用账号额度。休眠或后台限制可能推迟执行。",
        "Read-only runs use your phone’s time and account credits. Background restrictions may delay them."));
      form.onsubmit = e => {
        e.preventDefault();
        if (resume && !bound) {
          alert.textContent = tr("请选择要续接的对话。","Select a conversation.");
          return;
        }
        const scheduled = freq.value === "weekly" ? [...picked] : intervals[freq.value] || [];
        if (!name.value.trim() || !prompt.value.trim()) {
          alert.textContent = tr("请填写名称和任务内容。","Enter a name and instructions.");
          return;
        }
        if (freq.value === "weekly" && !scheduled.length) {
          alert.textContent = tr("请至少选择一天。","Select at least one day.");
          return;
        }
        const next = scheduled.length ? undefined : Date.parse(start.value);
        if (!scheduled.length && (!Number.isFinite(next) || next <= Date.now())) {
          alert.textContent = tr("请选择未来的时间。","Choose a time in the future.");
          return;
        }
        load({
          action:t ? "update" : "create",id:t?.id,name:name.value.trim(),prompt:prompt.value.trim(),
          cwd:cwd.value,threadId:target.value === "standalone" ? null : target.value,
          ...choice,enabled:enabled.checked,
          next,days:scheduled,time:scheduled.length ? time.value : "",minutes:repeat.disabled ? 0 : Number(repeat.value)
        });
      };
    }
    list();
    load();
  };
})();
