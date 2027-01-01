"""Touch controls and local effort preferences for the pinned webview."""

COMPOSER = "assets/async/414724.075ac7fbda.js"
REQUEST = "assets/async/464700.bf396f744a.js"
SETTINGS = "assets/async/143703.2fa8bae4ad.js"
SETTINGS_NAV = "assets/async/658077.6d785183fb.js"
CATALOG = "assets/async/237775.9484e01d50.js"
NAVIGATION = "assets/async/759087.afcfe3ad43.js"
MENU = "assets/async/210724.31be726c49.js"
MESSAGE = "assets/async/290654.30ac3e3cbb.js"
TURNS = "assets/async/43646.9a5b669128.js"
ASSETS = (TURNS, MESSAGE, COMPOSER, REQUEST, SETTINGS, SETTINGS_NAV, CATALOG, NAVIGATION, MENU)

# The dropdown owns its trigger, focus trap and post-close command queue.
APPEARANCE = br"""
function CePreferences({input=false,searchTargetId}) {
  const [,refresh]=f.useReducer(v=>v+1,0);
  f.useEffect(()=>{
    window.addEventListener("ce:preferences",refresh);
    return ()=>window.removeEventListener("ce:preferences",refresh);
  },[]);
  const {groups,preview,reset,change}=window.__ceAppearanceRows(input);
  f.useEffect(()=>{
    if(!searchTargetId)return;
    const name=/code/.test(searchTargetId)?"codeSize":/font/.test(searchTargetId)?"size":/motion/.test(searchTargetId)?"motion":"theme";
    document.getElementById("ce-pref-"+name)?.scrollIntoView({block:"center"});
  },[searchTargetId]);
  const row=({name,label,value,values})=>{
    const triggerButton=(0,n.jsx)(eg.v,{children:values.find(([id])=>id===value)?.[1]??value});
    const control=(0,n.jsx)(L.A,{align:"end",triggerButton,children:values.map(([id,text])=>
      (0,n.jsx)(L.m.Item,{rightIconAsset:id===value?o.G:void 0,onSelect:()=>change(name,id),children:text},id))});
    return (0,n.jsx)(w.G,{entry:{id:"ce-pref-"+name,title:{localizedText:label}},control},name);
  };
  return (0,n.jsxs)(er.X.Content,{className:"ce-appearance",children:[
    !input&&(0,n.jsxs)("div",{className:"ce-type-preview",children:[
      (0,n.jsx)("strong",{children:preview[0]}),(0,n.jsx)("p",{children:preview[1]}),(0,n.jsx)("code",{children:"let n = 1;"})]}),
    ...groups.map(({title,rows})=>(0,n.jsxs)(er.X,{children:[
      (0,n.jsx)(er.X.Header,{title}),(0,n.jsx)(er.X.Content,{children:(0,n.jsx)(B.t,{children:rows.map(row)})})
    ]},title)),
    !input&&(0,n.jsx)(T.$,{color:"ghost",onClick:()=>change("reset"),children:reset})
  ]});
}
"""

MENU_LEVEL = br"""
function ceMenuGlyph(item) {
  if (item.icon && item.id!=="delete-thread") return item.icon;
  const paths={
    "ce-settings":"M10 3h4l.5 2.2 2 1.1 2.2-.6 2 3.5-1.6 1.7v2.2l1.6 1.7-2 3.5-2.2-.6-2 1.1L14 21h-4l-.5-2.2-2-1.1-2.2.6-2-3.5 1.6-1.7v-2.2L3.3 9.2l2-3.5 2.2.6 2-1.1Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    "sort":"M4 5h12M4 12h8M4 19h5M18 10v10m-3-3 3 3 3-3",
    "delete-thread":"M4 7H20M9 7V4H15V7M6 7L7 20H17L18 7M10 11V16M14 11V16",
    "select":"M4 4H20V20H4ZM8 12L11 15L16 9",
    "move-thread-to-project":"M3 5H10L12 8H21V19H3Z",
    "move-to-custom-section":"M4 6H20M4 12H13M4 18H13M17 10L21 14L17 18M13 14H21",
    "share-thread":"M5 12V20H19V12M12 15V3M7 8L12 3L17 8",
    "pin-thread":"M7 4H17L16 6V12L19 15H5L8 12V6ZM12 15V21",
    "unpin-thread":"M4 4L20 20M9 4H17L16 6V11M8 9V12L5 15H15M12 15V21",
    "fork":"M6 3V21M6 16Q18 16 18 5M14 8L18 4L22 8"
  };
  const path=paths[item.id];
  return path?(0,r.jsx)("svg",{"data-ce-action":item.id,width:18,height:18,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",
    strokeWidth:1.7,strokeLinejoin:"round",strokeLinecap:"round",children:(0,r.jsx)("path",{d:path})}):void 0;
}
function CeMenuLevel({items, render}) {
  const [path,setPath]=s.useState([]);
  const head=s.useRef(null);
  const page=path.at(-1);
  s.useLayoutEffect(()=>{
    if (!page) return;
    const back=()=>{setPath(p=>p.slice(0,-1));return true};
    const escape=e=>{
      if (e.key==="Escape" || e.key==="ArrowLeft") {
        e.preventDefault();
        e.stopImmediatePropagation();
        back();
      }
    };
    window.__ceMenuBack=back;
    window.addEventListener("keydown",escape,true);
    const menu=head.current?.closest('[role="menu"]');
    if (menu) {
      menu.scrollTop=0;
      menu.querySelector('[role="menuitem"]')?.focus({preventScroll:true});
    }
    return ()=>{
      window.removeEventListener("keydown",escape,true);
      if (window.__ceMenuBack===back) delete window.__ceMenuBack;
    };
  },[page]);
  if (!page) return render(items,child=>setPath([child]));
  return (0,r.jsxs)(r.Fragment,{children:[
    (0,r.jsx)(b.m.Item,{onSelect:e=>{e.preventDefault();setPath(path.slice(0,-1))},
      children:(0,r.jsxs)("span",{ref:head,className:"ce-menu-back",children:["\u2039 ",I(page)]})}),
    (0,r.jsx)(b.m.Separator,{}),
    render(page.submenu,child=>setPath([...path,child]))
  ]});
}
"""


USAGE = b"""
function CeUsage({children, content, label}) {
  const anchor = m.useRef(null);
  const panel = m.useRef(null);
  const [open, set] = m.useState(false);
  const id = m.useId();
  m.useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const box = anchor.current.getBoundingClientRect(), tip = panel.current;
      tip.style.left = Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,
        box.left + box.width/2 - tip.offsetWidth/2))+"px";
      tip.style.top = (box.top > tip.offsetHeight+12 ?
        box.top-tip.offsetHeight-6 : box.bottom+6)+"px";
    };
    const close = e => {
      if (!anchor.current.contains(e.target) && !panel.current.contains(e.target)) set(false);
    };
    const escape = e => { if (e.key === "Escape") set(false); };
    position();
    window.addEventListener("resize",position);
    document.addEventListener("pointerdown",close,true);
    document.addEventListener("keydown",escape,true);
    document.addEventListener("scroll",close,true);
    return () => {
      window.removeEventListener("resize",position);
      document.removeEventListener("pointerdown",close,true);
      document.removeEventListener("keydown",escape,true);
      document.removeEventListener("scroll",close,true);
    };
  },[open,content]);
  return (0,o.jsxs)(o.Fragment,{children:[
    (0,o.jsx)("button",{ref:anchor,type:"button","aria-label":label,
      "aria-expanded":open,"aria-describedby":open?id:undefined,
      className:"inline-flex items-center justify-center",
      style:{minWidth:28,minHeight:28,touchAction:"manipulation"},
      onClick:e=>{e.stopPropagation();set(v=>!v)}, children}),
    open && n("vuOj").createPortal((0,o.jsx)("div",{id,ref:panel,role:"tooltip",
      style:{position:"fixed",zIndex:2147483646,background:"var(--ce-bg-primary)",color:"var(--ce-fg-primary)",
        fontSize:12,lineHeight:1.45,padding:"9px 12px",borderRadius:12,
        boxShadow:"0 3px 16px #0003"},children:content}),document.body)
  ]});
}
"""

# Q3tq is shared by settings, the slash commands and the official model pickers.
# The settings panel may live in a same-origin subframe.
PREF = b"""
const ceKey = "ce:android:persistent";
const cePersistent = r.E(p.u, scope => {
  const read = () => localStorage.getItem(ceKey) === "1";
  const enabled = scope.signal$(null,read());
  window.addEventListener("storage", e => {
    if (e.key === ceKey || e.key === null) enabled.set(read());
  });
  window.addEventListener(ceKey, () => enabled.set(read()));
  return enabled;
});
function ceLevels(levels, enabled) {
  const result = new Set(levels);
  if (enabled) result.add("persistent");
  else result.delete("persistent");
  return result;
}
"""

CODE_FOLD = br"""
function CeFold({content,style}) {
  const [closed,toggle]=l.useState(false);
  const button=l.useRef(null);
  const zh=String(window.__CE_HOST_LOCALE__||document.documentElement.lang).startsWith("zh");
  const lines=typeof content==="string"?content.split(/\r\n?|\n/,11):[];
  const usable=lines.length>10;
  const label=closed?(zh?"\u5c55\u5f00\u5168\u90e8":"Expand all"):(zh?"\u6536\u8d77\u5230 10 \u884c":"Show 10 lines");
  l.useLayoutEffect(()=>{
    if (!closed || !usable) return;
    const root=button.current?.closest("[data-code-block]");
    const source=root?.querySelector("[data-code-block-source]");
    if (!source || source.hidden) return;
    const old=source.style.display;
    const compact=document.createElement("div");
    compact.className="ce-fold-source";
    compact.dataset.markdownCopy="exclude";
    const pre=document.createElement("pre");
    pre.textContent=lines.slice(0,10).join("\n");
    const expand=document.createElement("button");
    expand.type="button";
    expand.textContent=label;
    expand.onclick=()=>toggle(false);
    compact.append(pre,expand);
    source.style.display="none";
    source.after(compact);
    return ()=>{source.style.display=old;compact.remove();};
  },[closed,usable,content,label]);
  if (!usable) return null;
  return (0,r.jsx)(h.$,{ref:button,color:style.color,size:style.size,uniform:style.uniform,title:label,
    "aria-label":label,"aria-expanded":!closed,onClick:()=>toggle(v=>!v),
    children:(0,r.jsx)("svg",{width:16,height:16,viewBox:"0 0 16 16",fill:"none",stroke:"currentColor",strokeWidth:1.5,
      strokeLinecap:"round",strokeLinejoin:"round",children:(0,r.jsx)("path",{d:closed?"M3 6l5 5 5-5":"M3 10l5-5 5 5"})})});
}
"""

# Use the settings navigation's own row and icon sizing in both grouped and flat layouts.
LINUX_NAV = br"""
const ceGroup=s.find(group=>group.key==="integrations")??s.find(group=>group.key==="app")??s[0];
const ceLabel=/^zh([-_]|$)/i.test(window.__CE_HOST_LOCALE__||document.documentElement.lang||navigator.language)
  ?"Linux \u6c99\u76d2":"Linux sandbox";
const ceLinux=window.__CE_IS_SUBPANEL__&&(0,i.jsx)(L.m,{
  content:ceLabel,side:"right",sideOffset:12,disabled:!tj,
  children:(0,i.jsx)(ed.j,{
    "data-ce-linux":"", "data-settings-panel-slug":e7?"ce-linux":void 0,
    "aria-label":ceLabel, label:ceLabel, hideLabel:e$?tj:void 0, weightClassName:"font-normal",
    icon:(0,i.jsxs)("svg",{className:"icon-xs browser:icon-base",viewBox:"0 0 16 16",
      fill:"none",stroke:"currentColor",strokeWidth:1.15,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true,
      children:[(0,i.jsx)("rect",{x:1.5,y:2,width:13,height:12,rx:2.75}),
        (0,i.jsx)("path",{d:"m4.5 5.75 2.25 2.2-2.25 2.2M8.5 10.25h3"})]}),
    onClick:()=>window.parent.__ceLinuxSettings()
  })
},"ce-linux");
"""

# The local server is pinned to a build with thread/revert. Reconnect can leave
# a rendered turn in memory after its history subscription has been detached.
EDIT_RESUME = br"""
const ceLocal=globalThis.__CE_WORKBENCH_ENABLED__&&e.getHostId()==="local";
const ceTail=()=>{const state=e.getConversation(r);return state?eq.t(state).at(-1)?.turnId:null};
const ceOriginalTail=ceTail();
if(ceLocal&&e.needsResume(r)){
  const before=e.getConversation(r);
  if(!before||!ceOriginalTail)throw Error("Edit target unavailable");
  const resumed=await e.resumeConversationForExecution({
    conversationId:r,model:null,reasoningEffort:null,workspaceRoots:[before.cwd||"/"],
    collaborationMode:before.latestCollaborationMode??null
  });
  if(resumed?.status==="not-ready"||!e.hasLocalHistorySubscription(r))throw Error("Edit reconnect failed");
  if(ceTail()!==ceOriginalTail)throw Error("Edit history changed");
}
let u=e.getConversation(r),c=eq.h(u,s.turnId,n);
"""

EDIT_CHECK = br"""
if(ceLocal){
  const tail=ceTurns.at(-1);
  if(!tail.turnId||tail.turnId!==ceOriginalTail)throw Error("Edit history changed");
  if(ceTurns.some(row=>["interrupted","failed","inProgress"].includes(row.status))){
    const read=async()=> (await e.sendRequest("thread/turns/list",{
      threadId:r,sortDirection:"desc",itemsView:"summary",limit:1
    })).data[0];
    let last=await read();
    if(last?.id===tail.turnId&&last.status==="inProgress"&&tail.status==="interrupted"){
      await new Promise(resolve=>setTimeout(resolve,250));
      last=await read();
    }
    if(last?.id!==tail.turnId)throw Error("Edit history changed");
    if(!["completed","interrupted","failed"].includes(last.status))throw Error("Edit still running");
  }
}else if(ceTurns.some(({status:e})=>"inProgress"===e))throw Error("Cannot edit a message while a turn is in progress.");
"""

# Several user items can share both a turn ID and a client message ID.
# Only the editor registry uses the composite key. The RPC still takes a turn ID.
EDIT_ITEM = br"""function ceEditItem(send,segment,items,index,item){
  if(!send)return;
  const key=JSON.stringify([segment,item.steeringItemId??item.searchItemId??null,index]);
  const edit=(value,format,hints,latest)=>send(value,{
    key,previous:items.slice(0,index).map(x=>x.message),original:item.message
  },hints,latest);
  edit.ceEditKey=key;
  return edit;
}
"""

EDIT_DRAFT = br"""eX?.draftId??(window.__CE_WORKBENCH_ENABLED__&&null!=e7&&e5?.ceEditKey!=null
  ?JSON.stringify(["ce-edit",e9,e4,e7,e5.ceEditKey]):e7)"""

# Split history rows have their own zero-based index. Recover earlier inputs
# from the original turn on submission, without projecting it for every render.
EDIT_SPLIT = br"""function ceSplitEdit(send,turn,itemId,options){
  if(!send)return;
  return (id,model,value,meta,hints,latest)=>{
    const index=turn.items.findIndex(x=>x.id===itemId);
    if(index<0)throw Error("Edit history changed");
    const before=re({...turn,items:turn.items.slice(0,index)},[],{
      isBackgroundSubagentsEnabled:options.isBackgroundSubagentsEnabled,preserveServerUserMessages:true
    }).items.filter(x=>x.type==="user-message"&&!x.isToolOutput&&!x.hookFeedback&&x.codexDelegation==null);
    return send(id,model,value,{...meta,previous:[...before.map(x=>x.message),...meta.previous]},hints,latest);
  };
}
"""

CHANGES = {
    SETTINGS_NAV: [
        (b'let n=e7?"account":"settings";', LINUX_NAV + b'let n=e7?"account":"settings";'),
        (b'}),null!=ew&&e.key===n?(0,i.jsx)(ed.j,',
         b'}),e===ceGroup?ceLinux:null,null!=ew&&e.key===n?(0,i.jsx)(ed.j,'),
    ],
    # The pre-hydration textarea is swapped for a scoped editor. Transfer its
    # queue along the same path as the extension's initial image attachments.
    TURNS: [
        # Resolve before activity grouping and before the transcript footer.
        (b'iy=[],iv=tU?', b'iy=[],ceSlots=window.__ceReceiptSlots?.(e.ceReceiptRows,rl,tU?.items),iv=tU?'),
        (b'iI.set(s,iy.length)),iy.push(a)},i_=',
         b'iI.set(s,iy.length)),ceSlots?.before(s,iy),iy.push(a),ceSlots?.after(s,iy)},i_='),
        (b'function iO(e,t,n,r){let o,i=null!=r,',
         b'function iO(e,t,n,r){const ceParts=ceSlots?.split(e);'
         b'if(ceParts){for(const part of ceParts)iO(part,t,n,null==r?r:part.key);return}'
         b'if("group"===e.kind)ceSlots?.before(e.items[0]?.item,iy);let o,i=null!=r,'),
        (b'canFollow:null==u&&"bubble"!==t})}if(null==oj',
         b'canFollow:null==u&&"bubble"!==t});if("group"===e.kind)ceSlots?.after(e.items.at(-1)?.item,iy)}if(null==oj'),
        (b'ix(),iI&&sB&&(iy=', b'ix(),ceSlots?.finish(iy),iI&&sB&&(iy='),
        (b'n[0]=e,n[1]=t):t=n[1],t}function nH(e)',
         b'n[0]=e,n[1]=t):t=n[1],window.__ceTaskTurn?.(c,e,t)??t}function nH(e)'),
        (b'd=!eD&&(null==N?!eb:T.turnId!==N)||null==Y',
         b'd=!window.__CE_WORKBENCH_ENABLED__&&!eD&&(null==N?!eb:T.turnId!==N)||null==Y'),
        (b'function n0(e){return"user-message"', EDIT_ITEM + b'function n0(e){return"user-message"'),
        (b'for(let[e,t]of(sN?rl.filter(n0):rp).entries())',
         b'const ceEditRows=sN?rl.filter(n0):rp;for(let[e,t]of ceEditRows.entries())'),
        (b'onEditMessage:n?no:void 0',
         b'onEditMessage:window.__CE_WORKBENCH_ENABLED__?ceEditItem(no,tE,ceEditRows,t,e):n?no:void 0'),
    ],
    MESSAGE: [
        (b'tM=eX?.draftId??e7,', b'tM=' + EDIT_DRAFT + b','),
        (b'children:(0,s.jsx)(p.s,{id:"codex.sentEdit.historyConsequence"',
         br'''children:window.__CE_WORKBENCH_ENABLED__&&/^zh([-_]|$)/i.test(window.__CE_HOST_LOCALE__||document.documentElement.lang||navigator.language)
            ?"\u91cd\u53d1\u5c06\u66ff\u6362\u56de\u590d\u5e76\u5220\u9664\u540e\u7eed\u6d88\u606f"
            :(0,s.jsx)(p.s,{id:"codex.sentEdit.historyConsequence"'''),
        (b'(0,s.jsx)(eM,{...v})]', b'(0,s.jsx)("div",{className:"flex shrink-0 gap-1.5",children:(0,s.jsx)(eM,{...v})})]'),
        (b'tk=null!=e5&&null!=tM&&!tb', b'tk=null!=e5&&null!=tM&&(window.__CE_WORKBENCH_ENABLED__||!tb)'),
        (b'tk&&!tg&&(0,s.jsx)(a.m,{content:t5',
         b'tk&&!tg&&!window.__CE_WORKBENCH_ENABLED__&&(0,s.jsx)(a.m,{content:t5'),
        (b'let t6=ei,t4=tt?',br'''let t6=window.__CE_WORKBENCH_ENABLED__&&!tI&&!tn&&!td&&tk?(0,s.jsxs)("div",{
          className:"flex items-center gap-1",children:[ei,(0,s.jsx)("button",{
            type:"button",className:"ce-edit-resend","aria-label":t5,title:t5,ref:tN,
            onClick:event=>{event.stopPropagation();tX()},
            children:(0,s.jsx)(R.A,{className:"icon-xs"})
          })]}):ei,t4=tt?'''),
    ],
    "assets/async/613960.1816da22f2.js": [
        (b'onEditMessage:eg?e3:void 0', b'onEditMessage:window.__CE_WORKBENCH_ENABLED__||eg?e3:void 0'),
    ],
    "assets/async/431217.5f0c096d93.js": [
        (b'let u=e.getConversation(r),c=eq.h(u,s.turnId,n);', EDIT_RESUME),
        (b'm=(a=e,"paginated"===h.historyMode&&T.J(a.requestClient.getAppServerVersion(),"threadRevert"))',
         b'm=ceLocal||"paginated"===h.historyMode&&T.J(e.requestClient.getAppServerVersion(),"threadRevert")'),
        (b'if(n.some(({status:e})=>"inProgress"===e))throw Error("Cannot edit a message while a turn is in progress.");',
         b'if(!ceLocal&&n.some(({status:e})=>"inProgress"===e))throw Error("Cannot edit a message while a turn is in progress.");'),
        (b'w=await lB(e.requestClient,r,p);', b'w=await lB(e.requestClient,r,p);const ceTurns=y;' + EDIT_CHECK),
        (b'let p=function(e,t){let r=[...e.params.input],s=r.findIndex',
         br"""let p=function(e,t,prior){let r=[...e.params.input];
         if(prior?.length){
           if(prior.some(x=>typeof x!=="string"))throw Error("Missing previous input");
           const text=r.filter(x=>x.type==="text");
           if(text.length>1)throw Error("Ambiguous turn inputs");
           const kept=prior.join("\n\n");
           if(text.length)r[r.indexOf(text[0])]={...text[0],text:kept,text_elements:[]};
           else r.unshift({type:"text",text:kept,text_elements:[]});
           t=kept+"\n\n"+t;
         }
         let s=r.findIndex"""),
        (b'}(c,s.message),m=', b'}(c,s.message,s.ceEdit?.previous),m='),
        (b'startTurn:d}){let u,c=r.cwd||t.cwd', b'startTurn:d}){const ceManager=e;let u,c=r.cwd||t.cwd'),
        (b'await h?.(),await d({request:u.request,context:{...u.context,assertRequestCurrent:h}})}catch(e){throw e}',
         br"""await h?.();
         const ceRetry=()=>d({request:u.request,context:{...u.context,assertRequestCurrent:h}});
         const ceBefore=window.__CE_WORKBENCH_ENABLED__&&ceManager.getConversation(s)?eq.f(ceManager.getConversation(s).turnHistory).at(-1)?.turnId:null;
         try{await ceRetry()}catch(err){
           window.__ceEditFailed?.(s,i.message,async()=>{
             const state=ceManager.getConversation(s);
             if(!state||!ceManager.hasLocalHistorySubscription(s)||eq.f(state.turnHistory).at(-1)?.turnId!==ceBefore)
               throw Error("Conversation changed");
             await ceRetry();
           });
           throw err
         }}catch(e){throw e}"""),
    ],
    "assets/async/276539.e5beed7c8c.js": [
        (b'i=async(e,t,...n)=>{let[r,,,s]=n,a={hostId:d,threadId:c};',
         b'i=async(e,t,...n)=>{let[r,ceEdit,,s]=n,a={hostId:d,threadId:c};const ceSubmit=async()=>{'),
        (b'if(e instanceof lv.y)throw e;throw M.get(ee.I).danger(j.formatMessage({id:"localConversation.editLastMessageFailed"',
         b'if(e instanceof lv.y)throw e;if(window.__ceEditError){window.__ceEditError(e);throw e}throw M.get(ee.I).danger(j.formatMessage({id:"localConversation.editLastMessageFailed"'),
        (b'toastId:"localConversation.editLastMessageFailed"}}),e}},u[11]=I',
         b'toastId:"localConversation.editLastMessageFailed"}}),e}};return window.__ceSubmitEdit?window.__ceSubmitEdit(c,e,r,ceSubmit,ceEdit?.key):ceSubmit()},u[11]=I'),
        (b'allowEarlierMessages:T,agentMode:I', b'ceEdit,allowEarlierMessages:!!window.__CE_WORKBENCH_ENABLED__||T,agentMode:I'),
        (b'_=!m&&E?L:void 0', b'_=!m&&(E||window.__CE_WORKBENCH_ENABLED__&&p&&!P)?L:void 0'),
        (b'function re(...e){let t=nX.f', EDIT_SPLIT + b'function re(...e){let t=nX.f'),
        (b'parentThreadAttachmentSourceConversationId:i}=r?e:{}',
         b'parentThreadAttachmentSourceConversationId:i}=r?e:window.__CE_WORKBENCH_ENABLED__?{onEditLastTurnMessage:ceSplitEdit(e.onEditLastTurnMessage,t,n.itemId,e)}:{}'),
    ],
    COMPOSER: [
        (b'let t=[{disabled:!1,icon:e.supportsFileAttachments?"paperclip":"image",id:"pick-local-files",label:e.supportsFileAttachments?e.labels.filesAndFolders:e.labels.addPhotos,run:()=>g2(e,!e.supportsFileAttachments)}];',
         br"""let t=[{disabled:!1,icon:"image",id:"pick-photos",
           label:/^zh([-_]|$)/i.test(window.__CE_HOST_LOCALE__||document.documentElement.lang||navigator.language)?"\u7167\u7247":e.labels.addPhotos,
           run:()=>g2(e,true)}];
         if(e.supportsFileAttachments)t.push({disabled:!1,icon:"paperclip",id:"pick-local-files",
           label:e.labels.filesAndFolders,run:()=>g2(e,false)});"""),
        (b'sf.o("add-context-file",sM.view.dom,nj);',
         br'''sf.o("add-context-file",sM.view.dom,nj);
         (0,m.useLayoutEffect)(()=>{
           const dom=sM.view.dom;
           const quote=ev=>{
             if (!dom.isConnected || !dom.getClientRects().length || !sM.view.editable) return;
             const {kind,text}=ev.detail||{};
             if(typeof text!=="string"||sM.view.composing||ev.defaultPrevented)return;
             const {state}=sM.view;
             if(kind==="resend"&&(state.doc.textContent||state.doc.content.size>2))return;
             const value=(kind==="path"||kind==="resend")?text:"> "+text.replace(/\r\n?|\n/g,"\n> ")+"\n";
             const pos=state.doc.content.size-1;
             if(pos<0||!state.doc.resolve(pos).parent.isTextblock)return;
             const tr=state.tr;
             if(value)tr.insertText((state.doc.textContent?"\n\n":"")+value,pos,pos);
             tr.setSelection(state.selection.constructor.atEnd(tr.doc));
             sM.view.dispatch(tr.scrollIntoView());
             ev.preventDefault();
             sM.view.focus();
           };
           dom.addEventListener("ce:quote",quote);
           return ()=>dom.removeEventListener("ce:quote",quote);
         },[sM]);'''),
        (b'u=ir.d();return null==s&&null==i&&null==l?',
         br'''u=ir.d();
         if(window.__CE_WORKBENCH_ENABLED__) return null;
         return null==s&&null==i&&null==l?'''),
        (b'function rI(e){let t,n,r,s,i,l,d,c,u,m,h,g=(0,a.c)(29)',
         USAGE + b'function rI(e){let t,n,r,s,i,l,d,c,u,m,h,g=(0,a.c)(29)'),
        (b'(0,o.jsx)(ro.m,{content:d,align:"center",sideOffset:4,children:m})',
         b'(0,o.jsx)(CeUsage,{content:d,label:c,children:m})'),
    ],
    REQUEST: [
        (b'summaryProduct:O,isImmediateResponse:!0,autoResolution:B,isPlanMode:M',
         b'summaryProduct:O,ceManualConfirm:!0,isImmediateResponse:!0,autoResolution:B,isPlanMode:M'),
    ],
    NAVIGATION: [
        (b'case"gateways":return{visible:ne,pending:t9};',
         b'case"appearance":return{visible:!0,pending:!1};case"gateways":return{visible:ne,pending:t9};'),
    ],
    MENU: [
        (b'function C(e){let t,n,b,x,v,C,N,I,M,T,E,L,P,z,_,R,O,D,B,F,W=(0,a.c)(104)',
         CODE_FOLD+b'function C(e){let t,n,b,x,v,C,N,I,M,T,E,L,P,z,_,R,O,D,B,F,W=(0,a.c)(104)'),
        (b'eB?J:null,ew&&(0,r.jsx)(g.i,{variant:eq.copyVariant',
         b'eB?J:null,!eR&&window.__CE_WORKBENCH_ENABLED__&&(0,r.jsx)(CeFold,{content:G,style:eq}),ew&&(0,r.jsx)(g.i,{variant:eq.copyVariant'),
        (b'icon:s?(0,r.jsx)(y.y,{as:"span"}):n.icon,item:n,reserveIcon:t.some(j)',
         b'icon:s?(0,r.jsx)(y.y,{as:"span"}):ceMenuGlyph(n),item:n,reserveIcon:t.some(j)'),
        (b'function k(e){let t=e.target;if(!(t instanceof HTMLElement))return;let n=t.querySelector(\'[role="menuitem"]',
         MENU_LEVEL + b'function k(e){let t=e.target;if(!(t instanceof HTMLElement))return;let n=t.querySelector(\'[role="menuitem"]'),
        (b'if("click"===eN){let e=(t,n)=>{let a=void 0===n?e4:n',
         b'if("click"===eN){let e=(t,n,ceEnter)=>{let a=void 0===n?e4:n'),
        (b'if(n.submenu)return(0,r.jsx)(b.m.FlyoutSubmenuItem,',
         b'if(n.submenu&&ceEnter)return(0,r.jsx)(b.m.Item,{disabled:!1===n.enabled,'
         b'onSelect:event=>{event.preventDefault();ceEnter(n)},children:(0,r.jsx)(g.S,'
         b'{icon:ceMenuGlyph(n),item:n,reserveIcon:t.some(C),showChevron:true})},n.id);'
         b'if(n.submenu)return(0,r.jsx)(b.m.FlyoutSubmenuItem,'),
        (b'children:e(!0===eb&&null!=er?h.n(er,eE.formatMessage,es):v)};ee=',
         b'children:((items)=>innerWidth<840&&items.some(i=>i.submenu)?'
         b'(0,r.jsx)(CeMenuLevel,{items,render:(list,enter)=>e(list,void 0,enter)}):e(items))'
         b'(!0===eb&&null!=er?h.n(er,eE.formatMessage,es):v)};ee='),
    ],
    SETTINGS: [
        (b'function e0(e){let t,s,a,l,i,o,d,u,g,h,p=(0,r.c)(25)',
         APPEARANCE + b'function e0(e){return window.__ceAppearanceRows?(0,n.jsx)(CePreferences,e):'
         b'(0,n.jsx)(CeOriginalAppearance,e)}function CeOriginalAppearance(e){let t,s,a,l,i,o,d,u,g,h,p=(0,r.c)(25)'),
        (b'title:s,children:[e,a,l]}),o[7]=e',
         b'title:s,children:[e,window.__ceAppearanceRows&&(0,n.jsx)(CePreferences,{input:true}),a,l]}),o[7]=e'),
        (b'checked:S.has("persistent"),disabled:z||!E,onChange:e=>A("persistent",e)',
         b'checked:S.has("persistent"),disabled:N,onChange:e=>A("persistent",e)'),
    ],
    CATALOG: [
        (b'persistentEntry:e.includes("persistent")?m:null', b'persistentEntry:m'),
    ],
    "assets/async/386956.dc95d7ae7a.js": [
        (b'g=n("vLsY");let m=["low","medium","high","xhigh"]',
         b'g=n("vLsY");' + PREF + b'let m=["low","medium","high","xhigh"]'),
        (b'new Set(t(y)?t(v)??m:[...f.C(t,a.Kl.enabledReasoningEfforts),"persistent"])',
         b'ceLevels(t(y)?t(v)??m:f.C(t,a.Kl.enabledReasoningEfforts),t(cePersistent))'),
        (b'codingModel:n,enabled:r,reasoningEffort:i}){let p=e.get(u.S)',
         b'codingModel:n,enabled:r,reasoningEffort:i}){if(i==="persistent"){'
         b'localStorage.setItem(ceKey,r?"1":"0");window.dispatchEvent(new Event(ceKey));return}'
         b'let p=e.get(u.S)'),
        (b'c.F,{fitViewport:y,isBusy:O,submissionDisabled:V',
         b'c.F,{ceManualConfirm:!0,fitViewport:y,isBusy:O,submissionDisabled:V'),
    ],
    "assets/async/118137.be7833a5e0.js": [
        (b'e.value=P.value,["edited","singlePaste","firstInputAtMs"]', b'e.cePendingText=P.cePendingText,e.value=P.value,["edited","singlePaste","firstInputAtMs"]'),
        (b'i.initialPaste=t?.pendingPaste),Z.current=', b'i.initialPaste=t?.pendingPaste),i.cePendingText=t?.cePendingText,Z.current='),
        (b's.U,{productSurface:"chatgpt",embedded:D,onMinimize:q',
         b's.U,{ceManualConfirm:!0,productSurface:"chatgpt",embedded:D,onMinimize:q'),
        (b'{productSurface:tb,summaryProduct:tw,isImmediateResponse:tI',
         b'{ceManualConfirm:ceManual=!1,productSurface:tb,summaryProduct:tw,isImmediateResponse:tI'),
        (b'let t=rh(e);if(!nz){if(!t9)return void rw',
         b'let t=rh(e);if(ceManual)return;if(!nz){if(!t9)return void rw'),
        (b'if(rv(),rp||nz&&(n4?.length??0)>0)return void rw()',
         b'if(rv(),rp||ceManual&&W(nm[nd])||nz&&(n4?.length??0)>0)return void rw()'),
        (b'showAnswerAction:rp||!0===nz', b'showAnswerAction:rp||ceManual&&rm||!0===nz'),
    ],
}


def patch(name, data):
    for anchor, replacement in CHANGES.get(name, ()):
        if data.count(anchor) != 1:
            raise ValueError(f"Unexpected mobile integration point {name}: {anchor!r}")
        data = data.replace(anchor, replacement, 1)
    return data
