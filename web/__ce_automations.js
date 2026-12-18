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

  let back;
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

    function top(title) {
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
      if (confirmBox) dismiss();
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
      button(header,tr("刷新","Refresh"),() => load(),"icon","refresh");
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
        node(summary,"small",null,schedule(t) + " · " +
          (t.threadId ? tr("对话跟进","Follow-up") : t.cwd.split("/").pop()));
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
      pair(tr("执行方式","Target"),t.threadId
        ? tr("跟进对话","Follow-up") + " · " + (t.threadId === opts.threadId && opts.title || t.threadId)
        : tr("独立任务","Standalone"));
      pair(tr("项目","Project"),t.cwd);
      pair(tr("计划","Schedule"),schedule(t));
      if (t.next) pair(tr("下次运行","Next run"), t.enabled ? dateText(t.next) : tr("已暂停","Paused"));
      pair(tr("模型","Model"), [t.model || tr("默认","Default"),efforts[t.effort]].filter(Boolean).join(" · "));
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
      const targets = {standalone:tr("独立项目任务","Standalone project task")};
      if (t?.threadId) targets[t.threadId] = tr("原对话","Original chat") + " · " + t.threadId;
      if (opts.threadId) targets[opts.threadId] = tr("跟进当前对话","Follow up in this chat") + (opts.title ? " · " + opts.title : "");
      const target = field(tr("执行方式","Target"),"select",t?.threadId || "standalone",targets);
      const paths = [data.cwd,...(data.projects || []),t?.cwd].filter(Boolean);
      const cwd = field(tr("项目","Project"),"select",t?.cwd || data.cwd,Object.fromEntries(paths.map(p => [p,p])));
      const targetChange = () => {
        cwd.disabled = target.value !== "standalone";
        if (cwd.disabled) cwd.value = target.value === t?.threadId ? t.cwd : data.cwd;
      };
      target.onchange = targetChange;
      targetChange();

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

      node(form,"h3",null,tr("运行设置","Options"));
      const enabled = field(tr("启用自动化","Enabled"),"checkbox");
      enabled.checked = t ? t.enabled : true;
      const model = field(tr("模型","Model"),"text",t ? t.model : opts.model);
      model.placeholder = tr("默认","Default");
      const models = node(form,"datalist");
      models.id = "cea-models";
      model.setAttribute("list",models.id);
      const effort = field(tr("推理强度","Reasoning"),"select",(t ? t.effort : opts.effort) || "",efforts);
      const loadModels = async () => {
        let cursor;
        do {
          const result = await window.__ceSideRequest("model/list",{cursor});
          if (!form.isConnected) return;
          for (const m of result.data) {
            if (!m.hidden) models.append(new Option(m.displayName || m.model,m.model || m.id));
          }
          cursor = result.nextCursor;
        } while (cursor);
      };
      if (window.__ceSideRequest) loadModels().catch(() => {});
      node(form,"p","hint",tr("按手机本地时间只读运行，需保持 Codex 服务可用。运行会消耗额度，部分系统可能限制命令执行。",
        "Uses this phone’s local time. Runs require the Codex service and use account credits."));
      form.onsubmit = e => {
        e.preventDefault();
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
          model:model.value.trim(),effort:effort.value,enabled:enabled.checked,
          next,days:scheduled,time:scheduled.length ? time.value : "",minutes:repeat.disabled ? 0 : Number(repeat.value)
        });
      };
    }
    list();
    load();
  };
})();
