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
    let origin, dismiss, interaction=0,heldMenu=false,swallow=false;
    const inMenu=target=>target.closest?.('[role="menu"],[role="menuitem"],[data-radix-popper-content-wrapper]');
    const eat=e=>{e.preventDefault();e.stopImmediatePropagation();};
    document.addEventListener("click",e=>{
      if(swallow&&!inMenu(e.target)&&(e.detail||e.pointerType==="touch")){
        swallow=false;eat(e);
      }
    },true);
    document.addEventListener("keydown",()=>{interaction++;},true);
    document.addEventListener("pointerdown",event=>{
      interaction++;
      swallow=false;
      if(heldMenu&&active&&!inMenu(event.target)){
        trace("outside");swallow=true;dismiss=null;
        eat(event);close();return;
      }
      dismiss=active && origin?.contains(event.target) ? origin : null;
    },true);
    async function popup(anchor,build,point) {
      const held=!!press?.held || !!point;
      if(held&&active&&origin===anchor)return;
      const toggle=!held&&(active && origin===anchor || dismiss===anchor);
      dismiss=null;
      if (toggle) return close();
      origin=anchor;
      close();
      const index=ticket, started=interaction, rect=anchor.getBoundingClientRect();
      active=true;heldMenu=held;
      try {
        const items = await build();
        if (index!==ticket) return;
        trace("open");
        window.__ceCodexMenu.open({key:index,items,
          allowClose(){
            // A touch can generate contextmenu, pointercancel and a compatibility
            // click. None of those is a second user interaction.
            const ok=!held||started!==interaction;
            trace(ok?"dismiss":"same-gesture");
            return ok;
          },
          x:Math.max(4,rect.left),y:Math.max(0,rect.top-6),
          width:Math.max(1,Math.min(innerWidth-8,rect.width)),
          height:Math.min(rect.height+12,innerHeight),
          closed() { if (ticket===index){active=false;trace("closed");} }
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
      const result=mobileItems(items).map(action=>{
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
      if (!has("rename-thread")) add(item("rename-thread",tr("重命名","Rename"),()=>host.rename(entry)));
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

      if (!has("archive-thread")) add(item("archive-thread",tr("归档","Archive"),()=>archive([id],false,title)));
      if (!has("delete-thread")) result.push(item("delete-thread",tr("永久删除","Permanently delete"),
        ()=>archive([id],true,title),{tone:"destructive"}));
      return result;
    }
    function mobileItems(items) {
      return items.flatMap(item=>{
        if (/new[-_]?window/i.test(item.id) || /newWindow/i.test(item.message?.id)) return [];
        if (!Array.isArray(item.submenu)) return [item];
        const submenu=mobileItems(item.submenu);
        if (!submenu.length) return [];
        return [submenu.length===item.submenu.length && submenu.every((v,i)=>v===item.submenu[i])?item:{...item,submenu}];
      });
    }
    window.__ceExtendMenu=async(items,id)=>{
      items=mobileItems(items);
      if (!UUID.test(id)) return items;
      try {
        const entry=host.sessions().find(e=>e.id===id) || await host.session(id);
        const result=entry?.id===id ? extend(items,entry) : items;
        const settings=document.querySelector("[data-ce-settings]");
        if (settings && innerWidth<840) result.push(item("ce-settings",tr("设置","Settings"),()=>window.dispatchEvent(new Event("ce:profile"))));
        return result;
      } catch { return items; }
    };
    function show(entry,line,point) {
      popup(line,async()=>{
        // Do not let late provider items move the menu under the finger.
        let timer,items;
        try {
          items=await Promise.race([
            window.__ceCodexMenu.items(entry,{
              isUnread:info(entry.id).unread || undefined,
              onRename:safely(()=>host.rename(entry)),
              onArchive:safely(()=>archive([entry.id],false,entry.title))
            }),
            new Promise(resolve=>{timer=setTimeout(()=>resolve([]),60);})
          ]);
        } catch { items=[]; }
        finally { clearTimeout(timer); }
        return extend(Array.isArray(items)?items:[],entry);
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
    function headerMenu(anchor,entry){
      if (entry) return show(entry,anchor);
      return popup(anchor,()=>[
        item("new",tr("新聊天","New chat"),host.newChat),
        item("history",tr("历史会话","History"),host.history),
        item("ce-settings",tr("设置","Settings"),()=>window.dispatchEvent(new Event("ce:profile")))
      ]);
    }
    function projectMenu(line,path,entries) {
      movable(line,{kind:"project",key:"projects",id:path},()=>line.lastChild.click());
      line.append(more(tr("项目操作","Project actions"),()=>[
        item("sort",tr("排序方式","Sort by"),[
          ["updated",tr("最近更新","Last updated")],["name",tr("名称","Name")],["manual",tr("手动","Manual")]
        ].map(([id,label])=>item(id,label,()=>update(data=>{
          const key="chats:"+path;
          data.$order??={};
          data.$order[key]={...data.$order[key],sort:id};
        }),{type:"radio",checked:orderFor("chats:"+path).sort===id}))),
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
        if (!selected && !sorting) movable(head,{kind:"section",key:"groups",id:name},()=>head.lastChild.click());
        box.dataset.ceGroup=name;
        box.append(head);
        list.append(box);
        if (collapsed) continue;
        for (const p of projectList()) if (groupOf(p.path)===name) renderProject(box,p);
        for (const entry of ordered(group,entries.filter(e=>info(e.id).section===name))) box.append(renderRow(entry));
      }
    }
    const lane=e=>e.pinned?"pins":info(e.id).section?"section:"+info(e.id).section:"chats:"+(projectOf(e)||"");
    const orderFor=key=>{
      if (key.startsWith("section:")) return sections().find(g=>g.name===key.slice(8));
      const saved=meta.$order?.[key];
      return key.startsWith("chats:")?{sort:"updated",...saved}:saved;
    };
    const byLane=(key,entries)=>ordered(orderFor(key)||{},entries);
    const projectList=()=>byLane("projects",host.projects().map(p=>({...p,id:p.path})));
    const inLane=key=>byLane(key,host.sessions().filter(e=>lane(e)===key));
    function reorder(from,to,after) {
      const {kind,id}=from;
      const key=to.key;
      const group=key.startsWith("section:") && orderFor(key);
      if (orderFor(key)?.sort && orderFor(key).sort!=="manual" &&
        !confirm(tr("切换为手动排序？","Switch to manual sorting?"))) return;
      const ids=kind==="section"?sections().map(g=>g.name):kind==="project"?
        projectList().map(p=>p.path):inLane(key).map(e=>e.id);
      if (to.id===id || (to.id!=null && !ids.includes(to.id))) return;
      if (ids.includes(id)) ids.splice(ids.indexOf(id),1);
      ids.splice(to.id==null?ids.length:ids.indexOf(to.id)+Number(after),0,id);
      update(data=>{
        if (kind==="section") {
          const groups=new Map(data.$sections.map(g=>[g.name,g]));
          data.$sections=ids.map(name=>groups.get(name));
        } else if (group) {
          for (const g of data.$sections) {
            if (g.name===group.name) Object.assign(g,{order:ids,sort:"manual",collapsed:false});
            else if (g.order) g.order=g.order.filter(v=>v!==id);
          }
          data[id]={...data[id],project:null,section:group.name};
        } else {
          data.$order??={};
          data.$order[key]={order:ids,sort:"manual"};
        }
      });
    }

    let press=null,released=null;
    const holdDelay=Math.min(350,host.holdTime||350);
    const moved=(p,x,y)=>Math.hypot(x-p.x,y-p.y)>22;
    const elapsed=(p,e)=>e.timeStamp>p.down?e.timeStamp-p.down:performance.now()-p.started;
    const trace=stage=>host.traceGesture?.(stage);
    const rows=new WeakMap();
    function cancelPress() {
      const p=press;
      if (!p) return;
      trace(p.ghost?"drag-end":p.held?"release":"cancel");
      press=null;
      clearTimeout(p.timer);
      cancelAnimationFrame(p.frame);
      p.line.classList.remove("ce-held","ce-lifted");
      for (const el of p.offsets||[]) el.style.removeProperty("--ce-y");
      p.mark?.classList.remove("ce-before","ce-after","ce-drop");
      p.ghost?.remove();
    }
    function aim(p) {
      const rect=p.scroll.getBoundingClientRect();
      const y=Math.min(rect.bottom-1,Math.max(rect.top+1,p.cy));
      const el=document.elementFromPoint(p.cx,y);
      const restore=()=>{for(const el of p.offsets || []) el.style.removeProperty("--ce-y");p.offsets=[];};
      p.mark?.classList.remove("ce-before","ce-after","ce-drop");
      p.mark=p.to=null;
      if (!el || !p.scroll.contains(el)) {restore();return;}
      const head=el.closest("[data-ce-group]")?.querySelector(".ce-group-head");
      const line=p.kind==="section"?head:el.closest(".ce-wb-line");
      let row=rows.get(line);
      if (!row || row.key===p.key) {
        const targets=p.targets;
        const dy=p.scroll.scrollTop-p.initialScroll;
        const slot=targets.findIndex(t=>y<t.mid-dy);
        const at=slot<0?targets.length:slot;
        if (p.slot!==at) {
          restore();
          p.slot=at;
          for (let i=0;i<targets.length;i++) {
            const direction=(i>=at?1:0)-(i>=p.start?1:0);
            if (!direction) continue;
            targets[i].node.style.setProperty("--ce-y",direction*p.height+"px");
            p.offsets.push(targets[i].node);
          }
        }
        if (at!==p.start && targets.length) {
          p.after=at===targets.length;
          p.to=targets[at-Number(p.after)].row;
        }
        return;
      }
      restore();p.slot=null;
      if (row.id===p.id && row.kind===p.kind) return;
      let zone=false;
      if (p.kind==="chat" && p.key!=="pins" && row.kind==="section" && p.key!=="section:"+row.id) {
        row={key:"section:"+row.id};
        zone=true;
      } else if (row.kind!==p.kind || p.key!==row.key ||
        (p.kind==="project" && groupOf(row.id)!==groupOf(p.id))) return;
      p.to=row;
      p.mark=line;
      const r=line.getBoundingClientRect();
      p.after=y>r.top+r.height/2;
      line.classList.add(zone?"ce-drop":p.after?"ce-after":"ce-before");
    }
    function follow(p) {
      if (press!==p || !p.line.isConnected) return cancelPress();
      const r=p.scroll.getBoundingClientRect();
      if (p.cy<r.top+40) p.scroll.scrollTop-=8;
      else if (p.cy>r.bottom-40) p.scroll.scrollTop+=8;
      aim(p);
      p.frame=requestAnimationFrame(()=>follow(p));
    }
    function hold(p) {
      if (press!==p || !p.line.isConnected) return;
      if(p.held)return;
      if(p.scroll?.scrollTop!==p.scrollTop)return cancelPress();
      p.x=p.cx??p.x;p.y=p.cy??p.y;
      p.held=true;
      p.line.classList.add("ce-held");
      host.haptic?.();
      trace("hold");
      if (!p.grip) p.menu({hold:true});
    }
    function movable(line,row,menu) {
      rows.set(line,row);
      line.classList.add("ce-movable");
      line.addEventListener("pointerdown",e=>{
        if (e.isPrimary===false || e.button!==0 || e.target.closest(".ce-wb-icon:not(.ce-grip)")) return;
        cancelPress();
        trace("down");released=null;
        const p=press={...row,line,menu,started:performance.now(),down:e.timeStamp,x:e.clientX,y:e.clientY,pointer:e.pointerId,
          grip:!!e.target.closest(".ce-grip"),scroll:line.closest(".ce-wb-scroll")};
        p.scrollTop=p.scroll?.scrollTop;
        if(e.pointerType==="touch"){
          const target=e.target.closest("button,a,[role=button]")||line;
          try { target.setPointerCapture(e.pointerId); } catch {}
        }
        if (p.grip) hold(p);
        else p.timer=setTimeout(()=>hold(p),holdDelay);
      });
      line.addEventListener("contextmenu",e=>{
        e.preventDefault();
        e.stopPropagation();
        if(swallow||released===line)return;
        if(press?.line===line){clearTimeout(press.timer);hold(press);return;}
        if(press)return;
        menu({x:e.clientX,y:e.clientY});
      });
      line.addEventListener("keydown",e=>{
        if (e.key==="ContextMenu" || (e.shiftKey && e.key==="F10")) {
          e.preventDefault(); menu();
        }
      });
    }
    // WebView can end pointer delivery before a touch actually scrolls the list.
    document.addEventListener("touchstart",e=>{
      if(e.touches.length!==1)return cancelPress();
      if(press?.line.contains(e.target))press.touchId=e.touches[0].identifier;
    },{capture:true,passive:true});
    document.addEventListener("touchend",e=>{
      const p=press;
      if(!p?.touchOnly)return;
      const finger=Array.from(e.changedTouches).find(t=>t.identifier===p.touchId);
      if(!finger)return;
      if(!p.held && elapsed(p,e)>=holdDelay && !moved(p,finger.clientX,finger.clientY))hold(p);
      if(p.held)swallow=true;
      cancelPress();
    },true);
    document.addEventListener("touchcancel",cancelPress,true);
    // A touchmove listener must be non-passive before the first scroll delta.
    document.addEventListener("touchmove",e=>{
      if (!press?.held) {
        const t=e.touches[0];
        if(press && (e.touches.length!==1 || moved(press,t.clientX,t.clientY)))cancelPress();
        return;
      }
      if (!e.cancelable || e.touches.length!==1) return cancelPress();
      e.preventDefault();
    },{capture:true,passive:false});
    document.addEventListener("pointermove",e=>{
      const p=press;
      if (!p || p.pointer!==e.pointerId) return;
      const dy=e.clientY-p.y;
      if (!p.held) {
        p.cx=e.clientX;p.cy=e.clientY;
        if (moved(p,e.clientX,e.clientY)) cancelPress();
        return;
      }
      if(!p.ghost && !p.grip){
        if(Math.abs(dy)<24||Math.abs(dy)<Math.abs(e.clientX-p.x)*1.3){p.direction=0;return;}
        if(p.direction!==Math.sign(dy)&&Math.abs(dy)<38){p.direction=Math.sign(dy);return;}
      }else if(!p.ghost&&Math.abs(dy)<5)return;
      p.cx=e.clientX;
      p.cy=e.clientY;
      if (!p.ghost) {
        close();
        const rect=p.line.getBoundingClientRect();
        p.height=rect.height;
        p.targets=[];
        p.initialScroll=p.scroll.scrollTop;
        for (const node of p.scroll.querySelectorAll(".ce-movable")) {
          const row=rows.get(node);
          if (!row || row.kind!==p.kind || row.key!==p.key ||
            (p.kind==="project" && groupOf(row.id)!==groupOf(p.id))) continue;
          if (node===p.line) { p.start=p.targets.length; continue; }
          const box=node.getBoundingClientRect();
          if (box.height) p.targets.push({node,row,mid:box.top+box.height/2});
        }
        p.ghost=p.line.cloneNode(true);
        p.ghost.classList.remove("ce-held","ce-movable");
        p.ghost.classList.add("ce-wb","ce-floating-row");
        p.ghost.inert=true;
        p.ghost.removeAttribute("data-ce-thread");
        for (const node of p.ghost.querySelectorAll("[id]")) node.removeAttribute("id");
        p.line.classList.add("ce-lifted");
        p.ghost.setAttribute("aria-hidden","true");
        Object.assign(p.ghost.style,{left:rect.left+"px",width:rect.width+"px",top:rect.top+"px"});
        document.body.append(p.ghost);
        follow(p);
      }
      p.ghost.style.transform="translateY("+dy+"px)";
    },true);
    document.addEventListener("pointerup",e=>{
      const p=press;
      if (!p || p.pointer!==e.pointerId) return;
      if(!p.held && elapsed(p,e)>=holdDelay && !moved(p,e.clientX,e.clientY))hold(p);
      if(p.held){
        swallow=true;
        released=p.line;
        setTimeout(()=>{if(released===p.line)released=null;},650);
        e.preventDefault();
      }
      if (p.ghost) {p.cx=e.clientX;p.cy=e.clientY;aim(p);}
      cancelPress();
      if (!p.held || !p.line.isConnected) return;
      if (p.ghost && p.to) safely(()=>reorder(p,p.to,p.after))();
    },true);
    document.addEventListener("pointercancel",e=>{
      if(press?.pointer!==e.pointerId)return;
      if(!press.held && press.touchId!=null){
        press.touchOnly=true;
        return;
      }
      if(press.held){
        swallow=true;trace("pointer-cancel");
        const line=released=press.line;setTimeout(()=>{if(released===line)released=null;},650);
      }
      cancelPress();
    },true);
    document.addEventListener("pointerdown",e=>{if (e.isPrimary===false) cancelPress();},true);
    window.addEventListener("blur",cancelPress);
    document.addEventListener("visibilitychange",cancelPress);
    function grip() {
      const handle=button(tr("拖动排序","Reorder"),null,null,"icon");
      handle.classList.add("ce-grip");
      handle.textContent="⠿";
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
      movable(line,{kind:"chat",id:entry.id,key:lane(entry)},point=>show(entry,line,point));
    }

    return {headerMenu,pressing:()=>!!press,holding:()=>!!press?.held,busyGesture:()=>!!press||active,cancelPress,projectList,byLane,sections,chosen:id=>!!selected?.has(id) && selected.size===1,editing:()=>!!(selected || sorting),cancel(){if(press){cancelPress();return true;}if(!selected && !sorting)return false;select(null);return true;},bind,info,controls,drawGroups,projectMenu,groupOf,projectOf,
      newSection:()=>move([],null,null,true),
      read(id) { if (info(id).unread) set(id,{unread:false}); }};
  };
})();
