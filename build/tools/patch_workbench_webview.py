"""Wire Android actions into the pinned extension's existing React menu."""


HISTORY_BUTTONS = {
    "assets/async/360989.507d282ccf.js": b'"aria-label":W,children:[w,b]',
    "assets/async/258045.daaf7e163e.js": b'"aria-label":H,children:[y,w]',
}
MANAGER = "assets/async/885943.e8ad8941e7.js"
MANAGER_ANCHOR = b"this.requestClient=g;let U=this.settings.restricted"
MANAGER_REPLACEMENT = b"""this.requestClient=g;
if (m === "local" && typeof window !== "undefined") {
  window.__ceSideRequest = (method, params) => this.sendRequest(method, params);
  window.__ceSetTitle = (id, title) => this.setThreadTitle(id, title, {source:"manual"});
  window.__ceSourceSettings = id => {
    const chat = this.getConversation(id);
    const settings = chat?.latestCollaborationMode?.settings;
    return {model: settings?.model || chat?.latestModel,
            effort: settings?.reasoning_effort ?? chat?.latestReasoningEffort,
            cwd: chat?.cwd, title: chat?.title,
            lastTurnId: this.getCachedConversationMetadata(id)?.latestTurnId};
  };
}
let U=this.settings.restricted"""
WORKBENCH_ASSETS = ("assets/async/381003.69acfc58ce.js", MANAGER, *HISTORY_BUTTONS)
ROUTER_ANCHOR = b"let eB=k;eC[11]!==S"
ROUTER_REPLACEMENT = b"""let eB=k;
(0,f.useEffect)(() => {
  const root = document.getElementById("root");
  if (!root) return;
  root.setAttribute("data-ce-active-thread", eU && (!k || k === "local") ? eU : "");
  root.dataset.ceRoute = eT.pathname;
  window.__ceNavigate = path => eP(path, {replace:true});
  window.__ceAttachFile = file => em.O.dispatchHostMessage({type:"add-context-file", file});
  return () => {
    root.removeAttribute("data-ce-active-thread");
    delete window.__ceNavigate;
    delete window.__ceAttachFile;
  };
}, [eU, k, eA, eP, eT.pathname]);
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
    if name == MANAGER:
        if original.count(MANAGER_ANCHOR) != 1:
            raise ValueError(f"Missing local conversation manager in {name}")
        return original.replace(MANAGER_ANCHOR, MANAGER_REPLACEMENT, 1)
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
