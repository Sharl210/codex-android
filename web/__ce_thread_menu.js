(function () {
  "use strict";

  const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

  // The extension invokes this hook when opening its own conversation action menu.
  window.__ceInstallThreadMenu = function ({ getPinned, setPinned, label, onError }) {
    window.__ceThreadMenuPinItem = async function (value) {
      if (typeof value !== "string" || !UUID.test(value)) return null;
      const id = value.toLowerCase();
      let pinned;
      try {
        pinned = await getPinned(id);
      } catch (_) {
        return null;
      }
      if (typeof pinned !== "boolean") return null;
      const action = pinned ? "unpin-thread" : "pin-thread";
      return {
        id: action,
        message: { id: "android.workbench." + action, defaultMessage: pinned ? label.unpin : label.pin },
        selectAfterClose: true,
        onSelect() {
          Promise.resolve().then(() => setPinned(id, !pinned)).catch(onError);
        }
      };
    };
  };

  window.__ceCreateChatActions = function (host) {
    const {button,element} = host;
    const tr = (zh,en) => host.locale === "zh" ? zh : en;
    const key = "ce:thread-groups";
    let meta = {}, selected = null, ticket = 0, active = false, archiving = false;
    const info = id => meta[id] || {};
    const sections = () => meta.$sections;
    const groupOf = path => info("project:"+path).section;
    const projectOf = e => info(e.id).project || e.workspace;
    const sectionOf = e => info(e.id).section || groupOf(projectOf(e));
    function restore() {
      const data = JSON.parse(localStorage.getItem(key) || "{}") || {};
      if (!Array.isArray(data.$sections)) {
        const names = new Set(Object.values(data).map(e=>e?.section).filter(Boolean));
        data.$sections = [...names].map(name=>({name}));
      }
      meta = data;
    }
    try { restore(); } catch { meta = {$sections:[]}; host.fail(); }
    window.addEventListener("storage",e=>{
      if (e.key === key) { restore(); selected=null; host.render(); }
    });
    function update(mutator) {
      const next = JSON.parse(JSON.stringify(meta));
      mutator(next);
      localStorage.setItem(key, JSON.stringify(next));
      meta = next;
      host.render();
    }
    const set = (id,fields) => update(data=>{data[id]={...data[id],...fields};});
    const safely = action => (...args)=>Promise.resolve().then(()=>action(...args)).catch(host.fail);
    const item = (id,label,action,extra={}) => ({
      id,message:{id:"android.thread.label",defaultMessage:"{label}"},messageValues:{label},
      ...(Array.isArray(action) ? {submenu:action} : {selectAfterClose:true,onSelect:safely(action)}),...extra
    });
    const close = () => {
      ticket++;
      if (!active) return false;
      window.__ceCodexMenu?.open(null);
      active=false;
      return true;
    };
    window.__ceCloseThreadActions = close;
    async function popup(anchor,build,point) {
      close();
      const index=ticket, rect=anchor.getBoundingClientRect();
      active=true;
      try {
        const items = await build();
        if (index!==ticket) return;
        window.__ceCodexMenu.open({key:index,items,
          x:Math.max(6,Math.min(point?.x ?? rect.left,innerWidth-220)),
          y:point?.y ?? rect.bottom,
          closed() { if (ticket===index) active=false; }
        });
      } catch (e) {
        if (index===ticket) { close(); host.fail(e); }
      }
    }
    function nameFor(old,commit) {
      host.form(old || "",value=>{
        if (sections().some(s=>s.name===value)) {
          host.notify(tr("已有同名分区","Section already exists"));
          return false;
        }
        commit(value);
      },true);
    }
    function rename(old,remove=false,name=null) {
      if (remove && !confirm(tr("移除分区并保留所有聊天？","Remove section and keep all chats?")+"\n"+old)) return;
      if (!name && !remove) return nameFor(old,value=>rename(old,false,value));
      update(data=>{
        const at=data.$sections.findIndex(s=>s.name===old);
        if (at<0) throw Error();
        if (remove) data.$sections.splice(at,1);
        else data.$sections[at].name=name;
        for (const e of Object.values(data)) if (e.section===old) e.section=name;
      });
    }
    function move(ids,section,project=null,create=false) {
      if (create && !section) return nameFor(null,value=>move(ids,value,null,true));
      if (section && !create && !sections().some(s=>s.name===section)) throw Error();
      selected=null;
      update(data=>{
        if (create) data.$sections.push({name:section});
        for (const id of ids) data[id]={...data[id],section,project};
        for (const group of data.$sections) {
          if (group.order) group.order=group.order.filter(id=>!ids.includes(id));
          if (group.name===section) group.collapsed=false;
        }
      });
    }
    const create = ids=>item("new-custom-section",tr("新建分区…","New section…"),()=>move(ids,null,null,true));
    function destinations(ids) {
      const items=sections().map(({name},i)=>item("section-"+i,name,()=>move(ids,name)));
      items.push(create(ids));
      if (ids.some(id=>info(id).section)) items.push(item("remove-section",tr("移出分区","Remove from section"),()=>move(ids,null)));
      return item("move-to-custom-section",ids[0]?.startsWith("project:") ?
        tr("移动整个项目至分区","Move entire project to section") : tr("移至分区","Move to section"),items);
    }
    function projects(ids) {
      return item("move-thread-to-project",tr("移至项目","Move to project"),[
        item("reset",tr("原始位置","Original location"),()=>move(ids,null)),
        ...host.projects().map((p,i)=>item("project-"+i,p.name || p.path,()=>move(ids,null,p.path)))
      ]);
    }
    function mark(ids) {
      for (const id of ids) window.__ceCodexMenu.read(id);
      selected=null;
      update(data=>{for(const id of ids) if(data[id]) data[id].unread=false;});
    }
    async function archive(ids,permanent=false,label="") {
      if (!ids.length || archiving) return;
      const busy=permanent?[]:ids.filter(host.busy);
      const available=ids.filter(id=>!busy.includes(id));
      if (!available.length) return host.notify(tr("聊天正在运行或有侧聊，无法归档","Busy chats cannot be archived"));
      const text = permanent ? tr("永久删除此对话？此操作无法撤销。","Permanently delete this chat? This cannot be undone.")
        : tr("归档 "+available.length+" 个聊天？","Archive "+available.length+" chats?")+
          (busy.length?tr(" 跳过 "+busy.length+" 个运行中或有侧聊的聊天。"," Skip "+busy.length+" busy chats."):"");
      if (!confirm(text+"\n"+label)) return;
      archiving=true;
      const done=[],failed=[...busy];
      const batch=selected;
      host.render();
      try {
        for (const id of available) {
          try { await host.remove(id,permanent,true); done.push(id); }
          catch (e) { failed.push(id); if (ids.length===1) host.fail(e); }
        }
        if (batch===selected) {
          if (!batch) scope=null;
          selected=failed.length && (batch || ids.length>1) ? new Set(failed) : null;
        }
        update(data=>{for(const id of done) delete data[id];});
        await host.load();
        if (failed.length && ids.length>1) host.notify(tr(failed.length+" 个聊天正在运行或未能归档",failed.length+" chats busy or unavailable"));
      } finally { archiving=false; host.render(); }
    }
    let scope=null, sorting=null;
    function select(ids,group=null) {
      scope=group;
      selected=ids && new Set(ids);
      sorting=null;
      host.render();
    }
    const groupFor=e=>info(e.id).section ? {section:sectionOf(e)} : {project:projectOf(e) || ""};
    function inScope(e) {
      return !scope || (scope.section ? sectionOf(e)===scope.section :
        !info(e.id).section && (projectOf(e) || "")===scope.project);
    }
    function begin(entry) {
      const group=sections().find(s=>s.name===sectionOf(entry));
      if (group) group.collapsed=false;
      selected=new Set([entry.id]);
      scope=groupFor(entry);
      sorting=null;
      host.reveal(entry,projectOf(entry));
    }
    function extend(items,entry) {
      const {id,title,pinned}=entry;
      const result=items.map(action=>{
        if (action.id==="delete-thread") return {...action,...item(action.id,tr("永久删除","Permanently delete"),
          ()=>archive([id],true,title),{tone:"destructive"})};
        if (action.id==="archive-thread") return {...action,selectAfterClose:true,onSelect:safely(()=>archive([id],false,title))};
        if (/^mark-thread-(un)?read$/.test(action.id)) return {...action,onSelect:safely(async()=>{
          await action.onSelect();
          set(id,{unread:action.id==="mark-thread-unread"});
        })};
        return action;
      });
      const has = id=>result.some(e=>e.id===id);
      const add = action=>{
        if (has(action.id)) return;
        const at=result.findIndex(e=>["archive-thread","delete-thread"].includes(e.id));
        result.splice(at<0?result.length:at,0,action);
      };
      if (!has("pin-thread") && !has("unpin-thread"))
        add(item(pinned?"unpin-thread":"pin-thread",pinned?host.unpin:host.pin,()=>host.changePin(id,!pinned)));
      if (!has("share-thread") && !has("share")) add(item("share-thread",tr("分享","Share"),async()=>{
        const content=await window.__ceCodexMenu.markdown(id);
        if (!content || !host.share(title,content)) throw Error();
      }));
      if (!pinned) {
        add(destinations([id]));
        add(projects([id]));
        add(item("select",tr("多选","Select chats"),()=>begin(entry)));
      }
      if (!has("fork-into-local")) add(item("fork",tr("分叉","Fork"),()=>host.fork(entry)));
      add(item("open-in-new-window",tr("在新窗口中打开","Open in new window"),()=>host.newWindow(id)));
      if (!has("delete-thread")) result.push(item("delete-thread",tr("永久删除","Permanently delete"),
        ()=>archive([id],true,title),{tone:"destructive"}));
      return result;
    }
    window.__ceExtendMenu=async(items,id)=>{
      if (!UUID.test(id)) return items;
      try {
        const entry=host.sessions().find(e=>e.id===id) || await host.session(id);
        return entry?.id===id ? extend(items,entry) : items;
      } catch { return items; }
    };
    function show(entry,line,point) {
      popup(line,async()=>{
        const items=await window.__ceCodexMenu.items(entry,{
          isUnread:info(entry.id).unread || undefined,
          onRename:safely(()=>host.rename(entry)),
          onArchive:safely(()=>archive([entry.id],false,entry.title))
        });
        return extend(items,entry);
      },point);
    }
    function more(label,build) {
      const trigger=button(label,()=>popup(trigger,build),"more","icon");
      trigger.setAttribute("aria-haspopup","menu");
      return trigger;
    }
    function actionsFor(ids,group,label) {
      if (!ids.length) return [];
      return [item("select-all",group.section?tr("全选本分区","Select section"):tr("全选本项目","Select project"),()=>select(ids,group)),
        item("read-all",tr("全部标为已读","Mark all as read"),()=>mark(ids)),
        item("archive-all",tr("归档聊天","Archive chats"),()=>archive(ids,false,label))];
    }
    function controls(header,footer,entries) {
      header.replaceChildren();
      footer.replaceChildren();
      header.hidden=!selected && !sorting;
      footer.hidden=!selected;
      if (sorting) {
        header.append(element("strong","",sorting),button(tr("完成","Done"),()=>select(null)));
        return;
      }
      if (!selected) return;
      const valid=new Set(entries.filter(inScope).map(e=>e.id));
      for (const id of selected) if (!valid.has(id)) selected.delete(id);
      const ids=[...selected];
      const all=tr("选择全部未置顶聊天","Select all unpinned chats");
      const groupLabel=scope?.section || (scope ? scope.project || tr("最近","Recent") : tr("全部未置顶聊天","All unpinned chats"));
      const choose=button(scope?tr("全选本组","Select group"):tr("全选","All"),()=>select([...valid],scope));
      header.append(button(tr("取消","Cancel"),()=>select(null)),element("strong","",tr("已选 "+ids.length+" 项",ids.length+" selected")),choose);
      if (scope) header.append(more(tr("选择范围","Selection scope"),()=>[item("all",all,()=>select(entries.map(e=>e.id)))]));
      const moveButton=button(tr("移动","Move"),()=>popup(moveButton,()=>[
        {type:"label",id:"count",message:{id:"android.thread.count",defaultMessage:"{label}"},
          messageValues:{label:tr("移动 "+ids.length+" 个聊天","Move "+ids.length+" chats")}},
        destinations(ids),projects(ids)]));
      footer.append(moveButton,button(tr("已读","Read"),()=>mark(ids)),
        button(tr("归档","Archive"),()=>archive(ids,false,groupLabel)));
      for (const b of footer.children) b.disabled=archiving || !ids.length;
      if (archiving) header.querySelectorAll("button").forEach(b=>b.disabled=true);
    }
    function projectMenu(line,path,entries) {
      line.append(more(tr("项目操作","Project actions"),()=>[
        destinations(["project:"+path]),...actionsFor(entries.map(e=>e.id),{project:path},path)
      ]));
    }
    function ordered(group,entries) {
      if (group.sort==="name") return entries.sort((a,b)=>a.title.localeCompare(b.title));
      if (group.sort==="updated") return entries.sort((a,b)=>b.updatedAt-a.updatedAt);
      const order=new Map((group.order || []).map((id,i)=>[id,i]));
      return entries.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity));
    }
    function drawGroups(list,entries,renderRow,renderProject) {
      for (const group of sections()) {
        const {name,collapsed}=group;
        const box=element("section","ce-wb-section");
        const head=element("div","ce-wb-line ce-group-head");
        const change=fields=>update(data=>Object.assign(data.$sections.find(s=>s.name===name),fields));
        const toggle=button(name,()=>change({collapsed:!collapsed}),null);
        toggle.setAttribute("aria-expanded",String(!collapsed));
        const ids=entries.filter(e=>sectionOf(e)===name).map(e=>e.id);
        const sort=[["manual",tr("手动","Manual")],["updated",tr("最近更新","Last updated")],["name",tr("名称","Name")]];
        head.append(toggle);
        if (!selected && !sorting) head.append(more(tr("分区操作","Section actions"),()=>[
          item("rename",tr("重命名","Rename"),()=>rename(name)),
          item("sort",tr("排序方式","Sort by"),sort.map(([id,label])=>
            item(id,label,()=>change({sort:id}),{type:"radio",checked:(group.sort || "manual")===id}))),
          item("arrange",tr("整理聊天","Reorder chats"),()=>{sorting=name;change({collapsed:false,sort:"manual"});}),
          ...actionsFor(ids,{section:name},name),create([]),
          item("remove",tr("移除分区","Remove section"),()=>rename(name,true))
        ]));
        box.dataset.ceGroup=name;
        box.append(head);
        list.append(box);
        if (collapsed) continue;
        for (const p of host.projects()) if (groupOf(p.path)===name) renderProject(box,p);
        for (const entry of ordered(group,entries.filter(e=>info(e.id).section===name))) box.append(renderRow(entry));
      }
    }
    function grip(id) {
      const handle=button(tr("拖动排序","Reorder"),null,null,"icon");
      handle.classList.add("ce-grip");
      handle.textContent="⠿";
      let target;
      function clear() { target?.classList.remove("ce-drop"); target=null; }
      handle.onpointerdown=e=>{
        if (!e.isPrimary || e.button!==0) return;
        e.stopPropagation();
        handle.setPointerCapture(e.pointerId);
      };
      handle.onpointermove=e=>{
        if (!handle.hasPointerCapture(e.pointerId)) return;
        clear();
        const el=document.elementFromPoint(e.clientX,e.clientY);
        const group=el?.closest("[data-ce-group]");
        if (group) {
          target=el.closest("[data-ce-direct]") || group;
          target.classList.add("ce-drop");
        }
        const scroll=handle.closest(".ce-wb-scroll");
        const rect=scroll.getBoundingClientRect();
        if (e.clientY<rect.top+32) scroll.scrollTop-=15;
        else if (e.clientY>rect.bottom-32) scroll.scrollTop+=15;
      };
      handle.onlostpointercapture=clear;
      handle.onpointercancel=clear;
      handle.onpointerup=e=>{
        if (!target) return;
        const box=target.closest("[data-ce-group]");
        const name=box.dataset.ceGroup;
        const before=target.dataset.ceDirect;
        const after=e.clientY>target.getBoundingClientRect().top+target.offsetHeight/2;
        clear();
        if (before===id) return;
        const order=Array.from(box.querySelectorAll("[data-ce-direct]"),el=>el.dataset.ceDirect).filter(i=>i!==id);
        order.splice(before ? order.indexOf(before)+Number(after) : order.length,0,id);
        update(data=>{
          data[id]={...data[id],project:null,section:name};
          const group=data.$sections.find(s=>s.name===name);
          Object.assign(group,{order,sort:"manual",collapsed:false});
        });
      };
      return handle;
    }

    function bind(line,entry) {
      line.classList.add("ce-thread");
      line.classList.toggle("ce-unread",!!info(entry.id).unread);
      line.dataset.ceThread=entry.id;
      if (selected) {
        if (entry.pinned || !inScope(entry)) { line.inert=true; line.classList.add("ce-outside"); return; }
        const checked=selected.has(entry.id);
        if (archiving) line.inert=true;
        line.classList.toggle("ce-checked",checked);
        line.append(element("span","ce-mark",checked?"✓":""));
        line.firstChild.setAttribute("aria-pressed",String(checked));
        line.addEventListener("click",e=>{
          e.preventDefault();
          e.stopImmediatePropagation();
          if (checked) selected.delete(entry.id); else selected.add(entry.id);
          host.render();
        },true);
        return;
      }
      if (!entry.pinned && info(entry.id).section) {
        line.dataset.ceDirect=entry.id;
        if (sorting) line.prepend(grip(entry.id));
      }
      let timer, point, held = false;
      function cancel() { clearTimeout(timer); point = null; }
      function open() {
        if (held || !line.isConnected) return;
        held = true;
        const release=e=>{
          if (e.detail && !e.target.closest('[role=menu]')) { e.preventDefault(); e.stopImmediatePropagation(); }
          document.removeEventListener("click",release,true);
        };
        document.addEventListener("click",release,true);
        setTimeout(()=>document.removeEventListener("click",release,true),550);
        show(entry,line,point);
        cancel();
      }
      line.addEventListener("pointerdown",e=>{
        cancel();
        if (!e.isPrimary || e.button !== 0) return;
        held = false;
        point = {x:e.clientX,y:e.clientY};
        timer = setTimeout(open,460);
      });
      line.addEventListener("pointermove",e=>{
        if (point && Math.hypot(point.x-e.clientX,point.y-e.clientY)>9) cancel();
      });
      for (const name of ["pointerup","pointercancel","pointerleave"]) line.addEventListener(name,cancel);
      line.addEventListener("contextmenu",e=>{
        e.preventDefault();
        if (point || e.pointerType !== "touch") open();
      });
      line.addEventListener("click",e=>{
        if (held && e.detail !== 0) { e.preventDefault(); e.stopImmediatePropagation(); }
      },true);
      line.addEventListener("keydown",e=>{
        if (e.key==="ContextMenu" || (e.shiftKey && e.key==="F10")) {
          e.preventDefault(); held=false; open();
        }
      });
    }

    return {chosen:id=>!!selected?.has(id) && selected.size===1,editing:()=>!!(selected || sorting),cancel(){if(!selected && !sorting)return false;select(null);return true;},bind,info,controls,drawGroups,projectMenu,groupOf,projectOf,
      newSection:()=>move([],null,null,true),
      read(id) { if (info(id).unread) set(id,{unread:false}); }};
  };
})();
