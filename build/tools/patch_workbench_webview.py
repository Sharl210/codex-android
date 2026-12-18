"""Wire Android actions into the pinned extension's existing React menu."""


THREAD_MENU_ASSET = "assets/async/726999.e9bf9a7352.js"
ROUTER_ASSET = "assets/async/341294.775cad02c8.js"
WORKBENCH_ASSETS = (THREAD_MENU_ASSET, ROUTER_ASSET)
ROUTER_ANCHOR = b'let eW=k;eS[11]!==x'
ROUTER_REPLACEMENT = b"""let eW=k;
(0,f.useEffect)(() => {
  const root = document.getElementById("root");
  if (!root) return;
  root.setAttribute("data-ce-active-thread", eq && (!k || k === "local") ? eq : "");
  return () => root.removeAttribute("data-ce-active-thread");
}, [eq, k]);
eS[11]!==x"""
THREAD_MENU_ANCHOR = b"let rn=e9;if(null==tl&&null==tu&&!t3&&!t9)"
THREAD_MENU_REPLACEMENT = b"""let rn=c.useMemo(() => async (...args) => {
  const items = await e9(...args);
  if (tl == null || (nf != null && nf !== "local")) return items;
  const pin = await window.__ceThreadMenuPinItem?.(tl);
  if (!pin) return items;
  const enhanced = items.filter(item => item.id !== "pin-thread" && item.id !== "unpin-thread");
  const rename = enhanced.findIndex(item => item.id === "rename-thread");
  const formatted = n("QEW4").d(tQ, pin, tZ ? "chat" : void 0);
  enhanced.splice(rename + 1, 0, { ...formatted, message: pin.message });
  return enhanced;
}, [e9, tl, nf, tQ, tZ]);if(null==tl&&null==tu&&!t3&&!t9)"""


def patch_asset(name, original):
    if name == THREAD_MENU_ASSET:
        anchor, replacement = THREAD_MENU_ANCHOR, THREAD_MENU_REPLACEMENT
    elif name == ROUTER_ASSET:
        anchor, replacement = ROUTER_ANCHOR, ROUTER_REPLACEMENT
    else:
        return original
    if original.count(anchor) != 1:
        raise ValueError(f"The pinned extension's workbench integration changed: {name}")
    return original.replace(anchor, replacement, 1)
