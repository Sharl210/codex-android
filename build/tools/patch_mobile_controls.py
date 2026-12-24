"""Touch controls and local effort preferences for the pinned webview."""

COMPOSER = "assets/async/752753.e8e1981423.js"
REQUEST = "assets/async/464700.d2fd7c3d8f.js"
SETTINGS = "assets/async/143703.4c9dfb54f7.js"
SETTINGS_NAV = "assets/async/658077.5fc57c707d.js"
CATALOG = "assets/async/442182.c2d21c93a6.js"
NAVIGATION = "assets/async/759087.1b87c92763.js"
MENU = "assets/async/391223.eff55bab8c.js"
MESSAGE = "assets/async/781686.322fd84077.js"
TURNS = "assets/async/504169.cf353b438f.js"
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
    const control=(0,n.jsx)(_.A,{align:"end",triggerButton,children:values.map(([id,text])=>
      (0,n.jsx)(_.m.Item,{rightIconAsset:id===value?o.G:void 0,onSelect:()=>change(name,id),children:text},id))});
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
  const anchor = p.useRef(null);
  const panel = p.useRef(null);
  const [open, set] = p.useState(false);
  const id = p.useId();
  p.useLayoutEffect(() => {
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
const ceGroup=tu.find(group=>group.key==="integrations")??tu.find(group=>group.key==="app")??tu[0];
const ceLabel=/^zh([-_]|$)/i.test(window.__CE_HOST_LOCALE__||document.documentElement.lang||navigator.language)
  ?"Linux \u6c99\u76d2":"Linux sandbox";
const ceLinux=window.__CE_IS_SUBPANEL__&&(0,i.jsx)(P.m,{
  content:ceLabel,side:"right",sideOffset:12,disabled:!eh,
  children:(0,i.jsx)(ec.j,{
    "data-ce-linux":"", "data-settings-panel-slug":b?"ce-linux":void 0,
    "aria-label":ceLabel, label:ceLabel, hideLabel:f?eh:void 0, weightClassName:"font-normal",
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
let c,h,p=eq.h(e.getConversation(r),s.turnId,i);
"""

EDIT_CHECK = br"""
if(ceLocal){
  const tail=S.at(-1);
  if(!tail.turnId||tail.turnId!==ceOriginalTail)throw Error("Edit history changed");
  if(S.some(row=>["interrupted","failed","inProgress"].includes(row.status))){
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
}else if(S.some(({status:e})=>"inProgress"===e))throw Error("Cannot edit a message while a turn is in progress.");
"""

CHANGES = {
    SETTINGS_NAV: [
        (b'let tp=b?"account":"settings";', LINUX_NAV + b'let tp=b?"account":"settings";'),
        (b'}),null!=t&&e.key===tp?(0,i.jsx)(ec.j,',
         b'}),e===ceGroup?ceLinux:null,null!=t&&e.key===tp?(0,i.jsx)(ec.j,'),
    ],
    # The pre-hydration textarea is swapped for a scoped editor. Transfer its
    # queue along the same path as the extension's initial image attachments.
    TURNS: [
        (b'n[0]=e,n[1]=t):t=n[1],t}function nK(e)',
         b'n[0]=e,n[1]=t):t=n[1],window.__ceTaskTurn?.(c,e,t)??t}function nK(e)'),
        (b'u=(eE||(null==N?eb:A.turnId===N))&&null!=H',
         b'u=(window.__CE_WORKBENCH_ENABLED__||eE||(null==N?eb:A.turnId===N))&&null!=H'),
        (b'onEditMessage:n?nn:void 0', b'onEditMessage:window.__CE_WORKBENCH_ENABLED__&&nn&&t?value=>nn(value,{previous:ri.slice(0,t).map(item=>item.message),original:e.message}):window.__CE_WORKBENCH_ENABLED__||n?nn:void 0'),
    ],
    MESSAGE: [
        (b'tb=null!=e2&&null!=ty&&!tw', b'tb=null!=e2&&null!=ty&&(window.__CE_WORKBENCH_ENABLED__||!tw)'),
        (b'tb&&!th&&(0,s.jsx)(l.m,{content:t1',
         b'tb&&!th&&!window.__CE_WORKBENCH_ENABLED__&&(0,s.jsx)(l.m,{content:t1'),
        (b'let t0=en,t2=e9?',br'''let t0=window.__CE_WORKBENCH_ENABLED__&&!tx&&!tA&&tb?(0,s.jsxs)("div",{
          className:"flex items-center gap-1",children:[en,(0,s.jsx)("button",{
            type:"button",className:"ce-edit-resend","aria-label":t1,title:t1,ref:tS,
            onClick:event=>{event.stopPropagation();tY()},
            children:(0,s.jsx)(z.A,{className:"icon-xs"})
          })]}):en,t2=e9?'''),
    ],
    "assets/async/613960.91c66e2f8f.js": [
        (b'onEditMessage:em?e7:void 0', b'onEditMessage:window.__CE_WORKBENCH_ENABLED__||em?e7:void 0'),
    ],
    "assets/async/885943.e8ad8941e7.js": [
        (b'let c,h,p=eq.h(e.getConversation(r),s.turnId,i);', EDIT_RESUME),
        (b'let y="paginated"===m.historyMode&&C.J(e.requestClient.getAppServerVersion(),"threadRevert");',
         b'let y=ceLocal||"paginated"===m.historyMode&&C.J(e.requestClient.getAppServerVersion(),"threadRevert");'),
        (b'if(S.some(({status:e})=>"inProgress"===e))throw Error("Cannot edit a message while a turn is in progress.");',
         EDIT_CHECK),
        (b'if(y)h=await e.revertPaginatedConversation(r,p.turnId,S);',
         b'if(ceLocal&&(!e.hasLocalHistorySubscription(r)||ceTail()!==ceOriginalTail||e.getConversation(r)?.cwd!==m.cwd))throw Error("Edit history changed");'
         b'if(y)h=await e.revertPaginatedConversation(r,p.turnId,S);'),
        (b'let g=[...p.params.input],f=g.findIndex',
         br'''let g=[...p.params.input];
         if(s.ceEdit?.previous?.length){
           const prior=s.ceEdit.previous;
           if(prior.some(x=>typeof x!=="string"))throw Error("Missing previous input");
           const text=g.filter(x=>x.type==="text");
           if(text.length>1)throw Error("Ambiguous turn inputs");
           const kept=prior.join("\n\n");
           if(text.length)g[g.indexOf(text[0])]={...text[0],text:kept,text_elements:[]};
           else g.unshift({type:"text",text:kept,text_elements:[]});
           s={...s,message:kept+"\n\n"+s.message};
         }
         let f=g.findIndex'''),
        (b'await n({threadId:r,turnTrigger:"edit_user_message"',
         b'let ceRetry=()=>n({threadId:r,turnTrigger:"edit_user_message"'),
        (b'additionalContext:s.additionalContext},p,null==P||void 0)}({current:r,manager:this',
         br'''additionalContext:s.additionalContext},p,null==P||void 0);
         const ceBefore=window.__CE_WORKBENCH_ENABLED__&&e.getConversation(r)?eq.f(e.getConversation(r).turnHistory).at(-1)?.turnId:null;
         try{await ceRetry()}catch(err){
           window.__ceEditFailed?.(r,s.message,async()=>{
             const state=e.getConversation(r);
             if(!state||!e.hasLocalHistorySubscription(r)||eq.f(state.turnHistory).at(-1)?.turnId!==ceBefore)
               throw Error("Conversation changed");
             await ceRetry();
           });
           throw err
         }}({current:r,manager:this'''),
    ],
    "assets/async/360989.507d282ccf.js": [
        (b'tO=eH.K(async(e,t,r)=>{try{await nn.J(G,f,n,{turnId:e,message:r,',
         b'tO=eH.K(async(e,t,r,ceEdit)=>{const ceSubmit=async()=>{try{await nn.J(G,f,n,{turnId:e,message:r,ceEdit,'),
        (b'if(e instanceof no.y)throw e;throw G.get(ee.I).danger(tu.formatMessage({id:"localConversation.editLastMessageFailed"',
         b'if(e instanceof no.y)throw e;if(window.__ceEditError){window.__ceEditError(e);throw e}throw G.get(ee.I).danger(tu.formatMessage({id:"localConversation.editLastMessageFailed"'),
        (b'toastId:"localConversation.editLastMessageFailed"}}),e}}),tD=',
         b'toastId:"localConversation.editLastMessageFailed"}}),e}};return window.__ceSubmitEdit?window.__ceSubmitEdit(n,e,r,ceSubmit):ceSubmit()}),tD='),
        (b'allowEarlierMessages:ed,agentMode:td', b'allowEarlierMessages:!!window.__CE_WORKBENCH_ENABLED__||ed,agentMode:td'),
        (b'onEditLastTurnMessage:!g&&tB?tO', b'onEditLastTurnMessage:!g&&(tB||window.__CE_WORKBENCH_ENABLED__)?tO'),
        (b'parentThreadAttachmentSourceConversationId:a}=r?e:{}',
         b'parentThreadAttachmentSourceConversationId:a}=r?e:window.__CE_WORKBENCH_ENABLED__?{onEditLastTurnMessage:e.onEditLastTurnMessage}:{}'),
    ],
    COMPOSER: [
        (b'st.o("add-context-file",sv.view.dom,e8);',
         br'''st.o("add-context-file",sv.view.dom,e8);
         (0,p.useLayoutEffect)(()=>{
           const dom=sv.view.dom;
           const quote=ev=>{
             if (!dom.isConnected || !dom.getClientRects().length || !sv.view.editable) return;
             const {kind,text}=ev.detail||{};
             if(typeof text!=="string"||sv.view.composing||ev.defaultPrevented)return;
             const {state}=sv.view;
             if(kind==="resend"&&(state.doc.textContent||state.doc.content.size>2))return;
             const value=(kind==="path"||kind==="resend")?text:"> "+text.replace(/\r\n?|\n/g,"\n> ")+"\n";
             const pos=state.doc.content.size-1;
             if(pos<0||!state.doc.resolve(pos).parent.isTextblock)return;
             const tr=state.tr;
             if(value)tr.insertText((state.doc.textContent?"\n\n":"")+value,pos,pos);
             tr.setSelection(state.selection.constructor.atEnd(tr.doc));
             sv.view.dispatch(tr.scrollIntoView());
             ev.preventDefault();
             sv.view.focus();
           };
           dom.addEventListener("ce:quote",quote);
           return ()=>dom.removeEventListener("ce:quote",quote);
         },[sv]);'''),
        (b'u=sz.d();return null==s&&null==i&&null==l?',
         br'''u=sz.d();
         if(window.__CE_WORKBENCH_ENABLED__) return null;
         return null==s&&null==i&&null==l?'''),
        (b'function rh(e){let t,n,r,s,i,l,d,c,u,m,p,g=(0,a.c)(29)',
         USAGE + b'function rh(e){let t,n,r,s,i,l,d,c,u,m,p,g=(0,a.c)(29)'),
        (b'(0,o.jsx)(eS.m,{content:d,align:"center",sideOffset:4,children:m})',
         b'(0,o.jsx)(CeUsage,{content:d,label:c,children:m})'),
    ],
    REQUEST: [
        (b'summaryProduct:f,isImmediateResponse:!0,autoResolution:_,fitViewport:c',
         b'summaryProduct:f,ceManualConfirm:!0,isImmediateResponse:!0,autoResolution:_,fitViewport:c'),
    ],
    NAVIGATION: [
        (b'case"gateways":case"appearance":case"debug":',
         b'case"appearance":return{visible:!0,pending:!1};case"gateways":case"debug":'),
    ],
    MENU: [
        (b'function C(e){let t,n,b,x,v,C,N,I,M,T,E,L,P,z,R,D,O,B,_,F,W=(0,a.c)(103)',
         CODE_FOLD+b'function C(e){let t,n,b,x,v,C,N,I,M,T,E,L,P,z,R,D,O,B,_,F,W=(0,a.c)(103)'),
        (b'eB?J:null,ew&&(0,r.jsx)(g.i,{variant:eH.copyVariant',
         b'eB?J:null,!eR&&window.__CE_WORKBENCH_ENABLED__&&(0,r.jsx)(CeFold,{content:G,style:eH}),ew&&(0,r.jsx)(g.i,{variant:eH.copyVariant'),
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
        (b'title:s,children:[e,a]}),i[6]=e',
         b'title:s,children:[e,window.__ceAppearanceRows&&(0,n.jsx)(CePreferences,{input:true}),a]}),i[6]=e'),
        (b'checked:S.has("persistent"),disabled:z||!C,onChange:e=>A("persistent",e)',
         b'checked:S.has("persistent"),disabled:N,onChange:e=>A("persistent",e)'),
    ],
    CATALOG: [
        (b'h=n&&t(i?f.J:m.P,"3693343337")', b'h=i||n&&t(i?f.J:m.P,"3693343337")'),
        (b'persistentEntry:e.includes("persistent")?y:null', b'persistentEntry:y'),
    ],
    "assets/async/381003.69acfc58ce.js": [
        (b'g=n("vLsY");let m=["low","medium","high","xhigh"]',
         b'g=n("vLsY");' + PREF + b'let m=["low","medium","high","xhigh"]'),
        (b'new Set(t(y)?t(v)??m:[...f.C(t,a.Kl.enabledReasoningEfforts),"persistent"])',
         b'ceLevels(t(y)?t(v)??m:f.C(t,a.Kl.enabledReasoningEfforts),t(cePersistent))'),
        (b'codingModel:n,enabled:r,reasoningEffort:i}){let p=e.get(u.S)',
         b'codingModel:n,enabled:r,reasoningEffort:i}){if(i==="persistent"){'
         b'localStorage.setItem(ceKey,r?"1":"0");window.dispatchEvent(new Event(ceKey));return}'
         b'let p=e.get(u.S)'),
        (b'v.F,{fitViewport:s,isBusy:L,submissionDisabled:Q',
         b'v.F,{ceManualConfirm:!0,fitViewport:s,isBusy:L,submissionDisabled:Q'),
    ],
    "assets/async/575697.1bb949a677.js": [
        (b'e.value=M.value,"true"===M.dataset.edited', b'e.cePendingText=M.cePendingText,e.value=M.value,"true"===M.dataset.edited'),
        (b'i.initialPaste=t?.pendingPaste),et.current=', b'i.initialPaste=t?.pendingPaste),i.cePendingText=t?.cePendingText,et.current='),
        (b's.U,{productSurface:"chatgpt",embedded:D,onMinimize:q',
         b's.U,{ceManualConfirm:!0,productSurface:"chatgpt",embedded:D,onMinimize:q'),
        (b'{productSurface:tn,summaryProduct:tr,isImmediateResponse:ti',
         b'{ceManualConfirm:ceManual=!1,productSurface:tn,summaryProduct:tr,isImmediateResponse:ti'),
        (b'let t=rt(e);if(!nE){if(!tz)return void ro',
         b'let t=rt(e);if(ceManual)return;if(!nE){if(!tz)return void ro'),
        (b'if(rn(),n5||nE&&(nB?.length??0)>0)return void ro({})',
         b'if(rn(),n5||ceManual&&F(t5[t3])||nE&&(nB?.length??0)>0)return void ro({})'),
        (b'showAnswerAction:n5||!0===nE', b'showAnswerAction:n5||ceManual&&n6||!0===nE'),
    ],
}


def patch(name, data):
    for anchor, replacement in CHANGES.get(name, ()):
        if data.count(anchor) != 1:
            raise ValueError(f"Unexpected mobile integration point {name}: {anchor!r}")
        data = data.replace(anchor, replacement, 1)
    return data
