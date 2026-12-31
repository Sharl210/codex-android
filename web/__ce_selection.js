((workbench, language) => {
  "use strict";
  if (document.getElementById("ce-selection-bar")) return;
  const zh = /^zh/i.test(language);
  const bar = document.createElement("div");
  bar.id = "ce-selection-bar";
  bar.setAttribute("role", "toolbar");
  bar.style.cssText = "display:none;position:fixed;z-index:2147483646;align-items:center;padding:3px 4px;border:1px solid #8884;border-radius:12px;box-shadow:0 4px 20px #0003;user-select:none;-webkit-user-select:none;touch-action:manipulation";
  const editable = el => el?.isContentEditable || el?.closest('textarea,input,[contenteditable]:not([contenteditable="false"])');
  const node = n => n?.nodeType === 1 ? n : n?.parentElement;
  // A WebView selection can outlive the visible message or the panel it belongs to.
  window.__ceSelectionBlocksGesture = origin => {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    const target = node(range.commonAncestorContainer);
    const pane = ".ce-wb-panel,dialog,.ce-outline-pop";
    if (!target?.isConnected || target.closest(pane) !== origin?.closest(pane) ||
        target.closest('[hidden],[inert],[aria-hidden=true],[data-state=closed]') ||
        target.checkVisibility?.({visibilityProperty:true,opacityProperty:true}) === false) return false;
    const editor = target.closest('textarea,input,[contenteditable=true]');
    if (editor && !editor.contains(document.activeElement)) return false;
    const viewport = window.visualViewport;
    let left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
    let right = left + (viewport?.width || innerWidth), bottom = top + (viewport?.height || innerHeight);
    for (let el=target; el && el!==document.body; el=el.parentElement) {
      const style = getComputedStyle(el);
      const clipsX=style.overflowX && style.overflowX!=="visible";
      const clipsY=style.overflowY && style.overflowY!=="visible";
      if (style.display==="contents" || !clipsX && !clipsY) continue;
      const box = el.getBoundingClientRect();
      if (clipsX) {left=Math.max(left,box.left);right=Math.min(right,box.right);}
      if (clipsY) {top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);}
    }
    if (right<=left || bottom<=top) return false;
    const rect = range.getBoundingClientRect();
    return rect.width>0 && rect.height>0 && rect.right>left && rect.left<right && rect.bottom>top && rect.top<bottom;
  };
  function control(label, fn) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.style.cssText = "background:transparent;color:inherit;border:0;font:500 14px/20px system-ui;white-space:nowrap;min-height:44px;min-width:44px;padding:10px 16px;border-radius:8px;margin:0";
    button.onclick = fn;
    bar.append(button);
    return button;
  }
  const current = () => {
    const sel = window.getSelection();
    if (!sel?.rangeCount || sel.isCollapsed || !sel.toString().trim()) return;
    const range = sel.getRangeAt(0);
    const target = node(range.commonAncestorContainer);
    if (!target?.isConnected || target.closest('[hidden],[aria-hidden="true"]') ||
        target.checkVisibility?.({visibilityProperty:true})===false || editable(target) || editable(node(sel.anchorNode)) || editable(node(sel.focusNode)) ||
        bar.contains(target) || target.closest("[inert]")) return;
    const message = workbench && target.closest('[data-user-message-bubble],[data-markdown-text-style="assistant-message"],.thread-scroll-container [data-content-search-unit-key]');
    return {target, range, text:sel.toString(), rect:range.getBoundingClientRect(), message};
  };
  function failure(button, label) {
    const old = button.textContent;
    button.disabled = true;
    button.textContent = label;
    setTimeout(() => { button.textContent = old; button.disabled = false; }, 1600);
  }
  function draft(text,kind="quote",source=null){
    const side=source?.closest(".ce-side-native")||null;
    const views=[...(side||document).querySelectorAll('.ProseMirror[contenteditable="true"]')]
      .filter(el=>el.closest(".ce-side-native")===side&&!el.closest("[inert]")&&el.getClientRects().length);
    if(views.length!==1||typeof text!=="string")return false;
    return !views[0].dispatchEvent(new CustomEvent("ce:quote",{detail:{text,kind},cancelable:true}));
  }
  if(workbench)window.__ceTextDraft=draft;
  const add = control(zh ? "添加到对话" : "Add to chat", () => {
    const detail = current();
    if (!detail?.message) return schedule();
    if(!draft(detail.text,"quote",detail.target)){
      failure(add, zh ? "输入框尚未就绪" : "Composer unavailable");
      return;
    }
    if(!editable(document.activeElement))getSelection().removeAllRanges();
    schedule();
  });
  const copy = control(zh ? "复制" : "Copy", async () => {
    const detail = current();
    if (!detail) return schedule();
    try {
      if (!document.execCommand?.("copy")) await navigator.clipboard.writeText(detail.text);
      if (getSelection()?.toString() === detail.text) getSelection().removeAllRanges();
    } catch { failure(copy, zh ? "复制失败" : "Copy failed"); }
  });
  const divider=document.createElement("span");
  divider.setAttribute("aria-hidden","true");
  divider.style.cssText="flex:0 0 1px;height:16px;background:currentColor;opacity:.19";
  copy.before(divider);
  bar.onpointerdown = bar.onmousedown = e => e.preventDefault();
  document.body.append(bar);
  const css = document.createElement("style");
  css.textContent = "::selection{background-color:rgba(64,145,242,.4)!important;color:inherit!important} #ce-selection-bar button:active{background:#8883!important}";
  document.head?.append(css);
  let frame = 0;
  function refresh() {
    frame = 0;
    bar.style.display = "none";
    const selection = current();
    if (!selection) return;
    const {message,rect} = selection;
    const v = window.visualViewport;
    const left = v?.offsetLeft || 0, top = v?.offsetTop || 0;
    const right = left + (v?.width || innerWidth), bottom = top + (v?.height || innerHeight);
    if (rect.bottom < top || rect.top > bottom || rect.right < left || rect.left > right) return;
    const dark = document.documentElement.dataset.ceTheme === "dark" ||
      (!document.documentElement.dataset.ceTheme && matchMedia("(prefers-color-scheme:dark)").matches);
    bar.style.background = dark ? "#303033" : "#fff";
    bar.style.color = dark ? "#f6f6f7" : "#191919";
    add.style.display = message ? "block" : "none";
    divider.style.display = message ? "block" : "none";
    bar.style.display = "flex";
    const {width,height} = bar.getBoundingClientRect();
    const y = rect.top - height - 12;
    bar.style.top = Math.max(top + 6, Math.min(bottom - height - 6, y < top + 6 ? rect.bottom + 16 : y)) + "px";
    bar.style.left = Math.max(left + 6, Math.min(right - width - 6, (rect.left + rect.right - width) / 2)) + "px";
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(refresh);
  }
  window.__ceClearSelection=container=>{
    const selection=getSelection();
    if(!selection||!container?.contains(selection.anchorNode)&&!container?.contains(selection.focusNode))return;
    selection.removeAllRanges();bar.style.display="none";
  };
  document.addEventListener("selectionchange", schedule);
  const track = () => { if (bar.style.display !== "none" || !getSelection()?.isCollapsed) schedule(); };
  document.addEventListener("scroll", track, {capture:true, passive:true});
  window.visualViewport?.addEventListener("resize", track);
  window.visualViewport?.addEventListener("scroll", track);
})(document.currentScript?.dataset.ceHost === "true", document.currentScript?.lang || document.documentElement.lang);
