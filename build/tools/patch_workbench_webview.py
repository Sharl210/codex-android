"""Wire Android actions into the pinned extension's existing React menu."""


from pathlib import Path

import patch_automation_picker as task_picker
import patch_paste_file
import patch_mobile_controls as mobile


HISTORY_BUTTONS = {
    "assets/async/276539.e5beed7c8c.js": b'"aria-label":W,children:[w,b]',
    "assets/async/408433.c8e71e99b5.js": b'"aria-label":R,children:[y,w]',
}
MANAGER_ASSET = "assets/async/431217.5f0c096d93.js"
HEADER_ASSET = "assets/async/698949.170a0fd763.js"
READ_ASSET = "assets/async/613960.1816da22f2.js"
HOME_LOCALE = "assets/async/563505.09ba0b9fb4.js"


def patch_locale(data):
    anchor = b'O?.get("enable_i18n",!1)'
    if data.count(anchor) != 1:
        raise ValueError("Missing locale default")
    return data.replace(anchor, b'O?.get("enable_i18n",!!window.__CE_HOST_LOCALE__)??!!window.__CE_HOST_LOCALE__', 1)


WORKBENCH_ASSETS = (HOME_LOCALE, READ_ASSET, "assets/async/386956.dc95d7ae7a.js", HEADER_ASSET, MANAGER_ASSET, task_picker.ASSET, *HISTORY_BUTTONS, *mobile.ASSETS)

# Keep recovery inside the manager's fork transaction. This way the manager still
# registers the new thread, establishes its streams and inherits the parent's tier.
FORK_ANCHOR = b'await i.sendRequest("thread/fork",r.request,v)'
FORK_REPLACEMENT = br"""await (async () => {
  if (!o.ceOpening || !o.sideConversation || !o.ephemeral ||
      i.getHostId() !== "local" || r.request.threadSource !== "side_chat") {
    return i.sendRequest("thread/fork",r.request,v);
  }
  const ceRecovery = {};
  __CE_RECOVERY__
  const send = (method, params) => i.sendRequest(method, params, v);
  if (!o.ceDirect && o.lastTurnId && !o.ceSeed && !i.getConversation?.(o.sourceConversationId)?.ephemeral) {
    let fork;
    try { fork = await send("thread/fork",r.request); }
    catch (error) {
      const reason=String(error?.message ?? error);
      if (!/rollout path|codex home directory|no rollout found|missing rollout|rollout.*not found|no saved rollout|thread not found|no rollout.*thread|cannot fork (?:an )?(?:ephemeral|unpersisted) thread|thread (?:is )?not persisted|forking is not available for threads using paginated history|(?:fork|forking).{0,40}(?:unsupported|not supported)/i.test(reason)) throw error;
    }
    if (fork) {
      const id = fork.thread?.id;
      if (!id || id===r.request.threadId || !fork.thread.ephemeral) throw Error("Invalid side chat");
      try {
        for (const items of ceRecovery.__ceSideHistory.batches([],o.cePrefix || []))
          await send("thread/inject_items",{threadId:id,items});
        return fork;
      } catch (error) {
        await send("thread/unsubscribe",{threadId:id}).catch(()=>{});
        throw error;
      }
    }
  }
  return ceRecovery.__ceRecoverFork({...r.request,path:undefined},send,
    o.ceSeed ? {prefix:o.ceSeed} : {lastTurnId:o.lastTurnId,prefix:o.cePrefix});
})()"""

# vLpE owns tSEg.G, the route scope read by LocalConversationSideChatTab.
# A portal keeps the real route, manager, model picker and composer providers.
SIDE_ANCHOR = b'g=n("tSEg"),m=n("kl6F"),v=n("PCxL"),y=n("g6fo"),b=n("eviP"),_=n("NRiK"),w=n("NnGo");'
SIDE_BRIDGE = b"""
class CeSideBoundary extends o.Component {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  componentDidCatch(error) { this.props.report(error); }
  render() { return this.state.failed ? null : this.props.children; }
}
function CeAndroidSide() {
  const scope = a.g(g.G);
  const client = scope.value.routeKind === "client-local-thread" ? scope.value.clientThreadId : null;
  const resolved = a._(m.T,client);
  const parent = g.Q(scope.value) || (client && resolved);
  const [chat, setChat] = o.useState(null);
  o.useLayoutEffect(() => {
    if (!parent ||
        (scope.value.hostId && scope.value.hostId !== "local")) return;
    const routes = window.__ceNativeSide ??= new Map();
    const manager = () => n("Dgwo").V(scope, "local");
    const bridge = {
      mount: setChat,
      async create({lastTurnId,seed,prefix}, settings) {
        let stage="context";
        try {
          const mode=scope.get(s.dX,parent);
          const cwd=scope.get(s.t,parent) || settings?.cwd;
          const roots=scope.get(n("V0vl").t,parent);
          const workspaceRoots=roots?.pending?.runtimeWorkspaceRoots ?? scope.get(s.Rp,parent) ??
            roots?.applied?.runtimeWorkspaceRoots ?? (cwd ? [cwd] : null);
          if(!workspaceRoots)throw Error("Workspace not ready");
          stage="instructions";
          // WebView hosts do not always supply the desktop thread configuration service.
          let host;
          if(!settings?.direct && n("GaA7").y?.threadConfiguration){
            const instructionOverrides=n("zHSq").s(scope.get(n("OMIV").M),
              scope.get(s.y6,parent) ?? mode?.settings?.model ?? settings?.model ?? null);
            const result=await n("v3eX").Y({cwd,hostId:"local",threadId:parent,instructionOverrides,
              ...n("KJlv").c(scope,"local",true)?{hostedAutomationsEnabled:true}:{},
              includeProseDetailLevelInstructions:false});
            host=result.instructions;
          }
          if(routes.get(parent)!==bridge)throw Object.assign(Error("Route changed"),{ceStage:"context"});
          stage="fork";
          const child=await manager().forkConversationFromLatest(JSON.parse(JSON.stringify({
            ceOpening:true,ceDirect:!!(settings?.direct||seed?.length),ceSeed:seed,cePrefix:prefix,lastTurnId,sourceConversationId:parent,threadSource:"side_chat",cwd,workspaceRoots,
            collaborationMode:mode,model:mode?.settings?.model || settings?.model || undefined,
            reasoningEffort:mode?.settings?.reasoning_effort ?? settings?.effort,
            ephemeral:true,addForkedSyntheticItem:false,sideConversation:true,
            developerInstructions:n("ybHr").I({host,persistent:false}),
            sideConversationParentNavigationPath:scope.value.pathname+(scope.value.search??"")
          })));
          return {conversationId:child.conversationId,hostId:"local",persistent:!child.ephemeral,prefixIncluded:true,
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
          try {
            await rpc.ensureConversationHistoryLoaded(id, [], {force:true,includeDeferredItems:true});
            const fresh = await rpc.getLoadedConversationHistory(id, {});
            if (id===parent && cached?.turns?.at(-1)?.status==="inProgress" &&
                fresh?.turns?.at(-1)?.status!=="inProgress") {
              fresh?.[Symbol.dispose]?.();
              return cached;
            }
            cached?.[Symbol.dispose]?.();
            cached = fresh;
          } catch (error) {
            if (id===parent && cached?.turns?.length) return cached;
            cached?.[Symbol.dispose]?.();
            throw error;
          }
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
SIDE_MOUNT = b'children:[n,o,s,l,d]}),u[23]'
# The IDE wraps home in a first-run redirect. Login opens /first-run directly.
HOME_GATE = b's=n("bW0f");n.d(t,{},{R:function(e){let t,n=(0,i.c)(4),{children:l}=e,d=s.z();'
ANDROID_HOME_GATE = HOME_GATE + b'if(window.__CE_PANEL_ID__==="sidebar"&&!window.__CE_IS_SUBPANEL__)return l;'

# F2d0 mounts the active route. Biv6.n is its live request client, Dgwo.V the manager RPC.
ROUTER_ANCHOR = b"let eG=k;eE[11]!==S"
ROUTER_REPLACEMENT = b"""let eG=k;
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
    const [chat, state, meta] = (await Promise.allSettled([
      rpc.getFollowUpContext(id),
      rpc.getThreadExecutionState(id),
      rpc.getCachedConversationMetadata(id)
    ])).map(result=>result.value);
    const settings = chat?.latestCollaborationMode?.settings;
    return {model: settings?.model || state?.latestModel || meta?.latestModel,
            effort: settings?.reasoning_effort ?? state?.latestReasoningEffort,
            inProgress: state?.inProgress,
            cwd: chat?.cwd || meta?.cwd, title: meta?.title, lastTurnId: meta?.latestTurnId};
  };
  root.setAttribute("data-ce-active-thread", S && (!k || k === "local") ? S : "");
  root.dataset.ceRoute = eT.pathname;
  window.__ceNavigate = path => eR(path, {replace:true});
  window.dispatchEvent(new Event("ce:route-ready"));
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
}, [S, k, eA, eR, eT.pathname]);
eE[11]!==S"""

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
      ancestry:id=>manager().getConversationAncestry(id),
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

HEADER_MENU = br"""let rr=async (...args)=>{
  const items=await e7(...args);
  if(!td || nm!=="local" || !window.__ceExtendMenu) return items;
  return window.__ceExtendMenu(items,td);
};"""

THREAD_MENU_ANCHOR = b"let nA=ti;tI[167]!==nE"
THREAD_MENU_REPLACEMENT = b"""let nA=async (...args) => {
  const items = await ti(...args);
  if (!Array.isArray(items) || (z != null && z !== "local")) return items;
  const pin = await window.__ceThreadMenuPinItem?.(o);
  if (!pin) return items;
  const enhanced = items.filter(item => item.id !== "pin-thread" && item.id !== "unpin-thread");
  const rename = enhanced.findIndex(item => item.id === "rename-thread");
  enhanced.splice(rename + 1, 0, {...eo.d(tR, pin), message: pin.message});
  return enhanced;
};tI[167]!==nE"""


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


def side_fork_request():
    source = (Path(__file__).resolve().parents[2] / "web/__ce_recover_fork.js").read_bytes()
    recovery = source.replace(b"window.__ceRecoverFork =", b"ceRecovery.__ceRecoverFork =").replace(
        b"window.__ceSideHistory =", b"ceRecovery.__ceSideHistory =")
    return FORK_REPLACEMENT.replace(b"__CE_RECOVERY__", recovery)


# Dgwo.V may dispatch to the Node extension instead of the WebView manager.
# Both copies must recover inside the native thread-start notification transaction.
def patch_extension_host(original):
    parent = b'let c=i.getConversation(a.sourceConversationId);if(c?.ephemeral===!0)throw new Error('
    history = b'&&hC(c?.historyMode,"Forking");'
    prepare = b'let v=await h.prepareRequest(),S=a.trace'
    request = b'await i.sendRequest("thread/fork",v.request,b)'
    # Both the request result and thread/started can suppress later turn events.
    started = b'n==="thread/started"&&i!=null&&UU(i)'
    created = b'if(n&&"ephemeral"in r&&r.ephemeral===!0){let i=Cy(o);'
    for anchor in (parent, history, prepare, request, started, created):
        if original.count(anchor) != 1:
            raise ValueError(f"Missing or ambiguous extension side chat anchor: {anchor!r}")
    original = original.replace(started, started + b'&&i.threadSource!=="side_chat"', 1)
    original = original.replace(created,
        b'if(n&&"ephemeral"in r&&r.ephemeral===!0&&r.threadSource!=="side_chat"){let i=Cy(o);', 1)
    original = original.replace(parent,
        b'let c=i.getConversation(a.sourceConversationId),ceSideSnapshot=a.ceOpening&&a.sideConversation&&'
        b'a.ephemeral&&!a.attachToSource&&a.threadSource==="side_chat"&&i.getHostId()==="local"&&'
        b'(a.lastTurnId||Array.isArray(a.ceSeed)&&a.ceSeed.length>0);if(!ceSideSnapshot&&c?.ephemeral===!0)throw new Error(', 1)
    original = original.replace(history, b'&&!ceSideSnapshot' + history, 1)
    original = original.replace(prepare,
        b'let v=ceSideSnapshot&&a.ceDirect?(' + SIDE_REQUEST + b')(a):await h.prepareRequest(),S=a.trace', 1)
    return original.replace(request,
        b'await (async (o,r,i,v) => ' + side_fork_request() + b')(a,v,i,b)', 1)


SIDE_REQUEST = (
    b'o=>({request:{threadId:o.sourceConversationId,cwd:o.cwd,runtimeWorkspaceRoots:o.workspaceRoots,'
    b'model:o.model,developerInstructions:o.developerInstructions,threadSource:"side_chat",'
    b'ephemeral:true,excludeTurns:true,lastTurnId:o.lastTurnId,'
    b'config:o.reasoningEffort?{model_reasoning_effort:o.reasoningEffort}:undefined}})'
)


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
        link = b'"data-agent-activity-file-link":!0,role:"link",tabIndex:0,onClick:n'
        if original.count(link) != 1:
            raise ValueError("Missing activity file press handler")
        original = original.replace(link, link + b',onPointerDown:t=>window.__ceReadPress?.(t,e)')
        tool = b'c=(0,a.jsx)(ee.S,{...i,item:n,activityApp$:f,onExpand:h})'
        if original.count(tool) != 1:
            raise ValueError("Missing activity result row")
        return original.replace(tool, tool + b',c=window.__ceTerminalResult?.(a,n,c)??c')
    if name == HEADER_ASSET:
        more = b'className:e.triggerButtonClassName,size:tV,uniform:"toolbar"===tV,color:tG,radius:void 0,ref:t2'
        if original.count(more) != 1:
            raise ValueError("Missing thread menu trigger")
        original = original.replace(more, b'"data-ce-thread-more":"",'+more)
        anchor = b'let rr=e7;'
        if original.count(anchor) != 1 or b'getItems:rr' not in original:
            raise ValueError("Missing conversation header menu")
        return original.replace(anchor, HEADER_MENU)
    if name == MANAGER_ASSET:
        if original.count(FORK_ANCHOR) != 1:
            raise ValueError(f"Missing side chat fork request in {name}")
        # Only local temporary chats have an explicit snapshot or a recoverable boundary.
        parent = b'let u=i.getConversation(o.sourceConversationId);if(u?.ephemeral===!0)throw Error('
        history = b'||lD(u?.historyMode,"Forking");'
        if original.count(parent) != 1 or original.count(history) != 1:
            raise ValueError(f"Missing side chat history preparation in {name}")
        original = original.replace(parent,
            b'let u=i.getConversation(o.sourceConversationId),ceSideSnapshot=o.ceOpening&&o.sideConversation&&'
            b'o.ephemeral&&!o.attachToSource&&o.threadSource==="side_chat"&&i.getHostId()==="local"&&'
            b'(o.lastTurnId||Array.isArray(o.ceSeed)&&o.ceSeed.length>0);if(!ceSideSnapshot&&u?.ephemeral===!0)throw Error(', 1)
        original = original.replace(history, b'||ceSideSnapshot' + history, 1)
        prepare = b'let r=await m.prepareRequest(),c=o.trace'
        if original.count(prepare) != 1:
            raise ValueError("Missing local request preparation")
        original = original.replace(prepare,
            b'let r=ceSideSnapshot&&o.ceDirect?(' + SIDE_REQUEST + b')(o):await m.prepareRequest(),c=o.trace', 1)
        return original.replace(FORK_ANCHOR, side_fork_request(), 1)
    if name in HISTORY_BUTTONS:
        anchor = b'color:"ghost",size:"icon",className:"relative",' + HISTORY_BUTTONS[name]
        if original.count(anchor) != 1:
            raise ValueError(f"Missing history button in {name}")
        row = b'className:"flex items-center justify-between electron:h-toolbar'
        if original.count(row) != 1:
            raise ValueError("Missing mobile header")
        original = original.replace(row, b'"data-ce-header":"",'+row)
        back = b'A?(0,r.jsx)(ex,{onClick:C}):null' if "276539" in name else b'_?(0,a.jsx)(ek,{onClick:A}):null'
        fallback = b'onBack:C,showBackButton:A' if "276539" in name else b'onBack:A,showBackButton:_'
        if original.count(back) != 1 or original.count(fallback) != 1:
            raise ValueError("Missing mobile back control")
        original = original.replace(back, b'window.__CE_WORKBENCH_ENABLED__?null:'+back).replace(
            fallback, fallback[:-1]+b'!window.__CE_WORKBENCH_ENABLED__&&'+fallback[-1:])
        handler = b"eg" if "276539" in name else b"ex"
        title = b'color:"ghostActive",type:"button",onClick:' + handler + b',className:"min-w-0 flex-1 truncate !px-0'
        if original.count(title) != 1:
            raise ValueError(f"Missing title action in {name}")
        original = original.replace(title, title.replace(b"onClick:" + handler,
            b'"data-ce-outline-title":"",onClick:()=>window.__ceToggleOutline?.()'))
        if "276539" in name:
            # Keep rA's account-scoped subscriptions and the virtual history controller.
            for before, after in [
                (b'(nk||nP)&&(0,r.jsx)(rA,{bookmarkKey:p,enabled:nk&&(eF||null!=rI)',
                 b'(nk||nP||window.__CE_WORKBENCH_ENABLED__)&&(0,r.jsx)(rA,{bookmarkKey:p,enabled:window.__CE_WORKBENCH_ENABLED__||nk&&(eF||null!=rI)'),
                # Paginated threads expose turn positions even without the desktop timeline.
                (b'showDefaultRail:nk,supportsSparseThreadNavigation:tp,threadHistoryMode:tc',
                 b'showDefaultRail:nk||window.__CE_WORKBENCH_ENABLED__,supportsSparseThreadNavigation:tp||window.__CE_WORKBENCH_ENABLED__&&!eK&&"paginated"===tc,threadHistoryMode:tc'),
                (b'aJ({...t,isConversationHistoryComplete:eF})})(e8)',
                 b'aJ({...t,isConversationHistoryComplete:eF||window.__CE_WORKBENCH_ENABLED__})})(e8)'),
                # Keep cursor-less input previews usable, even if a later jump fails.
                (b'r6=eV.K(async e=>{if(null==rI)return null;let{previewsByTurnId:t}=rI,n=t.get(e);if(null!=n&&!("failed"in n))return"pending"in n?n.pending:n;',
                 b'r6=eV.K(async(e,cePreview=false)=>{if(null==rI)return null;let{previewsByTurnId:t}=rI,n=t.get(e);'
                 b'if(n?.pending){let v=await n.pending;if(cePreview||v?.turnCursor!=null)return v;n=t.get(e)}'
                 b'if(n?.previews&&(cePreview||n.turnCursor!=null))return n;'),
                (b'await r6(t)!=null),st=eV.K',b'await r6(t,true)!=null),st=eV.K'),
                (b't.set(e,n??{failed:!0}),rb(e=>e+1)',b't.set(e,n??ceKeep??{failed:!0}),rb(e=>e+1)'),
                (b'let r=rI.historyItems.find(t=>t.turnId===e);',b'let ceKeep=n?.previews?n:null,r=rI.historyItems.find(t=>t.turnId===e);'),
                (b'let r=e.pageBackwardsCursor;if(e.descendingOffset>0){let{response:n}=await t({cursor:r,limit:e.descendingOffset,itemsView:"notLoaded",sortDirection:"desc"});if(null==(r=n.nextCursor))return null}let{response:{data:s,backwardsCursor:a},itemsPaginationByTurnId:i}=await t({cursor:r,limit:1,itemsView:"full",sortDirection:"desc"}),l=s[0],o=a??r;if(l?.id!==e.turnId||null==o)return null;',
                 b'let ce=await ceReadPromptPage(e,t,ceArgs=>m.V(ec,I).sendRequest("thread/items/list",{threadId:p,...ceArgs}),'
                 b'ceArgs=>m.V(ec,I).sendRequest("thread/turns/list",{threadId:p,...ceArgs}),cePreview);if(!ce)return null;let{result:{response:{data:s,backwardsCursor:a},itemsPaginationByTurnId:i},cursor:r}=ce,l=s[0],o=a??r;if(null==o&&!cePreview)return null;'),
                # A cached cursor can expire while the model is still streaming.
                (b'st=eV.K(async({id:e,isLoaded:t,turnKey:n},r)=>{let s=e;if(!1===t||null==rk.current.get(n)){let t=await r6(n),a=t?.previews.find(({itemId:t})=>nw.j(n,t)===e)??t?.previews[0];',
                 b'st=eV.K(async({id:e,isLoaded:t,turnKey:n,bookmarkId:ceMark},r,ceRefresh)=>{let s=e;'
                 b'if(ceRefresh&&rI&&rI.previewsByTurnId.get(n)?.turnCursor!=null)rI.previewsByTurnId.delete(n);'
                 b'if(!1===t||null==rk.current.get(n)||ceRefresh&&rI){let t=await r6(n),a=ceChoosePrompt(t?.previews,n,e,ceMark);'),
                (b'function rS(e){let t,n,a,i,l,o,u,d,h=(0,s.c)(20)',
                 (Path(__file__).resolve().parents[2] / "web/__ce_outline.js").read_bytes() +
                 b'function rS(e){let t,n,a,i,l,o,u,d,h=(0,s.c)(20)'),
                (b'rS,{...a,getItems:i,onBookmarkChange:l}', b'rS,{...a,thread:t,getItems:i,onBookmarkChange:l}'),
                (b'return w.length<4?null:(h[16]!==rb',
                 b'if(window.__CE_WORKBENCH_ENABLED__&&e.thread)return (0,r.jsx)(CeOutline,{...t,items:w,scroll:f,hold:g},e.thread);'
                 b'return w.length<4?null:(h[16]!==rb'),
                (b'await te.H(tL.current,n9(n),{signal:r},e=>e.querySelector(`[data-content-search-unit-key="${CSS.escape(s)}"]`))}),sn=',
                 b'await te.H(tL.current,n9(n),{signal:r},e=>e.querySelector(`[data-content-search-unit-key="${CSS.escape(s)}"]`));return s}),sn='),
            ]:
                if original.count(before) != 1:
                    raise ValueError(f"Missing outline anchor: {before}")
                original = original.replace(before, after, 1)
        return original.replace(anchor, b'"data-ce-history":"",' + anchor)
    route = original[original.index(b"F2d0(e,t,n){"):original.index(ROUTER_ANCHOR)]
    for symbol in (b'w=n("Biv6")', b'eA=c.g(et.u)', b'S=eK', b'eR=v.Ic()', b'em=n("TL6G")'):
        if symbol not in route:
            raise ValueError(f"Missing workbench scope symbol {symbol} in {name}")
    settings = b'color:"ghost",size:"icon","aria-label":U,children:n'
    for anchor, replacement in (
        (b'n.d(t,{},{Q:function(e,t){p(e,t,e=>0===e.length?e:[])},Y:',
         b'n.d(t,{},{ceReady:r.u(a.u,({get:e})=>null!=e(c)&&null!=e(d)),Q:function(e,t){p(e,t,e=>0===e.length?e:[])},Y:'),
        (SIDE_ANCHOR, SIDE_ANCHOR + SIDE_BRIDGE),
        (SIDE_MOUNT, b'children:[n,o,s,l,d,(0,r.jsx)(CeAndroidSide,{})]}),u[23]'),
        (settings, b'"data-ce-settings":"",' + settings),
        (b'let el=A;N[21]!==L||N[22]!==Q',
         b'let el=A;d.useEffect(()=>{if(z!==void 0)return;const show=()=>el(true);'
         b'window.addEventListener("ce:profile",show);return()=>window.removeEventListener("ce:profile",show)},[el,z]);'
         b'N[21]!==L||N[22]!==Q'),
        (task_picker.SCOPE, task_picker.SCOPE + task_picker.ROUTER_BRIDGE + MENU_PORTAL),
        (task_picker.ROUTE, task_picker.ROUTE_PATCH.replace(
            b'(0,r.jsx)(CeTaskPortal,{})', b'(0,r.jsx)(CeTaskPortal,{}),(0,r.jsx)(CeMenuPortal,{})')),
        (HOME_GATE, ANDROID_HOME_GATE),
        (ROUTER_ANCHOR, ROUTER_REPLACEMENT),
        (THREAD_MENU_ANCHOR, THREAD_MENU_REPLACEMENT),
    ):
        if original.count(anchor) != 1:
            raise ValueError(f"Unexpected workbench integration point: {name} {anchor}")
        original = original.replace(anchor, replacement, 1)
    return original
