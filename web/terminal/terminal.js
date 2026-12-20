(() => {
  "use strict";

  const text = {
    en: { heading: "Terminal", close: "Close terminal", keys: "Terminal keys", interrupt: "Interrupt (Ctrl+C)",
      busy: "Input is busy. Wait or paste less text.", rejected: "Input delivery failed.",
      left: "Left arrow", down: "Down arrow", up: "Up arrow", right: "Right arrow" },
    zh: { heading: "终端", close: "关闭终端", keys: "终端按键", interrupt: "中断（Ctrl+C）",
      busy: "输入繁忙，请等待或减少粘贴内容。", rejected: "发送终端输入失败。",
      left: "左方向键", down: "下方向键", up: "上方向键", right: "右方向键" },
    ar: { heading: "الطرفية", close: "إغلاق الطرفية", keys: "مفاتيح الطرفية", interrupt: "مقاطعة (Ctrl+C)",
      busy: "الإدخال مشغول. انتظر أو الصق نصًا أقصر.", rejected: "تعذر إرسال الإدخال.",
      left: "السهم الأيسر", down: "السهم لأسفل",
      up: "السهم لأعلى", right: "السهم الأيمن" },
  };
  const themes = {
    dark: { background: "#131417", foreground: "#eef0f2", cursor: "#bfd5f5", selectionBackground: "#334d76",
      black: "#252830", red: "#ef858c", green: "#91c89d", yellow: "#e3c282", blue: "#8cb8f3",
      magenta: "#d0a0e9", cyan: "#84c6cb", white: "#e8e9ed" },
    light: { background: "#ffffff", foreground: "#25262b", cursor: "#263d60", selectionBackground: "#d8e6fb",
      black: "#333741", red: "#a82832", green: "#24683a", yellow: "#7c530d", blue: "#275aa1",
      magenta: "#8341a1", cyan: "#226b71", white: "#78808e" },
  };
  const keyMap = { interrupt: "\x03", escape: "\x1b", tab: "\t" };
  const arrows = { left: "D", down: "B", up: "A", right: "C" };
  const inputChunk = 2048;
  const maxPendingInput = 1024 * 1024; // Bound memory if a foreground process stops reading.
  const viewport = document.getElementById("terminal");
  const keys = document.getElementById("keys");
  const control = keys.querySelector("[data-control]");
  const status = document.getElementById("status");
  const close = document.getElementById("close");
  const term = new Terminal({
    fontFamily: "ui-monospace, monospace",
    fontSize: 14,
    lineHeight: 1.2,
    cursorBlink: true,
    scrollback: 2000,
    theme: themes.dark,
  });
  const fit = new FitAddon.FitAddon();
  let tabId;
  const tabs = document.getElementById("tabs");
  function revealTab() {
    const active = tabs.querySelector("[aria-pressed=true]");
    if (!active) return;
    const box = tabs.getBoundingClientRect(), target = active.getBoundingClientRect();
    if (target.left < box.left) tabs.scrollLeft += target.left-box.left;
    else if (target.right > box.right) tabs.scrollLeft += target.right-box.right;
  }
  new ResizeObserver(revealTab).observe(tabs);
  for (const name of ["new", "end", "share", "details", "take"]) {
    document.getElementById(name).onclick = () => send(name);
  }
  let port;
  let active = false;
  let ctrl = false;
  let frame = 0;
  let lastGeometry = "";
  let statusText = "";
  let statusTimer;
  let copy = text.en;
  let pendingInput = [];
  let pendingLength = 0;
  let inputInFlight = 0;

  term.loadAddon(fit);
  term.open(viewport);
  term.textarea?.setAttribute("autocorrect", "off");
  term.textarea?.setAttribute("autocapitalize", "off");

  function send(type, data = {}) {
    port?.postMessage(JSON.stringify({ type, id: tabId, ...data }));
  }

  function setActive(value) {
    active = value;
    term.options.disableStdin = !value;
    keys.querySelectorAll("button").forEach(button => { button.disabled = !value; });
    if (!value) {
      setCtrl(false);
      resetInput();
    }
  }

  function setCtrl(value) {
    ctrl = value;
    control.setAttribute("aria-pressed", String(value));
  }

  function input(data) {
    if (!active || !data) return;
    if (ctrl) {
      setCtrl(false);
      if (/^[ @-_\x61-\x7a]$/.test(data)) data = String.fromCharCode(data.toUpperCase().charCodeAt(0) & 31);
    }
    // Never truncate a paste: its closing bracketed-paste marker may be at the end.
    if (pendingLength + data.length > maxPendingInput || pendingInput.length >= inputChunk) {
      showStatus(copy.busy);
      return;
    }
    pendingInput.push({ data, cursor: 0 });
    pendingLength += data.length;
    flushInput();
  }

  function resetInput() {
    pendingInput = [];
    pendingLength = 0;
    inputInFlight = 0;
  }

  function flushInput() {
    if (!active || inputInFlight || !pendingInput.length) return;
    const next = pendingInput[0];
    let end = Math.min(next.cursor + inputChunk, next.data.length);
    if (end < next.data.length && /[\ud800-\udbff]/.test(next.data.charAt(end - 1))) end++;
    const chunk = next.data.slice(next.cursor, end);
    next.cursor = end;
    if (end === next.data.length) pendingInput.shift();
    inputInFlight = chunk.length;
    send("input", { data: chunk });
  }

  function showStatus(message) {
    clearTimeout(statusTimer);
    status.textContent = message;
    statusTimer = setTimeout(() => { status.textContent = statusText; }, 2000);
  }

  function setTheme(theme) {
    const name = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = name;
    term.options.theme = themes[name];
  }

  function geometry() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!port || viewport.clientWidth < 24 || viewport.clientHeight < 16) return;
      fit.fit();
      const { cols, rows } = term;
      const signature = cols + "x" + rows;
      if (signature === lastGeometry) return;
      lastGeometry = signature;
      send("resize", { cols, rows });
    });
  }

  function configure(data) {
    const language = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*$/.test(data.locale) ? data.locale : "en";
    copy = text[language.split("-")[0]] || text.en;
    setTheme(data.theme);
    document.documentElement.lang = language;
    document.title = copy.heading;
    document.getElementById("heading").textContent = copy.heading;
    const path = document.getElementById("workspace");
    const segments = data.workspace.split("/").filter(Boolean);
    path.textContent = segments[segments.length - 1] || "/";
    path.title = data.workspace;
    const zh=language.startsWith("zh");
    document.getElementById("copy").textContent=zh?"复制":"Copy";
    document.getElementById("selectAll").textContent=zh?"全选":"Select all";
    latest.title=zh?"回到底部":"Jump to bottom";
    fullIcon(false);
    close.setAttribute("aria-label", copy.close);
    keys.setAttribute("aria-label", copy.keys);
    for (const key of ["interrupt", ...Object.keys(arrows)]) {
      keys.querySelector(`[data-key=${key}]`).setAttribute("aria-label", copy[key]);
    }
    statusText = data.status;
    status.textContent = statusText;
    geometry();
  }

  function receive(event) {
    const packet = JSON.parse(event.data);
    switch (packet.type) {
      case "config":
        configure(packet.data);
        break;
      case "reset":
        tabId = packet.data;
        setActive(false);
        stopScroll();term.reset();latest.hidden=true;selection.hidden=true;
        break;
      case "fullscreen":fullIcon(packet.data);break;
      case "tabs": {
        const offset = tabs.scrollLeft;
        const switched = tabs.dataset.active !== String(tabId);
        tabs.dataset.active = String(tabId);
        const zh = document.documentElement.lang.startsWith("zh");
        const buttons = [];
        for (const [id, shared, busy, label, writer, ended, privacy, activity] of packet.data.sort((a,b) => a[0]-b[0])) {
          const btn = document.createElement("button");
          btn.textContent = "#" + id + (ended ? (zh?" · 已结束":" · Ended") : writer ? " · AI" : "") + " · " + label;
          btn.title = btn.textContent;
          btn.classList.toggle("busy", busy);
          btn.setAttribute("aria-pressed", String(tabId === id));
          btn.onclick = () => send("select", {id});
          buttons.push(btn);
          if (id === tabId) {
            document.getElementById("share").setAttribute("aria-pressed", String(shared));
            document.getElementById("share").textContent = shared ? (zh?"已共享":"Shared") : (zh?"共享":"Share");
            document.getElementById("take").hidden = !writer || ended;
            const input = document.getElementById("workspace");
            input.textContent = activity || label;
            input.title = input.textContent;
          }
        }
        document.getElementById("take").textContent = zh ? "接手" : "Take over";
        document.getElementById("details").textContent = zh ? "详情" : "Details";
        document.getElementById("new").setAttribute("aria-label",zh ? "新建终端" : "New terminal");
        document.getElementById("end").textContent = zh ? "结束" : "End";
        tabs.replaceChildren(...buttons);
        tabs.scrollLeft = offset;
        if (switched) revealTab();
        break;
      }
      case "output": {
        const id = tabId;
        const raw = atob(packet.data);
        const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
        term.write(bytes, () => {updateLatest();send("rendered", {id});});
        break;
      }
      case "status":
        statusText = packet.data;
        status.textContent = statusText;
        break;
      case "active":
        setActive(packet.data);
        break;
      case "theme":
        setTheme(packet.data);
        break;
      case "inputWritten":
        pendingLength -= inputInFlight;
        inputInFlight = 0;
        flushInput();
        break;
      case "inputRejected":
        resetInput();
        showStatus(copy.rejected);
        break;
      default:
        break;
    }
  }

  window.addEventListener("message", function attach(event) {
    if (port || event.data !== "ce-terminal" || event.ports.length !== 1) return;
    port = event.ports[0];
    window.removeEventListener("message", attach);
    port.onmessage = receive;
    send("ready");
  });

  close.addEventListener("click", () => send("close"));
  const full=document.getElementById("full"),latest=document.getElementById("latest"),selection=document.getElementById("selection");
  function fullIcon(on){
    const zh=document.documentElement.lang.startsWith("zh");
    full.setAttribute("aria-label",on?(zh?"退出全屏":"Exit fullscreen"):(zh?"全屏":"Fullscreen"));
    full.querySelector("path").setAttribute("d",on?"M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6":"M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6");
  }
  full.onclick=()=>send("fullscreen");
  const updateLatest=()=>{const b=term.buffer.active;latest.hidden=b.viewportY>=b.baseY;};
  term.onScroll(updateLatest);
  latest.onclick=()=>{term.scrollToBottom();updateLatest();};
  selection.onpointerdown=e=>e.preventDefault();
  term.onSelectionChange(()=>{selection.hidden=!term.hasSelection();});
  document.getElementById("copy").onclick=()=>{
    const text=term.getSelection();
    if(text){send("copy",{text});term.clearSelection();}
  };
  document.getElementById("selectAll").onclick=()=>term.selectAll();
  let finger=null,inertia=0,remainder=0;
  const box=()=>viewport.querySelector(".xterm-screen").getBoundingClientRect();
  function cell(x,y){
    const r=box();
    const row=Math.min(term.rows-1,Math.max(0,Math.floor((y-r.top)*term.rows/r.height)));
    const col=Math.min(term.cols-1,Math.max(0,Math.floor((x-r.left)*term.cols/r.width)));
    return (term.buffer.active.viewportY+row)*term.cols+col;
  }
  function stopScroll(){
    clearTimeout(finger?.timer);finger=null;
    cancelAnimationFrame(inertia);remainder=0;
  }
  function scrolled(dy){
    remainder+=dy*term.rows/Math.max(1,box().height);
    const lines=Math.trunc(remainder);
    if(!lines)return;
    remainder-=lines;
    if(term.buffer.active.type==="alternate"){
      if(term.modes.mouseTrackingMode!=="none"){
        const r=box();
        viewport.querySelector(".xterm-screen").dispatchEvent(new WheelEvent("wheel",{deltaY:lines*18,
          clientX:r.left+r.width/2,clientY:r.top+r.height/2,bubbles:true,cancelable:true}));
      }else input(((term.modes.applicationCursorKeysMode?"\x1bO":"\x1b[")+(lines<0?"A":"B")).repeat(Math.abs(lines)));
    }else term.scrollLines(lines);
    updateLatest();
  }
  viewport.addEventListener("contextmenu",e=>e.preventDefault(),true);
  viewport.addEventListener("touchstart",e=>{
    stopScroll();
    if(e.touches.length!==1)return;
    e.stopImmediatePropagation();
    const {clientX:x,clientY:y}=e.touches[0];
    const f=finger={x,y,last:y,time:performance.now(),velocity:0};
    f.timer=setTimeout(()=>{
      if(finger!==f)return;
      f.start=cell(x,y);
      term.select(f.start%term.cols,Math.floor(f.start/term.cols),1);
      selection.hidden=false;
    },420);
  },{capture:true,passive:true});
  viewport.addEventListener("touchmove",e=>{
    const f=finger;if(!f)return;
    e.stopImmediatePropagation();
    if(e.cancelable)e.preventDefault();
    const {clientX:x,clientY:y}=e.touches[0];
    if(f.start!=null){
      const end=cell(x,y),start=Math.min(end,f.start);
      term.select(start%term.cols,Math.floor(start/term.cols),Math.abs(end-f.start)+1);
      return;
    }
    if(!f.moved&&Math.hypot(x-f.x,y-f.y)<6)return;
    clearTimeout(f.timer);f.moved=true;
    const now=performance.now(),dy=f.last-y;
    f.velocity=.35*f.velocity+.65*dy/Math.max(8,now-f.time);
    f.last=y;f.time=now;scrolled(dy);
  },{capture:true,passive:false});
  viewport.addEventListener("touchend",e=>{
    const f=finger;if(!f)return;
    stopScroll();
    if(f.start==null&&!f.moved){term.clearSelection();term.focus();return;}
    e.stopImmediatePropagation();if(e.cancelable)e.preventDefault();
    if(f.start!=null||performance.now()-f.time>100||term.buffer.active.type==="alternate")return;
    const roll=()=>{
      f.velocity*=.9;
      if(Math.abs(f.velocity)<.05)return;
      scrolled(f.velocity*16);inertia=requestAnimationFrame(roll);
    };
    inertia=requestAnimationFrame(roll);
  },{capture:true,passive:false});
  viewport.addEventListener("touchcancel",stopScroll,true);
  term.onData(input);
  // Preserve keyboard focus when tapping an auxiliary key.
  keys.addEventListener("pointerdown", event => {
    if (event.target instanceof HTMLButtonElement) event.preventDefault();
  });
  keys.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!active || !button) return;
    const name = button.dataset.key;
    if (button.dataset.control) setCtrl(!ctrl);
    else if (arrows[name]) input((term.modes.applicationCursorKeysMode ? "\x1bO" : "\x1b[") + arrows[name]);
    else input(keyMap[name]);
    term.focus();
  });
  new ResizeObserver(geometry).observe(viewport);
  window.visualViewport?.addEventListener("resize", geometry);
  setActive(false);
})();
