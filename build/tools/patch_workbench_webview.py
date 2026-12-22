"""Wire Android actions into the pinned extension's existing React menu."""


from pathlib import Path

import patch_automation_picker as task_picker
import patch_paste_file
import patch_mobile_controls as mobile


HISTORY_BUTTONS = {
    "assets/async/360989.507d282ccf.js": b'"aria-label":W,children:[w,b]',
    "assets/async/258045.daaf7e163e.js": b'"aria-label":H,children:[y,w]',
}
MANAGER_ASSET = "assets/async/885943.e8ad8941e7.js"
HEADER_ASSET = "assets/async/698949.29e71a1332.js"
READ_ASSET = "assets/async/613960.91c66e2f8f.js"
HOME_LOCALE = "assets/async/388825.566ef30fff.js"


def patch_locale(data):
    anchor = b'O?.get("enable_i18n",!1)'
    if data.count(anchor) != 1:
        raise ValueError("Missing locale default")
    return data.replace(anchor, b'O?.get("enable_i18n",!!window.__CE_HOST_LOCALE__)??!!window.__CE_HOST_LOCALE__', 1)


WORKBENCH_ASSETS = (HOME_LOCALE, READ_ASSET, "assets/async/381003.69acfc58ce.js", HEADER_ASSET, MANAGER_ASSET, task_picker.ASSET, *HISTORY_BUTTONS, *mobile.ASSETS)

# Keep recovery inside the manager's fork transaction. This way the manager still
# registers the new thread, establishes its streams and inherits the parent's tier.
FORK_ANCHOR = b'await i.sendRequest("thread/fork",r.request,v)'
FORK_REPLACEMENT = br"""await (async () => {
  if (!o.ceOpening || !o.sideConversation || !o.ephemeral ||
      i.getHostId() !== "local" || r.request.threadSource !== "side_chat") {
    return i.sendRequest("thread/fork",r.request,v);
  }
  if (o.lastTurnId && !o.ceSeed) {
    try { return await i.sendRequest("thread/fork",r.request,v); }
    catch (error) {
      const reason=String(error?.message ?? error);
      if (!/rollout path|codex home directory|no rollout found|missing rollout|rollout.*not found|no saved rollout|thread not found|no rollout.*thread|cannot fork (?:an )?(?:ephemeral|unpersisted) thread|thread (?:is )?not persisted/i.test(reason)) throw error;
    }
  }
  const ceRecovery = {};
  __CE_RECOVERY__
  return ceRecovery.__ceRecoverFork({...r.request,path:undefined}, (method, params) => i.sendRequest(method, params, v),
    o.ceSeed ? {prefix:o.ceSeed} : {lastTurnId:o.lastTurnId});
})()"""

# vLpE owns tSEg.G, the route scope read by LocalConversationSideChatTab.
# A portal keeps the real route, manager, model picker and composer providers.
SIDE_ANCHOR = b'v=n("tSEg"),y=n("kl6F"),b=n("PCxL"),_=n("g6fo"),w=n("eviP"),I=n("gVd3"),S=n("NnGo");'
SIDE_BRIDGE = b"""
class CeSideBoundary extends o.Component {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  componentDidCatch(error) { this.props.report(error); }
  render() { return this.state.failed ? null : this.props.children; }
}
function CeAndroidSide() {
  const scope = a.g(v.G);
  const client = scope.value.routeKind === "client-local-thread" ? scope.value.clientThreadId : null;
  const resolved = a._(y.T,client);
  const parent = v.Q(scope.value) || (client && resolved);
  const [chat, setChat] = o.useState(null);
  o.useLayoutEffect(() => {
    if (!parent ||
        (scope.value.hostId && scope.value.hostId !== "local")) return;
    const routes = window.__ceNativeSide ??= new Map();
    const manager = () => n("Dgwo").V(scope, "local");
    const bridge = {
      mount: setChat,
      async create({lastTurnId,seed}, settings) {
        let stage="context";
        try {
          const mode=scope.get(l.dX,parent);
          const cwd=scope.get(l.t,parent) || settings?.cwd;
          const roots=scope.get(n("V0vl").t,parent);
          const workspaceRoots=roots?.pending?.runtimeWorkspaceRoots ?? scope.get(l.Rp,parent) ??
            roots?.applied?.runtimeWorkspaceRoots ?? (cwd ? [cwd] : null);
          if(!workspaceRoots)throw Error("Workspace not ready");
          stage="instructions";
          // WebView hosts do not always supply the desktop thread configuration service.
          let host;
          if(n("GaA7").y?.threadConfiguration){
            const instructionOverrides=n("zHSq").s(scope.get(n("OMIV").M),
              scope.get(l.y6,parent) ?? mode?.settings?.model ?? settings?.model ?? null);
            const result=await n("v3eX").Y({cwd,hostId:"local",threadId:parent,instructionOverrides,
              ...n("KJlv").c(scope,"local",true)?{hostedAutomationsEnabled:true}:{},
              includeProseDetailLevelInstructions:false});
            host=result.instructions;
          }
          if(routes.get(parent)!==bridge)throw Object.assign(Error("Route changed"),{ceStage:"context"});
          stage="fork";
          const child=await n("HScd").y(scope,"local",{
            ceOpening:true,ceSeed:seed,lastTurnId,sourceConversationId:parent,threadSource:"side_chat",cwd,workspaceRoots,
            collaborationMode:mode,model:mode?.settings?.model || settings?.model || undefined,
            reasoningEffort:mode?.settings?.reasoning_effort ?? settings?.effort,
            ephemeral:true,addForkedSyntheticItem:false,sideConversation:true,
            developerInstructions:n("ybHr").I({host,persistent:false}),
            sideConversationParentNavigationPath:scope.value.pathname+(scope.value.search??"")
          });
          return {conversationId:child.conversationId,hostId:"local",persistent:!child.ephemeral,
            creation:{firstTurn:{status:child.synchronization?.status==="failed"?"not-started":"not-requested"}}};
        } catch(error) {
          throw Object.assign(new Error(error?.message || "Side conversation failed"),
            {ceStage:error?.ceStage||stage,code:error?.code});
        }
      },
      history: async (id, complete = false) => {
        const rpc = manager();
        let cached = await rpc.getLoadedConversationHistory(id, {});
        if (complete && (!cached?.isComplete || id===parent)) {
          cached?.[Symbol.dispose]?.();
          await rpc.ensureConversationHistoryLoaded(id, [], {force:true,includeDeferredItems:true});
          cached = await rpc.getLoadedConversationHistory(id, {});
        }
        return cached;
      },
      discard: id => manager().discardConversationFromCache(id)
    };
    routes.set(parent, bridge);
    window.__ceSideMounted?.(parent, bridge);
    return () => { if (routes.get(parent) === bridge) routes.delete(parent); };
  }, [parent, scope]);
  if (!chat || chat.parentId !== parent) return null;
  const Tab = n("tjIF").LocalConversationSideChatTab;
  const page = (0,r.jsx)(Tab, {
    conversationId:chat.id, hostId:"local", persistent:false, disableAutoFocus:true
  });
  return n("vuOj").createPortal((0,r.jsx)(CeSideBoundary, {
    report:chat.report, children:(0,r.jsx)(o.Suspense, {fallback:chat.loading, children:page})
  }, chat.id + ":" + chat.attempt), chat.slot);
}
"""
SIDE_MOUNT = b'children:[n,o,l,s,d]}),u[22]'
# F2d0 mounts the active route. Biv6.n is its live request client, Dgwo.V the manager RPC.
ROUTER_ANCHOR = b"let eB=k;eC[11]!==S"
ROUTER_REPLACEMENT = b"""let eB=k;
(0,f.useEffect)(() => {
  const root = document.getElementById("root");
  if (!root) return;
  const manager = () => n("Dgwo").V(eA, "local");
  window.__ceThreadRunning = async () => {
    const work = await manager().getWorkInProgress();
    try {
      return work.filter(t => t.conversationId &&
        ["active-runtime","active-turn","unconfirmed-submission","pending-send"].includes(t.kind)
      ).map(t => t.conversationId);
    } finally { work?.[Symbol.dispose]?.(); }
  };
  window.__ceReleaseIdle = async (id,stillFree,inspectOnly) => {
    const rpc = manager();
    if (!stillFree() || id === root.dataset.ceActiveThread) return false;
    const work = await rpc.getWorkInProgress();
    try {
      if (!Array.isArray(work) || work.some(item=>!item.conversationId || item.conversationId===id)) return false;
      const [state,meta] = await Promise.all([rpc.getThreadExecutionState(id),rpc.getCachedConversationMetadata(id)]);
      if (!meta?.latestTurnId || meta.ephemeral || meta.sideConversation || meta.historyAttached ||
          state?.inProgress!==false || state.activeTurnId || !stillFree() || id===root.dataset.ceActiveThread) return false;
      if (!inspectOnly) await rpc.discardConversationFromCache(id);
      return true;
    } finally { work?.[Symbol.dispose]?.(); }
  };
  window.__ceRemoveThread = (id,remove) => remove ? manager().deleteConversation(id) :
    manager().archiveConversation(id,{cleanupWorktree:false});
  window.__ceSideRequest = (method, params) => eA.get(w.n, "local").sendRequest(method, params);
  window.__ceSetTitle = (id, title) =>
    manager().setThreadTitle(id, title, {source:"manual", requireAcknowledgement:true});
  window.__ceSourceSettings = async id => {
    const rpc = manager();
    const [chat, state, meta] = await Promise.all([
      rpc.getFollowUpContext(id),
      rpc.getThreadExecutionState(id),
      rpc.getCachedConversationMetadata(id)
    ]);
    const settings = chat?.latestCollaborationMode?.settings;
    return {model: settings?.model || state?.latestModel || meta?.latestModel,
            effort: settings?.reasoning_effort ?? state?.latestReasoningEffort,
            inProgress: state?.inProgress,
            cwd: chat?.cwd || meta?.cwd, title: meta?.title, lastTurnId: meta?.latestTurnId};
  };
  root.setAttribute("data-ce-active-thread", S && (!k || k === "local") ? S : "");
  root.dataset.ceRoute = eT.pathname;
  window.__ceNavigate = path => eP(path, {replace:true});
  window.__ceAttachFile = file => em.O.dispatchHostMessage({type:"add-context-file", file});
  return () => {
    root.removeAttribute("data-ce-active-thread");
    delete window.__ceThreadRunning;
    delete window.__ceReleaseIdle;
    delete window.__ceRemoveThread;
    delete window.__ceSideRequest;
    delete window.__ceSourceSettings;
    delete window.__ceSetTitle;
    delete window.__ceNavigate;
    delete window.__ceAttachFile;
  };
}, [S, k, eA, eP, eT.pathname]);
eC[11]!==S"""

# Use the same provider, host manager, item factory and dropdown as ZbbI.
MENU_PORTAL = br"""
function CeMenuPortal() {
  const scope = c.g(et.u);
  const actions = n("ronC").D();
  const [request, set] = f.useState(null);
  f.useLayoutEffect(() => {
    const manager = () => n("Dgwo").V(scope,"local");
    const bridge = {
      open:set,
      hydrate:id=>manager().ensureConversationHistoryLoaded(id,[],{force:true,includeDeferredItems:true}),
      read:id => actions.markThreadAsRead({conversationId:id,hostId:"local"}),
      async markdown(id) {
        const rpc = manager();
        await rpc.ensureConversationHistoryLoaded(id,[],{force:true,includeDeferredItems:true});
        const parent = (await rpc.getConversationAncestry(id))?.parentThreadId ?? null;
        if (parent) await rpc.ensureConversationHistoryLoaded(parent,[],{force:true,includeDeferredItems:true});
        return n("iYfO").d(scope,{conversationId:id,hostId:"local",parentConversationId:parent},
          new AbortController().signal);
      },
      items(entry,callbacks) {
        return n("T4qv").h({scope,actions,surface:"sidebar",isRowMenu:true,
          target:{conversationId:entry.id,hostId:"local",cwd:entry.workspace},...callbacks});
      }
    };
    window.__ceCodexMenu = bridge;
    return () => {
      if (window.__ceCodexMenu === bridge) delete window.__ceCodexMenu;
    };
  }, [scope,actions]);
  if (!request) return null;
  const done = () => {
    set(current => current === request ? null : current);
    request.closed();
  };
  const menu = (0,r.jsx)(n("rmk3").t,{
    trigger:"click", open:!request.closing, modal:false, items:request.items, align:"start",
    onOpenChange:open=>{
      if(!open && !request.closing && request.allowClose())
        set(current=>current===request?{...request,closing:true}:current);
    },
    onCloseAutoFocus:event=>{
      event.preventDefault();
      if(request.closing)done();
    },
    children:(0,r.jsx)("button",{tabIndex:-1,style:{position:"fixed",pointerEvents:"none",
      left:request.x,top:request.y,width:request.width,height:request.height,padding:0,opacity:0}})
  },request.key);
  return g.createPortal(menu,document.body);
}
"""

HEADER_MENU = br"""let ra=async (...args)=>{
  const items=await e8(...args);
  if(!ts || nf!=="local" || !window.__ceExtendMenu) return items;
  return window.__ceExtendMenu(items,ts);
};"""

THREAD_MENU_ANCHOR = b"let nO=ts;tC[175]!==nj"
THREAD_MENU_REPLACEMENT = b"""let nO=async (...args) => {
  const items = await ts(...args);
  if (!Array.isArray(items) || (en != null && en !== "local")) return items;
  const pin = await window.__ceThreadMenuPinItem?.(C);
  if (!pin) return items;
  const enhanced = items.filter(item => item.id !== "pin-thread" && item.id !== "unpin-thread");
  const rename = enhanced.findIndex(item => item.id === "rename-thread");
  enhanced.splice(rename + 1, 0, {...ey.d(tL, pin), message: pin.message});
  return enhanced;
};tC[175]!==nj"""


# The pinned SDK's factory skips initializeAsync for a Ready client.
# Keep identity resolution, recovery and subsequent account switches upstream.
HOME_FACTORY = b"return ep(t,n,em(E),E)"
HOME_LOCAL = b"""const client=ep(t,n,em(E),E);
if(window.__CE_PANEL_ID__==="sidebar" && !window.__CE_IS_SUBPANEL__ &&
   window.__CE_INITIAL_AUTH__?.authenticated && window.__ceStartHomeFlags)
  window.__ceStartHomeFlags(client);
return client"""


def patch_home(data):
    if data.count(HOME_FACTORY) != 1:
        raise ValueError("Missing home flag client factory")
    return data.replace(HOME_FACTORY, HOME_LOCAL, 1)


def patch_asset(name, original):
    if name not in WORKBENCH_ASSETS:
        return original
    original = mobile.patch(name, original)
    if name in mobile.ASSETS:
        return patch_paste_file.patch(name, original)
    if name == HOME_LOCALE:
        return patch_locale(original)
    if name == task_picker.ASSET:
        return patch_home(task_picker.patch(original))
    if name == READ_ASSET:
        anchor = b't.stopPropagation(),c.$(f,e,r.L(t))'
        if original.count(anchor) != 1:
            raise ValueError("Missing activity file link")
        original = original.replace(anchor, b't.stopPropagation(),window.__ceOpenReadFile?.(e)||c.$(f,e,r.L(t))')
        tool = b'c=(0,a.jsx)(ee.S,{...i,item:n,activityApp$:f,onExpand:h})'
        if original.count(tool) != 1:
            raise ValueError("Missing activity result row")
        return original.replace(tool, tool + b',c=window.__ceTerminalResult?.(a,n,c)??c')
    if name == HEADER_ASSET:
        more = b'className:tE,size:tV,uniform:"toolbar"===tV,color:tG,radius:void 0,ref:t5'
        if original.count(more) != 1:
            raise ValueError("Missing thread menu trigger")
        original = original.replace(more, b'"data-ce-thread-more":"",'+more)
        anchor = b'let ra=e8;'
        if original.count(anchor) != 1 or b'getItems:ra' not in original:
            raise ValueError("Missing conversation header menu")
        return original.replace(anchor, HEADER_MENU)
    if name == MANAGER_ASSET:
        if original.count(FORK_ANCHOR) != 1:
            raise ValueError(f"Missing side chat fork request in {name}")
        # A new local side chat seeded from a complete turn does not fork
        # persisted history. Leave all real forks and attached chats untouched.
        parent = b'let u=i.getConversation(o.sourceConversationId);if(u?.ephemeral===!0)throw Error('
        history = b'||lf(u?.historyMode,"Forking");'
        if original.count(parent) != 1 or original.count(history) != 1:
            raise ValueError(f"Missing side chat history preparation in {name}")
        original = original.replace(parent,
            b'let u=i.getConversation(o.sourceConversationId),ceSeeded=o.ceOpening&&o.sideConversation&&'
            b'o.ephemeral&&!o.attachToSource&&o.threadSource==="side_chat"&&i.getHostId()==="local"&&'
            b'Array.isArray(o.ceSeed)&&o.ceSeed.length>0;if(!ceSeeded&&u?.ephemeral===!0)throw Error(', 1)
        original = original.replace(history, b'||ceSeeded' + history, 1)
        source = (Path(__file__).resolve().parents[2] / "web/__ce_recover_fork.js").read_bytes()
        recovery = source.replace(b"window.__ceRecoverFork =", b"ceRecovery.__ceRecoverFork =").replace(
            b"window.__ceSideHistory =", b"ceRecovery.__ceSideHistory =")
        return original.replace(FORK_ANCHOR, FORK_REPLACEMENT.replace(b"__CE_RECOVERY__", recovery), 1)
    if name in HISTORY_BUTTONS:
        anchor = b'color:"ghost",size:"icon",className:"relative",' + HISTORY_BUTTONS[name]
        if original.count(anchor) != 1:
            raise ValueError(f"Missing history button in {name}")
        row = b'className:"flex items-center justify-between electron:h-toolbar'
        if original.count(row) != 1:
            raise ValueError("Missing mobile header")
        original = original.replace(row, b'"data-ce-header":"",'+row)
        back = b'A?(0,r.jsx)(ex,{onClick:C}):null' if "360989" in name else b'_?(0,a.jsx)(ek,{onClick:A}):null'
        fallback = b'onBack:C,showBackButton:A' if "360989" in name else b'onBack:A,showBackButton:_'
        if original.count(back) != 1 or original.count(fallback) != 1:
            raise ValueError("Missing mobile back control")
        original = original.replace(back, b'window.__CE_WORKBENCH_ENABLED__?null:'+back).replace(
            fallback, fallback[:-1]+b'!window.__CE_WORKBENCH_ENABLED__&&'+fallback[-1:])
        handler = b"eg" if "360989" in name else b"ex"
        title = b'color:"ghostActive",type:"button",onClick:' + handler + b',className:"min-w-0 flex-1 truncate !px-0'
        if original.count(title) != 1:
            raise ValueError(f"Missing title action in {name}")
        original = original.replace(title, title.replace(b"onClick:" + handler,
            b'"data-ce-outline-title":"",onClick:()=>window.__ceToggleOutline?.()'))
        if "360989" in name:
            # Keep rw's account-scoped subscriptions and the virtual history controller.
            for before, after in [
                (b'(nw||nI)&&(0,r.jsx)(rw,{bookmarkKey:n,enabled:nw&&(eP||null!=rd)',
                 b'(nw||nI||window.__CE_WORKBENCH_ENABLED__)&&(0,r.jsx)(rw,{bookmarkKey:n,enabled:window.__CE_WORKBENCH_ENABLED__||nw&&(eP||null!=rd)'),
                (b'showDefaultRail:nw,supportsSparseThreadNavigation:e8',
                 b'showDefaultRail:nw||window.__CE_WORKBENCH_ENABLED__,supportsSparseThreadNavigation:e8'),
                (b'iV({...t,isConversationHistoryComplete:eP})})(e$)',
                 b'iV({...t,isConversationHistoryComplete:eP||window.__CE_WORKBENCH_ENABLED__})})(e$)'),
                (b'function rm(e){let t,n,i,a,l,o,u,d,h=(0,s.c)(20)',
                 (Path(__file__).resolve().parents[2] / "web/__ce_outline.js").read_bytes() +
                 b'function rm(e){let t,n,i,a,l,o,u,d,h=(0,s.c)(20)'),
                (b'rm,{...i,getItems:a,onBookmarkChange:l}', b'rm,{...i,thread:t,getItems:a,onBookmarkChange:l}'),
                (b'return w.length<4?null:(h[16]!==rh',
                 b'if(window.__CE_WORKBENCH_ENABLED__&&e.thread)return (0,r.jsx)(CeOutline,{...t,items:w,scroll:f,hold:g},e.thread);'
                 b'return w.length<4?null:(h[16]!==rh'),
                (b'await e9.H(ty.current,ri(n),{signal:r},e=>e.querySelector(`[data-content-search-unit-key="${CSS.escape(s)}"]`))}),r1=',
                 b'await e9.H(ty.current,ri(n),{signal:r},e=>e.querySelector(`[data-content-search-unit-key="${CSS.escape(s)}"]`));return s}),r1='),
            ]:
                if original.count(before) != 1:
                    raise ValueError(f"Missing outline anchor: {before}")
                original = original.replace(before, after, 1)
        return original.replace(anchor, b'"data-ce-history":"",' + anchor)
    route = original[original.index(b"F2d0(e,t,n){"):original.index(ROUTER_ANCHOR)]
    for symbol in (b'w=n("Biv6")', b'eA=c.g(et.u)', b'S=eW'):
        if symbol not in route:
            raise ValueError(f"Missing workbench scope symbol {symbol} in {name}")
    settings = b'color:"ghost",size:"icon","aria-label":q,children:n'
    for anchor, replacement in (
        (b'n.d(t,{},{Q:function(e,t){p(e,t,e=>0===e.length?e:[])},Y:',
         b'n.d(t,{},{ceReady:r.u(a.u,({get:e})=>null!=e(c)&&null!=e(d)),Q:function(e,t){p(e,t,e=>0===e.length?e:[])},Y:'),
        (SIDE_ANCHOR, SIDE_ANCHOR + SIDE_BRIDGE),
        (SIDE_MOUNT, b'children:[n,o,l,s,d,(0,r.jsx)(CeAndroidSide,{})]}),u[22]'),
        (settings, b'"data-ce-settings":"",' + settings),
        (b'let el=A;L[21]!==D||L[22]!==V',
         b'let el=A;d.useEffect(()=>{if($!==void 0)return;const show=()=>el(true);'
         b'window.addEventListener("ce:profile",show);return()=>window.removeEventListener("ce:profile",show)},[el,$]);'
         b'L[21]!==D||L[22]!==V'),
        (task_picker.SCOPE, task_picker.SCOPE + task_picker.ROUTER_BRIDGE + MENU_PORTAL),
        (task_picker.ROUTE, task_picker.ROUTE_PATCH.replace(
            b'(0,r.jsx)(CeTaskPortal,{})', b'(0,r.jsx)(CeTaskPortal,{}),(0,r.jsx)(CeMenuPortal,{})')),
        (ROUTER_ANCHOR, ROUTER_REPLACEMENT),
        (THREAD_MENU_ANCHOR, THREAD_MENU_REPLACEMENT),
    ):
        if original.count(anchor) != 1:
            raise ValueError(f"Unexpected workbench integration point: {name} {anchor}")
        original = original.replace(anchor, replacement, 1)
    return original
