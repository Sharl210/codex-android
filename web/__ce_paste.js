(function () {
  "use strict";
  const receivers = new WeakMap();
  const encoder = new TextEncoder();
  const limit = 5 * 1024;
  const recent = new WeakMap();
  window.__ceBindPaste = (dom,attach) => {
    receivers.set(dom,attach);
    return () => receivers.delete(dom);
  };

  function capture(event) {
    const el = event.target;
    if (event.defaultPrevented || !(el instanceof Element) || el.closest("[inert]")) return;
    if (event.type==="beforeinput" &&
        !["insertFromPaste","insertFromPasteAsQuotation","insertText","insertReplacementText"].includes(event.inputType)) return;
    const pending = el.matches('textarea[data-pending-input-initialized="true"]');
    const dom = pending ? el : event.composedPath().find(node=>receivers.has(node));
    if (!dom || dom.readOnly || dom.disabled || dom.contentEditable==="false") return;
    const data = event.clipboardData ?? event.dataTransfer;
    if (data?.files?.length || Array.from(data?.items || []).some(i=>i.kind==="file")) return;
    const text = data?.getData("text/plain") || event.data;
    if (!text || (text.length <= limit && encoder.encode(text).byteLength <= limit)) return;
    if (!event.cancelable) {
      // Some Android IMEs ignore preventDefault. Restore before the editor's DOM observer.
      if (event.type!=="beforeinput") return;
      const value = pending ? el.value : null;
      const start = el.selectionStart, end = el.selectionEnd;
      const observer = pending ? null : new MutationObserver(()=>{});
      observer?.observe(dom,{subtree:true,childList:true,characterData:true,characterDataOldValue:true});
      const undo = e => {
        if (e.target!==el) return;
        e.stopImmediatePropagation();
        if (pending) {
          el.value=value;
          el.setSelectionRange(start,end);
        } else {
          for (const record of observer.takeRecords().reverse()) {
            if (record.type==="characterData") record.target.data=record.oldValue;
            else {
              for (const node of record.addedNodes) node.remove();
              for (const node of record.removedNodes) record.target.insertBefore(node,record.nextSibling);
            }
          }
        }
        cleanup();
      };
      const cleanup = () => {
        observer?.disconnect();
        window.removeEventListener("input",undo,true);
      };
      window.addEventListener("input",undo,true);
      setTimeout(cleanup,0);
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type==="beforeinput" && recent.get(dom)===text) return;
    if (event.type==="paste") {
      recent.set(dom,text);
      setTimeout(()=>recent.delete(dom),0);
    }
    if (pending) {
      (el.cePendingText ??= []).push(text);
      el.dispatchEvent(new Event("pending-input-ready"));
    } else receivers.get(dom)(text);
  }
  window.addEventListener("paste",capture,true);
  window.addEventListener("beforeinput",capture,true);
})();
