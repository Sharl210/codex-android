"""Wire Android actions into the pinned extension's existing React menu."""


WORKBENCH_ASSETS = ("assets/async/381003.69acfc58ce.js",)
ROUTER_ANCHOR = b"let eB=k;eC[11]!==S"
ROUTER_REPLACEMENT = b"""let eB=k;
(0,f.useEffect)(() => {
  const root = document.getElementById("root");
  if (!root) return;
  root.setAttribute("data-ce-active-thread", eU && (!k || k === "local") ? eU : "");
  return () => root.removeAttribute("data-ce-active-thread");
}, [eU, k]);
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
    for anchor, replacement in (
        (ROUTER_ANCHOR, ROUTER_REPLACEMENT),
        (THREAD_MENU_ANCHOR, THREAD_MENU_REPLACEMENT),
    ):
        if original.count(anchor) != 1:
            raise ValueError(f"Unexpected workbench integration point: {name} {anchor}")
        original = original.replace(anchor, replacement, 1)
    return original
