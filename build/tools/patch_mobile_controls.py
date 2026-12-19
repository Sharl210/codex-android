"""Touch controls and local effort preferences for the pinned webview."""

COMPOSER = "assets/async/752753.e8e1981423.js"
REQUEST = "assets/async/464700.d2fd7c3d8f.js"
SETTINGS = "assets/async/143703.4c9dfb54f7.js"
CATALOG = "assets/async/442182.c2d21c93a6.js"
ASSETS = (COMPOSER, REQUEST, SETTINGS, CATALOG)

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
      style:{position:"fixed",zIndex:2147483646,background:"#232323",color:"white",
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

# The pre-hydration textarea is swapped for a scoped editor. Transfer its
# queue along the same path as the extension's initial image attachments.
EARLY = b"""
if (t.target === e && t.cancelable && !t.defaultPrevented &&
    (t.type === "paste" || t.type === "beforeinput" && t.inputType === "insertFromPaste")) {
  const data = t.clipboardData ?? t.dataTransfer;
  const text = data?.getData("text/plain") || t.data;
  if (!data?.files?.length && !data?.types?.includes("Files") && text &&
      (text.length > 5120 || new TextEncoder().encode(text).byteLength > 5120)) {
    t.preventDefault();
    t.stopImmediatePropagation();
    (e.cePendingText ??= []).push(text);
    e.dispatchEvent(new Event("pending-input-ready"));
    return;
  }
}
"""

CHANGES = {
    COMPOSER: [
        (b'function rh(e){let t,n,r,s,i,l,d,c,u,m,p,g=(0,a.c)(29)',
         USAGE + b'function rh(e){let t,n,r,s,i,l,d,c,u,m,p,g=(0,a.c)(29)'),
        (b'(0,o.jsx)(eS.m,{content:d,align:"center",sideOffset:4,children:m})',
         b'(0,o.jsx)(CeUsage,{content:d,label:c,children:m})'),
    ],
    REQUEST: [
        (b'summaryProduct:f,isImmediateResponse:!0,autoResolution:_,fitViewport:c',
         b'summaryProduct:f,ceManualConfirm:!0,isImmediateResponse:!0,autoResolution:_,fitViewport:c'),
    ],
    SETTINGS: [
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
        (b'let m=t=>{let r;if(s=!1,t.target!==e)',
         b'let m=t=>{let r;' + EARLY + b'if(s=!1,t.target!==e)'),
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
