(() => {
  "use strict";

  const text = {
    en: { heading: "Terminal", keys: "Terminal keys", interrupt: "Interrupt (Ctrl+C)",
      busy: "Input is busy. Wait or paste less text.", rejected: "Input delivery failed.",
      left: "Left arrow", down: "Down arrow", up: "Up arrow", right: "Right arrow" },
    zh: { heading: "终端", keys: "终端按键", interrupt: "中断（Ctrl+C）",
      busy: "输入繁忙，请等待或减少粘贴内容。", rejected: "发送终端输入失败。",
      left: "左方向键", down: "下方向键", up: "上方向键", right: "右方向键" },
    ar: { heading: "الطرفية", keys: "مفاتيح الطرفية", interrupt: "مقاطعة (Ctrl+C)",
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
  const term = new Terminal({
    fontFamily: "ui-monospace, monospace",
    fontSize: 14,
    lineHeight: 1.2,
    cursorBlink: true,
    scrollback: 2000,
    minimumContrastRatio: 4.5,
    theme: themes.dark,
  });
  const fit = new FitAddon.FitAddon();
  let tabId;
  const tabs = document.getElementById("tabs");
  const keyboard=document.getElementById("keyboard");
  let connectionTimer,stripKey;
  function connectingSince(ms,zh){
    clearInterval(connectionTimer);
    if(ms==null)return;
    const start=performance.now()-ms;
    function tick(){
      const text=(zh?"正在连接 ":"Connecting ")+Math.floor((performance.now()-start)/1000)+"s";
      document.getElementById("workspace").textContent=text;
    }
    tick();connectionTimer=setInterval(tick,1000);
  }
  function revealTab() {
    const active = tabs.querySelector("[aria-pressed=true]")?.parentElement;
    if (!active) return;
    const box = tabs.getBoundingClientRect(), target = active.getBoundingClientRect();
    if(target.left<box.left||target.right>box.right||tabs.scrollWidth>tabs.clientWidth)
      tabs.scrollLeft+=target.left-box.left;
  }
  new ResizeObserver(revealTab).observe(tabs);
  for (const name of ["new", "share", "details", "take"]) {
    document.getElementById(name).onclick = () => { clearPick(); send(name); };
  }
  let sleepingTab=false;
  viewport.addEventListener("pointerdown",()=>{if(sleepingTab)send("wake",{id:tabId});},true);
  let port;
  let active = false, watching=false, handoff=0;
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
    value=value&&!watching;
    if(!value)term.blur();
    term.textarea.readOnly=!value;
    term.textarea.inputMode=value?"text":"none";
    term.options.disableStdin = !value;
    keyboard.disabled=!value;
    keys.querySelectorAll("[data-key],[data-control]").forEach(button => { button.disabled = !value; });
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
    if (!active || watching || !data) return;
    if(reader)bottom();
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
    if (!active || watching || inputInFlight || !pendingInput.length) return;
    const next = pendingInput[0];
    let end = Math.min(next.cursor + inputChunk, next.data.length);
    if (end < next.data.length && /[\ud800-\udbff]/.test(next.data.charAt(end - 1))) end++;
    const chunk = next.data.slice(next.cursor, end);
    next.cursor = end;
    if (end === next.data.length) pendingInput.shift();
    inputInFlight = chunk.length;
    send("input", { data: chunk, handoff });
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
    brushes.clear();
    if(reader){reader.first=-1;paint();}
  }

  let fitTimer;
  function geometry(){
    clearTimeout(fitTimer);
    resetZoom();
    if(!lastGeometry)return fitNow();
    cancelAnimationFrame(frame);
    fitTimer=setTimeout(fitNow,105);
  }
  function fitNow() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!port || viewport.clientWidth < 24 || viewport.clientHeight < 16) return;
      retain();
      const line=reader&&Math.floor(reader.top),offset=reader&&(reader.top-line)*height();
      const oldCols=term.cols;
      fit.fit();
      metrics=null;
      if(reader){
        reader.first=-1;
        reader.top=Math.min(line+offset/height(),Math.max(0,reader.lines.length-term.rows));
        if(term.cols!==oldCols)clearWait();
      }
      if(!reader)term.scrollToBottom();
      paint();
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
    keyboard.setAttribute("aria-label",zh?"打开键盘":"Show keyboard");
    latest.title=zh?"回到底部":"Jump to bottom";
    fullIcon(false);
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
        resetZoom();connectingSince(null);stripKey=null;generation++;replaying=false;retain();
        if(reader){positions.set(tabId,reader);}
        clearWait();endedTab=false;remoteTab=false;metrics=null;
        reader=positions.get(packet.data)||null;
        positions.delete(packet.data);
        if(reader)reader.first=-1;
        tmux=false;waiting=false;
        tabId = packet.data;watching=false;handoff=0;
        setActive(false);
        stopScroll();clearPick();term.reset();paint();
        break;
      case "follow":
        follow=!!packet.data;followButton.setAttribute("aria-pressed",String(follow));
        break;
      case "scrollback":
        if(warm&&warm.request===packet.data?.request){
          warm.data=packet.data;
          if(!warm.data?.rows?.length)warm=null;
        }else if(waiting&&reader&&(packet.data?.request==null||packet.data.request===pageRequest))loadPage(packet.data);
        break;
      case "historyBusy":
        if(warm?.request===packet.data)warm=null;
        if(waiting&&packet.data===pageRequest){
          const token=pageRequest;
          setTimeout(()=>{if(waiting&&reader&&pageRequest===token)send("scrollback",{offset:reader.loaded,request:token});},160);
        }
        break;
      case "fullscreen":fullIcon(packet.data);break;
      case "tabs": {
        const offset = tabs.scrollLeft;
        const switched = tabs.dataset.active !== String(tabId);
        tabs.dataset.active = String(tabId);
        const zh = document.documentElement.lang.startsWith("zh");
        const buttons = [];
        const current=packet.data.find(row=>row[0]===tabId);
        const locked=current?.[13]==="ai"&&!current[5];
        if(locked!==watching||handoff!==(current?.[14]||0)){
          if(!locked)resetZoom();
          watching=locked;handoff=current?.[14]||0;
          resetInput();setActive(active);
        }
        const next=packet.data.filter(row=>row[2]&&row[4]&&!row[5]&&!row[16]&&row[9]>seen)
          .sort((a,b)=>b[9]-a[9])[0];
        if(next&&seen!==null&&next[0]!==tabId&&follow&&!current?.[6]&&!reader&&!finger&&selection.hidden&&
          !document.hidden&&document.activeElement!==term.textarea&&performance.now()>quiet)send("select",{id:next[0]});
        seen=Math.max(seen||0,...packet.data.map(row=>row[9]||0));
        for(const id of positions.keys())if(!packet.data.some(row=>row[0]===id))positions.delete(id);
        sleepingTab=!!current?.[16];
        const signature=JSON.stringify(packet.data.map(row=>[...row.slice(0,15),!!row[16],row[17]]));
        if(!switched&&signature===stripKey)break;
        stripKey=signature;
        for (const [id, shared, busy, label, writer, ended, paused, activity, persistent, , remote, connected, exit, owner, , , sleeping, kind] of packet.data.sort((a,b) => a[0]-b[0])) {
          const btn = document.createElement("button");
          const endedLabel=remote&&exit<0?(zh?"已断开":"Disconnected"):(zh?"已结束":"Ended");
          const text=document.createElement("span");
          const shortName=kind==="device"?(zh?"真机":"Device"):kind==="root"?"ROOT":kind==="linux"?"Linux":label;
          const status=ended?endedLabel:owner==="ai"?"AI":"";
          text.textContent=["#"+id,status,shortName].filter(Boolean).join(" ");
          const group=document.createElement("div");
          group.className="tab-group";
          group.classList.toggle("sleeping",!!sleeping);
          group.classList.toggle("ended",!!ended);
          const close=document.createElement("button");
          const cancel=!ended&&remote&&connected===false;
          close.className="tab-close";
          close.setAttribute("aria-label",(cancel?(zh?"取消连接":"Cancel connection"):(zh?"关闭标签":"Close tab"))+" #"+id);
          close.title=close.getAttribute("aria-label");
          close.disabled=owner==="ai"&&!ended;
          close.onclick=()=>{clearPick();send(cancel?"cancelConnect":"closeTab",{id});};
          btn.append(text);
          btn.title=["#"+id,status,label,sleeping?(zh?"休眠":"Sleeping"):""].filter(Boolean).join(" · ");
          btn.setAttribute("aria-label",btn.title);
          btn.classList.toggle("busy", busy&&!ended);
          btn.setAttribute("aria-pressed", String(tabId === id));
          let hold,origin,held=false;
          function menu(){
            if(ended||!btn.isConnected||document.querySelector(".tab-menu"))return;
            held=true;
            const dialog=document.createElement("dialog"),action=document.createElement("button");
            dialog.className="tab-menu";
            action.textContent=sleeping?(zh?"唤醒标签页":"Wake tab"):(zh?"休眠标签页":"Sleep tab");
            action.onclick=()=>{dialog.close();send(sleeping?"wake":"sleep",{id});};
            dialog.append(action);
            dialog.addEventListener("close",()=>dialog.remove());
            dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
            document.body.append(dialog);
            const rect=btn.getBoundingClientRect();
            dialog.style.top=rect.bottom+"px";
            dialog.style.left=Math.max(6,Math.min(rect.left,innerWidth-170))+"px";
            dialog.showModal();
          }
          const clear=()=>{clearTimeout(hold);origin=null;};
          btn.onpointerdown=e=>{
            clear();held=false;
            if(ended||e.isPrimary===false)return;
            origin=[e.clientX,e.clientY];hold=setTimeout(menu,460);
          };
          btn.onpointermove=e=>{if(origin&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>9)clear();};
          btn.onpointerup=btn.onpointercancel=btn.onpointerleave=clear;
          btn.oncontextmenu=e=>{e.preventDefault();clear();menu();};
          btn.onkeydown=e=>{if(e.key==="ContextMenu"||e.shiftKey&&e.key==="F10"){e.preventDefault();clear();menu();}};
          btn.onclick=e=>{if(!held||!e.detail)send("select",{id});held=false;};
          group.append(btn,close);
          buttons.push(group);
          if (id === tabId) {
            document.getElementById("share").setAttribute("aria-pressed", String(shared));
            document.getElementById("share").textContent = shared ? (zh?"已共享":"Shared") : (zh?"共享":"Share");
            endedTab=!!ended;remoteTab=!!remote;tmux=!!persistent&&!ended;
            const connecting=!ended&&connected===false;
            if(ended){
              clearWait();
              if(reader)reader.more=false;
              setActive(false);
            }
            document.getElementById("detailLabel").textContent=ended&&remote?
              (persistent?(zh?"接回":"Reattach"):(zh?"重连":"Reconnect")):(zh?"详情":"Details");
            document.getElementById("share").hidden=!!ended;
            const take=document.getElementById("take");
            take.hidden=!!ended||connecting||!shared||(!writer&&!paused);
            take.textContent=paused?(zh?"交还 AI":"Resume AI"):(zh?"接手":"Take over");
            take.title=paused?(zh?"允许 AI 操作":"Allow AI input"):(zh?"仅我可以输入，AI 仍可查看":"Keep AI in read-only mode");
            const stamp=handoff;
            take.onclick=()=>{
              if(take.hidden||tabId!==id||handoff!==stamp)return;
              clearPick();send(paused?"resume":"take",{handoff:stamp});
            };
            const input = document.getElementById("workspace");
            input.textContent = ended?endedLabel:sleeping?(zh?"已休眠":"Sleeping"):connecting?(zh?"正在连接":"Connecting"):paused?(zh?"我已接手":"In control"):watching?(busy?(zh?"AI 操作中":"AI active"):(zh?"AI 控制":"AI control")):writer?(zh?"可输入":"Manual"):(zh?"手动":"Manual");
            connectingSince(connecting&&remote?current[15]||0:null,zh);
            input.title = input.textContent;
          }
        }
        followButton.textContent=zh?"跟随 AI":"Follow AI";
        document.getElementById("new").setAttribute("aria-label",zh ? "新建终端" : "New terminal");
        tabs.replaceChildren(...buttons);
        tabs.scrollLeft = offset;
        if (switched) revealTab();
        break;
      }
      case "replay":
      case "output": {
        const id = tabId;
        const bytes=decodeOutput(packet.data);
        writeOutput(id,bytes,packet.type==="replay");
        break;
      }
      case "status":
        statusText = packet.data;
        status.textContent = statusText;
        break;
      case "active":
        setActive(packet.data&&!endedTab);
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

  const full=document.getElementById("full"),latest=document.getElementById("latest"),selection=document.getElementById("selection");
  function fullIcon(on){
    const zh=document.documentElement.lang.startsWith("zh");
    full.setAttribute("aria-label",on?(zh?"退出全屏":"Exit fullscreen"):(zh?"全屏":"Fullscreen"));
    full.querySelector("path").setAttribute("d",on?"M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6":"M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6");
  }
  full.onclick=()=>send("fullscreen");
  const layer=document.createElement("div"), positions=new Map();
  const scrollport=document.createElement("div"),extent=document.createElement("div");
  scrollport.id="history-scroll";
  layer.id="paper";layer.hidden=true;
  extent.append(layer);scrollport.append(extent);viewport.append(scrollport);
  // The transparent viewport takes native touch and momentum even at the live prompt.
  // Native scroll coordinates cover only rows available for paint.
  let nativeTop=0,nativeScroll=false,nativeHeight=0,lastMotion=-Infinity;
  function anchor(){
    const h=height(),b=term.buffer.active;
    const lines=reader?Math.max(0,reader.lines.length-term.rows):b.baseY;
    nativeHeight=lines*h;
    const size="calc(100% + "+nativeHeight+"px)";
    if(extent.style.height!==size)extent.style.height=size;
    const top=(reader?.top??lines)*h;
    if(Math.abs(nativeTop-top)>.6){
      scrollport.scrollTop=top;
      nativeTop=scrollport.scrollTop;
    }
  }
  scrollport.addEventListener("scroll",()=>{
    const pos=scrollport.scrollTop,dy=pos-nativeTop;
    nativeTop=pos;
    if(Math.abs(dy)<.6)return;
    lastMotion=performance.now();
    if(finger){clearTimeout(finger.timer);finger.moved=true;}
    nativeScroll=true;
    try{scrolled(dy);}finally{nativeScroll=false;}
  },{passive:true});
  scrollport.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();});
  const followButton=document.createElement("button");
  followButton.id="follow";keys.append(followButton);
  let finger=null,inertia=0,reader=null,range=null,tmux=false,waiting=false;
  let follow=true,quiet=0,seen=null;
  followButton.onclick=()=>{
    follow=!follow;followButton.setAttribute("aria-pressed",String(follow));send("follow",{on:follow});
  };
  document.addEventListener("pointerdown",()=>quiet=performance.now()+1800,true);
  const box=()=>viewport.querySelector(".xterm-screen").getBoundingClientRect();
  let metrics,endedTab=false,remoteTab=false,waitTimer,scrollFrame=0,delta=0;
  function measure(){
    if(!metrics){
      const rect=box();
      metrics={h:Math.max(1,rect.height/zoom/term.rows),unit:rect.width/zoom/term.cols};
    }
    return metrics;
  }
  const height=()=>measure().h;
  let pageRequest=0,warm,prefetchTimer;
  function warmHistory(){
    if(!tmux||!active||waiting||reader&&!reader.more||(reader?.top??term.buffer.active.baseY)>term.rows*3)return;
    if(warm&&performance.now()-warm.at<12000)return;
    warm={request:++pageRequest,at:performance.now(),offset:reader?.loaded||0};
    send("scrollback",{offset:warm.offset,request:warm.request});
  }
  function clearWait(){
    clearTimeout(prefetchTimer);warm=null;pageRequest++;
    clearTimeout(waitTimer);waiting=false;
    if(reader)reader.pull=0;
  }
  // Read visible lines immediately. Freeze the rest only before xterm can
  // recycle them on output, resize or tab change.
  function readLine(i){
    return reader.lines[i]??=freeze(reader.source.getLine(i-reader.loaded));
  }
  function retain(){
    if(!reader?.source)return;
    for(let i=reader.loaded;i<reader.lines.length;i++)readLine(i);
    reader.source=null;
  }
  function decodeOutput(encoded){
    if(Uint8Array.fromBase64)return Uint8Array.fromBase64(encoded);
    const raw=atob(encoded),bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    return bytes;
  }
  // Android waits for "rendered" before sending the next output batch.
  // Keep xterm's backing lines stable while copying between input events.
  let generation=0;
  let replaying=false;
  for(const query of [{final:"c"},{prefix:">",final:"c"},{final:"n"},{prefix:"?",final:"n"}])
    term.parser.registerCsiHandler(query,()=>replaying);
  async function writeOutput(id,bytes,replay){
    const session=generation;
    warm=null;
    while(reader?.source){
      const r=reader;
      const deadline=performance.now()+1;
      r.saved??=0;
      const count=r.lines.length-r.loaded;
      while(r.saved<count){
        readLine(r.loaded+r.saved++);
        if(r.saved%64===0&&performance.now()>=deadline)break;
      }
      if(r.saved===count){r.source=null;break;}
      if(window.scheduler?.yield)await window.scheduler.yield();
      else await new Promise(resolve=>setTimeout(resolve,0));
      if(generation!==session)return;
    }
    replaying=replay;
    term.write(bytes,()=>{
      if(session!==generation)return;
      replaying=false;
      if(!reader&&tabId===id){
        anchor();
        if(tmux&&active){
          clearTimeout(prefetchTimer);
          prefetchTimer=setTimeout(warmHistory,180);
        }
      }
      send("rendered",{id});
    });
  }
  function commitScroll(){
    cancelAnimationFrame(scrollFrame);scrollFrame=0;
    const move=delta;delta=0;
    if(move)scrolled(move);
  }
  function queueScroll(dy){
    delta+=dy;
    if(!scrollFrame)scrollFrame=requestAnimationFrame(commitScroll);
  }
  function bottom(){
    stopScroll();clearWait();reader=null;clearPick();term.scrollToBottom();
  }
  latest.onclick=bottom;
  function openKeyboard(){
    if(!active||watching||endedTab)return;
    if(reader)bottom();
    term.focus();
    send("keyboard",{handoff});
  }
  keyboard.onclick=openKeyboard;
  let adjusting=false;
  const handles=[0,1].map(index=>{
    const handle=document.createElement("button");
    handle.className="ce-handle"+(index?"":" ce-start");handle.hidden=true;
    handle.setAttribute("aria-label",index?"选区终点":"选区起点");
    selection.after(handle);
    let dx,dy;
    handle.onpointerdown=e=>{
      e.preventDefault();e.stopPropagation();stopScroll();adjusting=true;
      dx=handle.anchorX-e.clientX;
      dy=handle.anchorY-e.clientY;
      handle.setPointerCapture(e.pointerId);selection.hidden=true;
    };
    handle.onpointermove=e=>{
      if(!reader||!range||!handle.hasPointerCapture(e.pointerId))return;
      const at=cell(e.clientX+dx,e.clientY+dy);
      range=index?[range[0],Math.max(range[0]+1,at+1)]:[Math.min(range[1]-1,at),range[1]];
      queuePick();
    };
    handle.onlostpointercapture=()=>{adjusting=false;locateSelection();};
    return handle;
  });
  function locateSelection(){
    if(!reader||!range){for(const h of handles)h.hidden=true;return;}
    const boxRect=box(),h=height()*zoom,cols=reader.cols;
    const pos=(n,after)=>({
      x:boxRect.left+(n%cols+after)*boxRect.width/cols,
      y:boxRect.top+(Math.floor(n/cols)-reader.top+after)*h
    });
    const a=pos(range[0],0),b=pos(range[1]-1,1);
    handles.forEach((v,i)=>{
      const point=i?b:a;
      v.hidden=point.y<boxRect.top-2||point.y>boxRect.bottom+2;
      v.anchorX=point.x+(i?-1:1);
      v.anchorY=point.y+(i?-h/2:h/2);
      v.style.left=Math.max(12,Math.min(innerWidth-56,point.x-22))+"px";
      v.style.top=Math.max(0,Math.min(innerHeight-44,point.y-(i?10:34)))+"px";
    });
    selection.hidden=adjusting||b.y<boxRect.top||a.y>boxRect.bottom;
    if(selection.hidden)return;
    const width=selection.offsetWidth,heightBar=selection.offsetHeight;
    const above=a.y-heightBar-28,below=b.y+28;
    const top=above>=6?above:below+heightBar<innerHeight-6?below:Math.max(6,boxRect.top-heightBar-6);
    selection.style.top=top+"px";
    selection.style.left=Math.max(6,Math.min(innerWidth-width-6,(a.x+b.x-width)/2))+"px";
  }
  let pickFrame=0;
  function queuePick(){
    if(!pickFrame)pickFrame=requestAnimationFrame(()=>{pickFrame=0;paint();});
  }
  function clearPick(){
    const redraw=range||!reader&&!layer.hidden;
    term.clearSelection();range=null;selection.hidden=true;adjusting=false;
    if(redraw)paint();
  }
  // The paper layer is outside xterm. Keep WebView's DOM selection out
  // of both surfaces without cancelling native pan/kinetic scroll events.
  document.addEventListener("selectstart",e=>e.preventDefault(),true);
  document.addEventListener("contextmenu",e=>e.preventDefault(),true);
  document.addEventListener("selectionchange",()=>{
    const selected=window.getSelection();
    if(selected&&!selected.isCollapsed&&viewport.contains(selected.anchorNode))selected.removeAllRanges();
  });
  selection.onpointerdown=e=>e.preventDefault();
  term.onSelectionChange(()=>{if(!range)selection.hidden=!term.hasSelection();});
  function slice(line,start,end){
    if(typeof line!=="string")return line.translateToString(true,start,end);
    return Array.from(line).slice(start,end).join("");
  }
  function bounds(i){
    const a=i*reader.cols;
    return [Math.max(0,range[0]-a),Math.min(reader.cols,range[1]-a)];
  }
  document.getElementById("copy").onclick=()=>{
    let text=term.getSelection();
    if(range&&reader){
      const lines=[];
      for(let i=Math.floor(range[0]/reader.cols);i<Math.ceil(range[1]/reader.cols);i++)
        if(i>Math.floor(range[0]/reader.cols)&&readLine(i).isWrapped)
          lines[lines.length-1]+=slice(readLine(i),...bounds(i));
        else lines.push(slice(readLine(i),...bounds(i)));
      text=lines.join("\n");
    }
    if(text)send("copy",{text});
    clearPick();
  };
  document.getElementById("selectAll").onclick=()=>{
    if(!reader)return term.selectAll();
    let end=reader.lines.length;
    while(end&&!slice(readLine(end-1),0,reader.cols).trim())end--;
    if(!end)return clearPick();
    const last=readLine(end-1);
    const width=lineWidth(last);
    range=[0,(end-1)*reader.cols+width];paint();
  };
  function cell(x,y){
    const r=box(),cols=reader?.cols||term.cols;
    const row=Math.min((reader?.lines.length||term.rows)-1,Math.max(0,Math.floor((y-r.top)/(height()*zoom)+(reader?.top||0))));
    const col=Math.min(cols-1,Math.max(0,Math.floor((x-r.left)*term.cols/r.width)));
    if(!reader)return row*cols+col;
    const line=readLine(row);
    let xCell=Math.min(col,Math.max(0,lineWidth(line)-1));
    if(xCell&&line.getCell?.(xCell)?.getWidth()===0)xCell--;
    return row*cols+xCell;
  }
  function lineWidth(line){
    if(typeof line==="string")return Array.from(line.trimEnd()).length;
    return line.getTrimmedLength?.()??line._line?.getTrimmedLength?.()??line.length;
  }
  function select(start,count){
    if(!reader)term.select(start%term.cols,Math.floor(start/term.cols),count);
    else{range=[start,start+count];if(adjusting)queuePick();else paint();}
    selection.hidden=adjusting;
  }
  function stopScroll(){
    cancelAnimationFrame(scrollFrame);scrollFrame=0;delta=0;
    clearTimeout(finger?.timer);finger=null;cancelAnimationFrame(inertia);inertia=0;
  }
  function freeze(line){
    // The bundled xterm recycles buffer lines on scroll. Its compact clone preserves cell attributes.
    if(line._line?.clone)line._line=line._line.clone();
    return line;
  }
  function color(c,fg){
    const value=fg?c.getFgColor():c.getBgColor();
    if(fg?c.isFgRGB():c.isBgRGB())return "#"+value.toString(16).padStart(6,"0");
    if(!(fg?c.isFgPalette():c.isBgPalette()))return fg?"var(--text)":"var(--surface)";
    const palette=term._core?._themeService?.colors?.ansi;
    const index=fg&&c.isBold()&&value<8&&term.options.drawBoldTextInBrightColors?value+8:value;
    return palette?.[index]?.css||themes[document.documentElement.dataset.theme||"dark"][
      ["black","red","green","yellow","blue","magenta","cyan","white"][index%8]];
  }
  const contrast=new Map();
  function readable(fg,bg){
    if(!/^#[a-f0-9]{6}$/i.test(fg)||!/^#[a-f0-9]{6}$/i.test(bg))return fg;
    const key=fg+bg;
    if(contrast.has(key))return contrast.get(key);
    const luminance=hex=>hex.slice(1).match(/../g).reduce((s,v,i)=>{
      const n=parseInt(v,16)/255;
      return s+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
    },.05);
    const a=luminance(fg),b=luminance(bg);
    const value=Math.max(a/b,b/a)>=4.5?fg:b>.229?"#000000":"#ffffff";
    contrast.set(key,value);
    return value;
  }
  const brushes=new Map();
  function drawRow(line,i,h,unit){
    const div=document.createElement("div");
    div.style.height=h+"px";
    const [a,endCell]=range?bounds(i):[0,0];
    const b=range?Math.min(endCell,lineWidth(line)):0;
    let fg,bg,marked,span,start=0,content="";
    const scratch=term.buffer.active.getNullCell();
    const finish=end=>{
      if(!span)return;
      span.textContent=content;
      span.style.width=((end-start)*unit)+"px";
      div.append(span);
    };
    for(let j=0;j<Math.min(reader.cols,line.length);j++){
      const c=line.getCell(j,scratch);
      if(!c||!c.getWidth())continue;
      const selected=j>=a&&j<b;
      if(!span||fg!==c.fg||bg!==c.bg||marked!==selected){
        finish(j);
        fg=c.fg;bg=c.bg;marked=selected;
        span=document.createElement(selected?"mark":"span");start=j;content="";
        const key=fg+"/"+bg+"/"+selected;
        if(brushes.has(key))span.style.cssText=brushes.get(key);
        else{
          const ink=color(c,!c.isInverse()),paper=color(c,!!c.isInverse());
          if(!selected){
            span.style.color=readable(ink,paper);
            span.style.backgroundColor=paper;
          }
          if(c.isBold())span.style.fontWeight="bold";
          if(c.isItalic())span.style.fontStyle="italic";
          if(c.isDim())span.style.opacity=".6";
          if(c.isUnderline())span.style.textDecoration="underline";
          if(brushes.size>=512)brushes.clear();
          brushes.set(key,span.style.cssText);
        }
      }
      content+=c.isInvisible()?" ":c.getChars()||" ";
    }
    finish(Math.min(reader.cols,line.length));
    return div;
  }
  function paint(){
    locateSelection();
    if(!reader){
      if(!layer.hidden){layer.replaceChildren();viewport.classList.remove("reading");}
      layer.hidden=latest.hidden=true;
      anchor();
      return;
    }
    if(!nativeScroll)anchor();
    const {h,unit}=measure(),top=Math.floor(reader.top);
    const limit=reader.lines.length,bottom=Math.min(limit,top+term.rows+1);
    const reset=reader.first==null||reader.first<0||
      reader.h!==h||reader.unit!==unit||reader.rows!==term.rows;
    if(reset){
      layer.replaceChildren();
      Object.assign(reader,{first:top,end:top,pick:range,h,unit,rows:term.rows,origin:top});
      layer.style.lineHeight=h+"px";
      // The DOM renderer rounds cells to device pixels. Mirror its fitted
      // tracking, otherwise long coloured runs shrink on entry to history.
      const style=getComputedStyle(viewport.querySelector(".xterm-rows"));
      layer.style.letterSpacing=style.letterSpacing;
      layer.style.fontFamily=style.fontFamily;
      layer.style.fontSize=style.fontSize;
    }
    if(reader.pick!==range){
      const old=reader.pick;
      reader.pick=range;
      for(let i=reader.first;i<reader.end;i++){
        const row=i*reader.cols;
        const from=r=>r?Math.max(0,r[0]-row):0,to=r=>r?Math.min(reader.cols,r[1]-row):0;
        if((from(old)>=to(old)&&from(range)>=to(range))||
            (from(old)===from(range)&&to(old)===to(range)))continue;
        const div=drawRow(readLine(i),i,h,unit);
        div.style.top=(i-reader.origin)*h+"px";
        layer.children[i-reader.first].replaceWith(div);
      }
    }
    if(layer.hidden){viewport.classList.add("reading");layer.hidden=false;}
    latest.hidden=reader.top>=Math.max(0,limit-term.rows)-.01&&!reader.loaded;
    // Position the virtual slice in document space. The compositor moves it between paints.
    if(reset||!nativeScroll){
      layer.style.top=nativeTop+"px";
      layer.style.transform="translate3d(0,"+((reader.origin-reader.top)*h)+"px,0)";
    }
    if(!reset&&(reader.first===0||top>=reader.first+2)&&(reader.end===limit||bottom<=reader.end-2))return;
    const pad=Math.min(28,Math.ceil(term.rows*.65));
    const start=Math.max(0,top-pad),end=Math.min(limit,bottom+pad);
    while(reader.first<start&&reader.first<reader.end){
      layer.firstChild.remove();reader.first++;
    }
    while(reader.end>end&&reader.end>reader.first){
      layer.lastChild.remove();reader.end--;
    }
    if(reader.first===reader.end)reader.first=reader.end=start;
    function rows(a,b,before){
      if(a>=b)return;
      const batch=document.createDocumentFragment();
      for(let i=a;i<b;i++){
        const div=drawRow(readLine(i),i,h,unit);
        div.style.top=(i-reader.origin)*h+"px";
        batch.append(div);
      }
      layer.insertBefore(batch,before);
    }
    rows(start,reader.first,layer.firstChild);
    rows(reader.end,end,null);
    reader.first=start;reader.end=end;
  }
  function loadPage(data){
    if(!data?.rows?.length||!reader)return appendPage(data);
    const original=reader,request=pageRequest;
    const parser=new Terminal({cols:reader.cols,rows:data.rows.length,scrollback:0,allowProposedApi:true});
    // capture-pane -e emits SGR; do not interpret any other terminal controls.
    const source=data.rows.map(row=>row.replace(/\x1b(?!\[[0-9:;]*m)|[\x00-\x1a\x1c-\x1f]/g,"")).join("\r\n");
    parser.write(source,()=>{
      if(original===reader&&pageRequest===request){
        const rows=data.rows.map((_,i)=>freeze(parser.buffer.active.getLine(i)));
        appendPage({...data,rows});
      }
      parser.dispose();
    });
  }
  function appendPage(data){
    if(!reader||!waiting||data?.offset!==undefined&&data.offset!==reader.loaded)return;
    waiting=false;clearTimeout(waitTimer);
    if(!data?.rows?.length||reader.pane&&reader.pane!==data.pane||data.offset!==reader.loaded){
      reader.more=!!(tmux&&(!data||data.error));
      reader.pull=0;
      anchor();
      if(!reader.top){
        const zh=document.documentElement.lang.startsWith("zh");
        showStatus(!data||data.error?(zh?"无法读取远程历史":"History unavailable"):(zh?"已到历史开头":"Start of history"));
        if(reader.lines.length<=term.rows&&!reader.loaded&&!range)bottom();
      }
      return;
    }
    reader.pane=data.pane;reader.loaded+=data.rows.length;
    reader.more=reader.loaded<data.size;
    reader.lines.unshift(...data.rows);reader.top+=data.rows.length;reader.first=-1;
    if(range)range=range.map(n=>n+data.rows.length*reader.cols);
    if(finger?.start!=null)finger.start+=data.rows.length*reader.cols;
    if(reader.pull&&reader.top===data.rows.length){
      reader.top=Math.max(0,reader.top-reader.pull/height());
      reader.pull=0;
    }
    paint();
  }
  function scrolled(dy){
    if(!reader){
      if(dy>=0)return;
      const b=term.buffer.active;
      if(!active&&!endedTab)return;
      if(!b.baseY&&!tmux){if(!endedTab)showStatus("已到历史开头");return;}
      reader={source:b,lines:new Array(b.length),cols:term.cols,top:b.baseY,loaded:0,more:tmux};
    }
    // Keep pending drag distance across touchend until the remote rows arrive.
    if(reader.pull&&dy>0){
      const used=Math.min(reader.pull,dy);
      reader.pull-=used;dy-=used;
      if(!dy)return;
    }
    const top=nativeScroll?nativeTop/height():reader.top+dy/height();
    if(!nativeScroll&&finger&&top<0&&reader.more)reader.pull=(reader.pull||0)-top*height();
    if(top<Math.max(20,term.rows*1.5)&&reader.more&&active&&tmux&&!waiting){
      waiting=true;
      const cached=warm?.offset===reader.loaded&&performance.now()-warm.at<12000?warm:null;
      warm=null;
      // Pending warm requests already carry the active pageRequest.
      waitTimer=setTimeout(()=>{
        clearWait();
        if(reader&&active)showStatus(document.documentElement.lang.startsWith("zh")?"读取历史超时，滑动重试":"Scroll to retry history");
      },12000);
      if(!cached)send("scrollback",{offset:reader.loaded,request:++pageRequest});
      else if(cached.data)queueMicrotask(()=>loadPage(cached.data));
    }
    if(dy>0&&top*height()>=Math.max(0,reader.lines.length-term.rows)*height()-.6){bottom();return;}
    if(top<0&&endedTab&&remoteTab&&reader.top>0)showStatus(document.documentElement.lang.startsWith("zh")?"已到本机记录开头，重连可读取远程历史":"Start of local history. Reconnect for more.");
    // A tmux alternate buffer may have no local rows above the live
    // prompt. Keep the live frame until the first remote rows are ready.
    if(top<=0&&reader.lines.length<=term.rows&&waiting&&!range)return;
    reader.top=Math.max(0,top);paint();
    if(reader.top<term.rows*3)warmHistory();
  }
  // Scale the local paper, never the PTY grid. Pinch also pans the
  // magnified view, leaving single-finger history and selection available.
  let zoom=1,panX=0,panY=0,pinch=null;
  function resetZoom(){
    pinch=null;
    if(zoom===1)return;
    zoom=1;panX=panY=0;
    viewport.style.transform="";
    locateSelection();
  }
  function inspect(e){
    if(!pinch&&(!watching||e.touches.length<2))return;
    e.stopImmediatePropagation();
    if(e.cancelable)e.preventDefault();
    if(!pinch){
      stopScroll();clearPick();
      const r=viewport.getBoundingClientRect();
      pinch={left:r.left-panX,top:r.top-panY,w:viewport.clientWidth,h:viewport.clientHeight};
    }
    if(e.type==="touchcancel"||!e.touches.length){pinch=null;return;}
    if(e.touches.length!==2){pinch.span=0;return;}
    const [a,b]=e.touches;
    const x=(a.clientX+b.clientX)/2-pinch.left,y=(a.clientY+b.clientY)/2-pinch.top;
    const span=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
    if(pinch.span&&span&&e.type==="touchmove"){
      const next=Math.max(1,Math.min(4,zoom*span/pinch.span));
      panX=Math.min(0,Math.max(pinch.w*(1-next),x-(pinch.x-panX)*next/zoom));
      panY=Math.min(0,Math.max(pinch.h*(1-next),y-(pinch.y-panY)*next/zoom));
      zoom=next;
      viewport.style.transform=zoom===1?"":"translate("+panX+"px,"+panY+"px) scale("+zoom+")";
    }
    Object.assign(pinch,{x,y,span});
  }
  for(const type of ["touchstart","touchmove","touchend","touchcancel"])
    viewport.addEventListener(type,inspect,{capture:true,passive:false});
  viewport.addEventListener("touchstart",e=>{
    const stopped=!!inertia||!!range||term.hasSelection()||performance.now()-lastMotion<70;
    stopScroll();
    e.stopImmediatePropagation();
    if(!e.isTrusted&&e.cancelable)e.preventDefault();
    if(e.touches.length!==1)return;
    const {clientX:x,clientY:y}=e.touches[0];
    warmHistory();
    const native=e.isTrusted&&scrollport.contains(e.target);
    const f=finger={native,stopped,x,y,last:y,time:performance.now(),velocity:0};
    f.timer=setTimeout(()=>{
      if(finger!==f)return;
      if(!reader){
        const b=term.buffer.active;
        reader={source:b,lines:new Array(b.length),cols:term.cols,top:b.viewportY??b.baseY,loaded:0,more:tmux};
      }
      term.clearSelection();
      window.getSelection()?.removeAllRanges();
      const at=cell(x,y),line=readLine(Math.floor(at/reader.cols)),index=at%reader.cols;
      const word=n=>{
        if(n<0||n>=reader.cols)return false;
        const ch=typeof line==="string"?Array.from(line)[n]:line.getCell(n)?.getChars();
        return !!ch&&/^[\p{L}\p{N}_.~:/@+-]+$/u.test(ch);
      };
      let left=index,right=index;
      if(word(index)){while(word(left-1))left--;while(word(right+1))right++;}
      f.start=at;select(at-index+left,right-left+1);
    },420);
  },{capture:true,passive:false});
  viewport.addEventListener("touchmove",e=>{
    const f=finger;if(!f)return;
    e.stopImmediatePropagation();
    if((!f.native||f.start!=null)&&e.cancelable)e.preventDefault();
    const {clientX:x,clientY:y}=e.touches[0];
    if(f.start!=null){
      if(!adjusting&&Math.hypot(x-f.x,y-f.y)<7)return;
      adjusting=true;
      const end=cell(x,y),start=Math.min(end,f.start);
      select(start,Math.abs(end-f.start)+1);
      return;
    }
    if(!f.moved&&Math.hypot(x-f.x,y-f.y)<7)return;
    if(!f.moved&&(range||term.hasSelection()))clearPick();
    clearTimeout(f.timer);f.moved=true;
    if(f.native){
      if(y>f.last&&nativeTop<1&&tmux&&active&&(!reader||reader.more))scrolled(f.last-y);
      if(y<f.last&&reader)reader.pull=0;
      f.last=y;
      return;
    }
    const now=performance.now(),dy=(f.last-y)/zoom;
    f.velocity=.35*f.velocity+.65*dy/Math.max(8,now-f.time);
    f.last=y;f.time=now;queueScroll(dy);
  },{capture:true,passive:false});
  viewport.addEventListener("touchend",e=>{
    const f=finger;if(!f)return;
    commitScroll();stopScroll();
    e.stopImmediatePropagation();if(e.cancelable)e.preventDefault();
    if(f.start!=null){adjusting=false;locateSelection();return;}
    if(f.start==null&&!f.moved){
      const end=e.changedTouches?.[0];
      const tap=!end||Math.hypot(end.clientX-f.x,end.clientY-f.y)<7;
      clearPick();
      if(tap&&!f.stopped&&performance.now()-f.time<420)openKeyboard();
      return;
    }
    if(f.native||!reader||reader.pull||f.start!=null||performance.now()-f.time>100)return;
    let last=performance.now();
    const roll=now=>{
      const dt=Math.max(1,Math.min(48,now-last));last=now;
      f.velocity*=Math.exp(-dt/205);
      inertia=0;
      if(Math.abs(f.velocity)<.05)return;
      scrolled(f.velocity*dt);if(!reader)return;inertia=requestAnimationFrame(roll);
    };
    inertia=requestAnimationFrame(roll);
  },{capture:true,passive:false});
  viewport.addEventListener("touchcancel",()=>{stopScroll();adjusting=false;locateSelection();},true);
  viewport.addEventListener("wheel",e=>{
    e.stopImmediatePropagation();e.preventDefault();stopScroll();scrolled(e.deltaY*(e.deltaMode?height():1));
  },{capture:true,passive:false});
  window.addEventListener("blur",clearPick);
  term.onData(input);
  // Preserve keyboard focus when tapping an auxiliary key.
  keys.addEventListener("pointerdown", event => {
    if (event.target instanceof HTMLButtonElement) event.preventDefault();
  });
  keys.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!active || watching || !button) return;
    if(!button.dataset.key&&!button.dataset.control)return;
    if(reader)bottom();
    const name = button.dataset.key;
    if (button.dataset.control) setCtrl(!ctrl);
    else if (arrows[name]) input((term.modes.applicationCursorKeysMode ? "\x1bO" : "\x1b[") + arrows[name]);
    else input(keyMap[name]);
    term.focus();
  });
  function keyHint(){
    keys.classList.toggle("more",keys.scrollWidth-keys.clientWidth-keys.scrollLeft>2);
  }
  keys.addEventListener("scroll",keyHint,{passive:true});
  new ResizeObserver(keyHint).observe(keys);
  new ResizeObserver(geometry).observe(viewport);
  window.visualViewport?.addEventListener("resize", geometry);
  setActive(false);
})();
