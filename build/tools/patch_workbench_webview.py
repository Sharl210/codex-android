"""Wire Android actions into the pinned extension's existing React menu."""


HISTORY_BUTTONS = {
    "assets/async/360989.507d282ccf.js": b'"aria-label":W,children:[w,b]',
    "assets/async/258045.daaf7e163e.js": b'"aria-label":H,children:[y,w]',
}
WORKBENCH_ASSETS = ("assets/async/381003.69acfc58ce.js", *HISTORY_BUTTONS)
# F2d0 mounts the active route. Biv6.n is its live request client, Dgwo.V the manager RPC.
ROUTER_ANCHOR = b"let eB=k;eC[11]!==S"
ROUTER_REPLACEMENT = b"""let eB=k;
(0,f.useEffect)(() => {
  const root = document.getElementById("root");
  if (!root) return;
  const manager = () => n("Dgwo").V(eA, "local");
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
            cwd: chat?.cwd || meta?.cwd, title: meta?.title, lastTurnId: meta?.latestTurnId};
  };
  root.setAttribute("data-ce-active-thread", S && (!k || k === "local") ? S : "");
  root.dataset.ceRoute = eT.pathname;
  window.__ceNavigate = path => eP(path, {replace:true});
  window.__ceAttachFile = file => em.O.dispatchHostMessage({type:"add-context-file", file});
  return () => {
    root.removeAttribute("data-ce-active-thread");
    delete window.__ceSideRequest;
    delete window.__ceSourceSettings;
    delete window.__ceSetTitle;
    delete window.__ceNavigate;
    delete window.__ceAttachFile;
  };
}, [S, k, eA, eP, eT.pathname]);
eC[11]!==S"""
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


def patch_asset(name, original):
    if name not in WORKBENCH_ASSETS:
        return original
    if name in HISTORY_BUTTONS:
        anchor = b'color:"ghost",size:"icon",className:"relative",' + HISTORY_BUTTONS[name]
        if original.count(anchor) != 1:
            raise ValueError(f"Missing history button in {name}")
        handler = b"eg" if "360989" in name else b"ex"
        title = b'color:"ghostActive",type:"button",onClick:' + handler + b',className:"min-w-0 flex-1 truncate !px-0'
        if original.count(title) != 1:
            raise ValueError(f"Missing title action in {name}")
        original = original.replace(title, title.replace(b"onClick:" + handler,
            b'onClick:event=>window.__ceRenameConversation?.(event.currentTarget.textContent)'))
        return original.replace(anchor, b'"data-ce-history":"",' + anchor)
    route = original[original.index(b"F2d0(e,t,n){"):original.index(ROUTER_ANCHOR)]
    for symbol in (b'w=n("Biv6")', b'eA=c.g(et.u)', b'S=eW'):
        if symbol not in route:
            raise ValueError(f"Missing workbench scope symbol {symbol} in {name}")
    settings = b'color:"ghost",size:"icon","aria-label":q,children:n'
    for anchor, replacement in (
        (settings, b'"data-ce-settings":"",' + settings),
        (ROUTER_ANCHOR, ROUTER_REPLACEMENT),
        (THREAD_MENU_ANCHOR, THREAD_MENU_REPLACEMENT),
    ):
        if original.count(anchor) != 1:
            raise ValueError(f"Unexpected workbench integration point: {name} {anchor}")
        original = original.replace(anchor, replacement, 1)
    return original
