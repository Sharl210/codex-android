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
    settings: "M10 2h4l.55 2.36 1.9.8 2.06-1.26 2.83 2.83-1.26 2.06.8 1.9L23 11v2l-2.12.31-.8 1.9 1.26 2.06-2.83 2.83-2.06-1.26-1.9.8L14 22h-4l-.55-2.36-1.9-.8-2.06 1.26-2.83-2.83 1.26-2.06-.8-1.9L1 13v-2l2.12-.31.8-1.9-1.26-2.06L5.49 3.9l2.06 1.26 1.9-.8z M15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0",
    automation: "M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0 M12 6v6l4 2",
    more: "M5 12h.1m6.9 0h.1m6.9 0h.1",
    web: "M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0 M3 12h18 M12 3c-5 5-5 13 0 18 5-5 5-13 0-18",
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
    path.setAttribute("stroke-width", name==="more"?"3.4":"1.6");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    if (name==="chats"||name==="tools") {
      const fill=document.createElementNS(namespace,"rect");
      fill.setAttribute("x",name==="chats"?"3":"15");
      fill.setAttribute("y","4");
      fill.setAttribute("width","6");
      fill.setAttribute("height","16");
      fill.setAttribute("fill","currentColor");
      svg.append(fill);
    }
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

  async function request(route, data, signal) {
    const response = await fetch(route, data === undefined ? { credentials: "same-origin" } : {
      method: "POST", signal,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    if(data?.binary&&response.headers?.has("X-Frame-Meta")){
      const split=Number(response.headers.get("X-Frame-Meta"));
      const blob=await response.blob();
      if(!Number.isSafeInteger(split)||split<=0||split>=blob.size)throw Error("Invalid frame");
      const meta=JSON.parse(await blob.slice(0,split).text());
      return {...meta,image:blob.slice(split,blob.size,meta.mime)};
    }
    return response.json();
  }
  const api = (route, body, signal) => request("/api/workbench/" + route, body, signal);
  const labelFor = path => (path || "").split("/").filter(Boolean).pop() || "Codex";
  const localThread = value => {
    const match = /(?:^|#)\/local\/([^/?#]+)(?:[/?#]|$)/.exec(String(value || ""));
    return match && UUID.test(match[1]) ? match[1].toLowerCase() : null;
  };

  const feeds=new Map();
  function refreshReceipts(feed){
    if(feed.loading){feed.dirty=true;return;}
    feed.loading=true;
    clearTimeout(feed.retry);
    api("terminal-events?threadId="+encodeURIComponent(feed.id)).then(({events})=>{
      if(feeds.get(feed.id)!==feed||feed.dirty)return;
      const byTurn=new Map();
      for(const row of events){
        const turn=row.displayTurnId||row.turnId;
        if(!byTurn.has(turn))byTurn.set(turn,[]);
        byTurn.get(turn).push(row);
      }
      feed.rows=byTurn;
      for(const [turn,handlers] of feed.listeners)for(const send of handlers)send(byTurn.get(turn));
    }).catch(()=>{
      if(feeds.get(feed.id)===feed)feed.retry=setTimeout(()=>refreshReceipts(feed),3000);
    }).finally(()=>{
      feed.loading=false;
      if(feed.dirty&&feeds.get(feed.id)===feed){feed.dirty=false;refreshReceipts(feed);}
    });
  }
  const refreshAll=()=>feeds.forEach(refreshReceipts);
  window.addEventListener("ce:host-connected",refreshAll);
  window.addEventListener("ce:host-event",event=>{
    if(event.detail?.__ce_host_event==="terminal_events")refreshAll();
  });
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshAll();});

  function useReceipts(react,thread,turn){
    const [rows,setRows]=react.useState(()=>feeds.get(thread)?.rows.get(turn));
    react.useEffect(()=>{
      let feed=feeds.get(thread);
      if(!feed){
        feed={id:thread,listeners:new Map(),rows:new Map()};
        feeds.set(thread,feed);
        refreshReceipts(feed);
      }
      if(!feed.listeners.has(turn))feed.listeners.set(turn,new Set());
      const listeners=feed.listeners.get(turn);
      listeners.add(setRows);
      setRows(feed.rows.get(turn));
      return ()=>{
        listeners.delete(setRows);
        if(!listeners.size)feed.listeners.delete(turn);
        if(!feed.listeners.size){clearTimeout(feed.retry);feeds.delete(thread);}
      };
    },[thread,turn]);
    return rows;
  }
  function TerminalReceipts({react,rows,thread}){
    const h=react.createElement,zh=/^zh/i.test(document.documentElement.lang);
    return h("div",{className:"ce-receipts","data-markdown-copy":"exclude"},rows.map(row=>{
      const {id,environment,state,exitCode,notified}=row;
      const env={device:zh?"真机":"Device","device-root":"Root","linux-sandbox":"Linux",ssh:"SSH"}[environment]||(zh?"终端":"Terminal");
      const failed=state==="failed"||state==="exited"&&!!exitCode;
      const result=failed?(zh?"失败":"Failed"):state==="cancelled"?(zh?"已停止":"Stopped"):
        state==="exited"?(zh?"已完成":"Completed"):(zh?"结果未知":"Unknown");
      const delivery=notified===true?(zh?"已注入 AI":"Sent to AI"):
        notified===false?(zh?"待补送":"Pending"):(zh?"注入中":"Sending");
      const time=new Date(row.deliveredAt??row.finishedAt);
      return h("div",{key:id,className:"ce-receipt-row"},
        h("details",{className:"ce-receipt"},
        h("summary",null,
          h("span",null,env+" · "+id.slice(0,6)),
          h("span",{className:failed?"ce-task-error":""},result+(Number.isInteger(exitCode)?" · "+exitCode:"")),
          h("span",{className:"ce-delivery","data-pending":!notified},delivery),
          h("svg",{viewBox:"0 0 16 16","aria-hidden":true},h("path",{d:"m4 6 4 4 4-4"}))),
        h("div",{className:"ce-receipt-meta"},
          h("div",null,(zh?"后台任务":"Background job")+(row.tab?" · #"+row.tab+" · "+(zh?"第 "+row.commandSequence+" 条":"Run "+row.commandSequence):"")),
          h("code",null,id),
          h("div",null,time.toLocaleString(zh?"zh-CN":undefined)+(Number.isInteger(exitCode)?(zh?" · 退出码 ":" · Exit code ")+exitCode:"")))),
        h("button",{type:"button",className:"ce-receipt-output","aria-haspopup":"dialog",
          onClick:()=>window.__ceReceiptOutput?.(id,thread,row)},zh?"查看输出":"View output"));
    }));
  }
  function ReceiptTurn({react,thread,turn,content}){
    const rows=useReceipts(react,thread,turn);
    if(!rows?.length)return content;
    const slots=rows.map(row=>({row,node:react.createElement(TerminalReceipts,{key:row.id,rows:[row],react,thread})}));
    if(react.isValidElement(content)&&content.props.turn)
      return react.cloneElement(content,{ceReceiptRows:slots});
    if(slots.some(s=>s.row.afterItemId||s.row.afterIndex!=null))return content;
    return react.createElement(react.Fragment,null,content,slots.map(s=>s.node));
  }

  // Resolve anchors on the ungrouped timeline. Groups can change as later calls arrive.
  window.__ceReceiptSlots=(slots,items,raw)=>{
    if(!slots?.length)return;
    const ids=new Map(),numbered=[],positions=new Map();
    const keys=item=>[item?.callId,item?.searchItemId,item?.id,item?.itemId,item?.messageId,item?.commandExecutionItemId,item?.steeringItemId,item?.clientUserMessageId];
    items.forEach((item,i)=>{
      positions.set(item,i);
      for(const key of keys(item))if(key)ids.set(key,i);
      if(item.type==="user-message"||item.type==="assistant-message"||item.callId||item.type==="image-view")numbered.push(i);
    });
    const index=item=>positions.get(item)??keys(item).reduce((v,key)=>v??ids.get(key),undefined);
    // A turn may contain several independently mounted transcript segments.
    const source=new Map();
    raw?.forEach((item,i)=>{if(item?.id)source.set(item.id,i);});
    const pending=[];
    for(const {row,node} of slots){
      let at=ids.get(row.afterItemId);
      if(at==null&&row.afterItemId){
        const origin=source.get(row.afterItemId);
        if(origin==null)continue;
        // Some activity items are collapsed into their neighbours in the projection.
        for(let i=origin-1;i>=0&&at==null;i--)at=ids.get(raw[i].id);
        for(let i=origin+1;i<raw.length&&at==null;i++)if(ids.has(raw[i].id))at=ids.get(raw[i].id)-1;
        if(at==null&&items.length&&raw.length===items.length)at=origin;
      }
      if(at==null&&!row.afterItemId&&row.afterIndex!=null)at=numbered[row.afterIndex];
      if(at==null&&!row.afterItemId&&row.afterIndex==null){
        const time=row.deliveredAt??row.finishedAt;
        const next=items.findIndex(item=>(item.startedAtMs??item.sentAtMs??item.completedAtMs)>time);
        if(next>0)at=next-1;
      }
      if(at!=null)pending.push({at,key:"ce-terminal-"+row.id,kind:"keep",node,canFollow:false});
    }
    pending.sort((a,b)=>a.at-b.at);
    const drain=(at,rows)=>{
      while(pending.length&&pending[0].at<=at){
        const {at:_,...row}=pending.shift();
        rows.push(row);
      }
    };
    return {
      before(item,rows){const i=index(item);if(i!=null)drain(i-1,rows);},
      after(item,rows){const i=index(item);if(i!=null)drain(i,rows);},
      finish(rows){drain(Infinity,rows);},
      split(group){
        if(group.kind!=="group"||!pending.length)return;
        const parts=[];
        let start=0;
        for(let i=1;i<group.items.length;i++){
          const left=index(group.items[i-1].item),right=index(group.items[i].item);
          if(!pending.some(p=>left<=p.at&&p.at<right))continue;
          parts.push({...group,key:group.key+"-ce-"+start,items:group.items.slice(start,i)});
          start=i;
        }
        if(!start)return;
        parts.push({...group,key:group.key+"-ce-"+start,items:group.items.slice(start)});
        return parts;
      }
    };
  };
  window.__ceTaskTurn=(react,props,content)=>{
    const {conversationId:thread,hostId,turnId:turn}=props;
    if((hostId&&hostId!=="local")||!turn||!UUID.test(thread)||
        (props.includeTranscriptTurnExtras===false&&!props.mcpTurn?.items?.length))return content;
    return react.createElement(ReceiptTurn,{key:thread+":"+turn,thread,turn,react,content});
  };

  const edits=new Map();
  window.__ceSubmitEdit=(thread,turn,text,submit,key)=>{
    const active=edits.get(thread);
    if(active){
      if(active.turn===turn&&active.key===key&&active.text===text)return active.request;
      return Promise.reject(Error("Edit already pending"));
    }
    const request=Promise.resolve().then(submit).finally(()=>edits.delete(thread));
    edits.set(thread,{turn,key,text,request});
    return request;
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
    let drawer = null, cancelDrawerMotion;
    // Hold completed list requests until the drawer reaches its resting position.
    // A second swipe takes over the same gate instead of unblocking stale work.
    let motionGate,finishMotion;
    function beginMotion(){
      if(!motionGate)motionGate=new Promise(done=>{finishMotion=done;});
    }
    function endMotion(){
      const done=finishMotion;
      motionGate=finishMotion=null;
      done?.();
    }
    async function waitForDrawer(){
      while(motionGate)await motionGate;
    }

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
    let runningTimer, runningEpoch = 0;
    const live = new Set();
    let scheduled = new Set();
    let toastTimer;
    const longProjects = new Set();
    let locate=null;
    const openProjects = new Set([workspace]);

    const touchClass="ce-wb-touch";
    document.addEventListener("keydown",()=>document.body.classList.remove(touchClass),true);
    document.addEventListener("pointerdown",event=>{
      if(!event.isPrimary||event.button!==0)return;
      document.body.classList.toggle(touchClass,event.pointerType!=="mouse");
      const button=event.target.closest?.(".ce-wb-actions button,.ce-wb-head .ce-wb-icon,.ce-wb-tool,.ce-fx-top>button,.ce-fx-location button");
      if(!button||button.disabled)return;
      button.classList.remove("ce-wb-ink");
      const box=button.getBoundingClientRect();
      const x=event.clientX-box.left,y=event.clientY-box.top;
      const radius=Math.hypot(Math.max(x,box.width-x),Math.max(y,box.height-y));
      button.style.setProperty("--ink-x",x+"px");
      button.style.setProperty("--ink-y",y+"px");
      button.style.setProperty("--ink-size",2*radius+"px");
      button.classList.add("ce-wb-ink");
    },{capture:true,passive:true});
    document.addEventListener("animationend",event=>{
      if(event.animationName==="ce-wb-tap"||event.animationName==="ce-wb-fade")
        event.target.classList.remove("ce-wb-ink");
    });
    const leading = element("span", "ce-wb-actions");
    const trailing = element("span", "ce-wb-actions");
    const chatToggle = button(chats, () => activate("left"), "chats", "icon");
    const agentsToggle = button(agents, () => activate("agents"), "agents", "icon");
    const toolsToggle = button(tools, () => activate("tools"), "tools", "icon");
    leading.append(chatToggle);
    const homeTitle = button(locale==="zh"?"最近会话":"Recent chats",()=>threadId?window.__ceToggleOutline():activate("left"),null);
    homeTitle.className="ce-home-title";
    const headerMore=button(locale==="zh"?"更多":"More",async()=>{
      const id=threadId;
      try {
        const entry=id?(sessions.find(e=>e.id===id)||await api("session?id="+encodeURIComponent(id))):null;
        if(id===threadId) chatActions.headerMenu(headerMore,entry);
      } catch {showError();}
    },"more","icon");
    trailing.append(headerMore,agentsToggle,toolsToggle);
    const scrim = element("div", "ce-wb ce-wb-scrim");
    scrim.addEventListener("click", () => closeDrawer());
    const left = panel(chats, "left");
    const right = panel(tools, "right");
    const sessionBody = element("div", "ce-wb-scroll");
    const agentBody = element("div", "ce-wb-scroll");
    const backgroundBody = element("div", "ce-wb-scroll ce-wb-background-body");
    const agentTabs = element("div", "ce-wb-panel-tabs");
    const agentTab = button(locale==="zh"?"子代理":"Agents",()=>{agentPanelTab="agents";updatePanels();pollAgents();},null,"tab");
    const backgroundTab = button(locale==="zh"?"后台任务":"Background",()=>{agentPanelTab="background";updatePanels();pollBackgroundTasks();},null,"tab");
    const zhTasks=locale==="zh";
    agentTabs.setAttribute("role","tablist");
    agentTabs.setAttribute("aria-label",zhTasks?"任务与代理":"Tasks and agents");
    for(const [tab,pane,id] of [[agentTab,agentBody,"agents"],[backgroundTab,backgroundBody,"jobs"]]){
      tab.id="ce-tab-"+id;
      pane.id="ce-pane-"+id;
      tab.setAttribute("role","tab");tab.setAttribute("aria-controls",pane.id);
      pane.setAttribute("role","tabpanel");pane.setAttribute("aria-labelledby",tab.id);
      tab.onkeydown=e=>{
        if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
        e.preventDefault();
        const next=e.key==="Home"?agentTab:e.key==="End"?backgroundTab:tab===agentTab?backgroundTab:agentTab;
        next.focus();next.click();
      };
    }
    agentTabs.append(agentTab,backgroundTab);
    let agentPanelTab="agents", backgroundRequest=null, backgroundTimer=null;
    const fileBody = element("div", "ce-wb-file-body");
    window.__ceCloseFilePanel=()=>closeDrawer("right");
    const explorer = window.__ceFileTabs({
      container: fileBody, request: api, workspace, locale, waitForMotion:()=>motionGate, projects:()=>api("file-roots"),
      remoteFiles:options.remoteFiles, manage:()=>options.manageSsh(threadId||"",explorer.busyHosts?.()||""),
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
    let loadingOutline;
    window.__ceToggleOutline=()=>{
      if (loadingOutline) {loadingOutline();return;}
      if (window.__ceOpenOutline?.()) return;
      const id=threadId || root.dataset.ceActiveThread;
      const status=button(locale==="zh"?"正在加载提问…":"Loading messages…",()=>loadingOutline?.(),null,"toast");
      status.classList.add("ce-wb");
      document.body.append(status);
      const start=performance.now();
      const done=()=>{clearInterval(check);status.remove();loadingOutline=null;};
      const check=setInterval(()=>{
        if ((threadId || root.dataset.ceActiveThread)!==id || drawer) return done();
        if (window.__ceOpenOutline?.()) return done();
        if (performance.now()-start>6500) {
          clearInterval(check);
          status.textContent=locale==="zh"?"未能载入提问，点此重试":"Unable to load messages. Retry";
          status.onclick=()=>{done();window.__ceToggleOutline();};
        }
      },100);
      loadingOutline=done;
      if (id) window.__ceCodexMenu?.hydrate?.(id).catch(showError);
    };
    const parents = [];
    const threadInfo = new Map();
    const agentPath = element("nav", "ce-agent-path");
    agentPath.setAttribute("aria-label",locale==="zh"?"子代理路径":"Agent path");
    let pathKey="", pendingThread=null, backRevision=null;

    function rememberThread(session, from) {
      const id=session?.id;
      if (!UUID.test(id)) return;
      const previous=threadInfo.get(id);
      const source=session.source?.subAgent ?? session.source?.subagent;
      const spawn=source?.threadSpawn ?? source?.thread_spawn;
      const direct=session.parentThreadId || session.parent_thread_id || spawn?.parentThreadId || spawn?.parent_thread_id;
      if ((session.isSubagent===false && !direct) || previous?.main) {
        threadInfo.set(id,{main:true,parent:null,name:session.title || session.name || previous?.name});
        return;
      }
      const parent=direct || previous?.parent || ((session.isSubagent || source) && from);
      const name=session.agentNickname || spawn?.agentNickname || spawn?.agent_nickname ||
        (parent && previous?.name) || session.title || session.name || previous?.name || session.agentRole;
      threadInfo.set(id,{name,parent:UUID.test(parent)&&parent!==id?parent.toLowerCase():null});
    }

    function rememberAncestry(id) {
      // The conversation manager already knows the parent when an inline agent opens.
      const seen=new Set();
      while(id && !seen.has(id)) {
        seen.add(id);
        if(threadInfo.get(id)?.main) break;
        const entry=window.__ceCodexMenu?.ancestry?.(id);
        if(!entry?.parentThreadId || entry.hostId!=="local") break;
        rememberThread({id,...entry});
        id=threadInfo.get(id)?.parent;
      }
    }

    function updatePath() {
      parents.length=0;
      const seen=new Set([threadId]);
      for (let id=threadId; id;) {
        const parentId=threadInfo.get(id)?.parent;
        if(!parentId || seen.has(parentId)) break;
        parents.unshift({id,parentId});
        seen.add(parentId);
        id=parentId;
      }
      renderPath(root.querySelector("[data-ce-header].ce-wb-embedded"));
      return parents[0]?.parentId;
    }

    function renderPath(header) {
      if(!parents.length) {
        agentPath.remove();
        return;
      }
      if(!header) return;
      const steps=[...parents.map(entry=>entry.parentId),threadId].map((id,i)=>({
        id, name:threadInfo.get(id)?.name || sessions.find(row=>row.id===id)?.title ||
          (i ? (locale==="zh"?"子代理":"Agent")+" "+i : (locale==="zh"?"主对话":"Main chat"))
      }));
      const key=JSON.stringify(steps);
      const attached=agentPath.parentElement===header;
      if(key===pathKey && attached) return;
      pathKey=key;
      const trail=element("div","ce-agent-ancestors");
      if(steps.length===3) trail.classList.add("ce-agent-pair");
      for(const {id,name} of steps.slice(0,-1)) {
        const link=button(name,()=>goUp(id),null,"ancestor");
        link.title=name;
        trail.append(link);
      }
      const current=button(steps.at(-1).name,()=>window.__ceToggleOutline(),null,"current");
      current.setAttribute("aria-current","page");
      current.title=steps.at(-1).name;
      agentPath.replaceChildren(trail,current);
      if(!attached) header.insertBefore(agentPath,header.querySelector(".ce-native-title,.ce-home-title"));
      requestAnimationFrame(()=>{trail.scrollLeft=trail.scrollWidth;});
    }

    async function readThread(id) {
      try {
        return await api("session?id="+encodeURIComponent(id));
      } catch(error) {
        if(!window.__ceSideRequest) throw error;
        const {thread}=await rpc("thread/read",{threadId:id,includeTurns:false});
        if(thread?.id!==id) throw error;
        return thread;
      }
    }

    async function loadAncestors(revision) {
      let parent=updatePath();
      while(parent && !threadInfo.has(parent)) {
        const session=await readThread(parent).catch(()=>null);
        if(revision!==routeRevision || session?.id!==parent) return;
        rememberThread(session);
        parent=updatePath();
      }
    }

    function goUp(id) {
      if(!wide.matches) guardReading();
      navigate(id?"/local/"+id:"/");
    }

    function backFromThread() {
      const revision=routeRevision;
      if(!parents.length && threadId) {
        rememberAncestry(threadId);
        updatePath();
      }
      if(parents.length || !pendingThread) return goUp(parents.at(-1)?.parentId);
      if(backRevision===revision) return;
      backRevision=revision;
      pendingThread.then(()=>{
        if(routeRevision===revision) goUp(parents.at(-1)?.parentId);
      });
    }
    const terminalBody = element("div", "ce-terminal-slot");
    let terminalFrame = 0;
    let placed = "", terminalRequest = "";
    const chatBody = element("div", "ce-wb-chat");
    const toolBody = element("div", "ce-wb-tools");
    const toast = element("div", "ce-wb ce-wb-toast");
    toast.setAttribute("role", "status");
    toast.hidden = true;
    const browserBody = element("div","ce-browser");
    const browser = window.__ceBrowser?.({
      host:browserBody, panel:right.outer, locale, notify, api, sessions:()=>sessions, thread:()=>threadId,
      engineStatus:options.engineStatus, positionBrowser:options.positionBrowser,
      finish(){ if(!wide.matches)closeDrawer("right"); }
    });
    const toolButtons = {
      terminal: button(terminal, () => setTool("terminal"), "terminal", "tool"),
      files: button(files, () => setTool("files"), "folder", "tool"),
      chat: button(sideChat, () => setTool("chat"), "chat", "tool"),
      browser: button(locale==="zh"?"浏览器":"Browser",()=>setTool("browser"), "web","tool")
    };
    toolBody.append(...Object.values(toolButtons));

    left.header.insertBefore(button(refresh, () => loadSessions(), "refresh", "icon"), left.header.lastChild);
    const rightRefresh=button(refresh, () => {
      if (rightView === "agents") refreshTasks();
      if (rightView === "tools" && tool === "files") void refreshFiles();
    }, "refresh", "icon");
    right.header.insertBefore(rightRefresh,right.header.lastChild);
    const batch=element("div","ce-batch"), footer=element("div","ce-batch ce-batch-foot");
    batch.hidden=footer.hidden=true;
    left.outer.append(batch,sessionBody,footer);
    const fileStatus=element("div","ce-wb-note");
    right.outer.append(fileStatus);
    right.outer.append(agentTabs, toolBody, agentBody, backgroundBody, fileBody, chatBody, terminalBody, browserBody);
    backgroundBody.hidden=true;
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
    const chatActions = window.__ceCreateChatActions({
      holdTime:options.holdTime,haptic:options.haptic,
      newChat:()=>createSession(workspace),history:()=>activate("left"),
      locale, pin, unpin, changePin, notify, share:options.share, render:renderSessions,
      sessions:()=>sessions, load:loadSessions, button, element,
      projects:()=>projects, form:options.rename,
      busy:id=>live.has(id)||scheduled.has(id)||sideChats.has(id),
      reveal(entry,path) {
        locate=entry.id;
        if (!sessions.some(e=>e.id===locate)) sessions.push(entry);
        if (path) {
          if (!projects.some(p=>p.path===path)) projects.push({path});
          openProjects.add(path);
        }
        if (left.outer.inert) activate("left");
        renderSessions();
      },
      fail:e=>notify(e?.userMessage || (locale==="zh" ? "操作失败，请检查会话是否可用" : error)),
      session:id=>api("session?id="+encodeURIComponent(id)),
      rename:entry=>options.rename(entry.title, async value=>{
        if (!await window.__ceSetTitle(entry.id,value)) throw Error(error);
        await api("refresh",{id:entry.id});
        await loadSessions();
      }),
      async fork(entry) {
        const page = await rpc("thread/turns/list",{
          threadId:entry.id,limit:2,sortDirection:"desc",itemsView:"full"
        });
        const last = page.data.find(t=>t.status!=="inProgress");
        if (!last?.id) throw {userMessage:locale==="zh" ? "请等首轮回复完成后再分叉" : "Wait for a completed turn"};
        const result = await saveBase(entry.id,last.id,{cwd:entry.workspace || undefined});
        const id = result.thread?.id;
        if (!UUID.test(id) || id===entry.id || result.thread.ephemeral) throw Error(error);
        await rpc("thread/name/set",{threadId:id,name:(locale==="zh" ? "分叉 · " : "Fork · ")+entry.title}).catch(showError);
        if (!wide.matches && drawer) closeDrawer();
        navigate("/local/"+id);
        await api("refresh",{id});
        await loadSessions();
      },
      async remove(id,permanent,batch = false) {
        const [status, active] = await Promise.all([api("running"), window.__ceThreadRunning?.()]);
        if (status.active.includes(id) || status.scheduled.includes(id) || (active ? active.includes(id) : live.has(id)) || sideChats.has(id)) {
          throw {userMessage:locale==="zh" ? "请先结束运行中的任务或侧边聊天" : "Finish running tasks and side chats first"};
        }
        await window.__ceRemoveThread(id,permanent);
        if (id===threadId) {
          setThread(null);
          navigate("/");
        }
        await api("refresh",{id,removed:true});
        if (!batch) await loadSessions();
      }
    });
    left.header.insertBefore(button(locale==="zh"?"新建分区":"New section",chatActions.newSection,"plus","icon"),left.header.lastChild);
    updatePanels();

    function layoutTerminal() {
      cancelAnimationFrame(terminalFrame);
      const visible = !right.outer.inert && !right.outer.classList.contains("ce-tracking") && rightView === "tools" && tool === "terminal"
        && !workspaceSwitching && !workspaceFailed;
      terminalBody.hidden = !visible;
      if(!visible)right.outer.classList.remove("ce-terminal-full");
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
        const key = JSON.stringify([workspace,threadId,x,y,w,h]);
        if (w <= 0 || h <= 0 || (!terminalRequest && placed === key)) return;
        if (options.positionTerminal(workspace, x, y, w, h, threadId, terminalRequest)) {
          placed = key;
          terminalRequest = "";
        }
        else showError();
      });
    }
    new ResizeObserver(layoutTerminal).observe(terminalBody);
    window.addEventListener("resize", layoutTerminal);
    right.outer.addEventListener("transitionend", event=>{
      if(event.target===right.outer&&event.propertyName==="transform")layoutTerminal();
    });
    const terminalFull=value=>{
      right.outer.classList.toggle("ce-terminal-full",value);
      layoutTerminal();
    };
    window.addEventListener("ce:terminal-full",()=>{
      if(!terminalBody.hidden)terminalFull(!right.outer.classList.contains("ce-terminal-full"));
    });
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
      const anchor = [...root.querySelectorAll("[data-ce-outline-title], [data-ce-history], [data-ce-settings]"),
        ...[...root.querySelectorAll(".sr-only[aria-live=polite]")].map(el => el.closest("button")).filter(Boolean)]
        .find(node => visible(node) && node.getBoundingClientRect().top < 80);
      let row = anchor?.parentElement;
      while (row && row !== root) {
        const box = row.getBoundingClientRect();
        if (box.height > 76) { row = null; break; }
        if (box.width >= root.clientWidth * .7 && getComputedStyle(row).display.includes("flex")) break;
        row = row.parentElement;
      }
      const header = [...root.querySelectorAll("[data-ce-header]")].find(visible) || (row !== root && row) || [...root.querySelectorAll("[data-app-shell-main-titlebar], [data-app-shell-header-toolbar], [data-app-shell-titlebar]")].find(visible);
      if (header) {
        header.classList.add("ce-wb-embedded");
        const title=header.querySelector("[data-ce-outline-title]");
        title?.classList.toggle("ce-title-path",/^(?:[a-z]:[\\/]|\/|~\/)/i.test(title.textContent));
        const actions=header.querySelector("[data-ce-history]")?.parentElement;
        if (actions?.querySelector("[data-ce-settings]") && actions!==header && !actions.contains(title))
          actions.classList.add("ce-title-extras");
        const more=header.querySelector("[data-ce-thread-more]");
        const native=header.hasAttribute("data-ce-header");
        headerMore.hidden=!!more;
        if (native) {
          const titleSlot=Array.from(header.children).find(el=>!el.matches(".ce-wb-actions,.ce-home-title,.ce-agent-path"));
          titleSlot?.classList.add("ce-native-title");
          header.classList.toggle("ce-native-more",!!more);
          if (!title) {
            const text=threadId?(threadInfo.get(threadId)?.name||titleSlot?.textContent?.trim()||sessions.find(e=>e.id===threadId)?.title||untitled):
              (locale==="zh"?"最近会话":"Recent chats");
            if (homeTitle.firstChild.textContent!==text) homeTitle.firstChild.textContent=text;
            if (homeTitle.parentElement!==header) header.insertBefore(homeTitle,titleSlot||null);
          } else homeTitle.remove();
          titleSlot?.classList.toggle("ce-replaced-title",!title);
          renderPath(header);
        }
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
      heading.tabIndex = -1;
      outer.setAttribute("aria-labelledby", heading.id);
      const collapse=edge==="right";
      const label=collapse?(locale==="zh"?"收起右侧栏":locale==="ar"?"طي الشريط الجانبي":"Collapse sidebar"):close;
      header.append(heading, button(label, () => closeDrawer(edge), collapse?"tools":"close", "icon"));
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

    window.__ceEditError=err=>{
      if(document.querySelector(".ce-retry-edit[open]"))return;
      const zh=locale==="zh";
      const message={
        "Edit history changed":zh?"对话有更新，请核对后再编辑":"Conversation changed. Review before editing.",
        "Edit still running":zh?"回复仍在进行，请停止后再编辑":"Stop the active response before editing.",
        "Edit reconnect failed":zh?"会话尚未重连，请稍后重试":"Reconnect to the conversation and retry."
      }[err?.message];
      notify(message||(zh?"编辑未发送，请重试":"Edit not sent. Try again."));
    };
    window.__ceEditFailed=(id,text,resend)=>{
      if(threadId!==id)return;
      const box=element("dialog","ce-wb ce-retry-edit");
      const value=element("textarea");value.readOnly=true;value.value=text;
      const retry=button(locale==="zh"?"重试":"Retry",async()=>{
        if(threadId!==id)return box.close();
        retry.disabled=true;
        try{await resend();box.close();}
        catch{retry.disabled=false;box.querySelector("strong").textContent=locale==="zh"?"未发送，请检查会话状态":"Check the conversation before retrying";}
      },null);
      box.append(element("strong",null,locale==="zh"?"已回退，发送失败":"Could not send after rollback"),value,
        retry,button(locale==="zh"?"关闭":"Close",()=>box.close(),null));
      box.onclose=()=>box.remove();
      document.body.append(box);box.showModal();
    };
    function updatePanels() {
      const leftOpen = wide.matches ? drawer === "left" || drawer === "both" : drawer === "left";
      const rightOpen = Boolean(rightView) && (wide.matches || drawer === "right");
      setPanelVisible(left.outer, leftOpen);
      setPanelVisible(right.outer, rightOpen);
      watchRunning();
      scrim.classList.toggle("ce-wb-visible", !wide.matches && (leftOpen || rightOpen));
      document.body.classList.toggle("ce-wb-left-open", leftOpen);
      document.body.classList.toggle("ce-wb-right-open", rightOpen);
      chatToggle.setAttribute("aria-expanded", String(leftOpen));
      agentsToggle.setAttribute("aria-expanded", String(rightOpen && rightView === "agents"));
      toolsToggle.setAttribute("aria-expanded", String(rightOpen && rightView === "tools"));
      right.heading.textContent = rightView === "agents" ? agents : tools;
      agentTabs.hidden = rightView !== "agents";
      for(const tab of [agentTab,backgroundTab]){
        const selected=(tab===agentTab)===(agentPanelTab==="agents");
        tab.setAttribute("aria-selected",String(selected));tab.tabIndex=selected?0:-1;
      }
      if(rightView==="agents")right.heading.textContent=zhTasks?"任务与代理":"Tasks and agents";
      agentsToggle.title=agents;
      agentsToggle.setAttribute("aria-label",agentsToggle.title);
      rightRefresh.hidden=rightView==="agents"?agentPanelTab==="agents"&&!threadId:tool!=="files";
      agentBody.hidden = rightView !== "agents" || agentPanelTab !== "agents";
      backgroundBody.hidden = rightView !== "agents" || agentPanelTab !== "background";
      toolBody.hidden = rightView !== "tools";
      updateFileVisibility();
      chatBody.hidden = rightView !== "tools" || tool !== "chat";
      browserBody.hidden = rightView !== "tools" || tool !== "browser";
      browser?.visible(rightOpen&&!browserBody.hidden);
      toolButtons.browser.setAttribute("aria-pressed",String(tool==="browser"));
      if (rightOpen && rightView === "agents") {
        if (!agentTimer) agentTimer = setInterval(() => { if (!document.hidden&&agentPanelTab==="agents") pollAgents(); }, 2000);
        if (!backgroundTimer) backgroundTimer = setInterval(() => { if (!document.hidden && agentPanelTab === "background") pollBackgroundTasks(); }, 1200);
      } else {
        clearInterval(agentTimer);
        agentTimer = null;
        clearInterval(backgroundTimer);
        backgroundTimer = null;
        backgroundRequest=null;
        agentRequest = null;
      }
    }

    function setPanelVisible(panel, visible) {
      panel.classList.toggle("ce-wb-visible", visible);
      panel.inert = !visible;
      panel.setAttribute("aria-hidden", String(!visible));
    }

    function activate(kind, refresh = true) {
      cancelDrawerMotion?.();
      const edge = kind === "left" ? "left" : "right";
      if ((edge === "left" && !left.outer.inert) || (edge === "right" && !right.outer.inert && rightView === kind)) {
        closeDrawer(edge);
        return;
      }
      if (!wide.matches && !backEntry) {
        options.pushBack();
        backEntry = true;
      }
      window.__ceOutlineBack?.();
      if (edge === "left") {
        drawer = wide.matches && rightView ? "both" : "left";
        loadSessions();
      } else {
        drawer = wide.matches && !left.outer.inert ? "both" : "right";
        if (kind==="tools" && !tool) {
          tool="files";
          toolButtons.files.setAttribute("aria-pressed","true");
        }
        rightView = kind;
        if (kind === "agents") refreshTasks();
      }
      updatePanels();
      if (kind === "tools" && tool === "files") {
        if (explorer.hasPreview()) explorer.resume();
        else if (refresh) void refreshFiles();
      }
      // Keep the initial focus on the non-actionable heading. Focusing the
      // close button here made Android WebView paint a persistent green focus
      // ring as soon as a drawer opened.
      (edge === "left" ? left : right).heading.focus({ preventScroll: true });
    }

    function closeDrawer(edge, fromBack) {
      cancelDrawerMotion?.();
      if(edge!=="left")window.__ceClearSelection?.(right.outer);
      if(edge!=="left" && rightView==="tools" && tool==="files") explorer.suspend();
      if (edge!=="right") { locate=null; chatActions.cancel(); }
      if (edge!=="left" && tool==="terminal") {
        tool=null;
        toolButtons.terminal.setAttribute("aria-pressed","false");
      }
      const returnFocus = edge === "left" ? chatToggle : rightView==="agents"?agentsToggle:toolsToggle;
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
      if (!fromBack && edge && !document.body.classList.contains(touchClass)) returnFocus.focus({ preventScroll: true });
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

    const idleChecks = new Map();
    async function releaseIdle(id,inspectOnly=false) {
      const free=()=>id!==threadId && !live.has(id) && !scheduled.has(id) && !sideChats.has(id) &&
        ![...sideChats.values()].some(s=>s.id===id);
      if (!free() || !window.__ceReleaseIdle) return false;
      const state=await api("idle?id="+encodeURIComponent(id));
      if (!state.eligible || !free()) return false;
      return window.__ceReleaseIdle(id,free,inspectOnly);
    }
    function considerIdle(id) {
      if (!UUID.test(id) || idleChecks.has(id)) return;
      const timer=setTimeout(async()=>{
        idleChecks.delete(id);
        try { await releaseIdle(id); } catch { /* Unknown state is retained. */ }
      },30000);
      idleChecks.set(id,timer);
    }
    window.__ceIdleThreads = async (release=[]) => {
      const rows=[];
      for(const id of release.length?release:[...idleChecks.keys()]) {
        if(await releaseIdle(id,!release.length))rows.push(id);
      }
      return rows;
    };
    const protectedChatKey = window.__CE_CHAT_SCOPE__ && "ce:last-main:" + window.__CE_CHAT_SCOPE__;
    let routeRevision = 0, waitingForRoute = false, returning = null;
    const isMain = session => session && UUID.test(session.id) && !session.isSubagent &&
      !session.parentThreadId && !session.ephemeral;
    function rememberMain(session) {
      if (!protectedChatKey || session?.id!==threadId || !isMain(session) ||
          parents.some(entry=>entry.id===threadId)) return;
      try { localStorage.setItem(protectedChatKey,threadId); } catch {}
    }
    function lastMain() {
      try { return protectedChatKey && localStorage.getItem(protectedChatKey); } catch { return null; }
    }
    async function returnToMain() {
      const revision = routeRevision, current = threadId, last = lastMain();
      const [running, work] = await Promise.all([
        api("running").catch(()=>null),
        Promise.resolve().then(()=>window.__ceThreadRunning?.()).catch(()=>null)
      ]);
      if (revision!==routeRevision) return;
      const excluded = new Set(running?.scheduled || []);
      for (const chat of sideChats.values()) excluded.add(chat.id);
      const active = new Set([...(running?.active || []), ...(work || [])]);
      const ids = [...new Set([current,last,...active])].filter(id=>UUID.test(id)&&!excluded.has(id));
      const entries = await Promise.all(ids.map(async id=>{
        const session = await api("session?id="+encodeURIComponent(id)).catch(()=>null);
        return session?.id===id && isMain(session) ? session : null;
      }));
      if (revision!==routeRevision) return;
      const main = entries.filter(Boolean);
      const live = main.filter(s=>active.has(s.id));
      const chosen = live.find(s=>s.id===current) || live.find(s=>s.id===last) ||
        live.sort((a,b)=>b.updatedAt-a.updatedAt)[0] || main[0];
      if (!chosen || chosen.id===current) return;
      await openSession(chosen.id, undefined, revision);
    }
    function resumeProtectedChat() {
      if (returning) return returning;
      if (!window.__ceNavigate) {
        if (!waitingForRoute) {
          waitingForRoute=true;
          window.addEventListener("ce:route-ready",()=>{
            waitingForRoute=false;
            resumeProtectedChat();
          },{once:true});
        }
        return;
      }
      if (taskDialog?.open) taskDialog.close();
      if (drawer) closeDrawer();
      const activeId=root.dataset.ceActiveThread;
      if (activeId!==undefined) setThread(UUID.test(activeId)?activeId.toLowerCase():null);
      returning=returnToMain().catch(showError).finally(()=>{returning=null;});
      return returning;
    }

    function setThread(id, followWorkspace = true) {
      if (id === threadId) return;
      routeRevision++;
      if(threadId)considerIdle(threadId);
      clearTimeout(idleChecks.get(id));
      idleChecks.delete(id);
      loadingOutline?.();
      if (threadId !== id) terminalRequest = "";
      const from=threadId;
      threadId = id;
      backgroundRequest=null;
      taskDialog?.close();
      taskRows.clear();
      backgroundBody.replaceChildren();
      pendingThread=null;
      rememberAncestry(id);
      updatePath();
      if (id) chatActions.read(id);
      if (tool === "chat") {
        chatBody.replaceChildren();
        if (sideChats.has(id)) chatBody.append(sideChats.get(id).view);
        else setTool(null);
      }
      lastAgentRender = "";
      agentRequest = null;
      if (!left.outer.inert) renderSessions();
      if (rightView === "agents") refreshTasks();
      if (rightView==="agents") rightRefresh.hidden=agentPanelTab==="agents"&&!id;
      if (id && followWorkspace) focusWorkspace(id,from);
      else {
        workspaceFailed = false;
        updateFileVisibility();
      }
    }

    function focusWorkspace(id,from) {
      // Route metadata must not wait behind a previous workspace switch.
      const revision=routeRevision;
      const pending=pendingThread=readThread(id).then(session=>{
        if(revision!==routeRevision) return null;
        rememberThread(session,from);
        loadAncestors(revision);
        rememberMain(session);
        return session;
      }).catch(()=>null).finally(()=>{
        if(pendingThread===pending) pendingThread=null;
      });
      workspaceSwitching = true;
      workspaceFailed = false;
      const sync = workspaceSync.then(async () => {
        if (workspaceSync !== sync || threadId !== id) return;
        const session = await pending;
        if (workspaceSync !== sync || threadId !== id) return;
        if (!session?.workspace && parents.length) return;
        if (!session?.workspace) throw new Error("Workspace unavailable");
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
      fileBody.hidden = !selected || workspaceSwitching || (workspaceFailed&&!explorer.hasDevicePreview?.());
      fileStatus.hidden=!selected || (!workspaceSwitching && (!workspaceFailed||explorer.hasDevicePreview?.()));
      fileStatus.replaceChildren();
      if (!fileStatus.hidden) {
        note(fileStatus,workspaceFailed?error:loading);
        if (workspaceFailed) fileStatus.append(button(refresh,refreshFiles,"refresh"));
      }
      toolButtons.files.setAttribute("aria-busy", String(selected && workspaceSwitching));
    }

    window.__ceTerminalQuote = text => {
      const editors = [...root.querySelectorAll('.ProseMirror[contenteditable="true"]')]
        .filter(el => !el.closest(".ce-side-native,[inert]") && el.getClientRects().length);
      if (editors.length !== 1 || editors[0].dispatchEvent(new CustomEvent("ce:quote", {detail:{text}, cancelable:true}))) {
        return notify(locale==="zh"?"输入框尚未就绪":"Composer unavailable");
      }
      closeDrawer("right");
    };

    async function openTarget(kind, target) {
      const origin = threadId;
      if (!await whenWorkspaceReady(true) || origin !== threadId) return showError();
      if (kind === "terminal") terminalRequest = JSON.stringify(target);
      if (rightView !== "tools" || right.outer.inert) activate("tools", false);
      setTool(kind, false);
      if (kind === "files") await explorer.open().remote(target);
    }
    window.__ceRemote = (kind,id,identity,cwd="",name="SSH") => {
      if (["files","terminal"].includes(kind) && id && identity) {
        openTarget(kind, {id,identity,cwd,name}).catch(showError);
      }
    };
    window.__ceTerminalResult = (react,item,row) => {
      if(!["terminal","android_terminal"].includes(item.invocation?.server) || item.result?.type!=="success")return row;
      const raw=item.result.raw;
      let entry=raw?.structuredContent;
      if(!entry){
        try {entry=JSON.parse(raw?.content?.find(x=>x.type==="text")?.text);}catch{return row;}
      }
      if(!entry?.instance || !Number.isSafeInteger(entry.tab))return row;
      const {tab,instance}=entry;
      return react.jsxs(react.Fragment,{children:[row,react.jsx("button",{
        className:"ce-tab-jump",type:"button",
        onClick:ev=>{ev.stopPropagation();window.__ceShowTab(tab,instance);},
        children:(locale==="zh"?"打开终端 #":"Open terminal #")+tab+" · "+entry.target
      })]});
    };
    window.__ceShowTab = (tab,instance) => {
      if (Number.isSafeInteger(tab) && tab>0 && instance) openTarget("terminal", {tab,instance}).catch(showError);
    };
    function resolveReadFile(location, root) {
      const {path,cwd,hostId} = location || {};
      if (!path || typeof path !== "string" || (hostId && hostId !== "local") || !root?.startsWith("/")) return null;
      const absolute = path.startsWith("/") ? path : (cwd || root) + "/" + path;
      if (!absolute.startsWith("/") || /[\\\0\r\n]/.test(absolute) || /^\w+:/.test(path)) return null;
      const parts = [];
      for (const piece of absolute.split("/")) {
        if (!piece || piece === ".") continue;
        if (piece === "..") { if (!parts.pop()) return null; }
        else parts.push(piece);
      }
      const full = "/" + parts.join("/");
      const prefix = root.replace(/\/+$/, "") + "/";
      return full.startsWith(prefix) && full.slice(prefix.length) || null;
    }

    let readSequence=0;
    window.__ceOpenReadFile = (location,newTab=false) => {
      const sequence=++readSequence;
      const origin=threadId;
      void whenWorkspaceReady(true).then(async ok=>{
        if(origin!==threadId||sequence!==readSequence)return;
        const remote=location?.hostId && location.hostId!=="local";
        const path=resolveReadFile({...location,hostId:"local",cwd:location?.cwd||(!remote&&ok?workspace:null)},"/");
        if(!path||(!location.path.startsWith("/")&&!location.cwd&&(remote||!ok))||(remote&&!location.identity))
          return notify(locale==="zh"?"无法定位文件":"Cannot locate this file");
        if(newTab){
          if(rightView!=="tools"||right.outer.inert)activate("tools",false);
          if(tool!=="files")setTool("files",false);
        }
        const target=newTab?explorer.open():explorer.popup(path.split("/").pop());
        if(!target)return;
        const line=Number(location.line??location.startLine);
        try {
          if(remote)await target.remote({id:location.hostId,identity:location.identity,path,line});
          else await target.revealDevice("/"+path,line,ok?workspace:"/",()=>true);
        }finally{if(newTab)updateFileVisibility();}
      }).catch(showError);
      return true;
    };
    let press,swallow;
    function clearPress(){
      clearTimeout(press?.timer);
      press=null;
    }
    window.__ceReadPress=(event,location)=>{
      clearPress();
      if(!event.isPrimary||event.button!==0)return;
      const {currentTarget:link,clientX:x,clientY:y}=event;
      const pending=press={x,y};
      pending.timer=setTimeout(()=>{
        if(press!==pending||!link.isConnected)return;
        swallow=link;
        clearPress();
        window.__ceOpenReadFile(location,true);
      },440);
    };
    document.addEventListener("pointermove",e=>{
      if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)clearPress();
    },true);
    document.addEventListener("pointerdown",()=>{swallow=null;clearPress();},true);
    for(const type of ["pointerup","pointercancel"])document.addEventListener(type,clearPress,true);
    document.addEventListener("contextmenu",e=>{
      if(e.target.closest?.("[data-agent-activity-file-link]"))e.preventDefault();
    },true);
    document.addEventListener("click",e=>{
      if(swallow&&swallow.contains(e.target)){
        swallow=null;e.stopImmediatePropagation();e.preventDefault();
      }
    },true);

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

    let cancelReading;
    function guardReading(){
      cancelReading?.();
      const stop=()=>{
        clearTimeout(timer);
        document.removeEventListener("focusin",focus,true);
        document.removeEventListener("pointerdown",stop,true);
        document.removeEventListener("keydown",stop,true);
        if(cancelReading===stop)cancelReading=null;
      };
      function focus({target}){
        if(!root.contains(target)||target.closest(".ce-side-native,.ce-browser,.ce-terminal-slot,[role=dialog]"))return;
        if(target.matches('.ProseMirror[contenteditable="true"],textarea[data-conversation-id]')){
          target.blur();
        }
      }
      const timer=setTimeout(stop,1600);
      cancelReading=stop;
      document.addEventListener("focusin",focus,true);
      document.addEventListener("pointerdown",stop,true);
      document.addEventListener("keydown",stop,true);
      return stop;
    }

    async function openSession(id, parentId, expectedRevision) {
      let release;
      try {
        await whenWorkspaceReady();
        if(expectedRevision!==undefined && expectedRevision!==routeRevision)return;
        if(!wide.matches)release=guardReading();
        const revision=routeRevision;
        if(parentId) rememberThread({id,parentThreadId:parentId});
        const result = await api("open", { id, parentId });
        if(revision!==routeRevision && threadId!==id) return;
        if(result.session) rememberThread(result.session,parentId);
        updateWorkspace(result.workspace);
        chatActions.read(id);
        setThread(id, false);
        loadAncestors(routeRevision);
        if (!parentId) rememberMain(result.session);
        if (!wide.matches) closeDrawer();
      } catch (_) { release?.();showError(); }
    }

    async function createSession(path) {
      cancelReading?.();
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

    const recentActivity=new Map();
    const dateLabel=ms=>{
      if (!ms) return "—";
      const date=new Date(ms),now=new Date();
      if (!Number.isFinite(+date)) return "—";
      const pad=n=>String(n).padStart(2,"0");
      return (date.getFullYear()===now.getFullYear()?"":date.getFullYear()+"/")+
        (date.toDateString()===now.toDateString()?"":pad(date.getMonth()+1)+"/"+pad(date.getDate())+" ")+
        pad(date.getHours())+":"+pad(date.getMinutes());
    };
    let nextActivityRender=0;
    function activity(id,time){
      const stamp=typeof time==="number"?(time<1e12?time*1000:time):Date.parse(time);
      if (!Number.isFinite(stamp)||stamp<=(recentActivity.get(id)||0)) return;
      recentActivity.set(id,stamp);
      const entry=sessions.find(s=>s.id===id);
      if (!entry || entry.updatedAt>=stamp) return;
      entry.updatedAt=stamp;
      if (!nextActivityRender && !left.outer.inert) nextActivityRender=setTimeout(function repaint(){
        if (!left.outer.inert && chatActions.busyGesture()) {nextActivityRender=setTimeout(repaint,250);return;}
        nextActivityRender=0;
        if (!left.outer.inert) renderSessions();
      },600);
    }
    function threadRow(entry) {
      const line = element("div", "ce-wb-line");
      const row = button(entry.title || untitled, () => openSession(entry.id), null);
      row.title = entry.title || untitled;
      const ring = element("span", "ce-wb-running");
      ring.dataset.session = entry.id;
      ring.hidden = !live.has(entry.id) && !scheduled.has(entry.id);
      ring.setAttribute("role", "img");
      ring.setAttribute("aria-label", running);
      row.prepend(ring);
      if (entry.id === threadId) row.setAttribute("aria-current", "true");
      const togglePin = button(entry.pinned ? unpin : pin, async () => {
        togglePin.disabled = true;
        try {
          await changePin(entry.id, !entry.pinned);
        } catch (_) { showError(); }
        finally { togglePin.disabled = false; }
      }, entry.pinned ? "pinned" : "pin", "icon");
      togglePin.setAttribute("aria-pressed", String(entry.pinned));
      if (/^(?:[a-z]:[\\/]|\/|~\/)/i.test(row.title)) row.lastChild.classList.add("ce-path");
      row.append(element("small","ce-when",dateLabel(entry.updatedAt)));
      line.append(row);
      if (entry.pinned) line.append(togglePin);
      chatActions.bind(line,entry);
      return line;
    }

    const pageKey = "ce:sidebar-pages";
    function validPage(entry) {
      try {
        const url = new URL(entry.url);
        return typeof entry.name === "string" && !!entry.name.trim() && [...entry.name].length <= 10 &&
          ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
      } catch { return false; }
    }
    function pages() {
      try { return JSON.parse(localStorage.getItem(pageKey) || "[]").filter(validPage); }
      catch { return []; }
    }


    const settingsLabel=({zh:"设置",es:"Configuración",ar:"الإعدادات"})[locale] || "Settings";
    function openSettings() {
      if (!wide.matches) closeDrawer("left");
      const api=window.__CE_VSCODE_API__;
      if (!api?.postMessage) return showError();
      api.postMessage({type:"show-settings",section:"general"});
    }
    // The isolated pages process receives display labels and opaque row numbers.
    let shortcuts=[];
    function openShortcut(page) {
      const labels=[];
      shortcuts=[];
      const add=(name,action,level=0,current=false,stamp="",ssh=false)=>{
        labels.push([name,level,current,stamp,ssh]);
        shortcuts.push(action);
      };
      add(newChat,()=>createSession(workspace));
      add(plugins,()=>{closeDrawer("left");options.openPlugins();});
      add(locale==="zh"?"SSH 管理":"SSH hosts",()=>openSsh(),0,false,"",true);
      add(locale==="zh"?"自动化":"Automations",()=>options.openAutomations(threadId));
      add(settingsLabel,openSettings);
      for (const link of pages()) add(link.name,()=>openShortcut(link),0,link.url===page.url);
      const threads=(entries,level=1)=>{
        for (const entry of entries) add(entry.title || untitled,()=>openSession(entry.id),level,false,dateLabel(entry.updatedAt));
      };
      const pinned=sessions.filter(e=>e.pinned);
      if (pinned.length) {add(pinnedLabel,null,-1); threads(chatActions.byLane("pins",pinned));}
      const others=sessions.filter(e=>!e.pinned);
      const projects=chatActions.projectList();
      const projectRows=section=>{
        for (const project of projects.filter(p=>(chatActions.groupOf(p.path)||null)===section)) {
          add(project.name || labelFor(project.path),null,-1);
          threads(chatActions.byLane("chats:"+project.path,others.filter(e=>!chatActions.info(e.id).section && chatActions.projectOf(e)===project.path)));
        }
      };
      for (const {name} of chatActions.sections()) {
        add(name,null,-1);
        threads(chatActions.byLane("section:"+name,others.filter(e=>chatActions.info(e.id).section===name)));
        projectRows(name);
      }
      projectRows(null);
      threads(chatActions.byLane("chats:",others.filter(e=>!chatActions.info(e.id).section && !chatActions.projectOf(e))));
      if (!options.openPage(page.url,JSON.stringify(labels),threadId||"",explorer.busyHosts?.()||"")) showError();
    }
    window.__ceShortcutResult=index=>{
      const action=shortcuts[index];
      shortcuts=[];
      if (typeof action==="function") action();
      else window.__ceShowChats();
    };

    function openSsh(){
      if(!options.manageSsh(threadId||"",explorer.busyHosts?.()||""))showError();
    }
    let pressRepaint,sessionPaint;
    function renderSessions() {
      if(motionGate){
        if(!sessionPaint)sessionPaint=waitForDrawer().then(()=>{
          sessionPaint=null;
          if(!left.outer.inert)renderSessions();
        });
        return;
      }
      if (chatActions.busyGesture()) {
        clearTimeout(pressRepaint);
        pressRepaint=setTimeout(()=>{if(!left.outer.inert)renderSessions();},120);
        return;
      }
      const list = document.createDocumentFragment();
      left.header.hidden=chatActions.editing();
      if (!left.header.hidden) list.append(
        button(newChat, () => createSession(workspace), "plus", "action"),
        button(plugins, () => {
          if (!wide.matches) closeDrawer();
          options.openPlugins();
        }, "plugins", "action"),
        button(locale==="zh"?"SSH 管理":"SSH hosts",openSsh,"terminal","action"),
        button(locale === "zh" ? "自动化" : locale === "ar" ? "الأتمتة" : "Automations", () => {
          options.openAutomations(threadId);
        }, "automation", "action"),
        button(settingsLabel,openSettings,"settings","action")
      );
      if (!left.header.hidden) for (const page of pages()) {
        list.append(button(page.name, () => openShortcut(page), "web", "action"));
      }
      const pinned = sessions.filter(entry => entry.pinned);
      if (pinned.length) {
        const box = section(list, pinnedLabel);
        box.append(...chatActions.byLane("pins",pinned).map(threadRow));
      }
      const unpinned = sessions.filter(entry => !entry.pinned);
      chatActions.controls(batch,footer,unpinned);
      const regular = unpinned.filter(e=>!chatActions.info(e.id).section);
      const groupPath = chatActions.projectOf;
      function renderProject(group,project) {
        const line = element("div", "ce-wb-line");
        const expanded = openProjects.has(project.path);
        const folder = button(project.name || labelFor(project.path), () => {
          if (expanded) openProjects.delete(project.path);
          else openProjects.add(project.path);
          renderSessions();
          document.getElementById(folder.id)?.focus({ preventScroll: true });
        }, "folder");
        folder.id = "ce-wb-project-" + projects.findIndex(p=>p.path===project.path);
        folder.title = project.path;
        folder.setAttribute("aria-expanded", String(expanded));
        if (project.path === workspace) folder.classList.add("ce-wb-current-project");
        line.classList.add("ce-project-head");
        line.append(folder);
        if (!chatActions.editing()) line.append(button(projectChat, () => createSession(project.path), "plus", "icon"));
        const groupSessions = chatActions.byLane("chats:"+project.path,regular.filter(entry => groupPath(entry) === project.path));
        if (!chatActions.editing()) chatActions.projectMenu(line,project.path,groupSessions);
        group.append(line);
        if (!expanded) return;
        const children = element("div", "ce-wb-project-threads");
        const full=longProjects.has(project.path);
        const shown=full?groupSessions:groupSessions.filter((e,i)=>i<5 || e.id===threadId || chatActions.chosen(e.id));
        if (shown.length) children.append(...shown.map(threadRow));
        else note(children, noThreads);
        const count=groupSessions.length-shown.length;
        if (count || full && groupSessions.length>5) {
          const label=full?(locale==="zh"?"收起更多":"Show less"):
            (locale==="zh"?"显示其余 "+count+" 条":"Show "+count+" more");
          children.append(button(label,()=>{
            if (full) longProjects.delete(project.path); else longProjects.add(project.path);
            renderSessions();
          },null,"expand"));
        }
        group.append(children);
      }
      chatActions.drawGroups(list,unpinned,threadRow,renderProject);
      const group = section(list, projectsLabel);
      for (const project of chatActions.projectList()) if (!chatActions.groupOf(project.path)) renderProject(group,project);
      const other = regular.filter(entry => !groupPath(entry));
      if (other.length || !sessions.length) {
        const latest = section(list, recent);
        if (!sessions.length) note(latest, noThreads);
        else latest.append(...chatActions.byLane("chats:",other).map(threadRow));
      }
      sessionBody.replaceChildren(list);
      if (locate && !left.outer.inert) {
        const row=sessionBody.querySelector('[data-ce-thread="'+CSS.escape(locate)+'"]');
        if (row) { row.scrollIntoView({block:"center"}); locate=null; }
      }
      watchRunning();
    }

    function paintRunning() {
      if(motionGate)return;
      for (const ring of sessionBody.querySelectorAll(".ce-wb-running")) {
        const id = ring.dataset.session;
        ring.hidden = !live.has(id) && !scheduled.has(id);
      }
    }

    function watchRunning() {
      const epoch = ++runningEpoch;
      clearTimeout(runningTimer);
      if (left.outer.inert || document.hidden) return;
      const sync = async () => {
        const [data, ids] = await Promise.all([
          api("running").catch(() => null),
          window.__ceThreadRunning?.().catch(() => null)
        ]);
        if (epoch !== runningEpoch) return;
        if (data) scheduled = new Set(data.scheduled);
        if (ids || data) {
          live.clear();
          for (const id of ids ?? data.active) live.add(id);
        }
        paintRunning();
        runningTimer = setTimeout(sync, 1500);
      };
      void sync();
    }

    function modalOpen() {
      return [...document.querySelectorAll('dialog[open],#ce-dialog-backdrop.open,#ce-subpanel-sheet.open,[aria-modal=true],[role=menu]')]
        .some(el => el.getClientRects().length && !el.closest('[hidden],[inert],[aria-hidden=true],[data-state=closed]'));
    }

    function bindEdges() {
      const selecting=origin=>window.__ceSelectionBlocksGesture?.(origin) ?? window.getSelection()?.isCollapsed===false;
      let drag,settling;
      const transform=(d,value)=>"translate3d("+d.sign*(value-d.width)+"px,0,0)";
      const sample=(d,x)=>{
        const now=performance.now();
        d.offset=Math.min(d.width,Math.max(0,d.start+d.sign*(x-d.x)));
        d.samples.push({x:d.offset,t:now});
        while(d.samples.length>2&&now-d.samples[0].t>80)d.samples.shift();
      };
      function release(d,commit=false){
        if(settling===d)settling=null;
        d.slide?.cancel();
        d.fade?.cancel();
        const {panel,edge}=d;
        // Keep CSS transitions disabled until the underlying position matches
        // the final frame. Expensive lists, history and focus can now change.
        panel.style.removeProperty("transform");
        scrim.style.removeProperty("opacity");
        try{
          if(commit&&d.open===d.opening){
            if(d.open)activate(edge==="left"?"left":"tools");
            else closeDrawer(edge);
          }
        }finally{
          void panel.offsetWidth;
          panel.classList.remove("ce-tracking");
          scrim.classList.remove("ce-tracking");
          endMotion();
          if(edge==="left"&&!panel.inert)paintRunning();
          if(edge==="right")browser?.reposition?.();
          layoutTerminal();
        }
      }
      const end=(cancel,point)=>{
        const d=drag;
        drag=null;
        if(!d?.panel)return;
        if(cancel)return release(d);
        if(Number.isFinite(point?.clientX))sample(d,point.clientX);
        const last=d.samples.at(-1),first=d.samples[0];
        const speed=performance.now()-last.t<90&&last.t-first.t<130?
          (last.x-first.x)/Math.max(16,last.t-first.t):0;
        d.open=Math.abs(speed)>.46?speed>0:d.offset>=d.width*(d.opening ? .32 : .68);
        const goal=d.open?d.width:0,remaining=Math.abs(goal-d.offset);
        if(remaining<1||!d.panel.animate||matchMedia("(prefers-reduced-motion: reduce)").matches)
          return release(d,true);
        const toward=Math.max(0,(d.open?1:-1)*speed);
        const duration=Math.max(75,Math.min(178,92+105*remaining/d.width-toward*16));
        const timing={duration,easing:"cubic-bezier(.2,.68,.32,1)",fill:"forwards"};
        settling=d;
        d.slide=d.panel.animate({transform:[transform(d,d.offset),transform(d,goal)]},
          {...timing,id:"ce-drawer-settle"});
        d.fade=scrim.animate({opacity:[d.offset/d.width,goal/d.width]},timing);
        if(d.edge==="right")browser?.reposition?.();
        d.slide.onfinish=()=>{if(settling===d)release(d,true);};
        d.slide.oncancel=()=>{if(settling===d)release(d);};
      };
      cancelDrawerMotion=()=>{
        const active=!!(drag?.panel||settling);
        end(true);
        if(settling)release(settling);
        return active;
      };
      for(const type of ["resize","blur","pagehide"])window.addEventListener(type,cancelDrawerMotion);
      document.addEventListener("visibilitychange", () => { cancelDrawerMotion(); watchRunning(); });
      document.addEventListener("touchstart", e => {
        end(true);
        if(e.touches.length!==1)return cancelDrawerMotion();
        if (wide.matches || modalOpen() ||
          (window.visualViewport?.scale ?? 1)>1.01 || selecting(e.target) ||
          e.target.closest('[contenteditable=true]')&&!e.target.closest(".ce-fx-preview .cm-content") ||
          e.target.closest('.ce-fx-tabs,.ce-fx-pan[data-zoomed],input,textarea,select,[role=slider],canvas,video,.ce-grip,.ce-outline-pop,.ce-terminal-slot,.ce-browser')) return;
        const {clientX:x,clientY:y}=e.touches[0];
        if (y<8 || y>innerHeight-20) return;
        // Diff rows can live inside an open shadow root. The event target outside is only the host.
        for(const el of e.composedPath()){
          if(el===root||el===document.body)break;
          if(!(el instanceof Element))continue;
          if(el.localName==="diffs-container")return;
          if(el.clientWidth>0 && el.scrollWidth>el.clientWidth &&
              /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowX))return;
        }
        drag={x,y,target:e.target,time:performance.now(),opening:!drawer,edge:drawer};
      }, {capture:true,passive:true});
      document.addEventListener("touchmove",e=>{
        if (!drag) return;
        if (e.touches.length!==1 || !e.cancelable || chatActions.holding()) return end(true);
        const d=drag, {clientX,clientY}=e.touches[0];
        const dx=clientX-d.x, ax=Math.abs(dx), dy=Math.abs(clientY-d.y);
        if (!d.panel) {
          if (Math.max(ax,dy)<(chatActions.pressing()?22:5)) return;
          if (dy>ax*1.25 || (d.target.closest(".ce-rail") && dy>=ax) ||
            modalOpen() || selecting(d.target)) return end(true);
          if (ax<dy*1.08 && ax<13) return;
          if (ax<dy*.93) return end(true);
          const rtl=getComputedStyle(root).direction==="rtl";
          // A second swipe can take over at the current presentation position.
          d.opening=!drawer;
          d.edge=settling?.edge||drawer;
          if (!d.edge) d.edge=(dx>0)!==rtl?"left":"right";
          d.sign=(d.edge==="left")!==rtl?1:-1;
          const panel=d.edge==="left"?left.outer:right.outer;
          const moving=settling||panel.getAnimations?.().some(a=>a.transitionProperty==="transform");
          if (!d.opening && dx*d.sign>0 && !moving) return end(true);
          d.panel=panel;
          d.width=panel.offsetWidth || 1;
          d.start=d.opening?0:d.width;
          if (moving) {
            const bounds=panel.getBoundingClientRect();
            d.start=Math.max(0,Math.min(d.width,d.sign>0?bounds.right:innerWidth-bounds.left));
          }
          if(settling){
            const prior=settling;
            settling=null;
            prior.slide.cancel();prior.fade.cancel();
          }
          d.samples=[{x:d.start,t:d.time}];
          chatActions.cancelPress();
          if (d.opening && d.edge==="left" && !sessionBody.hasChildNodes()) renderSessions();
          if (d.opening && d.edge==="right") {
            chatBody.hidden=tool!=="chat";
            browserBody.hidden=tool!=="browser";
            toolBody.hidden=false;
            if (!tool || tool==="files") fileBody.hidden=workspaceFailed&&!explorer.hasPreview() || workspaceSwitching;
          }
          beginMotion();
          panel.classList.add("ce-tracking");
          scrim.classList.add("ce-tracking");
          if (placed) { options.positionTerminal("",0,0,0,0); placed=""; }
          window.__ceOutlineBack?.();
        }
        e.preventDefault();
        sample(d,clientX);
        d.panel.style.transform=transform(d,d.offset);
        if(d.edge==="right"&&tool==="browser")browser?.reposition?.();
        scrim.style.opacity=String(d.offset/d.width);
      },{capture:true,passive:false});
      document.addEventListener("touchend",e=>end(false,e.changedTouches?.[0]),true);
      document.addEventListener("touchcancel",()=>end(true),true);
      window.__ceShowChats = () => {
        if (left.outer.inert && !modalOpen()) activate("left");
      };
    }

    async function loadSessions() {
      const epoch = ++sessionEpoch;
      if (!sessionBody.hasChildNodes() && !locate) {
        renderSessions();
        note(sessionBody, loading);
      }
      try {
        const [history, registry] = await Promise.all([api("sessions?all=1"), request("/api/workspaces")]);
        if(motionGate)await waitForDrawer();
        if (epoch !== sessionEpoch) return;
        sessions = (history.sessions || []).filter(entry => !entry.isSubagent);
        const directoryMap = new Map((registry.workspaces || []).map(item => [item.path, item]));
        for (const entry of sessions) {
          const transient=recentActivity.get(entry.id);
          if (transient && transient>entry.updatedAt) entry.updatedAt=transient;
          else recentActivity.delete(entry.id);
          if (entry.workspace && !directoryMap.has(entry.workspace)) {
            directoryMap.set(entry.workspace, { path: entry.workspace });
          }
        }
        projects = [...directoryMap.values()];
        renderSessions();
      } catch (_) {
        if(motionGate)await waitForDrawer();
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
          if(agent.id===id) continue;
          rememberThread({id:agent.id,parentThreadId:id,title:agent.title,agentRole:agent.role});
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

    let taskDialog=null;
    function refreshTasks(){
      return agentPanelTab==="background"?pollBackgroundTasks():pollAgents();
    }
    function taskTitle(task){
      const env={"linux-sandbox":zhTasks?"Linux 沙盒":"Linux",device:zhTasks?"真机":"Device","device-root":"Root",ssh:"SSH"}[task.environment]||"Terminal";
      return env+(task.tab?" · #"+task.tab+" · "+(zhTasks?"第 "+task.commandSequence+" 条":"Run "+task.commandSequence):zhTasks?" · 一次性":" · One-shot");
    }
    function taskStatus(task){
      if(task.unavailable)return zhTasks?"连接中断":"Offline";
      const state=task.state==="exited"&&task.exitCode?"failed":task.state;
      const labels={connecting:"连接中",queued:"排队中",submitted:"已提交",running:"运行中",exited:"已完成",failed:"失败",stopping:"停止中",cancelled:"已停止",unknown:"结果未知"};
      return (zhTasks?labels[state]||"运行中":state)+(Number.isInteger(task.exitCode)?" · "+task.exitCode:"");
    }
    const endedTask=t=>["exited","failed","cancelled","unknown"].includes(t.state);
    const taskRows=new Map();
    async function pollBackgroundTasks() {
      if(backgroundRequest)return;
      const pending=backgroundRequest={};
      if(!backgroundBody.childElementCount)note(backgroundBody,loading);
      try{
        const {tasks}=await api("background-tasks"+(threadId?"?threadId="+encodeURIComponent(threadId):""));
        if(backgroundRequest!==pending)return;
        const ids=new Set(tasks.map(t=>t.id));
        for(const [id,record] of taskRows)if(!ids.has(id)){
          record.row.remove();taskRows.delete(id);
        }
        backgroundBody.querySelector(".ce-wb-note")?.remove();
        if(!tasks.length)note(backgroundBody,zhTasks?"暂无后台任务":"No background tasks");
        for(const [index,t] of tasks.entries()){
          let item=taskRows.get(t.id);
          if(!item){
            const row=element("article","ce-wb-background-task");
            const head=element("div","ce-wb-background-task-head");
            const title=element("strong","",taskTitle(t)),state=element("span","ce-task-state");
            title.title=title.textContent;
            head.append(title,state);
            const command=element("code","ce-wb-background-command");
            const meta=element("span","ce-task-meta",(t.environment==="ssh"&&(t.target||t.host)?(t.target||t.host)+" · ":"")+t.id.slice(0,8));
            meta.title=t.id;
            const actions=element("div","ce-wb-background-actions");
            const detail=button(zhTasks?"查看输出":"View output",()=>showBackgroundDetail(item.task),"terminal","icon");
            detail.classList.add("ce-wb-task-open");
            detail.setAttribute("aria-haspopup","dialog");
            const stop=button(zhTasks?"停止任务":"Stop task",()=>confirmStop(item),null,"icon");
            stop.classList.add("ce-wb-task-stop");
            stop.setAttribute("aria-haspopup","dialog");
            actions.append(meta,stop,detail);
            row.append(head,actions,command);
            item={row,apply(task){
              this.task=task;
              command.textContent=task.command||"";
              command.hidden=!task.command;
              state.textContent=taskStatus(task);
              state.dataset.state=task.unavailable?"unknown":task.exitCode&&task.state==="exited"?"failed":task.state;
              stop.hidden=endedTask(task);
              stop.disabled=!!this.cancelling||task.state==="stopping"||task.unavailable;
            }};
            taskRows.set(t.id,item);
          }
          item.apply(t);
          if(backgroundBody.children[index]!==item.row)backgroundBody.insertBefore(item.row,backgroundBody.children[index]||null);
        }
      }catch{
        if(backgroundRequest===pending){taskRows.clear();backgroundBody.replaceChildren();note(backgroundBody,error);}
      }finally{if(backgroundRequest===pending)backgroundRequest=null;}
    }
    function presentTaskDialog(dialog){
      taskDialog=dialog;
      dialog.addEventListener("click",e=>{
        if(e.target!==dialog)return;
        const r=dialog.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
      });
      dialog.addEventListener("close",()=>{
        dialog.remove();
        if(taskDialog===dialog)taskDialog=null;
      },{once:true});
      document.body.append(dialog);
      dialog.showModal();
    }
    function confirmStop(item){
      if(taskDialog?.open||item.cancelling)return;
      const {id,command}=item.task;
      const dialog=element("dialog","ce-wb ce-wb-stop-confirm");
      const heading=element("h2","",zhTasks?"停止这个任务？":"Stop this task?");
      heading.id="ce-stop-heading";
      dialog.setAttribute("aria-labelledby",heading.id);
      const context=element("div","ce-task-meta",taskTitle(item.task)+" · "+id.slice(0,8));
      const preview=element("code","ce-wb-background-command",command);
      preview.id="ce-stop-command";
      dialog.setAttribute("aria-describedby",preview.id);
      const actions=element("div","ce-stop-actions");
      const cancel=button(zhTasks?"取消":"Cancel",()=>dialog.close(),null,"stop-cancel");
      cancel.autofocus=true;
      const confirm=button(zhTasks?"停止任务":"Stop task",async()=>{
        if(!dialog.open||item.cancelling)return;
        dialog.close();
        if(taskRows.get(id)!==item||endedTask(item.task)||item.task.state==="stopping"||item.task.unavailable)return;
        item.cancelling=true;
        item.apply(item.task);
        try{
          const result=await api("background-tasks",{id,threadId,action:"cancel"});
          if(!endedTask(item.task))item.apply(result);
        }catch{
          notify(zhTasks?"未能停止，请核对任务状态":"Could not stop task");
        }finally{
          item.cancelling=false;
          item.apply(item.task);
        }
      },null,"stop-apply");
      actions.append(cancel,confirm);
      dialog.append(heading,context,preview,actions);
      presentTaskDialog(dialog);
    }
    window.__ceReceiptOutput=(id,thread,row)=>{
      if(thread&&threadId&&thread!==threadId)return;
      showBackgroundDetail(row||{id},thread);
    };
    function showBackgroundDetail(task,origin=threadId){
      if(taskDialog?.open)return;
      const dialog=element("dialog","ce-wb ce-wb-background-detail");
      const head=element("div","ce-wb-background-detail-head");
      const title=element("strong","",taskTitle(task));
      title.id="ce-task-heading";
      dialog.setAttribute("aria-labelledby",title.id);
      const close=button(zhTasks?"关闭":"Close",()=>dialog.close(),"close","icon");
      head.append(title,close);
      const transcript=element("div","ce-task-transcript");
      transcript.tabIndex=0;
      const command=element("code","ce-wb-background-command",task.command?"$ "+task.command:"");
      command.hidden=!task.command;
      const label=element("div","ce-task-output-label",zhTasks?"输出":"Output");
      const output=element("pre","ce-wb-background-output");
      const stdout=document.createTextNode(""),stderr=element("span","ce-task-error");
      output.append(stdout,stderr);
      const hint=element("div","ce-task-meta",zhTasks?"正在读取…":"Loading…");
      transcript.append(command,label,output,hint);
      const status=element("div","ce-task-footer",taskStatus(task));
      status.setAttribute("role","status");
      dialog.append(head,transcript,status);
      let timer,cursor;
      const controller=new AbortController();
      dialog.addEventListener("close",()=>{
        clearTimeout(timer);controller.abort();
      },{once:true});
      presentTaskDialog(dialog);
      async function read(){
        if(!dialog.open)return;
        let wait=320;
        try{
          if(document.hidden){timer=setTimeout(read,800);return;}
          const data=await api("background-tasks",{action:"output",id:task.id,threadId:origin,cursor},controller.signal);
          if(!dialog.open)return;
          if(data.command&&command.textContent!=="$ "+data.command){
            command.textContent="$ "+data.command;
            command.hidden=false;
          }
          if(!data.unchanged){
            const following=cursor!=null&&transcript.scrollHeight-transcript.clientHeight-transcript.scrollTop<24;
            const out=data.stdout||"",err=data.stderr||"";
            if(out!==stdout.data){
              if(out.startsWith(stdout.data))stdout.appendData(out.slice(stdout.length));
              else stdout.data=out;
            }
            const error=out&&err&&!out.endsWith("\n")?"\n"+err:err;
            if(stderr.textContent!==error)stderr.textContent=error;
            const omitted=data.outRange?.omittedFrom!=null||data.errRange?.omittedFrom!=null;
            label.textContent=omitted?(zhTasks?"输出 · 首尾各 40 KB":"Output · First and last 40 KB"):(zhTasks?"输出":"Output");
            if(following)transcript.scrollTop=transcript.scrollHeight;
          }
          hint.hidden=!!(stdout.length||stderr.textContent);
          if(data.outputUnavailable)hint.textContent=zhTasks?"这条任务没有留下可恢复的输出":"No saved output for this task";
          else if(!hint.hidden)hint.textContent=endedTask(data)?(zhTasks?"命令未产生输出":"No output"):(zhTasks?"等待输出…":"Waiting for output…");
          status.textContent=taskStatus(data)+" · "+(task.environment==="ssh"&&(task.target||task.host)?(task.target||task.host)+" · ":"")+task.id.slice(0,8);
          cursor=data.cursor;
          if(endedTask(data))return;
        }catch{
          if(!dialog.open)return;
          if(endedTask(task)){
            hint.hidden=false;
            hint.textContent=zhTasks?"暂时无法读取，请重新打开":"Could not load output. Reopen to retry.";
            return;
          }
          hint.hidden=true;
          status.textContent=zhTasks?"输出暂不可用，正在重连":"Reconnecting";wait=1500;
        }
        timer=setTimeout(read,wait);
      }
      read();
    }

    // Drawer visibility does not own a side chat. Its lifetime is tied to the
    // parent thread and the current WebView, never to localStorage or the list.
    const sideChats = new Map();
    const trSide = (zh, en, ar) => locale === "zh" ? zh : locale === "ar" ? ar : en;
    async function rpc(method, params) {
      if (!window.__ceSideRequest) throw Error(trSide("正在连接会话，请稍后重试。","Connecting. Try again shortly.","جارٍ الاتصال. أعد المحاولة لاحقًا."));
      return window.__ceSideRequest(method, params);
    }

    // Read the current in-memory turn first. A later page may already contain more output.
    async function snapshotParent(parentId, bridge, force=false) {
      let cached;
      try {
        cached = await bridge.history(parentId,force).catch(() => null);
        let single;
        let turns = cached?.turns?.slice(-2).reverse();
        const recent=async()=>{
          // thread/read returns oldest first. Complete live history can precede the rollout.
          const read=async()=>{
            const all=(await rpc("thread/read",{threadId:parentId,includeTurns:true}))?.thread?.turns;
            if(!Array.isArray(all)||!all.length)throw Error("Missing conversation history");
            return {data:all.slice(-2).reverse(),nextCursor:all.length>2?"more":null};
          };
          if(force){
            try{return await read();}catch{}
          }
          try{
            const page=await rpc("thread/turns/list",{
              threadId:parentId,limit:2,sortDirection:"desc",itemsView:"full",deferImages:false
            });
            if(!Array.isArray(page?.data))throw Error("Missing turns");
            if(page.data.length||cached?.isComplete)return page;
            return await read();
          }catch(failure){
            if(cached?.isComplete&&turns?.length)return {data:turns};
            if(!force)return read();
            throw failure;
          }
        };

        if (force||!turns?.length||turns.length===1&&(!cached.isComplete||turns[0].status!=="inProgress")) {
          const page=await recent();
          const id=turn=>turn?.turnId??turn?.id;
          if(!Array.isArray(page.data))throw Error(error);
          const disk=page.data, head=turns?.[0];
          const same=(a,b)=>!!id(a)&&id(a)===id(b);
          const populated=t=>t?.items?.length||t?.params?.input?.length;
          if (!head) turns=disk;
          else if (same(head,disk[0])) {
            const keep=head.status==="inProgress"||(!populated(disk[0])&&populated(head));
            turns=[keep?head:disk[0], ...(disk.length>1?disk.slice(1):turns.slice(1))];
          } else if (head.status==="inProgress" && (!disk.length||!cached.isComplete)) {
            // The live turn can precede its rollout, including during a page load.
            if (!disk.length&&!cached.isComplete&&turns.length===1) throw Error(error);
            if (disk.length) turns=[head,disk[0]];
          } else if (force && disk.length && head.status!=="inProgress") turns=disk;
          else {
            const fresh=await bridge.history(parentId,true);
            try {
              const recent=fresh?.turns?.slice(-2).reverse();
              if(!recent?.length)throw Error(error);
              if(same(recent[0],disk[0]))turns=[recent[0],...disk.slice(1)];
              else if(fresh.isComplete&&recent[0].status==="inProgress")turns=recent;
              else if(disk.length&&recent[0].status!=="inProgress")turns=disk;
              else if(fresh.isComplete&&!disk.length)turns=recent;
              else throw Error(error);
            } finally {fresh?.[Symbol.dispose]?.();}
          }
          if(turns.length===1&&!page.nextCursor)single=turns[0];
        }
        const latest = turns[0];
        if (!latest) throw Error(trSide("请先在主对话发送一条消息。","Send a message in the main chat first.","أرسل رسالة أولاً."));
        const active = latest.status === "inProgress";
        const boundary = active ? turns[1] : latest;
        const lastTurnId = boundary?.turnId ?? boundary?.id;
        if (boundary && !lastTurnId) throw Error(error);
        const prefix=active?[...window.__ceSideHistory.messages(latest)]:[];
        if(active&&!prefix.length)throw Error(error);
        if(!lastTurnId)return {lastTurnId,prefix,seed:prefix};
        if(single && Array.isArray(single.items) && !single.items.length && !single.params?.input?.length)
          throw Error(error);
        // A complete one-turn thread can be resumed without a persisted
        // fork point. Keep lastTurnId separately for Save as conversation.
        if(!active&&single&&(single.turnId??single.id)===lastTurnId&&
           Array.isArray(single.items)&&single.itemsView!=="notLoaded"&&!single.itemsPagination?.metadataItemIds?.length&&
           (single.params?.input?.length||single.items.some(i=>i.type==="userMessage"))){
          // Preserve native fork handling for unsupported attachment formats.
          let seed;
          try{seed=Array.from(window.__ceSideHistory.messages(single));}
          catch{return {lastTurnId,prefix};}
          if(seed.some(m=>m.role==="user"))return {lastTurnId,prefix,seed};
        }
        return {lastTurnId,prefix};
      } finally {
        cached?.[Symbol.dispose]?.();
      }
    }

    async function saveBase(parentId, lastTurnId, settings) {
      const params = {model:settings?.model, cwd:settings?.cwd, ephemeral:false, threadSource:"user"};
      if (!lastTurnId) return rpc("thread/start", params);
      Object.assign(params, {threadId:parentId, lastTurnId, excludeTurns:true});
      try {
        return await rpc("thread/fork", params);
      } catch (e) {
        if (!window.__ceRecoverFork || !/rollout path|codex home directory|no rollout found|missing rollout/i.test(e?.message ?? e)) throw e;
        return window.__ceRecoverFork(params, rpc);
      }
    }

    // React may mount the route after the user opened the drawer, or remount
    // it on return from another thread. Reattach the same child in either case.
    window.__ceSideMounted = (id, bridge) => sideChats.get(id)?.connect(bridge);

    function startSideChat() {
      const parentId = threadId;
      const existing = sideChats.get(parentId);
      if (existing) {
        if (existing.view.parentNode !== chatBody) chatBody.replaceChildren(existing.view);
        existing.connect(window.__ceNativeSide?.get(parentId));
        return;
      }
      chatBody.replaceChildren();
      if (!parentId) return note(chatBody, locale === "zh" ? "先打开一个本地会话，再从这里追问。" : openThread);
      const view = element("div", "ce-side-view");
      const header = element("div", "ce-side-heading");
      const save = button(trSide("存为对话","Save as chat","حفظ كمحادثة"), persist, null, "side-action");
      const discard = button(trSide("丢弃对话","Discard","تجاهل"), dispose, null, "side-action");
      const status = element("div", "ce-side-status", loading);
      status.setAttribute("role", "status");
      const slot = element("div", "ce-side-native");
      header.hidden=true;
      save.disabled = true;
      header.append(discard, save);
      view.append(header, status, slot);
      chatBody.append(view);
      let stage="connect",retries=0,ready=false,refresh=false;
      const staleTurn=e=>/(?:last.?turn|turn id|turn boundary|turn with id|fork point|turn).{0,120}(?:not found|missing|does not exist|unknown|stale|invalid)|(?:unknown|invalid|missing|stale) (?:last.?turn|turn id|turn boundary)|history (?:is )?not loaded/i.test(String(e?.message||e));
      const stages={
        connect:["主对话连接失败","Connection unavailable"],history:["无法读取主对话历史","History unavailable"],
        create:["无法创建临时会话","Cannot start a side chat"],inject:["无法载入当前轮次","Cannot load the current turn"],
        context:["主对话的工作区尚未就绪","Workspace not ready"],
        instructions:["未能加载当前项目的对话指令","Project instructions unavailable"],
        fork:["无法创建侧聊，重试将重新读取对话记录","Could not create a side chat. Retry to refresh the conversation."],
        boundary:["主对话轮次已变化，请重新打开主对话后重试","Turn changed. Reopen the conversation and retry."],
        invalid:["临时会话信息不完整","Incomplete side chat response"],
        sync:["临时会话同步失败，重试将继续使用此会话","Side chat sync failed. Retry to reconnect."],
        mount:["侧聊界面加载失败","Side chat view unavailable"]
      };
      const report = e => {
        const code=Number.isInteger(e?.code)?e.code:null;
        console.warn("side-chat",stage,e?.name||"Error",code,{parent:!!parentId,boundary:!!snapshot?.lastTurnId,child:!!chat.id,retries});
        const msg = String(e?.message || e || "");
        status.textContent = /^[\u4e00-\u9fff]/.test(msg) && !msg.includes("/") && msg!=="无法加载，请重试。" ? msg
          : saving ? trSide("另存失败，临时会话已保留，请重试。","Could not save. The side chat is still here.","تعذر الحفظ.")
          : trSide(...stages[stage],"تعذر تحميل المحادثة، حاول مجدداً.")+(code===null?"":" ("+code+")");
      };
      const retryButton = action => button(trSide("重试","Retry","إعادة المحاولة"), action, null, "side-action");
      const chat = {parentId, view, slot, loading, connect, id:null, attempt:0, report(e) {
        report(e);
        status.append(retryButton(() => {
          status.textContent = "";
          chat.attempt++;
          bridge.mount({...chat});
        }));
      }};
      const current = () => sideChats.get(parentId) === chat;
      sideChats.set(parentId, chat);
      let opening = false, saving = false, bridge, snapshot, source;
      let waitTimer;
      const starting=()=>performance.now()<45000 && threadId===parentId && !chat.id;
      connect(window.__ceNativeSide?.get(parentId));

      async function connect(route) {
        clearTimeout(waitTimer);
        if (!route) {
          waitTimer = setTimeout(() => {
            if (!current() || opening || ready) return;
            const mounted = window.__ceNativeSide?.get(parentId);
            if (mounted || starting()) return connect(mounted);
            report(trSide("主对话尚未就绪。","Main chat not ready.","المحادثة غير جاهزة."));
            status.append(retryButton(() => connect(window.__ceNativeSide?.get(parentId))));
          }, 8000);
          status.textContent = trSide("正在等待主对话加载…","Waiting for the conversation…","بانتظار تحميل المحادثة…");
          return;
        }
        bridge = route;
        if (opening) return;
        if (ready) return bridge.mount({...chat});
        opening = true;
        status.textContent = loading;
        try {
          stage="history";
          source ??= Promise.race([
            Promise.resolve().then(()=>window.__ceSourceSettings?.(parentId)).catch(()=>null),
            new Promise(resolve=>setTimeout(resolve,2500,null))
          ]);
          // History can return an empty placeholder before the first hydration completes.
          snapshot ??= await snapshotParent(parentId, bridge, refresh);
          if(!chat.id&&bridge!==window.__ceNativeSide?.get(parentId))
            throw Object.assign(Error("Route changed"),{ceStage:"context"});
          if (!current()) return;
          stage="create";
          if(!chat.id){
            const parent=await source;
            if(!current())return;
            const child=await bridge.create(snapshot,{...parent,direct:refresh});
            stage="invalid";
            if(!child?.conversationId||child.conversationId===parentId||
              child.hostId!=="local"||child.persistent!==false)throw Error("Invalid child");
            chat.id=child.conversationId;
            if(child.prefixIncluded)chat.remaining=[];
            if(!current())return release();
            chat.sync=child.creation?.firstTurn?.status==="not-started";
          }
          if(chat.sync){
            stage="sync";
            const cache=await bridge.history(chat.id,true);
            try{
              if(!cache||!Array.isArray(cache.turns))throw Error("Sync failed");
              chat.sync=false;
            }finally{cache?.[Symbol.dispose]?.();}
            if(!current())return;
          }
          stage="inject";
          chat.remaining??=Array.from(window.__ceSideHistory.batches([],snapshot.prefix));
          while(chat.remaining.length){
            await rpc("thread/inject_items",{threadId:chat.id,items:chat.remaining[0]});
            chat.remaining.shift();
            if(!current())return;
          }
          stage="mount";
          status.textContent="";
          bridge.mount({...chat});
          header.hidden=false;save.disabled=false;ready=true;
        } catch (e) {
          if (!current()) return;
          if(!chat.id){
            if(Object.hasOwn(stages,e?.ceStage))stage=e.ceStage;
            snapshot=source=null;
          }
          const stale=!chat.id&&stage==="fork"&&staleTurn(e);
          const resync=stale&&!refresh;
          if(stale){stage="boundary";refresh=true;}
          if(!chat.id&&stage==="fork"&&!stale&&/history|not loaded|not ready|not initialized/i.test(String(e?.message||e))){stage="history";refresh=true;}
          header.hidden=!chat.id;
          const retry=()=>connect(window.__ceNativeSide?.get(parentId));
          const preparing=starting()&&(stage==="history"||stage==="context");
          if(preparing||resync||((stage==="history"||stage==="connect"||stage==="context"||stage==="sync")&&retries<2)){
            if(preparing)refresh=true;
            retries++;
            status.textContent=stage==="sync"?trSide("正在重新连接侧聊…","Reconnecting…","جارٍ الاتصال…"):
              trSide("正在同步主对话…","Syncing conversation…","جارٍ المزامنة…");
            waitTimer=setTimeout(()=>{if(current()&&threadId===parentId)retry();},Math.min(3000,350*retries));
            return;
          }
          report(e);
          status.append(retryButton(()=>{retries=0;refresh=!chat.id;retry();}));
        } finally {
          opening = false;
        }
      }

      async function release() {
        if (!chat.id) return;
        try { await bridge.discard(chat.id); }
        catch (e) { await rpc("thread/unsubscribe",{threadId:chat.id}).catch(() => showError(e)); }
      }

      function dispose() {
        if (!current() || saving) return;
        sideChats.delete(parentId);
        clearTimeout(waitTimer);
        bridge?.mount(null);
        void release();
        if (chatBody.contains(view)) {
          view.remove();
          if (tool === "chat") setTool(null);
        }
      }

      async function persist() {
        if (!current() || save.disabled || !chat.id) return;
        saving = save.disabled = discard.disabled = slot.inert = true;
        status.textContent = loading;
        let history;
        try {
          history = await bridge.history(chat.id,true);
          if (!history?.isComplete) throw Error(trSide("侧聊历史仍在加载，请稍后重试。","History still loading.","السجل قيد التحميل."));
          const turns = history?.turns;
          const settings = await window.__ceSourceSettings(chat.id).catch(() => null);
          if (settings?.inProgress || turns?.some(t => t.status === "inProgress")) {
            throw Error(trSide("请等回复完成后再保存。","Wait for the reply before saving.","انتظر اكتمال الرد قبل الحفظ."));
          }
          const items = turns.flatMap(turn => [...window.__ceSideHistory.messages(turn)]);
          if (!items.length) throw Error(trSide("还没有可保存的消息。","No messages to save yet.","لا توجد رسائل لحفظها."));
          const chunks = window.__ceSideHistory.batches([], [...snapshot.prefix, ...items]);
          const parent = await source;
          const result = await saveBase(parentId, snapshot.lastTurnId, settings || parent);
          const savedId = result.thread?.id;
          if (!savedId || savedId === parentId || savedId === chat.id || result.thread.ephemeral) throw Error(error);
          try {
            for (const part of chunks) await rpc("thread/inject_items",{threadId:savedId, items:part});
          } catch (cause) {
            await rpc("thread/archive",{threadId:savedId});
            throw cause;
          }
          const name = items.find(i => i.role === "user")?.content.find(i => i.text)?.text.split("\n")[0] || parent?.title || untitled;
          saving = false;
          dispose();
          await rpc("thread/name/set",{threadId:savedId,name:sideChat + " · " + name}).catch(showError);
          await loadSessions();
          if (threadId === parentId && !right.outer.inert && rightView === "tools" && !tool) {
            closeDrawer("right");
            navigate("/local/" + savedId);
          }
        } catch (e) {
          report(e);
        } finally {
          saving = save.disabled = discard.disabled = slot.inert = false;
          history?.[Symbol.dispose]?.();
        }
      }
    }

    function setTool(kind, refresh = true) {
      if(tool!==kind)window.__ceClearSelection?.(right.outer);
      if (!kind && rightView==="tools") kind="files";
      if (kind !== "terminal") terminalRequest = "";
      tool = kind;
      toolButtons.terminal.setAttribute("aria-pressed", String(kind === "terminal"));
      if (kind === "terminal") whenWorkspaceReady(true).then(ok => {
        if (ok) layoutTerminal();
        else if (tool === "terminal") showError();
      });
      toolButtons.files.setAttribute("aria-pressed", String(kind === "files"));
      toolButtons.chat.setAttribute("aria-pressed", String(kind === "chat"));
      updatePanels();
      if (refresh && kind === "files") { if(explorer.hasPreview()) explorer.resume(); else void refreshFiles(); }
      if (kind === "chat") startSideChat();
    }

    function handleMessage(event) {
      if (event.source && event.source !== window) return;
      if (event.origin !== location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "navigate-to-route") onRoute(msg.path);
      if (msg.type === "mcp-notification" && (!msg.hostId || msg.hostId === "local")) {
        const id = msg.params?.threadId || msg.params?.thread?.id;
        if(msg.method==="thread/started" && msg.params?.thread) {
          rememberThread(msg.params.thread);
          if(id===threadId) loadAncestors(routeRevision);
        }
        const state = msg.method === "thread/status/changed" ? msg.params?.status?.type : null;
        if (id) {
          const {item,turn}=msg.params;
          const at=msg.params.timestamp??Date.now();
          if (msg.method==="turn/started") activity(id,turn?.startedAt??at);
          if (msg.method==="turn/completed") activity(id,turn?.completedAt??at);
          if ((msg.method==="item/agentMessage/delta" && msg.params.delta) ||
              (msg.method==="item/completed" && ["userMessage","agentMessage"].includes(item?.type))) activity(id,at);
        }
        if (id && (msg.method === "turn/started" || state === "active")) live.add(id);
        else if (id && (["turn/completed","thread/closed"].includes(msg.method) ||
          ["idle","notLoaded","systemError"].includes(state))) {
          live.delete(id);
          if (id!==threadId && (msg.method==="turn/completed"||state==="idle")) considerIdle(id);
        }
        else if (msg.method !== "thread/started") return;
        if (!left.outer.inert) paintRunning();
      }
      if (msg.type === "mcp-notification" && msg.method === "thread/started") {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => { if (!left.outer.inert) loadSessions(); }, 500);
      }
    }
    api("running").then(({previous})=>{
      if (!previous || localStorage.getItem("ce:last-interruption")===String(previous)) return;
      localStorage.setItem("ce:last-interruption",String(previous));
      notify(locale==="zh" ? "上次退出时有任务运行，请检查聊天或自动化记录，未自动重试" :
        "A task may have stopped. Check chats or automation history. No automatic retry.");
    }).catch(()=>{});
    bindEdges();
    window.addEventListener("message", handleMessage);
    window.addEventListener("ce:route-ready",()=>{
      const active=root.dataset.ceActiveThread;
      if(active!==undefined) setThread(UUID.test(active)?active.toLowerCase():null);
    });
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
      if(event.key==="Escape"&&taskDialog?.open){event.preventDefault();taskDialog.close();return;}
      if (event.key !== "Escape" || event.defaultPrevented || modalOpen() || document.querySelector(".ce-fx-confirm[open],.ce-fx-menu[open]") || wide.matches || !drawer) return;
      if (!chatActions.cancel()) closeDrawer();
      event.preventDefault();
    });

    return {
      sync,
      fromStartup(target) {
        if (target === "list") {
          if (left.outer.inert) activate("left");
        } else if (target === "new") {
          if (threadId) return createSession(workspace);
          root.querySelector('[data-codex-composer="true"]')?.focus();
        } else if (typeof target === "string" && UUID.test(target)) {
          return openSession(target);
        }
      },
      pages, validPage, resumeProtectedChat,
      savePages(entries) {
        if (!entries.every(validPage)) return false;
        try { localStorage.setItem(pageKey, JSON.stringify(entries)); }
        catch { return false; }
        renderSessions();
        return true;
      },
      closeIfOpen() {
        if(cancelDrawerMotion()&&!drawer)return true;
        if(explorer.dismiss())return true;
        if(taskDialog?.open){taskDialog.close();return true;}
        if (!drawer) return false;
        return closeDrawer();
      },
      setWorkspace: updateWorkspace,
      onRoute,
      cancelExit:explorer.cancelExit,
      systemBack() {
        if(cancelDrawerMotion()&&!drawer)return;
        if(explorer.dismiss())return true;
        if(taskDialog?.open){taskDialog.close();return true;}
        if (chatActions.cancel()) return;
        if (drawer || rightView) {
          if (rightView === "tools" && tool) {
            if (tool==="files") { if (!explorer.back()) closeDrawer("right"); }
            else setTool("files");
          } else closeDrawer(rightView ? "right" : "left");
          return;
        }
        const route = root.dataset.ceRoute || location.hash.slice(1).split("?")[0] || location.pathname;
        const home = ["/","/index.html","/extension/panel/new"].includes(route);
        if (threadId || !home) {
          backFromThread();
          return;
        }
        return "home";
      },
      onBack() {
        if(explorer.dismiss()){if(backEntry)options.pushBack();return true;}
        if(taskDialog?.open){
          taskDialog.close();
          if(backEntry)options.pushBack();
          return true;
        }
        if (!backEntry) return false;
        if(right.outer.classList.contains("ce-terminal-full")){terminalFull(false);options.pushBack();return true;}
        if (browser?.back() || chatActions.cancel()) { options.pushBack(); return true; }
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
