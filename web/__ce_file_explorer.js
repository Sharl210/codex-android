(() => {
  "use strict";

  let editorLoading;
  function loadEditor(){
    if(window.__ceEditor||!window.__CE_WORKBENCH_ENABLED__)return Promise.resolve();
    return editorLoading??=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="/__ce_editor.js";
      script.onload=()=>window.__ceEditor?resolve():script.onerror();
      script.onerror=()=>{editorLoading=null;script.remove();reject(Error("Editor unavailable"));};
      document.head.append(script);
    });
  }

  const COPY = {
    en: {
      files: "Files", breadcrumb: "File path", loading: "Loading…", empty: "Empty folder",
      failed: "Could not load", retry: "Retry", binary: "Binary files cannot be previewed as text",
      truncated: "Preview truncated", more: "Some entries are not shown", close: "Back to files", edit: "Save"
    },
    zh: {
      files: "文件", breadcrumb: "文件路径", loading: "加载中…", empty: "空文件夹",
      failed: "加载失败", retry: "重试", binary: "可能是二进制文件。点右上角格式按钮，可按文本打开。",
      truncated: "预览已截断", more: "部分条目未显示", close: "返回文件列表", edit: "保存"
    },
    ar: {
      files: "الملفات", breadcrumb: "مسار الملف", loading: "جارٍ التحميل…", empty: "مجلد فارغ",
      failed: "تعذّر التحميل", retry: "إعادة المحاولة", binary: "لا تتوفر معاينة نصية",
      truncated: "تم اقتطاع المعاينة", more: "بعض العناصر غير معروضة", close: "العودة إلى الملفات", edit: "حفظ"
    }
  };
  const ICONS = {
    settings: "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 0-4 0 2 2 0 0 0 4 0M17 17a2 2 0 1 0-4 0 2 2 0 0 0 4 0",
    chevron: "m9 6 6 6-6 6",
    folder: "M3 8V5h6l2 3h10v11H3z",
    open: "M3 18V5h6l2 3h9v2M3 18l3-8h15l-3 8z",
    file: "M6 3h7l5 5v13H6zM13 3v5h5M9 12h6M9 16h6",
    plus: "M5 12h14M12 5v14",
    close: "m6 6 12 12M18 6 6 18"
  };
  const SVG = "http://www.w3.org/2000/svg";

  function element(tag, className, label) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (label != null) node.textContent = label;
    return node;
  }

  function icon(name) {
    const glyph = document.createElementNS(SVG, "svg");
    glyph.setAttribute("viewBox", "0 0 24 24");
    glyph.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", ICONS[name]);
    glyph.append(path);
    return glyph;
  }

  function button(className, label, action) {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  function parentOf(path) {
    return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  }

  function entryUnder(path, directory) {
    const prefix = directory ? directory + "/" : "";
    if (!path?.startsWith(prefix) || path === directory) return null;
    const name = path.slice(prefix.length).split("/")[0];
    return name ? prefix + name : null;
  }

  function nameOf(path) {
    return path.split("/").filter(Boolean).pop();
  }

  function imageViewer(image, language) {
    const stage = element("div", "ce-fx-stage");
    const surface = element("div", "ce-fx-pan");
    const toolbar = element("div", "ce-fx-zoom");
    const tr = (zh,en,ar) => language === "zh" ? zh : language === "ar" ? ar : en;
    image.draggable = false;
    surface.append(image);
    stage.append(surface, toolbar);
    const pointers = new Map();
    let x = 0, y = 0, scale = 1, tap = null, lastTap = null;
    const center = {x:0,y:0};
    function transform(from, to, factor) {
      const next = scale * factor;
      const dx = to.x + (x - from.x) * factor;
      const dy = to.y + (y - from.y) * factor;
      if (!(next > 0) || ![next,dx,dy].every(Number.isFinite)) return;
      x = dx;
      y = dy;
      scale = next;
      surface.toggleAttribute("data-zoomed",scale>1.01);
      image.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
    }
    function fit() {
      x = y = 0;
      scale = 1;
      image.style.transform = "";
      surface.removeAttribute("data-zoomed");
    }
    const minus = button("", "−", () => transform(center,center,1/1.5));
    const plus = button("", "+", () => transform(center,center,1.5));
    minus.setAttribute("aria-label",tr("缩小","Zoom out","تصغير"));
    plus.setAttribute("aria-label",tr("放大","Zoom in","تكبير"));
    toolbar.append(minus,button("",tr("适应窗口","Fit","ملاءمة"),fit),plus);

    function point(event) {
      const r = surface.getBoundingClientRect();
      return {x:event.clientX - r.left - r.width/2,y:event.clientY - r.top - r.height/2};
    }
    const distance = (a,b) => Math.hypot(a.x - b.x, a.y - b.y);
    function gesture() {
      const [a,b] = pointers.values();
      if (!b) return a;
      return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:distance(a,b)};
    }
    surface.onpointerdown = event => {
      if (event.button !== 0) return;
      surface.setPointerCapture(event.pointerId);
      const p = point(event);
      pointers.set(event.pointerId,p);
      tap = pointers.size === 1 ? {...p,time:event.timeStamp} : null;
      if (!tap) lastTap = null;
    };
    surface.onpointermove = event => {
      if (!pointers.has(event.pointerId)) return;
      const before = gesture();
      const p = point(event);
      pointers.set(event.pointerId,p);
      if (tap && distance(tap,p) > 6) tap = lastTap = null;
      const after = gesture();
      if(!before.span&&scale<=1.01)return;
      transform(before,after,before.span && after.span ? after.span/before.span : 1);
    };
    function end(event) {
      if (!pointers.delete(event.pointerId)) return;
      const p = point(event);
      if (event.type === "pointerup" && tap && distance(p,tap) <= 6 && event.timeStamp - tap.time < 300) {
        if (lastTap && event.timeStamp - lastTap.time < 320 && distance(p,lastTap) < 32) {
          fit();
          lastTap = null;
        } else lastTap = {...p,time:event.timeStamp};
      }
      tap = null;
    }
    surface.onpointerup = surface.onpointercancel = surface.onlostpointercapture = end;
    surface.addEventListener("wheel", event => {
      event.preventDefault();
      const p = point(event);
      transform(p,p,Math.exp(-event.deltaY * (event.deltaMode ? .1 : .002)));
    }, {passive:false});
    return stage;
  }

  function createFileExplorer({ container, request:localRequest, workspace, locale, chooseViewer, attachFile, notify, remoteFiles, manage, projects, describe, temporary, peers, waitForMotion }) {
    const language = String(locale || "").split(/[-_]/)[0].toLowerCase();
    const copy = COPY[language] || COPY.en;
    const explorer = element("div", "ce-fx");
    const lang = (zh,en) => language === "zh" ? zh : en;
    let localRoot=workspace, host=null, switching=0;
    const positions = new Map();
    const SORT_KEY="ce.fileExplorer.sort.";
    const orders=new Map();
    const collator=new Intl.Collator(undefined,{sensitivity:"base",numeric:true});
    const sortOrder=()=>{
      if(!orders.has(workspace)){
        let value;
        try{value=localStorage.getItem(SORT_KEY+workspace);}catch{}
        orders.set(workspace,value||"name-asc");
      }
      return orders.get(workspace);
    };
    const setSortOrder=value=>{
      orders.set(workspace,value);
      try{localStorage.setItem(SORT_KEY+workspace,value);}catch{}
    };
    let navigation=0;
    const bar = element("div","ce-fx-location");
    const deviceLabel=lang("真机","Device");
    const hostName=h=>h.sandbox?lang("Linux 沙盒","Linux sandbox"):h.name;
    const locationLabel=()=>!host?deviceLabel:host.sandbox?hostName(host):host.name+" · "+host.user+"@"+host.address;
    const location = button("",deviceLabel, () => selectLocation().catch(report));
    const actions = button("", "•••", () => folderActions(selected ? parentOf(selected) : breadcrumbPath));
    actions.setAttribute("aria-label",lang("目录操作","Folder actions"));
    function disclosure(control,box){
      control.classList.add("ce-fx-disclosure");
      control.setAttribute("aria-expanded",String(!!box));
      box?.addEventListener("close",()=>control.setAttribute("aria-expanded","false"),{once:true});
    }
    disclosure(location);
    bar.append(location,actions);
    actions.hidden=false;
    if(remoteFiles&&!temporary) explorer.append(bar);
    function report(e){notify(e.message||copy.failed);}
    function busyHosts(){
      return [...new Set([...drafts.values()].map(x=>x.file.workspace).filter(s=>s.startsWith("ssh://")).map(s=>s.split("/")[2]))].join(" ");
    }
    const here = h => "ssh://"+h.id+"/"+h.identity;
    function current(h) {return host===h && h && workspace===here(h);}
    function remember(){
      if(editorInput)track();
      positions.set(workspace,{path:breadcrumbPath,selected});
    }
    async function request(endpoint,body) {
      if(!host){
        if(body&&body.workspace!==workspace)throw Error(copy.failed);
        if(projects&&!body)endpoint+=(endpoint.includes("?")?"&":"?")+"workspace="+encodeURIComponent(workspace);
        return body?localRequest(endpoint,body):deviceRequest(endpoint);
      }
      const [op,query]=endpoint.split("?");
      const origin=host;
      const path=body?.path??new URLSearchParams(query).get("path");
      if(body&&body.workspace!==workspace)throw Error(copy.failed);
      try{
        const result=await remoteFiles({op,host:origin.id,identity:origin.identity,path:"/"+path,
          text:body?.text,revision:body?.revision,encoding:body?.encoding});
        return {...result,workspace:here(origin)};
      }catch(e){if(e.message==="文件版本冲突")throw Error("HTTP 409");throw e;}
    }
    function popup(title){
      if(menu)menu.close();
      const box=menu=element("dialog","ce-fx-menu");
      box.setAttribute("aria-label",title);
      box.append(element("bdi",null,title));
      box.onclick=e=>{if(e.target===box)box.close();};
      box.onclose=()=>{if(menu===box)menu=null;box.remove();};
      document.body.append(box);
      box.showModal();
      return box;
    }
    function option(box,label,fn){
      const row=button("",label,()=>{
        box.close();
        Promise.resolve().then(fn).catch(report);
      });
      box.append(row);
      return row;
    }
    async function selectLocation(){
      const box=popup(lang("文件位置","Location"));
      disclosure(location,box);
      option(box,deviceLabel,()=>describe?confirmExit(()=>local()):local());
      const note=element("bdi",null,copy.loading);
      box.append(note);
      try{
        const {hosts}=await remoteFiles({op:"hosts"});
        if(!box.open)return;
        for(const h of hosts){
          const btn=option(box,hostName(h),()=>describe?confirmExit(()=>remote(h).catch(report)):remote(h));
          btn.append(element("small",null,h.sandbox?"Debian 13":h.user+"@"+h.address+" · "+h.port));
        }
      }finally{
        note.remove();
        option(box,lang("传输列表","Transfers"),()=>remoteFiles({op:"transfers"}));
        option(box,lang("SSH 管理","Manage SSH"),manage);
      }
    }
    const roots=new Map();
    const systemRoot=()=>!host&&workspace==="/";
    const noAccess=lang("当前权限无法读取此位置","This location is not accessible with the current permissions");
    const nativePaths=new Set();
    async function deviceRequest(url) {
      const [action,query]=url.split("?"), params=new URLSearchParams(query);
      const locate=action==="file-location";
      const root=params.get("workspace")==="/";
      const path=(locate?"":"/")+(params.get("path")||"");
      if(!remoteFiles||!(locate||root&&["files","file"].includes(action)))return localRequest(url);
      if(!nativePaths.has(path)){
        try{return await localRequest(url);}
        catch(e){
          if(e.message!=="HTTP 403"&&!(e.message==="HTTP 404"&&root))throw e;
        }
      }
      const result=await remoteFiles({op:"deviceRead",action:locate?"stat":action,path});
      if(action==="files"||locate){
        nativePaths.add(path);
        for(const entry of result.entries||[])nativePaths.add("/"+entry.path);
      }
      return {...result,workspace:"/"};
    }
    function textEncoding(bytes){
      if(bytes[0]===255 && bytes[1]===254)return "utf-16le";
      if(bytes[0]===254 && bytes[1]===255)return "utf-16be";
      return "utf-8";
    }

    function decodePreview(bytes,path,force=false){
      const named=/\.(?:md|markdown|mdown|mkd|txt|log|csv|json|xml|html?|py|c|h|cpp|hpp|cs|css|java|js|ts|rs|go|sh|yaml|yml)$/i.test(path);
      let encoding=textEncoding(bytes);
      // A regular pattern of zero high bytes can identify UTF-16 without a BOM.
      if(encoding==="utf-8"&&bytes.length%2===0&&bytes.length>=6&&bytes.includes(0)){
        let even=0,odd=0;
        for(let i=0;i<Math.min(bytes.length,8192);i+=2){
          if(bytes[i]===0)even++;
          if(bytes[i+1]===0)odd++;
        }
        if(Math.max(even,odd)>=3&&Math.max(even,odd)>8*Math.min(even,odd))
          encoding=odd>even?"utf-16le":"utf-16be";
      }
      const inferred=encoding!==textEncoding(bytes);
      const binary={binary:true,text:""};
      let text,lossy=false;
      try{
        text=new TextDecoder(encoding,{fatal:true}).decode(bytes);
      }catch{
        if(named&&encoding==="utf-8"&&!bytes.includes(0)){
          try{
            const gb=new TextDecoder("gb18030",{fatal:true}).decode(bytes);
            if(/[\u3400-\u9fff]/.test(gb)&&!/[\x00-\x08\x0e-\x1a\x1c-\x1f]/.test(gb))
              return {text:gb,encoding:"gb18030",binary:false,readOnly:true};
          }catch{}
        }
        if(!named&&!force)return binary;
        text=new TextDecoder(encoding).decode(bytes);
        lossy=true;
      }
      if(lossy||text.includes("\0")||/[\x01-\x08\x0e-\x1a\x1c-\x1f]/.test(text)){
        if(!force){
          if(!named)return binary;
          let bad=0;
          const limit=Math.max(1,Math.floor(text.length/100));
          for(const match of text.matchAll(/[\x00-\x08\x0e-\x1a\x1c-\x1f\ufffd]/g))
            if(++bad>limit)return binary;
          if(!/[^\x00-\x1f\ufffd\s]/.test(text))return binary;
        }
        if(text.includes("\0")){
          text=text.replaceAll("\0","␀");
          lossy=true;
        }
      }
      return {text,binary:false,encoding,readOnly:inferred||lossy};
    }
    async function readStream(result,path,forceText){
      if(!result.stream)return result;
      if(!/^\/__ce_preview\/[a-f0-9-]+$/.test(result.stream))throw Error(copy.failed);
      if(result.image&&!forceText)return {...result,imageData:result.stream};
      const response=await fetch(result.stream,{cache:"no-store"});
      if(!response.ok)throw Error(copy.failed);
      const data=await response.arrayBuffer();
      if(data.byteLength!==result.bytes)throw Error(copy.failed);
      const bytes=new Uint8Array(data);
      const decoded=decodePreview(bytes,path,forceText);
      if(decoded.encoding==="utf-8"&&bytes[0]===239&&bytes[1]===187&&bytes[2]===191)
        decoded.encoding="utf-8-bom";
      return {...result,...decoded,image:null,revision:decoded.binary||decoded.readOnly||result.image?null:result.revision};
    }
    function readError(error){
      return error.message==="HTTP 403"?noAccess:error.message==="HTTP 404"?
        lang("找不到文件或文件夹","File or folder not found"):
        /^([一-龥]|Root )/.test(error.message)?error.message:copy.failed;
    }
    function localLabel(){return roots.get(workspace)||(systemRoot()?lang("根目录","Root directory"):nameOf(workspace||"")||copy.files);}
    async function selectProject(){
      const box=popup(lang("真机目录","Device folders"));
      disclosure(breadcrumb.querySelector("button"),box);
      box.style.height="min(60dvh,420px)";
      const note=element("bdi",null,copy.loading);
      box.append(note);
      let items;
      try{({items}=await projects());}
      catch{
        if(menu!==box||!box.open)return;
        note.textContent=lang("无法读取目录","Could not load folders");
        option(box,lang("重试","Retry"),selectProject);
        return;
      }
      if(menu!==box||!box.open)return;
      note.remove();
      option(box,lang("跳转到路径…","Go to path…"),pathJump);
      for(const item of items){
        const title=item.kind==="shared"?lang("内部存储","Internal storage"):
          item.kind==="root"?lang("根目录","Root directory"):
          item.kind==="data"?lang("应用内部数据","App data"):
          item.kind==="external"?lang("Android 外部专属目录","Android app directory"):
          item.internal?lang("应用存储 · 文档","App documents"):item.name;
        if(item.path)roots.set(item.path,title);
        const btn=option(box,(item.path===workspace?"✓  ":"")+title,()=>{
          if(item.path===workspace)return jump("");
          confirmExit(()=>setWorkspace(item.path));
        });
        btn.disabled=!!item.unavailable;
        btn.append(element("small",null,[item.path,btn.disabled?(item.kind==="shared"?lang("请检查所有文件访问权限","Check all-files access") : lang("目录不可用","Unavailable")):
          item.readOnly?lang("只读","Read-only"):""].filter(Boolean).join(" · ")));
      }
    }
    function local(target){
      if(target&&target!==localRoot)setWorkspace(target);
      ++switching;
      endConnecting();
      if(!host)return;
      remember();
      host=null;
      const back=positions.get(localRoot);
      reset(localRoot);
      if(back?.path)leavePreview(back.selected?parentOf(back.path):back.path);
      if(back?.selected)void openFile(back.selected);
    }
    function endConnecting(){
      explorer.classList.remove("ce-connecting");
      actions.disabled=tree.inert=preview.inert=breadcrumb.inert=false;
      location.textContent=locationLabel();
    }
    async function remote(target){
      if(target.choose)return selectLocation();
      const serial=++switching;
      remember();
      explorer.classList.add("ce-connecting");
      location.textContent=(hostName(target)||"SSH")+" · "+lang("连接中…","Connecting…");
      actions.disabled=tree.inert=preview.inert=breadcrumb.inert=true;
      try{
        const {hosts}=await remoteFiles({op:"hosts"});
        if(serial!==switching)return;
        const h=hosts.find(x=>x.id===target.id&&x.identity===target.identity);
        if(!h)throw Error(lang("主机或登录身份已变化，请重新选择","Host or account changed"));
        const prev=positions.get(here(h));
        const back=!target.path&&target.cwd===undefined?prev:null;
        let dir=target.path?"/"+parentOf(target.path):back?"/"+(back.selected?parentOf(back.path):back.path):target.cwd;
        if(!dir)dir=(await remoteFiles({op:"home",host:h.id,identity:h.identity,path:"/"})).path;
        if(serial!==switching)return;
        if(!dir?.startsWith("/")||dir.includes("//")||dir.split("/").some(x=>x==="."||x===".."))throw Error(copy.failed);
        host=h;endConnecting();
        reset(here(h),true);
        initialized=true;
        breadcrumbPath=dir.replace(/^\/|\/$/g,"");
        renderBreadcrumb();
        const filename=target.path||back?.selected;
        if(filename)void reveal(filename,target.line,workspace);
        else await loadDirectory(breadcrumbPath);
        if(current(h))renderTree();
      }catch(e){
        if(serial!==switching)return;
        if(temporary)preview.replaceChildren(status(e.message||copy.failed,()=>remote(target)));
        else {if(describe&&!initialized)void refresh();throw e;}
      }finally{
        if(serial===switching)endConnecting();
      }
    }
    function ask(title,value,onSubmit){
      const box=popup(title);
      const name=element("input","ce-fx-destination");
      name.value=value;name.setAttribute("aria-label",title);name.spellcheck=false;
      const ok=button("",lang("确定","OK"),()=>{
        if(!name.value||!name.reportValidity())return;
        box.close();Promise.resolve().then(()=>onSubmit(name.value)).catch(report);
      });
      name.required=true;
      name.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)ok.click();};
      box.append(name,ok);
      name.focus();name.select();
    }
    function pathJump(directory=selected?parentOf(selected):breadcrumbPath){
      ++navigation;
      const start=(host?"":workspace)+"/"+directory;
      const box=popup(lang("跳转到路径","Go to path"));
      const field=element("input","ce-fx-destination");
      field.type="text";
      field.placeholder=lang("输入文件或文件夹路径","Enter a file or folder path");
      field.setAttribute("aria-label",lang("文件或文件夹路径","File or folder path"));
      field.spellcheck=false;
      const row=element("label","ce-fx-relative");
      const relative=element("input");
      relative.type="checkbox";
      row.append(relative,element("span",null,lang("相对路径","Relative path")));
      const actions=element("div","ce-fx-actions");
      const cancel=button("",lang("取消","Cancel"),()=>box.close());
      const ok=button("",lang("跳转","Go"),()=>{
        const raw=field.value.trim();
        if(!raw)return;
        const current=start;
        let target=raw.replace(/\\/g,"/");
        if(relative.checked){
          if(target.startsWith("/"))target=target.slice(1);
          target=current+(target?"/"+target:"");
        } else if(!target.startsWith("/")) {
          notify(lang("请输入绝对路径，或勾选相对路径","Enter an absolute path or select Relative path"));
          return;
        }
        target=target.replace(/\/+/g,"/");
        const parts=[];
        for(const part of target.split("/")){
          if(!part||part===".")continue;
          if(part==="..")parts.pop();else parts.push(part);
        }
        const normalized="/"+parts.join("/");
        box.close();
        Promise.resolve().then(()=>locatePath(normalized)).catch(report);
      });
      field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)ok.click();};
      actions.append(cancel,ok);
      box.append(field,row,actions);
      field.focus();
    }
    async function locatePath(target){
      const origin=host, base=workspace, at=switching, token=++navigation;
      const current=()=>origin===host && base===workspace && at===switching && token===navigation;
      const missing=lang("找不到文件或文件夹","File or folder not found");
      const remoteOp=(op,path)=>remoteFiles({op,host:origin.id,identity:origin.identity,path});
      try {
        const info=origin ? await remoteOp("stat",target)
          : await deviceRequest(route("file-location",target)+"&workspace="+encodeURIComponent(base));
        if(!current())return;
        const root=origin?base:info.workspace;
        const path=info.path;
        const isFile=info.type==="file";
        if(!root || typeof path!=="string" || (isFile && !path) || (!isFile && info.type!=="directory"))
          throw Error(missing);
        const parent=isFile?parentOf(path):path;
        const pending=new Map();
        // Validate the branch before replacing anything. A failed lookup
        // must not close an editor or leave a half-expanded tree.
        const parents=[parent];
        if(!origin)for(let dir=parent;dir;dir=parentOf(dir))parents.unshift(parentOf(dir));
        for(const [index,dir] of parents.entries()){
          const child=parents[index+1] || (isFile?path:"");
          const result=origin ? await remoteOp("files","/"+dir)
            : await deviceRequest(route("files",dir)+"&workspace="+encodeURIComponent(root));
          if(!current())return;
          const entries=result.entries.filter(e=>e.path && parentOf(e.path)===dir);
          if(child && !entries.some(e=>e.path===child && e.type===(child===path&&isFile?"file":"directory") && !e.special))
            throw Error(missing);
          pending.set(dir,{entries,truncated:result.truncated});
        }
        confirmExit(()=>{
          if(!current())return;
          if(!origin)localRoot=root;
          reset(root,true);
          initialized=true;
          breadcrumbPath=parent;
          for(const [dir,data] of pending){
            directories.set(dir,data);
            if(dir && !origin)expanded.add(dir);
          }
          focused=path;
          renderBreadcrumb();
          renderTree();
          tree.scrollTop=0;
          if(isFile)centerFileRow(path);
          else if(!origin && path)mountItem(path)?.row.scrollIntoView({block:"start"});
        });
      }catch(e){
        if(!current())return;
        notify(e.message==="HTTP 404"?missing:e.message==="HTTP 403"?noAccess:
          e.message==="HTTP 400"?lang("路径不可用","Invalid path"):e.message||copy.failed);
      }
    }
    function centerFileRow(path){
      const row=mountItem(path)?.row;
      if(!row)return;
      requestAnimationFrame(()=>{
        if(!tree.contains(row)||tree.hidden)return;
        // Supply only the missing scroll range for the first and last rows.
        const bounds=tree.getBoundingClientRect(), rect=row.getBoundingClientRect();
        const center=rect.top-bounds.top+tree.scrollTop+rect.height/2;
        const half=tree.clientHeight/2;
        const before=Math.max(0,half-center);
        const end=tree.firstElementChild.getBoundingClientRect().bottom-bounds.top+tree.scrollTop;
        const after=Math.max(0,half-(end-center));
        if(before)tree.firstElementChild.style.paddingTop=before+"px";
        if(after)tree.firstElementChild.style.paddingBottom=after+"px";
        tree.scrollTop=Math.max(0,center+before-half);
        row.classList.add("ce-fx-target");
      });
    }
    const transferred=()=>{
      if(initialized && !selected && container.isConnected && !explorer.closest("[hidden],[inert]"))
        refreshListing().catch(report);
    };
    if(!temporary)window.addEventListener("ce:transfer-complete",transferred);
    function renameDialog(path,folder,submit){
      const original=nameOf(path),title=lang("重命名","Rename");
      const box=popup(title);
      box.classList.add("ce-fx-rename");
      const field=element("input","ce-fx-destination");
      field.setAttribute("aria-label",title);
      field.value=original;
      field.autocomplete="off";field.autocapitalize="off";field.spellcheck=false;
      const error=element("small");
      error.setAttribute("role","alert");
      const actions=element("div","ce-fx-actions");
      const cancel=button("",lang("取消","Cancel"),()=>box.close());
      const ok=button("",lang("确定","OK"),async()=>{
        const next=field.value;
        if(next===original)return box.close();
        if(!next.trim()||next==="."||next===".."||/[\\/\x00-\x1f\x7f]/.test(next)){
          error.textContent=lang("请输入有效的名称，不含路径","Enter a name without a path");
          field.focus();return;
        }
        const dest=path.slice(0,path.length-original.length)+next;
        if(directories.get(parentOf(path))?.entries?.some(entry=>entry.path===dest)){
          error.textContent=lang("已存在同名文件或文件夹","That name is already in use");
          field.focus();return;
        }
        ok.disabled=cancel.disabled=field.readOnly=true;
        try{
          await submit("/"+dest);
          box.close();
        }catch(e){
          error.textContent=e.message||copy.failed;
          ok.disabled=cancel.disabled=field.readOnly=false;
          field.focus();
        }
      });
      field.oninput=()=>{error.textContent="";};
      field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing&&e.keyCode!==229){e.preventDefault();ok.click();}};
      actions.append(cancel,ok);
      box.append(field,error,actions);
      field.focus();
      const dot=original.lastIndexOf(".");
      field.setSelectionRange(0,!folder&&dot>0?dot:original.length);
    }

    function hasDraft(key){
      return [...drafts.keys()].some(s=>s===key||s.startsWith(key+"/"));
    }
    function renamed(base,from,to){
      const remap=p=>p===from||p?.startsWith(from+"/")?to+p.slice(from.length):p;
      const prior=positions.get(base);
      if(prior){prior.path=remap(prior.path);prior.selected=remap(prior.selected);}
      if(workspace!==base)return;
      for(const path of [...loadingDirectories.keys()]){
        if(path===parentOf(from)||remap(path)!==path)loadingDirectories.delete(path);
      }
      for(const path of [...expanded])if(remap(path)!==path){
        expanded.delete(path);expanded.add(remap(path));
      }
      for(const [path,dir] of [...directories]){
        if(path!==parentOf(from)&&remap(path)===path)continue;
        if(dir.entries)dir.entries=dir.entries.map(entry=>({...entry,
          name:entry.path===from?nameOf(to):entry.name,path:remap(entry.path)}));
        if(remap(path)!==path){directories.delete(path);directories.set(remap(path),dir);}
      }
      focused=remap(focused);
      breadcrumbPath=remap(breadcrumbPath);
      if(listReturn){
        listReturn.path=remap(listReturn.path);
        listReturn.breadcrumbPath=remap(listReturn.breadcrumbPath);
      }
      const reopen=remap(selected)!==selected;
      selected=remap(selected);
      renderTree();
      if(reopen)void openFile(selected);
      else renderBreadcrumb();
    }
    function fileOps(box,h,path,folder,context=true){
      const at=switching,base=workspace, absolute="/"+path;
      const container=folder?path:parentOf(path);
      const dir="/"+container;
      const check=()=>{if(at!==switching||host!==h||workspace!==base)throw Error(copy.failed);};
      const add=(zh,en,fn)=>option(box,lang(zh,en),()=>{check();return fn();});
      const apply=async(op,file,extra={})=>{
        check();
        if(["rename","delete"].includes(op)){
          const key=base+absolute;
          if(hasDraft(key)||peers?.().some(api=>api.hasDraft(key)))throw Error(lang("请先处理未保存的草稿","Resolve drafts first"));
        }
        const result=await remoteFiles({op,path:file,...(h?{host:h.id,identity:h.identity}:{workspace:base}),...extra});
        if(op==="rename"){
          const dest=extra.dest.slice(1);
          if(peers)for(const api of peers())api.renamed(base,path,dest);
          else renamed(base,path,dest);
          if(host===h&&workspace===base){
            notify(lang("已重命名","Renamed"));
            const next=mountItem(dest);
            next?.row?.scrollIntoView({block:"nearest"});
          }
          return;
        }
        if(host!==h||workspace!==base)return;
        if(result?.queued){notify(lang("已加入传输队列","Queued"));return;}
        notify(lang("操作完成","Done"));
        if(op==="download")return;
        if(op==="delete"&&selected===path)leavePreview(parentOf(path));
        await refresh();
      };
      if(path&&context)add("重命名","Rename",()=>renameDialog(path,folder,dest=>apply("rename",absolute,{dest,folder})));
      add("新建  ›","New  ›",()=>{
        const next=popup(lang("新建","New")+" · "+(container||nameOf(base)||"/"));
        for(const [op,title] of [["create",lang("新建文件","New file")],["mkdir",lang("新建文件夹","New folder")]])
          option(next,title,()=>ask(title,"",name=>{
            if(!name.trim()||/[\\/]/.test(name)||name==="."||name==="..")throw Error(lang("名称不可用","Invalid name"));
            return apply(op,dir.replace(/\/$/,"")+"/"+name);
          }));
      });
      add("导入  ›","Import  ›",()=>{
        const next=popup(lang("导入到","Import to")+" · "+(container||nameOf(base)||"/"));
        option(next,lang("导入文件","Import file"),()=>apply("upload",dir));
        option(next,lang("导入文件夹","Import folder"),()=>apply("upload",dir,{folder:true}));
      });
      if(h&&folder){
        add("在此处打开终端","Open terminal here",()=>window.__ceRemote("terminal",h.id,h.identity,absolute,h.name));
        if(context)add("跳转到路径…","Go to path…",()=>pathJump(path));
      }
      if(!path||!context)return;
      if(folder)add("导出文件夹为 ZIP","Export folder as ZIP",()=>apply("download",absolute,{folder:true}));
      else add("导出文件","Export file",()=>apply("download",absolute));
      if(h&&!folder)add("复制文件","Copy file",()=>ask(lang("复制到","Copy to"),absolute,dest=>apply("copy",absolute,{dest})));
      add("删除","Delete",()=>apply("delete",absolute,{folder})).classList.add("ce-fx-delete");
    }
    function folderActions(path){
      const box=popup((host?.name||localLabel())+" · /"+path);
      option(box,lang("跳转到路径…","Go to path…"),()=>pathJump(path));
      option(box,lang("排列方式","Sort by")+"  ›",()=>{
        const order=sortOrder(),next=popup(lang("排列方式","Sort by"));
        for(const [value,label] of [
          ["mtime-desc",lang("修改时间，最新优先","Modified, newest first")],
          ["mtime-asc",lang("修改时间，最早优先","Modified, oldest first")],
          ["name-asc","A–Z"],["name-desc","Z–A"]
        ])option(next,(order===value?"✓  ":"")+label,()=>{setSortOrder(value);renderTree();});
      });
      if(systemRoot())return;
      fileOps(box,host,path,true,false);
      if(selected)option(box,lang("当前文件操作","File actions"),()=>fileOps(popup(nameOf(selected)),host,selected,false));
    }
    function conflictDialog(h,path,text){
      const box=popup(lang("远端文件已更改，草稿已保留","Remote file changed. Draft retained."));
      option(box,lang("对比当前版本","Compare versions"),async()=>{
        if(!current(h))throw Error(copy.failed);
        const now=await request(route("file",path));
        if(!current(h)||typeof now.text!=="string")throw Error(copy.failed);
        const compare=popup(nameOf(path));
        for(const [title,body] of [[lang("远端","Remote"),now.text],[lang("草稿","Draft"),text]]){
          compare.append(element("bdi",null,title),element("pre","ce-fx-comparison",body));
        }
      });
      option(box,lang("另存为","Save as"),()=>ask(lang("另存为","Save as"),"/"+path+".copy",async dest=>{
        if(!current(h))throw Error(copy.failed);
        await remoteFiles({op:"create",path:dest,host:h.id,identity:h.identity,text});
        notify(lang("已另存，原文件未修改","Copy saved. Original unchanged."));
      }));
    }
    const top = element("div", "ce-fx-top");
    const breadcrumb = element("nav", "ce-fx-breadcrumb");
    breadcrumb.setAttribute("aria-label", copy.breadcrumb);
    const closePreview = button("ce-fx-close", null, () => jump(parentOf(selected || "")));
    closePreview.setAttribute("aria-label", copy.close);
    closePreview.title = copy.close;
    closePreview.append(icon("close"));
    const editFile = button("ce-fx-edit ce-fx-save", copy.edit, save);
    const copyAll = button("ce-fx-edit", "", async()=>{
      try {
        await navigator.clipboard.writeText(editorInput?.value??file.text);
        notify(language==="zh"?"已复制":"Copied");
      } catch {notify(language==="zh"?"复制失败，请重试":"Copy failed");}
    });
    let editorInput = null;
    const drafts = new Map();
    const normalize = text => text.replace(/\r\n?/g, "\n");
    function track() {
      const dirty = editorInput && (editorInput.dirty ?? (editorInput.value !== normalize(file.text)));
      editFile.disabled = !dirty || file.saving;
      if (dirty) drafts.set(file.workspace + "/" + selected, {file, text:editorInput.doc??editorInput.value});
      else if (file) drafts.delete(file.workspace + "/" + selected);
      describeTab();
    }
    async function save() {
      if (!editorInput || editFile.disabled) return;
      const source = file;
      const path = selected;
      const input = editorInput;
      const text = input.value.replace(/\n/g, source.text.match(/\r\n?|\n/)?.[0] || "\n");
      source.saving = true;
      input.readOnly = editFile.disabled = true;
      try {
        const result = await request("save", {path, text, workspace: source.workspace, revision: source.revision, encoding:source.encoding});
        source.text = text;
        if (editorInput===input) input.saved?.();
        source.revision = result.revision;
        drafts.delete(source.workspace + "/" + path);
        return true;
      } catch (err) {
        if(err.message==="HTTP 413"){notify(lang("文本超过 50 MB，无法保存","Text exceeds the 50 MB save limit"));return false;}
        const conflict = err.message === "HTTP 409";
        if (host) {
          if (source.workspace===workspace && conflict && source===file) conflictDialog(host,path,text);
          else notify(err.message||copy.failed);
          return false;
        }
        window.alert(language === "zh" ? (conflict ? "原文件已更改，未覆盖。请先复制保留修改。" : "保存失败，修改已保留。") :
          (conflict ? "File changed. Copy your edits before reloading." : "Save failed. Edits retained."));
      } finally {
        source.saving = false;
        if (file === source && editorInput) {
          editorInput.readOnly = false;
          track();
        }
      }
    }
    const viewer = button("ce-fx-edit", language === "zh" ? "打开方式" : language === "ar" ? "فتح باستخدام" : "Open with",
      () => chooseViewer(workspace, selected));
    let richEditor=null;
    const switchMode=button("ce-fx-mode","",()=>{
      richEditor?.toggle();
      modeLabel();
    });
    const settingsLabel=lang("编辑器设置","Editor settings");
    const editorSettings=button("ce-fx-settings",null,async()=>{
      const stamp=previewRequest;
      if(!window.__ceEditor){
        try{await loadEditor();}catch(e){report(e);return;}
      }
      if(!selected||stamp!==previewRequest||!window.__ceEditor)return;
      const editor=richEditor;
      const box=popup(settingsLabel);
      box.onclick=e=>{
        if(e.target!==box)return;
        const r=box.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)box.close();
      };
      box.classList.add("ce-fx-display");
      const scale=element("div","ce-fx-scale");
      const step=(delta,label,glyph)=>{
        const b=button("",glyph,()=>{
          editor.setZoom(delta?editor.zoom+delta:100);
          update();
        });
        b.setAttribute("aria-label",label);
        return b;
      };
      const smaller=step(-10,lang("缩小","Zoom out"),"−");
      const reset=step(0,lang("恢复 100%","Reset zoom"),"");
      const larger=step(10,lang("放大","Zoom in"),"+");
      scale.append(smaller,reset,larger);
      const wrap=button("ce-fx-wrap",lang("自动换行","Word wrap"),()=>{
        editor.setWrap(!editor.wrap);
        update();
      });
      wrap.setAttribute("role","switch");
      wrap.append(element("span","ce-fx-toggle"));
      const title=lang("语法高亮","Syntax");
      const name=item=>item.id==="text"?lang("纯文本","Plain text"):item.name;
      const choices=window.__ceEditor.options;
      const detected=choices.find(item=>item.id===window.__ceEditor.detect(selected));
      const auto=lang("自动","Auto")+" · "+name(detected);
      const pick=button("ce-fx-grammar",title,()=>showChoices(true));
      const value=element("span");
      pick.append(value);
      const current=()=>editor?.choice??"auto";
      const options=[{id:"auto",name:auto},...choices];
      const list=element("div","ce-fx-languages");
      list.setAttribute("role","group");
      list.setAttribute("aria-label",title);
      const controls=element("div");
      const heading=box.querySelector("bdi");
      function showChoices(open){
        controls.hidden=open;
        list.hidden=!open;
        heading.textContent=open?title:settingsLabel;
        box.setAttribute("aria-label",heading.textContent);
        if(open){
          for(const b of list.children)b.setAttribute("aria-pressed",String(b.dataset.language===current()));
          list.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest"});
        }
      }
      for(const item of options){
        const choice=button("",name(item),()=>{
          if(!editor||item.id==="auto"&&file?.forced){
            box.close();
            if(item.id!=="auto"||file?.forced)void openFile(selected,null,item.id);
            return;
          }
          editor.setLanguage(item.id);
          modeLabel();
          update();
          showChoices(false);
        });
        choice.dataset.language=item.id;
        list.append(choice);
      }
      function update(){
        value.textContent=name(options.find(item=>item.id===current()));
        reset.textContent=editor.zoom+"%";
        smaller.disabled=editor.zoom<=50;
        larger.disabled=editor.zoom>=400;
        wrap.setAttribute("aria-checked",String(editor.wrap));
      }
      if(editor){
        update();
        controls.append(scale,wrap,pick);
      }
      box.append(controls,list);
      const actions=element("div","ce-fx-file-actions");
      for(const action of [copyAll,viewer]){
        if(!action.hidden)actions.append(button("",action.textContent,()=>{box.close();action.click();}));
      }
      if(actions.childElementCount)(editor?controls:box).append(actions);
      const done=button("ce-fx-done",lang("完成","Done"),()=>{
        if(editor&&!list.hidden)showChoices(false);else box.close();
      });
      box.append(done);
      showChoices(!editor);
    });
    const suffix=element("span");
    editorSettings.append(suffix,icon("settings"));
    editorSettings.setAttribute("aria-label",settingsLabel);
    editorSettings.setAttribute("aria-haspopup","dialog");
    editorSettings.title=settingsLabel;
    function modeLabel(){
      editorSettings.hidden=!selected;
      const filename=selected&&nameOf(selected);
      const dot=filename?.lastIndexOf(".");
      suffix.textContent=dot>0&&dot<filename.length-1?filename.slice(dot):lang("格式","Format");
      editorSettings.title=suffix.textContent+" · "+settingsLabel;
      top.classList.toggle("ce-fx-text-tools",!!selected);
      switchMode.hidden=!richEditor?.md;
      if(switchMode.hidden)return;
      switchMode.textContent=richEditor.visual?lang("源码","Source"):lang("可视化","Visual");
      switchMode.title=switchMode.textContent;
      requestAnimationFrame(()=>{if(selected)breadcrumb.scrollLeft=(getComputedStyle(explorer).direction==="rtl"?-1:1)*breadcrumb.scrollWidth;});
    }
    top.append(breadcrumb, viewer, switchMode, copyAll, editorSettings, editFile, closePreview);
    const tree = element("div", "ce-fx-tree");
    tree.setAttribute("role", "tree");
    tree.setAttribute("aria-label", copy.files);
    const preview = element("section", "ce-fx-preview");
    explorer.append(top, tree, preview);
    container.append(explorer);

    const expanded = new Set();
    const directories = new Map();
    const visibleItems = new Map();
    const loadingDirectories = new Map();
    let listingDirty=false;
    let initialized = false;
    let previewRequest = 0;
    let focused = null;
    let selected = null;
    let listReturn=null;
    let breadcrumbPath = "";
    let file = null;
    let enteringBranch = null;

    function route(kind, path) {
      return kind + "?path=" + encodeURIComponent(path);
    }

    function status(message, action) {
      const row = element("div", "ce-fx-status", message);
      row.setAttribute("role", "presentation");
      if (action) row.append(button("ce-fx-retry", copy.retry, action));
      return row;
    }

    function describeTab(){
      const dir=host?hostName(host):localLabel();
      describe?.(nameOf(breadcrumbPath)||dir,locationLabel()+" · "+(host?"":workspace)+"/"+breadcrumbPath,
        drafts.size>0,!!selected);
    }
    function renderBreadcrumb() {
      describeTab();
      const root = button("ce-fx-crumb", null, () => host||!projects?jump(""):selectProject().catch(report));
      root.title = host ? "/" : workspace || copy.files;
      const rootLabel = element("bdi", null, host?"/":localLabel());
      root.append(icon("folder"), rootLabel);
      if(projects&&!host)disclosure(root);
      if (!breadcrumbPath) root.setAttribute("aria-current", "location");
      const nodes = [root];
      const segments = breadcrumbPath ? breadcrumbPath.split("/") : [];
      segments.forEach((name, index) => {
        const separator = icon("chevron");
        separator.classList.add("ce-fx-chevron");
        nodes.push(separator);
        if (index === segments.length - 1) {
          const current = element("bdi", "ce-fx-crumb ce-fx-current", name);
          current.setAttribute("aria-current", "location");
          nodes.push(current);
        } else {
          const path = segments.slice(0, index + 1).join("/");
          const link = button("ce-fx-crumb", null, () => jump(path));
          link.append(element("bdi", null, name));
          nodes.push(link);
        }
      });
      breadcrumb.replaceChildren(...nodes);
      const current = breadcrumb.lastElementChild;
      if (segments.length && current && breadcrumb.scrollWidth > breadcrumb.clientWidth) {
        if (getComputedStyle(explorer).direction === "rtl") {
          breadcrumb.scrollLeft = -breadcrumb.scrollWidth;
        } else {
          breadcrumb.scrollLeft = breadcrumb.scrollWidth;
        }
      }
    }

    let suspended=null;
    function suspend(){
      const scroller=preview.querySelector(".cm-scroller,.ce-fx-editor");
      if(scroller&&!suspended)suspended={scroller,x:scroller.scrollLeft,y:scroller.scrollTop};
    }
    function resume(){
      if(initialized && !temporary && (!selected || listReturn))void refreshListing();
      const saved=suspended;
      suspended=null;
      richEditor?.resume();
      if(saved&&preview.contains(saved.scroller)){
        saved.scroller.scrollLeft=saved.x;
        saved.scroller.scrollTop=saved.y;
      }
    }
    function fileInfo(message){
      const card=element("section","ce-fx-info");
      const name=nameOf(selected),path="/"+selected,origin=host,base=workspace;
      const absolute=origin?path:base.replace(/\/+$/,"")+path;
      const size=file.size??file.bytes;
      const type=name.lastIndexOf(".")>0&& !name.endsWith(".")?
        name.slice(name.lastIndexOf(".")+1).toUpperCase():lang("文件","File");
      const meta=element("small");
      const unit=Number.isFinite(size)?Math.min(4,Math.floor(Math.log(Math.max(1,size))/Math.log(1024))):0;
      meta.textContent=type+(Number.isFinite(size)?" · "+Number((size/1024**unit).toFixed(2))+" "+["B","KB","MB","GB","TB"][unit]:"");
      const location=element("bdi",null,absolute);
      location.dir="ltr";
      const actions=element("div","ce-fx-actions");
      actions.append(button("",lang("复制路径","Copy path"),async()=>{
        try{await navigator.clipboard.writeText(absolute);notify(lang("已复制路径","Path copied"));}
        catch{notify(lang("无法复制路径","Could not copy path"));}
      }));
      if(remoteFiles&&!systemRoot()){
        const save=button("ce-fx-commit",lang("导出文件","Export file"),async()=>{
          save.disabled=true;
          try{
            const result=await remoteFiles({op:"download",path,...(origin?{host:origin.id,identity:origin.identity}:{workspace:base})});
            notify(result?.queued?lang("已加入传输队列","Queued"):lang("操作完成","Done"));
          }catch(e){report(e);}
          finally{save.disabled=false;}
        });
        actions.append(save);
      }
      card.append(meta,element("strong",null,message),location,actions);
      return card;
    }

    function renderPreview() {
      suspended=null;
      if(menu?.classList.contains("ce-fx-display"))menu.close();
      richEditor?.destroy();
      richEditor=null;
      modeLabel();
      explorer.classList.toggle("ce-fx-has-preview", selected !== null);
      tree.hidden = selected !== null;
      preview.hidden = !selected;
      closePreview.hidden = temporary || !selected;
      breadcrumb.hidden=!!temporary;
      viewer.hidden = !!host || systemRoot() || !selected || !file || file.failed || !chooseViewer;
      editorInput = null;
      editFile.disabled = true;
      editFile.hidden = !selected || !file?.revision;
      copyAll.hidden = !selected || !file || file.failed || file.binary || file.image || typeof file.text!=="string";
      copyAll.textContent=file?.truncated?(language==="zh"?"复制可见内容":"Copy visible text"):
        (language==="zh"?"复制":language==="ar"?"نسخ":"Copy");
      preview.removeAttribute("aria-busy");
      preview.replaceChildren();
      if (!selected) return;
      preview.setAttribute("aria-label", nameOf(selected));
      if (!file) {
        preview.setAttribute("aria-busy", "true");
        preview.append(status(copy.loading));
        return;
      }
      if (file.failed) {
        preview.append(status(file.reason||copy.failed, () => openFile(selected)));
        return;
      }
      if(file.tooLarge){
        preview.append(fileInfo(file.tooLarge==="image"?
          lang("图片超过 100 MB，无法预览","Image exceeds the 100 MB preview limit"):
          lang("文本文件超过 50 MB，无法预览或编辑","Text exceeds the 50 MB preview and edit limit")));
        return;
      }
      if (file.image) {
        const image = element("img","ce-fx-image");
        image.alt = nameOf(selected);
        image.decoding = "async";
        const stage = imageViewer(image,language);
        image.onerror = () => stage.replaceWith(status(lang("图片读取或解码失败，无法预览","Could not read or decode the image")));
        image.src = file.imageData || "/api/workbench/" + route("image",selected) + "&workspace=" + encodeURIComponent(file.workspace);
        preview.append(stage);
        return;
      }
      if (file.binary) {
        preview.append(fileInfo(copy.binary));
        return;
      }
      const text = (file.text || "").replace(/\r\n?/g, "\n");
      if(window.__ceEditor){
        const draft=drafts.get(file.workspace+"/"+selected);
        richEditor=window.__ceEditor({parent:preview,path:selected,doc:draft?.text??text,choice:file.choice,
          initial:draft?text:undefined,readonly:!file.revision||file.saving,change:track,save,label:nameOf(selected)});
        if(file.revision){editorInput=richEditor;track();}
        modeLabel();
        if(file.truncated)preview.append(status(copy.truncated));
        return;
      }
      const length = text.split("\n").length;
      const editor = element("div", "ce-fx-editor");
      editor.dir = "ltr";
      editor.tabIndex = 0;
      const numbers = element("pre", "ce-fx-numbers",
        Array.from({ length }, (_, index) => index + 1).join("\n"));
      numbers.setAttribute("aria-hidden", "true");
      if (file.revision) {
        const input = editorInput = element("textarea", "ce-fx-source");
        input.setAttribute("aria-label", nameOf(selected));
        input.wrap = "off";
        input.autocapitalize = "off";
        input.spellcheck = false;
        input.readOnly = !!file.saving;
        input.value = drafts.get(file.workspace + "/" + selected)?.text ?? text;
        const update = () => {
          track();
          const lines = input.value.split("\n").length;
          if (numbers.dataset.count !== String(lines)) {
            numbers.textContent = Array.from({length:lines}, (_, i) => i + 1).join("\n");
            numbers.dataset.count = lines;
          }
        };
        input.addEventListener("input", update);
        input.addEventListener("scroll", () => { numbers.scrollTop = input.scrollTop; });
        input.addEventListener("keydown", event => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            void save();
          }
        });
        editor.classList.add("ce-fx-editing");
        editor.append(numbers, input);
        update();
      } else editor.append(numbers, element("pre", "ce-fx-code", text + "\n"));
      preview.append(editor);
      if (file.truncated) {
        const note = status(copy.truncated);
        note.classList.add("ce-fx-preview-note");
        preview.append(note);
      }
    }

    let menu = null;
    function fileActions(entry) {
      if (menu || !workspace || selected) return;
      const base = workspace;
      const path = host ? "/"+entry.path : base.replace(/\/+$/, "") + "/" + entry.path;
      const tr = (zh,en,ar) => language === "zh" ? zh : language === "ar" ? ar : en;
      const dialog = menu = element("dialog","ce-fx-menu");
      dialog.setAttribute("aria-label",entry.name);
      const copyPath = button("",tr("复制绝对路径","Copy absolute path","نسخ المسار الكامل"), async () => {
        try {
          await navigator.clipboard.writeText(path);
          dialog.close();
          notify(tr("已复制绝对路径","Path copied","تم نسخ المسار"));
        } catch {
          dialog.close();
          notify(tr("无法复制路径","Could not copy path","تعذر نسخ المسار"));
        }
      });
      const attach = button("",tr("添加到输入框","Add to composer","إضافة إلى المحادثة"), () => {
        dialog.close();
        if (workspace !== base) return notify(copy.failed);
        try {
          if(host||entry.type==="directory"||(projects&&workspace!==window.__CE_INITIAL_WORKSPACE__)){
            if(!window.__ceTextDraft?.((host?(host.sandbox?"Linux [":"SSH [")+host.name+"] ":"")+path,"path"))throw Error();
            window.__ceCloseFilePanel?.();
          }else attachFile({label:entry.name,path,fsPath:path});
        }
        catch { notify(tr("请先打开聊天输入框","Open a chat first","افتح محادثة أولاً")); }
      });
      dialog.append(element("bdi",null,entry.name),copyPath);
      dialog.append(attach);
      if(remoteFiles&&!systemRoot())fileOps(dialog,host,entry.path,entry.type==="directory");
      dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
      dialog.onclose = () => { if(menu===dialog)menu = null; dialog.remove(); };
      document.body.append(dialog);
      dialog.showModal();
    }

    let pendingPress;
    function sameDirectory(old,next){
      if(!old?.entries||old.truncated!==next.truncated||old.entries.length!==next.entries.length)return false;
      const entries=new Map(next.entries.map(entry=>[entry.path,entry]));
      return old.entries.every(a=>{
        const b=entries.get(a.path);
        return b && a.name===b.name && a.type===b.type && a.mtimeMs===b.mtimeMs &&
          a.size===b.size && a.special===b.special;
      });
    }
    async function waitForList(){
      while(true){
        const pending=pendingPress?.done||waitForMotion?.();
        if(!pending)return;
        await pending;
      }
    }
    function bindFileActions(row,entry) {
      row.setAttribute("aria-haspopup","dialog");
      let timer, held = false;
      function cancel() {
        clearTimeout(timer);
        if(pendingPress?.row===row){pendingPress.resolve();pendingPress=null;}
      }
      function open() {
        cancel();
        if (!row.isConnected || explorer.closest("[inert],[hidden]")) return;
        held = true;
        fileActions(entry);
      }
      row.onpointerdown = event => {
        cancel();
        held = false;
        if (event.button !== 0 || !event.isPrimary) return;
        const {clientX:x, clientY:y} = event;
        row.onpointermove = move => {
          if (Math.hypot(move.clientX-x,move.clientY-y) > 9) cancel();
        };
        pendingPress?.cancel();
        let resolve;
        const done=new Promise(finish=>{resolve=finish;});
        pendingPress={row,done,resolve,cancel};
        timer = setTimeout(open,500);
      };
      row.onpointercancel = row.onpointerup = row.onpointerleave = cancel;
      row.oncontextmenu = event => { event.preventDefault(); open(); };
      row.addEventListener("click", event => {
        if (held && event.detail) {
          held = false;
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      },true);
    }

    // Only visible rows need motion. Keep the hit target and row geometry fixed.
    const motion=window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const runningNames=new Map();
    function stopName(label){
      runningNames.get(label)?.cancel();
      runningNames.delete(label);
    }
    function measureName(label){
      stopName(label);
      if(motion?.matches||!label.clientWidth)return;
      const text=label.firstElementChild;
      const distance=text.offsetWidth-label.clientWidth;
      if(distance<1||!text.animate)return;
      const travel=Math.max(850,distance*1000/32),duration=2*travel+2200;
      const end="translate3d("+(getComputedStyle(label).direction==="rtl"?distance:-distance)+"px,0,0)";
      const start="translate3d(0,0,0)";
      runningNames.set(label,text.animate([
        {transform:start},{transform:start,offset:1300/duration},
        {transform:end,offset:(1300+travel)/duration},
        {transform:end,offset:(2200+travel)/duration},{transform:start}
      ],{duration,iterations:Infinity}));
    }
    const nameSize=window.ResizeObserver?new ResizeObserver(changes=>{
      for(const {target} of changes)if(tree.contains(target))measureName(target);
    }):null;
    const names=window.IntersectionObserver?new IntersectionObserver(changes=>{
      for(const {target,isIntersecting} of changes){
        if(isIntersecting&&tree.contains(target)){
          if(nameSize)nameSize.observe(target);
          else measureName(target);
        }else{
          nameSize?.unobserve(target);
          stopName(target);
        }
      }
    }):null;
    function clearNames(){
      names?.disconnect();nameSize?.disconnect();
      for(const label of runningNames.keys())stopName(label);
    }
    const remeasure=()=>{
      clearNames();
      for(const label of tree.querySelectorAll(".ce-fx-name"))names?.observe(label);
    };
    motion?.addEventListener?.("change",remeasure);

    // Pages of collapsed rows have a fixed height. Expanded branches retain their own layout.
    const pages=window.IntersectionObserver ? new IntersectionObserver(changes=>{
      for(const {target,isIntersecting} of changes){
        if(!tree.contains(target)||tree.hidden)continue;
        if(isIntersecting)target.mountRows();
        else if(!target.contains(document.activeElement))target.releaseRows();
      }
    },{root:tree,rootMargin:"900px 0px"}):null;

    function mountItem(path){
      const record=visibleItems.get(path);
      record?.page?.mountRows();
      return record;
    }

    function appendPage(group,entries){
      const page=element("div","ce-fx-page");
      page.setAttribute("role","presentation");
      page.style.setProperty("--rows",entries.length);
      const records=entries.map(entry=>{
        const record={entry,page};
        visibleItems.set(entry.path,record);
        return record;
      });
      page.mountRows=()=>{
        if(page.firstChild)return;
        const fragment=document.createDocumentFragment();
        for(const record of records)appendRow(fragment,record);
        page.append(fragment);
      };
      page.releaseRows=()=>{
        if(!page.firstChild||records.some(r=>r.entry.path===focused))return;
        for(const label of page.querySelectorAll(".ce-fx-name")){
          names?.unobserve(label);nameSize?.unobserve(label);stopName(label);
        }
        page.replaceChildren();
        for(const record of records)record.item=record.row=null;
      };
      group.append(page);
      pages.observe(page);
    }

    function listPosition(path,row){
      return {path,breadcrumbPath,top:tree.scrollTop,
        offset:row.getBoundingClientRect().top-tree.getBoundingClientRect().top,
        paddingTop:tree.firstElementChild.style.paddingTop,
        paddingBottom:tree.firstElementChild.style.paddingBottom,
        keyboard:row.parentElement.matches(":focus-visible")};
    }

    function restorePosition(origin){
      const content=tree.firstElementChild;
      content.style.paddingTop=origin.paddingTop;
      content.style.paddingBottom=origin.paddingBottom;
      const next=mountItem(origin.path);
      tree.scrollTop=origin.top;
      if(!next)return;
      const offset=next.row.getBoundingClientRect().top-tree.getBoundingClientRect().top;
      tree.scrollTop+=offset-origin.offset;
      if(origin.keyboard)next.item.focus({preventScroll:true});
    }

    function renderTree(preserve=false) {
      listingDirty=false;
      const row=preserve && visibleItems.get(focused)?.row;
      const anchor=row && listPosition(focused,row);
      const rowHeight=row && row.offsetHeight;
      pages?.disconnect();clearNames();
      const offset=tree.scrollTop;
      const hadFocus = tree.contains(document.activeElement);
      visibleItems.clear();
      const content = renderDirectory(host ? selected?parentOf(selected):breadcrumbPath : "");
      tree.replaceChildren(content);
      tree.scrollTop=offset;
      if (!visibleItems.has(focused)) focused = visibleItems.keys().next().value ?? null;
      const active = mountItem(focused);
      if (active) {
        active.item.tabIndex = 0;
        if (hadFocus) active.item.focus({ preventScroll: true });
      }
      if(anchor && anchor.offset<tree.clientHeight && anchor.offset+rowHeight>0)restorePosition(anchor);
      enteringBranch = null;
    }

    function renderDirectory(path) {
      const group = element("div", path ? "ce-fx-branch" : "ce-fx-root");
      group.setAttribute("role", path ? "group" : "presentation");
      if (path && path === enteringBranch) group.classList.add("ce-fx-enter");
      const directory = directories.get(path);
      if (!directory) {
        group.append(status(copy.loading));
        return group;
      }
      if (directory.failed) {
        group.append(status(directory.reason||copy.failed, () => loadDirectory(path)));
        return group;
      }
      const order=sortOrder();
      const entries=[...directory.entries].sort((a,b)=>{
        const dirs=(a.type==="directory"?0:1)-(b.type==="directory"?0:1);
        if(dirs)return dirs;
        if(order.startsWith("mtime-")){
          const am=Number.isFinite(a.mtimeMs)?a.mtimeMs:-Infinity;
          const bm=Number.isFinite(b.mtimeMs)?b.mtimeMs:-Infinity;
          if(am===-Infinity&&bm!==-Infinity)return 1;
          if(bm===-Infinity&&am!==-Infinity)return -1;
          if(am!==bm)return order==="mtime-desc"?bm-am:am-bm;
        }
        const cmp=collator.compare(a.name,b.name)||a.name.localeCompare(b.name);
        return order==="name-desc"?-cmp:cmp;
      });
      for(let i=0;i<entries.length;){
        const entry=entries[i];
        if(!pages||entries.length<=160||expanded.has(entry.path)){
          const record={entry};
          visibleItems.set(entry.path,record);
          appendRow(group,record);
          i++;
        }else{
          let end=i+1;
          while(end<entries.length&&end<i+32&&!expanded.has(entries[end].path))end++;
          appendPage(group,entries.slice(i,end));
          i=end;
        }
      }
      if (!directory.entries.length) group.append(status(copy.empty));
      if (directory.truncated) group.append(status(copy.more));
      return group;
    }

    function appendRow(group,record){
      const {entry}=record;
      const isDirectory = entry.type === "directory";
      const isOpen = isDirectory && expanded.has(entry.path);
      const item = element("div", "ce-fx-item");
      item.setAttribute("role", "treeitem");
      item.setAttribute("aria-label", entry.name);
      if (isDirectory) item.setAttribute("aria-expanded", String(isOpen));
      else item.setAttribute("aria-selected","false");
      item.tabIndex = -1;
      item.dataset.path = entry.path;
      const row = element("div", "ce-fx-row");
      row.addEventListener("click", () => {
        if (isDirectory) {
          focusItem(entry.path);
          toggleDirectory(entry.path);
        }else{
          focusItem(entry.path,false);
          openFile(entry.path,row);
        }
      });
      row.title = entry.name;
      if (remoteFiles || !isDirectory) bindFileActions(row,entry);
      const arrow = isDirectory ? icon("chevron") : element("span", "ce-fx-placeholder");
      arrow.classList.add("ce-fx-chevron");
      const glyph = icon(isDirectory ? (isOpen ? "open" : "folder") : "file");
      glyph.classList.add(isDirectory ? "ce-fx-folder-icon" : "ce-fx-file-icon");
      const label=element("span","ce-fx-name");
      label.dir="auto";
      label.append(element("bdi",null,entry.name));
      row.append(arrow,glyph,label);
      names?.observe(label);
      Object.assign(record,{item,row});
      item.append(row);
      if (isOpen) item.append(renderDirectory(entry.path));
      group.append(item);
    }

    function focusItem(path,scroll=true) {
      const next = mountItem(path);
      if (!next) return;
      const previous = visibleItems.get(focused);
      if (previous?.item) previous.item.tabIndex = -1;
      focused = path;
      next.item.tabIndex = 0;
      next.item.focus({ preventScroll: true });
      if(scroll)next.row.scrollIntoView({ block: "nearest" });
    }

    function reconcileDirectory(path, directory) {
      const types = new Map(directory.entries.map(entry => [entry.path, entry.type]));
      function invalid(target, type) {
        const entry = entryUnder(target, path);
        if (!entry) return false;
        // A truncated response cannot establish that an omitted entry was removed.
        return types.has(entry)
          ? types.get(entry) !== (entry === target ? type : "directory")
          : !directory.truncated;
      }
      for (const child of expanded) if (invalid(child, "directory")) expanded.delete(child);
      for (const child of directories.keys()) if (invalid(child, "directory")) directories.delete(child);
      for (const child of loadingDirectories.keys()) {
        if (invalid(child, "directory")) loadingDirectories.delete(child);
      }
      const focusedType = visibleItems.get(focused)?.entry.type;
      if (focusedType && invalid(focused, focusedType)) focused = path || null;
      if (!selected && invalid(breadcrumbPath, "directory")) {
        breadcrumbPath = path;
        renderBreadcrumb();
      }
    }

    function showingDirectory(path) {
      if(host)return path===(selected?parentOf(selected):breadcrumbPath);
      for(let dir=path;dir;dir=parentOf(dir))if(!expanded.has(dir))return false;
      return true;
    }

    function loadDirectory(path) {
      const pending=loadingDirectories.get(path);
      if(pending){
        pending.again=true;
        return pending.promise;
      }
      const token={};
      loadingDirectories.set(path,token);
      token.promise=readDirectory(path,token);
      return token.promise;
    }

    async function readDirectory(path,token) {
      const owner=host,base=workspace;
      const current=()=>owner===host && base===workspace && loadingDirectories.get(path)===token;
      try {
        do {
          token.again=false;
          let result, failure;
          try {
            result=await request(route("files",path));
            if(!Array.isArray(result?.entries))throw Error(copy.failed);
          }catch(error){failure=error;}
          await waitForList();
          if(!current() || !showingDirectory(path))return;
          // A navigation that arrived during this read needs one newer snapshot.
          if(token.again)continue;
          if(failure){
            if(directories.get(path)?.entries){report(failure);return;}
            directories.set(path,{failed:true,reason:readError(failure)});
          }else{
            const directory={
              entries:result.entries.filter(entry=>entry.path && parentOf(entry.path)===path),
              truncated:result.truncated
            };
            if(sameDirectory(directories.get(path),directory))return;
            directories.set(path,directory);
            reconcileDirectory(path,directory);
          }
          if(selected || explorer.closest("[hidden],[inert]"))listingDirty=true;
          else renderTree(true);
        }while(token.again);
      } finally {
        if(current())loadingDirectories.delete(path);
      }
    }

    function refreshListing(){
      if(listingDirty && !selected && !explorer.closest("[hidden],[inert]"))renderTree(true);
      if(host)return loadDirectory(selected?parentOf(selected):breadcrumbPath);
      return Promise.all(["",...expanded].filter(showingDirectory).map(loadDirectory));
    }

    function toggleDirectory(path) {
      ++navigation;
      if(host)return leavePreview(path);
      if (expanded.has(path)) {
        expanded.delete(path);
        void loadDirectory(parentOf(path));
        if (!selected && (breadcrumbPath === path || breadcrumbPath.startsWith(path + "/"))) {
          breadcrumbPath = parentOf(path);
        }
      } else {
        expanded.add(path);
        enteringBranch = path;
        if (!selected) breadcrumbPath = path;
        for(const dir of expanded){
          if((dir===path || dir.startsWith(path+"/")) && showingDirectory(dir))void loadDirectory(dir);
        }
      }
      renderBreadcrumb();
      renderTree();
    }

    async function openFile(path, sourceRow, choice="auto") {
      const forceText=choice!=="auto";
      ++navigation;
      if(sourceRow){
        tree.querySelectorAll(".ce-fx-enter").forEach(group=>group.classList.remove("ce-fx-enter"));
        listReturn=listPosition(path,sourceRow);
      }else if(selected!==path)listReturn=null;
      selected = path;
      file = null;
      breadcrumbPath = path;
      renderBreadcrumb();
      renderPreview();
      const stamp = ++previewRequest;
      let result;
      try {
        const reading=drafts.get(workspace + "/" + path)?.file || request(route("file", path)+(forceText?"&asText=1":""));
        if(sourceRow)void loadDirectory(parentOf(path));
        result=await reading;
        if(forceText&&(result.tooLarge||result.size>50*1024*1024))result={size:result.size,tooLarge:"text"};
        if(!result.tooLarge&&(!result.binary||result.image)){
          if(result.size>(result.image?100:50)*1024*1024)result={size:result.size,tooLarge:result.image?"image":"text"};
        }
        if(!result.tooLarge){
          if(result.stream)result=await readStream(result,path,forceText);
          if(forceText){
            if(result.binary||result.image)throw Error(copy.failed);
            result={...result,choice,forced:true,revision:null};
          }
          if(!result.image&&!result.binary)await loadEditor();
        }
      } catch (_) {
        result = { failed: true,reason:readError(_) };
      }
      if (stamp !== previewRequest || selected !== path) return;
      file = result;
      renderPreview();
    }

    let exitPrompt = null;
    function cancelExit() {
      if (menu) { menu.close(); return true; }
      if (!exitPrompt) return false;
      if (!file?.saving) exitPrompt.close();
      return true;
    }

    function confirmExit(next) {
      if (exitPrompt || file?.saving) return;
      if (!editorInput || !(editorInput.dirty ?? (editorInput.value !== normalize(file.text)))) return next();
      const source = file, path = selected;
      const dialog = exitPrompt = element("dialog","ce-fx-confirm");
      const tr = (zh,en,ar) => language === "zh" ? zh : language === "ar" ? ar : en;
      const heading = element("h2",null,tr("要保存修改吗？","Save changes?","حفظ التغييرات؟"));
      dialog.setAttribute("aria-label",heading.textContent);
      const filename = element("bdi",null,nameOf(path));
      const actions = element("div","ce-fx-actions");
      const leave = () => {
        dialog.close();
        if (file === source && selected === path) next();
      };
      const discard = button("ce-fx-discard",tr("直接退出","Discard","تجاهل"), () => {
        drafts.delete(source.workspace + "/" + path);
        leave();
      });
      const commit = button("ce-fx-commit",tr("保存并退出","Save & exit","حفظ وخروج"), async () => {
        if (file !== source || selected !== path) return dialog.close();
        discard.disabled = commit.disabled = true;
        if (await save()) leave();
        else dialog.close();
      });
      actions.append(discard,commit);
      dialog.append(heading,filename,actions);
      dialog.addEventListener("cancel",event => { if (source.saving) event.preventDefault(); });
      dialog.addEventListener("click",event => {
        if (event.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) cancelExit();
      });
      dialog.onclose = () => { dialog.remove(); exitPrompt = null; };
      document.body.append(dialog);
      dialog.showModal();
      commit.focus({preventScroll:true});
    }

    function jump(path) {
      confirmExit(() => leavePreview(path));
    }

    function leavePreview(path) {
      ++navigation;
      const origin=listReturn;
      listReturn=null;
      const restore=origin && origin.path===selected && path===parentOf(selected);
      selected = null;
      previewRequest++;
      if(restore){
        breadcrumbPath=origin.breadcrumbPath;
        renderBreadcrumb();
        renderPreview();
        if(listingDirty)renderTree();
        restorePosition(origin);
        void loadDirectory(path);
        return;
      }
      breadcrumbPath = path;
      if (host)void loadDirectory(path);
      else {
        if(!path || !directories.has(""))void loadDirectory("");
        const segments = path?path.split("/"):[];
        for (let index = 1; index <= segments.length; index++) {
          const ancestor = segments.slice(0, index).join("/");
          expanded.add(ancestor);
          if(ancestor===path || !directories.has(ancestor))void loadDirectory(ancestor);
        }
      }
      renderBreadcrumb();
      renderTree();
      renderPreview();
      focusItem(path || visibleItems.keys().next().value);
    }

    tree.addEventListener("keydown", event => {
      const item = event.target.closest(".ce-fx-item");
      const path = item?.dataset.path;
      const target = visibleItems.get(path);
      if (!target || event.target !== target.item || event.altKey || event.ctrlKey || event.metaKey) return;
      const order = Array.from(visibleItems.keys());
      const index = order.indexOf(path);
      const rtl = getComputedStyle(explorer).direction === "rtl";
      const open = rtl ? "ArrowLeft" : "ArrowRight";
      const close = rtl ? "ArrowRight" : "ArrowLeft";
      if ((remoteFiles || target.entry.type === "file") && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) fileActions(target.entry);
      else if (event.key === "ArrowDown") focusItem(order[index + 1]);
      else if (event.key === "ArrowUp") focusItem(order[index - 1]);
      else if (event.key === "Home") focusItem(order[0]);
      else if (event.key === "End") focusItem(order.at(-1));
      else if (event.key === "Enter" || event.key === " ") target.row.click();
      else if (event.key === open && target.entry.type === "directory") {
        if (!expanded.has(path)) toggleDirectory(path);
        else if (parentOf(order[index + 1] || "") === path) focusItem(order[index + 1]);
      } else if (event.key === close) {
        if (expanded.has(path)) toggleDirectory(path);
        else focusItem(parentOf(path));
      } else return;
      event.preventDefault();
    });

    function refresh() {
      initialized = true;
      return Promise.all([refreshListing(),selected&&!editorInput?openFile(selected):null]);
    }

    function setWorkspace(path) {
      if(path===localRoot)return;
      localRoot=path;
      if(host)return;
      remember();
      return reset(path);
    }
    function reset(path,silent=false) {
      ++navigation;
      location.textContent=locationLabel();
      location.title=location.textContent;
      listReturn=null;
      pendingPress?.cancel();
      pages?.disconnect();clearNames();
      listingDirty=false;
      tree.replaceChildren(status(copy.loading));visibleItems.clear();
      loadingDirectories.clear();
      menu?.close();
      workspace = path;
      expanded.clear();
      directories.clear();
      focused = null;
      selected = null;
      previewRequest++;
      breadcrumbPath = "";
      file = null;
      renderBreadcrumb();
      renderPreview();
      if (initialized&&!silent) return refresh();
    }

    renderBreadcrumb();
    renderPreview();
    async function revealDevice(target,line,base,valid=()=>true){
      const token=++navigation, at=switching;
      const current=()=>valid() && token===navigation && at===switching;
      try{
        const info=await deviceRequest(route("file-location",target)+"&workspace="+encodeURIComponent(base));
        if(!current())return;
        if(!info.workspace?.startsWith("/")||info.type!=="file"||!info.path)
          throw Error(lang("请选择文件","Select a file"));
        return confirmExit(()=>{
          if(!current())return;
          const root=info.workspace;
          if(host||workspace!==root){
            remember();
            ++switching;
            host=null;
            localRoot=root;
            endConnecting();
            reset(root,true);
            initialized=false;
          }
          return reveal(info.path,line,root);
        });
      }catch(e){
        if(!current())return;
        if(temporary)preview.replaceChildren(status(readError(e),()=>revealDevice(target,line,base,valid)));
        else {notify(readError(e));if(describe&&!initialized)void refresh();}
      }
    }
    function reveal(path,line,expected){
      return confirmExit(async()=>{
        if (expected!==workspace) {notify(copy.failed);return;}
        // A readable file need not have listable parents. Load those on Back.
        initialized=true;
        await openFile(path);
        if (expected!==workspace || selected!==path || !file || file.failed) return;
        if(richEditor){if(Number.isInteger(line)&&line>=1)richEditor.goto(line);return;}
        const target=editorInput||preview.querySelector(".ce-fx-editor");
        if (!target || !Number.isInteger(line) || line<1) return;
        requestAnimationFrame(()=>{
          if(!preview.contains(target)||selected!==path||expected!==workspace)return;
          const lineHeight=parseFloat(getComputedStyle(editorInput||target.querySelector("pre")||target).lineHeight)||20;
          target.scrollTop=Math.max(0,(line-3)*lineHeight);
          if (editorInput) {
            const lines=target.value.split("\n");
            if (line>lines.length) return;
            const start=lines.slice(0,line-1).reduce((s,x)=>s+x.length+1,0);
            target.setSelectionRange(start,start+lines[line-1].length);
          }
        });
      });
    }
    if(temporary){
      top.hidden=false;
      explorer.classList.add("ce-fx-has-preview");
      tree.hidden=true;
      preview.hidden=false;
      preview.append(status(copy.loading));
    }
    function destroy(){
      ++navigation;
      ++switching;
      ++previewRequest;
      selected=null;
      loadingDirectories.clear();
      pendingPress?.cancel();
      pages?.disconnect();clearNames();
      motion?.removeEventListener?.("change",remeasure);
      window.removeEventListener("ce:transfer-complete",transferred);
      richEditor?.destroy();
      menu?.close();
      explorer.remove();
      drafts.clear();
      file=richEditor=editorInput=null;
    }
    return {destroy,confirmExit,hasDraft,renamed,pristine:()=>!initialized&&!host&&!selected&&!drafts.size, setWorkspace, refresh, reveal, revealDevice, suspend, resume, hasPreview:()=>selected!==null, hasDevicePreview:()=>!host&&!!selected, local, remote, busyHosts, cancelExit, closePanel(next) {
      ++navigation;
      if (selected === null) return next();
      confirmExit(() => {
        leavePreview(parentOf(selected));
        next();
      });
    }, back() {
      if (cancelExit()) return true;
      if (!selected && !breadcrumbPath) return false;
      if (!selected) expanded.delete(breadcrumbPath);
      jump(parentOf(selected || breadcrumbPath));
      return true;
    }};
  }

  function fileTabs(options){
    const {container,locale,notify}=options, zh=locale==="zh";
    const strip=element("div","ce-fx-strip"),list=element("div","ce-fx-tabs");
    const add=button("ce-fx-add",null,()=>open().refresh().catch(e=>notify(e.message)));
    list.setAttribute("role","tablist");
    list.setAttribute("aria-label",zh?"文件标签页":"File tabs");
    add.setAttribute("aria-label",zh?"新建文件标签页":"New file tab");
    add.append(icon("plus"));
    strip.append(list,add);
    container.classList.add("ce-fx-deck");
    container.append(strip);
    let active,workspace=options.workspace,serial=0,temporary;
    const tabs=[];
    const peers=()=>[...tabs,temporary].filter(Boolean).map(tab=>tab.api);
    function select(tab){
      if(active===tab)return;
      if(active){
        active.api.suspend();
        active.body.hidden=true;
        active.pick.setAttribute("aria-selected","false");
      }
      active=tab;
      tab.body.hidden=false;
      tab.pick.setAttribute("aria-selected","true");
      tab.api.resume();
      tab.chip.scrollIntoView({block:"nearest",inline:"nearest"});
    }
    function remove(tab){
      tab.api.confirmExit(()=>{
        const i=tabs.indexOf(tab);
        if(i<0)return;
        tabs.splice(i,1);
        tab.api.destroy();
        tab.body.remove();
        tab.chip.remove();
        if(active!==tab)return;
        active=null;
        if(tabs.length)select(tabs[Math.min(i,tabs.length-1)]);
        else open().refresh().catch(e=>notify(e.message));
      });
    }
    function open(){
      const chip=element("div","ce-fx-chip"),body=element("div","ce-fx-pane");
      const pick=button("ce-fx-pick",null,()=>select(tab));
      const close=button("ce-fx-drop",null,()=>remove(tab));
      const tab={chip,pick,body};
      const label=element("bdi");
      body.id="ce-file-pane-"+(++serial);
      body.setAttribute("role","tabpanel");
      pick.setAttribute("role","tab");
      pick.setAttribute("aria-controls",body.id);
      close.append(icon("close"));
      pick.append(icon("folder"),label);
      chip.append(pick,close);
      list.append(chip);
      container.append(body);
      tab.api=createFileExplorer({...options,container:body,workspace,peers,
        describe(name,path,dirty,preview){
          if(chip.dataset.kind!==(preview?"file":"folder")){
            chip.dataset.kind=preview?"file":"folder";
            pick.firstChild.replaceWith(icon(chip.dataset.kind));
          }
          const renamed=label.textContent!==name;
          if(renamed)label.textContent=name;
          chip.toggleAttribute("data-dirty",dirty);
          pick.title=path;
          pick.setAttribute("aria-label",path+(dirty?(zh?"，未保存":", unsaved"):""));
          close.setAttribute("aria-label",(zh?"关闭 ":"Close ")+name);
          if(renamed&&active===tab)chip.scrollIntoView({block:"nearest",inline:"nearest"});
        }});
      tabs.push(tab);
      select(tab);
      return tab.api;
    }
    function dismiss(){
      if(!temporary)return false;
      const {api,box}=temporary;
      if(!api.cancelExit())api.confirmExit(()=>box.close());
      return true;
    }
    function popup(name){
      if(temporary)return;
      const box=element("dialog","ce-wb ce-file-dialog");
      box.setAttribute("aria-label",name);
      const head=element("header","ce-fx-caption");
      const close=button("ce-fx-dismiss",null,dismiss);
      close.setAttribute("aria-label",zh?"关闭预览":"Close preview");
      close.append(icon("close"));
      head.append(icon("file"),element("bdi",null,name),close);
      box.append(head);
      const api=createFileExplorer({...options,container:box,workspace,temporary:true,
        notify(message){
          if(!box.open)return;
          const hint=element("div","ce-fx-hint",message);
          box.append(hint);
          setTimeout(()=>hint.remove(),3000);
        }});
      temporary={api,box};
      box.oncancel=e=>{e.preventDefault();dismiss();};
      box.onclick=e=>{
        if(e.target!==box)return;
        const b=box.getBoundingClientRect();
        if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dismiss();
      };
      box.onclose=()=>{
        temporary=null;
        api.destroy();
        box.remove();
      };
      document.body.append(box);
      box.showModal();
      head.tabIndex=-1;
      head.focus({preventScroll:true});
      return api;
    }
    open();
    return {open,popup,dismiss,
      busyHosts:()=>[...tabs,temporary].filter(Boolean).map(t=>t.api.busyHosts()).filter(Boolean).join(" "),
      setWorkspace(path){
        workspace=path;
        if(tabs.length===1&&active.api.pristine())active.api.setWorkspace(path);
      },
      cancelExit:()=>dismiss()||active.api.cancelExit(),
      ...Object.fromEntries(["remote","refresh","suspend","resume","back","hasPreview","hasDevicePreview"]
        .map(key=>[key,(...args)=>active.api[key](...args)]))
    };
  }

  window.__ceFileTabs=fileTabs;
  window.__ceCreateFileExplorer = createFileExplorer;
})();
