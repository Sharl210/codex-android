(() => {
  "use strict";
  window.__ceBrowser=({host,panel,locale,notify,api,sessions,thread,openPlugins,finish,engineStatus,prepareEngine})=>{
    const t=(zh,en)=>locale==="zh"?zh:en;
    const el=(tag,cls="",text="")=>Object.assign(document.createElement(tag),{className:cls,textContent:text});
    const btn=(text,action,title=text)=>{
      const b=el("button","",text);
      b.type="button";
      b.title=title;
      b.setAttribute("aria-label",title);
      b.onclick=action;
      return b;
    };
    const line=(...items)=>{const r=el("div","ce-b-row");r.append(...items);return r;};
    const check=(text,checked=false)=>{
      const box={checked};
      const label=btn(text,()=>{
        box.checked=!box.checked;
        label.setAttribute("aria-pressed",String(box.checked));
        box.onchange?.();
      });
      label.className="ce-b-toggle";
      label.setAttribute("aria-pressed",String(checked));
      return {box,label};
    };
    const tabs=el("div","ce-b-tabs"),address=el("input"),status=el("div","ce-b-status");
    address.placeholder=t("输入网址","Enter address");
    address.inputMode="url";
    address.dir="ltr";
    address.autocomplete="off";
    address.spellcheck=false;
    const canvas=el("canvas"),screen=el("div","ce-b-screen"),hint=el("div","ce-b-hint"),popup=el("div","ce-b-sheet");
    const marker=el("div","ce-b-mark");
    marker.hidden=popup.hidden=true;
    const frame=el("div","ce-b-frame");
    frame.append(canvas,marker);
    screen.append(frame,hint);
    const fullscreen=btn("⛶",()=>panel.classList.toggle("ce-browser-full"),t("切换全屏","Toggle fullscreen"));
    const input=el("input");
    input.placeholder=t("输入至网页","Type on page");
    input.autocomplete="off";
    input.spellcheck=false;
    const sendText=async()=>{
      const text=input.value;
      if(text && await send("input",{text}) && input.value===text)input.value="";
    };
    input.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();void sendText();}};
    const keyboard=line(input,btn(t("输入","Type"),sendText),btn("⌫",()=>send("key",{key:"Backspace"})),btn("↵",()=>send("key",{key:"Enter"})));
    keyboard.hidden=true;
    const pick=btn(t("选取","Pick"),()=>{picking=!picking;pick.setAttribute("aria-pressed",String(picking));});
    const takeover=btn(t("接手","Take"),async()=>{
      if(await send("take"))notify(t("已接手，AI 仅可查看","You have control"));
    });
    const share=btn(t("共享","Share"),()=>shareSheet());
    const footer=line(pick,btn(t("键盘","Type"),()=>{
      keyboard.hidden=!keyboard.hidden;
      if(!keyboard.hidden){void send("revoke");input.focus();}
    }),share,takeover,fullscreen);
    const close=btn("×",()=>send("close"),t("关闭标签","Close tab"));
    const head=line(tabs,btn("+",()=>send("open"),t("新建标签","New tab")),close);
    const controls=line(btn("‹",()=>send("back"),t("后退","Back")),btn("›",()=>send("forward"),t("前进","Forward")),
      btn("↻",()=>send("reload"),t("刷新","Reload")),address,btn("→",go,t("访问","Go")));
    address.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)go();};
    const ime=el("textarea","ce-b-ime");
    ime.autocomplete="off";ime.spellcheck=false;ime.setAttribute("autocorrect","off");ime.setAttribute("autocapitalize","off");
    ime.setAttribute("aria-label",t("网页输入","Page input"));
    let focusTicket=0, typing=Promise.resolve(), composing=false, focusPage=null, persistent=true;
    function enqueue(action,data){
      const p=focusPage;
      typing=typing.then(()=>{
        if(p&&active()&&current()?.version===p.version&&current()?.tab===p.tab)return send(action,data,p);
      });
    }
    function commit(){
      if(composing||!ime.value)return;
      enqueue("input",{text:ime.value});ime.value="";
    }
    ime.oncompositionstart=()=>{composing=true;};
    ime.oncompositionend=()=>{composing=false;queueMicrotask(commit);};
    ime.oninput=e=>{if(!e.isComposing)commit();};
    ime.onbeforeinput=e=>{
      if(e.isComposing||composing)return;
      const key=({deleteContentBackward:"Backspace",insertParagraph:"Enter",insertLineBreak:"Enter"})[e.inputType];
      if(key){e.preventDefault();enqueue("key",{key});}
    };
    ime.onkeydown=e=>{
      if(e.isComposing||composing||e.keyCode===229)return;
      if(["Enter","Backspace","Tab","ArrowUp","ArrowDown"].includes(e.key)){
        e.preventDefault();enqueue("key",{key:e.key});
      }
    };
    ime.onblur=()=>{focusPage=null;composing=false;ime.value="";};
    host.append(head,controls,status,screen,keyboard,footer,popup,ime);
    let selected="", state="", items=[], epoch=0, visible=false, picking=false, follow=false;
    let timer, inflight=false, lastActivity=0, pending=null, gesture=null, zoom=1, revision=0, showing="";
    const current=()=>items.find(p=>p.tab===selected);
    const target=p=>p?{tab:p.tab,version:p.version}:{};
    const active=()=>visible&&!document.hidden;
    const who=id=>sessions().find(s=>s.id===id)?.title||id?.slice(0,8)||"";
    const actions={snapshot:t("读取页面","Read page"),screenshot:t("取图","Screenshot"),debug:t("调试","Inspect"),
      input:t("输入","Type"),click:t("点击","Tap"),scroll:t("滚动","Scroll"),navigate:t("访问","Navigate"),key:t("按键","Key")};
    function go(){
      const url=address.value.trim();address.blur();
      if(url)void send(current()?"navigate":"open",{url});
    }
    function dismiss(){
      popup.hidden=true;popup.replaceChildren();marker.hidden=true;
      schedule(0);
    }
    function sheet(title,...children){
      const h=el("strong","",title);
      popup.replaceChildren(line(h,btn("×",dismiss,t("关闭","Close"))),...children);
      popup.hidden=false;popup.scrollTop=0;
    }
    function choose(tab){
      if(selected===tab)return;
      selected=tab;revision++;gesture=null;zoom=1;showing="";
      ime.blur();keyboard.hidden=true;input.value="";picking=false;pick.setAttribute("aria-pressed","false");
      marker.hidden=frame.hidden=true;
      if(!popup.hidden)dismiss();
    }
    function revealTab(){
      if(!active())return;
      const button=tabs.querySelector('[aria-pressed=true]');
      if(!button)return;
      const box=tabs.getBoundingClientRect(),target=button.getBoundingClientRect();
      if(target.left<box.left)tabs.scrollLeft+=target.left-box.left;
      else if(target.right>box.right)tabs.scrollLeft+=target.right-box.right;
    }
    if(window.ResizeObserver)new ResizeObserver(revealTab).observe(tabs);
    function preparation(stage){
      if(hint.dataset.engine===stage)return;
      hint.dataset.engine=stage;
      hint.setAttribute("role","status");
      const updating=stage==="updating",busy=updating||stage==="installing";
      const texts={
        missing:t("首次使用需要安装浏览器引擎。仅在此设备下载一次。","Install the browser engine once on this device."),
        updating:t("正在更新软件源…","Updating package lists…"),
        installing:t("正在下载并安装 Chromium 及依赖…","Downloading and installing Chromium and its dependencies…"),
        "index-error":t("无法更新软件源，请检查网络后重试。","Could not update package lists. Check your connection."),
        "install-error":t("安装失败，请检查网络、可用空间和 X11 软件源。","Install failed. Check the network, free storage and X11 repository."),
        incomplete:t("未找到可运行的 Chromium，请检查应用内的软件包。","No executable Chromium found. Check your packages."),
        unavailable:t("请重新打开应用后再试。","Reopen the app and try again.")
      };
      hint.replaceChildren(el("strong","",t("浏览器引擎","Browser engine")),
        el("p","",texts[stage]||texts.unavailable));
      if(busy){
        const progress=el("progress");
        progress.setAttribute("aria-label",texts[stage]);
        hint.append(progress,el("p","",t("可以切换工具，安装会继续。","You can switch tools during installation.")));
      }else if(stage!=="unavailable"){
        hint.append(btn(stage==="missing"?t("安装 Chromium","Install Chromium"):t("重试","Retry"),()=>{
          if(!prepareEngine?.())notify(texts.unavailable);
          schedule(0);
        }));
      }
    }
    function render(){
      const p=current();
      const engine=state==="ready"&&!items.length&&engineStatus ? engineStatus() : "ready";
      const ready=state==="ready"&&engine==="ready";
      const structure=JSON.stringify(items.map(v=>[v.tab,v.title,v.writer,v.grants.length]));
      const changed=tabs.dataset.active!==selected;
      const resized=tabs.dataset.state!==structure;
      const oldButton=resized&&tabs.querySelector('[aria-pressed=true]');
      const bounds=oldButton&&tabs.getBoundingClientRect(),previous=oldButton&&oldButton.getBoundingClientRect();
      const keepVisible=previous&&previous.left>=bounds.left-1&&previous.right<=bounds.right+1;
      if(resized){
        const offset=tabs.scrollLeft;
        tabs.dataset.state=structure;
        tabs.replaceChildren(...items.map(v=>{
          const b=btn(v.tab+" "+(v.title||t("新标签","New tab")),()=>{follow=false;choose(v.tab);render();schedule(0);});
          b.dataset.tab=v.tab;
          b.classList.toggle("shared",!!v.grants.length);
          return b;
        }));
        tabs.scrollLeft=offset;
      }
      head.hidden=controls.hidden=!ready;
      if(changed||resized){
        tabs.dataset.active=selected;
        for(const b of tabs.children)b.setAttribute("aria-pressed",String(b.dataset.tab===selected));
        if(changed||keepVisible)revealTab();
      }
      close.disabled=!p;footer.hidden=!p;
      if(!p)keyboard.hidden=true;
      if(document.activeElement!==address)address.value=p&&p.url!=="about:blank"?p.url:"";
      hint.hidden=!!p&&p.url!=="about:blank"&&!p.dialog;
      frame.hidden=!hint.hidden||showing!==p?.version;
      if(!hint.hidden && engine!=="ready"){
        preparation(engine);
      }else if(!hint.hidden){
        delete hint.dataset.engine;
        hint.removeAttribute("role");
        const states={
          missing:t("尚未安装浏览器插件","Browser plugin not installed"),
          disabled:t("浏览器插件已停用","Browser plugin disabled"),
          upgrade:t("更新浏览器插件后即可使用","Update the browser plugin"),
          invalid:t("插件未通过校验，请重新安装","Plugin verification failed. Reinstall it."),
          unavailable:t("暂时无法连接浏览器","Browser unavailable"),
          ready:persistent?t("浏览器","Browser"):t("临时浏览","Temporary browsing")
        };
        hint.replaceChildren(el("strong","",states[state]||t("正在连接…","Connecting…")));
        if(!ready&&state)hint.append(btn(t("管理插件","Manage plugins"),openPlugins));
        if(ready)hint.append(el("p","",persistent?t("此账号保留网站登录状态，仅访问可信网站。","Sign-ins stay with this account. Visit trusted sites only."):t("未登录账号，关闭后清除数据。","Temporary browsing while signed out.")));
        if(p?.dialog)hint.replaceChildren(el("p","",p.dialog.message),line(
          btn(t("取消","Cancel"),()=>send("dialog",{accept:false})),btn(t("确定","OK"),()=>send("dialog",{accept:true}))));
      }
      status.hidden=!p;
      if(!p)return;
      const a=p.active||p.last;
      const identity=a?.chain?.join(" → ")||who(a?.threadId);
      const info=p.active?t("操作中 · ","Active · ")+identity:p.grants.length?
        t("共享给 ","Shared with ")+p.grants.map(labelFor).join("、"):t("仅自己","Private");
      status.textContent=info+(a?t(" · 详情"," · Details"):"");
      status.title=info;
      status.onclick=()=>a?sheet(p.active?t("正在操作","Active"):t("最近操作","Last activity"),
        el("p","",identity),el("small","",new Date(a.time).toLocaleTimeString()+" · "+(actions[a.op]||a.op)),
        btn(t("管理共享","Sharing"),shareSheet)):shareSheet();
      takeover.hidden=!p.writer;
      takeover.disabled=false;
      share.setAttribute("aria-pressed",String(!!p.grants.length));
      if(focusPage&&focusPage.version!==p.version)ime.blur();
      if(p.pending&&p.pending!==pending&&popup.hidden){
        pending=p.pending;
        sheet(t("网页请求打开新标签","Page requests a tab"),el("p","",pending),btn(t("打开","Open"),()=>{dismiss();send("open",{url:pending});}));
      }
      if(p.marker&&Date.now()-p.marker.time<750&&popup.hidden)mark(p,p.marker.x-10,p.marker.y-10,20,20);
      else if(popup.hidden)marker.hidden=true;
    }
    function mark(p,x,y,w,h){
      Object.assign(marker.style,{left:100*x/p.width+"%",top:100*y/p.height+"%",width:100*w/p.width+"%",height:100*h/p.height+"%"});
      marker.hidden=false;
    }
    function accept(r){
      state=r.state;
      persistent=r.persistent!==false;
      if(!Array.isArray(r.tabs))return;
      items=r.tabs;
      if(!current())choose("");
      if(follow){
        const latest=items.filter(p=>p.last?.time>lastActivity).sort((a,b)=>b.last.time-a.last.time)[0];
        if(latest){lastActivity=latest.last.time;choose(latest.tab);}
      }
      render();
    }
    const messages={private:t("私密输入已停止共享","Private input stopped sharing"),
      account:t("账号已切换，请重新打开","Account changed. Reopen the tab."),
      stale:t("页面已变化，请重新选择","Page changed. Select it again."),
      identity:t("打开并登录一个对话后再共享","Open a signed-in chat first"),
      url:t("请输入有效的网址","Invalid URL"),
      unavailable:t("操作未完成，请检查 Chromium 和页面状态","Check Chromium and the current tab")};
    async function send(action,data={},page=current()){
      const original=page?.tab;
      const serial=++revision;
      try{
        const r=await api("browser",{...target(page),action,...data});
        if(r.error){notify(messages[r.error]);return;}
        if(serial===revision&&active()){
          if(action==="open"){follow=false;choose(r.tab);}
          if(action==="pick"&&selected===original)preview(page,r.element);
          accept(r);
        }
        return r;
      }catch{notify(messages.unavailable);}
      finally{schedule(0);}
    }
    function schedule(delay){
      clearTimeout(timer);
      if(active()&&popup.hidden)timer=setTimeout(pump,delay);
    }
    async function pump(){
      if(inflight||!active()||!popup.hidden)return;
      inflight=true;
      const serial=revision,view=epoch,p=current();
      const capture=p&&p.url!=="about:blank"&&!p.dialog;
      let delay=capture?130:1100;
      try{
        const r=await api("browser",capture?{action:"frame",...target(p)}:{action:"list"});
        if(!active()||epoch!==view||serial!==revision||!popup.hidden)return;
        if(r.error){
          if(r.error!=="stale")delay=1200;
          const list=await api("browser",{action:"list"});
          if(active()&&epoch===view&&serial===revision)accept(list);
          return;
        }
        accept(r);
        if(!r.image||current()?.version!==p.version)return;
        const image=new Image();
        image.src="data:image/jpeg;base64,"+r.image;
        await image.decode();
        if(!active()||epoch!==view||serial!==revision||!popup.hidden||current()?.version!==p.version)return;
        if(canvas.width!==image.width||canvas.height!==image.height){canvas.width=image.width;canvas.height=image.height;}
        canvas.getContext("2d").drawImage(image,0,0);
        showing=p.version;frame.hidden=false;
      }catch{delay=1800;if(!state){state="unavailable";render();}}
      finally{inflight=false;schedule(serial===revision?delay:0);}
    }
    const labelFor=g=>g.all?t("全部 AI","All AI"):g.project?t("项目 · ","Project · ")+(g.label||"").split("/").pop():g.label||who(g.threadId);
    function shareSheet(){
      const p=current();
      if(!p)return;
      const track=check(t("跟随 AI 操作","Follow activity"),follow);
      track.box.onchange=()=>{follow=track.box.checked;};
      function permissions(scope,id,name){
        const existing=p.grants.find(g=>scope==="all"?g.all:scope==="project"?g.project&&g.threadId===id:g.key===id);
        const write=check(t("允许操作","Control"),!!existing?.write);
        const debug=check(t("调试信息","Diagnostics"),!!existing?.debug);
        const every=check(t("全部现有标签","All open tabs"));
        const confirm=btn(t("确认共享","Share"),async()=>{
          confirm.disabled=true;
          const slots=every.box.checked?[...items]:[p];
          let ok=0;
          for(const slot of slots){
            if(!active()||popup.hidden)break;
            if(await send("share",{threadId:id,all:scope==="all",project:scope==="project",write:write.box.checked,debug:debug.box.checked},slot))ok++;
          }
          if(ok)notify(t("已共享 ","Shared ")+ok+"/"+slots.length+" · "+name);
          if(!popup.hidden)shareSheet();
        });
        sheet(name,el("small","",scope==="thread"?t("可查看此页，包含全部子代理","View access includes child agents"):t("可查看此页","View access")),
          write.label,debug.label,...(items.length>1?[every.label]:[]),confirm,btn(t("返回","Back"),shareSheet));
      }
      async function chooseScope(project){
        const available=sessions().filter(v=>!v.isSubagent);
        if(!available.length){
          try{available.push(...(await api("sessions?all=1")).sessions.filter(v=>!v.isSubagent));}
          catch{notify(messages.unavailable);}
          if(popup.hidden||current()?.tab!==p.tab)return;
        }
        const choices=new Map();
        if(!project&&thread())choices.set(thread(),{id:thread(),name:who(thread())||t("当前对话","Current chat")});
        for(const row of available){
          const key=project?row.workspace:row.id;
          if(!key||choices.has(key))continue;
          choices.set(key,{id:row.id,name:project?row.workspace:row.title||row.id});
        }
        const filter=el("input");filter.placeholder=t("搜索","Search");
        const result=el("div","ce-b-options");
        filter.oninput=()=>result.replaceChildren(...[...choices.values()].filter(v=>v.name.toLowerCase().includes(filter.value.toLowerCase()))
          .map(v=>btn(v.name,()=>permissions(project?"project":"thread",v.id,v.name))));
        filter.oninput();
        if(!choices.size)result.append(el("p","",t("暂无可用对话","No conversations available")));
        sheet(project?t("选择项目","Project"):t("选择对话","Chat"),filter,result,btn(t("返回","Back"),shareSheet));
      }
      const activeGrants=p.grants.map(g=>line(el("span","",labelFor(g)+(g.write?t(" · 可操作"," · Control"):t(" · 只读"," · Read"))+
        (g.debug?t(" · 调试"," · Debug"):"")),btn(t("撤回","Revoke"),async()=>{if(await send("revoke",{key:g.key},p))shareSheet();})));
      const reset=btn(t("清除浏览数据","Clear site data"),()=>{
        sheet(t("关闭全部标签并清除登录状态？","Clear tabs and sign-ins?"),
          btn(t("取消","Cancel"),shareSheet),btn(t("确认清除","Clear"),async()=>{if(await send("clear"))dismiss();}));
      });
      sheet(p.tab+" · "+t("共享","Sharing"),...activeGrants,
        btn(t("当前账号全部 AI","All AI on this account"),()=>permissions("all","",t("全部 AI","All AI"))),
        line(btn(t("选择项目","Project"),()=>chooseScope(true)),btn(t("选择对话","Chat"),()=>chooseScope(false))),
        track.label,...(p.grants.length?[btn(t("停止共享此标签","Stop sharing"),async()=>{await send("revoke",{},p);dismiss();})]:[]),reset);
    }
    function preview(p,e){
      if(!e)return notify(t("请选择可见文字或控件","Select visible text or a control"));
      const x=Math.max(0,e.left),y=Math.max(0,e.top),w=Math.min(p.width,e.left+e.width)-x,h=Math.min(p.height,e.top+e.height)-y;
      mark(p,x,y,w,h);
      const text=el("textarea");
      const id=thread();
      text.value=[p.tab,p.title,e.role||e.tag,e.name,e.text].filter(Boolean).join(" · ");
      const image=el("canvas","ce-b-crop"),s=canvas.width/p.width;
      image.width=Math.max(1,w*s);image.height=Math.max(1,h*s);
      image.getContext("2d").drawImage(canvas,x*s,y*s,w*s,h*s,0,0,image.width,image.height);
      const screenshot=check(t("附带局部截图","Attach crop"));
      const add=btn(t("添加到对话","Add to chat"),async()=>{
        add.disabled=true;
        try{
          const data=screenshot.box.checked?image.toDataURL("image/png").split(",")[1]:null;
          let quote=text.value+"\n"+JSON.stringify({tab:p.tab,version:p.version,ref:e.ref,selector:e.selector}),crop;
          if(data){
            const reply=await fetch("/api/fs/upload-attachment",{method:"POST",headers:{"Content-Type":"application/json"},
              body:JSON.stringify({name:p.tab+".png",dataBase64:data})}).then(r=>r.json());
            if(!reply?.ok||!reply.path)throw Error();
            if(window.__ceAttachFile)crop={label:p.tab+".png",path:reply.path,fsPath:reply.path};
            else quote+="\n"+reply.path;
          }
          if(!quote||id!==thread()||popup.hidden||!popup.contains(add))return;
          const views=[...document.querySelectorAll('.ProseMirror[contenteditable="true"]')].filter(v=>!v.closest(".ce-side-native,[inert]")&&v.getClientRects().length);
          if(views.length!==1||views[0].dispatchEvent(new CustomEvent("ce:quote",{detail:{text:quote},cancelable:true})))throw Error();
          if(crop)window.__ceAttachFile(crop);
          dismiss();finish();
        }catch{notify(t("暂时无法加入草稿","Composer unavailable"));}
        finally{add.disabled=false;}
      });
      sheet(t("引用网页元素","Quote element"),image,text,screenshot.label,add);
    }
    const points=new Map();
    const gap=()=>{const [a,b]=[...points.values()];return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));};
    let scrolling=false,scrollTarget;
    async function flush(){
      if(scrolling)return;
      scrolling=true;
      try{
        while(scrollTarget&&active()) {
          const q=scrollTarget;scrollTarget=null;
          if(current()?.version!==q.p.version)break;
          if(!await send(q.op,q.data,q.p))break;
        }
      }finally{scrolling=false;}
    }
    canvas.onpointerdown=e=>{
      const p=current();
      if(!p||showing!==p.version)return;
      canvas.setPointerCapture(e.pointerId);
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(points.size>1){if(gesture){gesture.pinch=gap();gesture.zoom=zoom;}return;}
      const r=canvas.getBoundingClientRect();
      gesture={p,x:e.clientX,y:e.clientY,r};
      follow=false;
      if(p.writer)void send("take");
    };
    canvas.onpointermove=e=>{
      const g=gesture;
      if(!points.has(e.pointerId)||!g||current()?.version!==g.p.version)return;
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(g.pinch){
        if(points.size===2){
          zoom=Math.min(4,Math.max(.5,g.zoom*gap()/g.pinch));
          scrollTarget={p:g.p,op:"zoom",data:{scale:zoom}};
          void flush();
        }
        return;
      }
      const dx=g.x-e.clientX,dy=g.y-e.clientY;
      if(!g.drag&&Math.hypot(dx,dy)<6)return;
      g.drag=true;g.x=e.clientX;g.y=e.clientY;
      const prev=scrollTarget?.p===g.p?scrollTarget.data:{};
      scrollTarget={op:"scroll",p:g.p,data:{delta:(prev.delta||0)+dy*g.p.height/g.r.height,horizontal:(prev.horizontal||0)+dx*g.p.width/g.r.width}};
      void flush();
    };
    canvas.onpointercancel=()=>{points.clear();gesture=null;scrollTarget=null;};
    canvas.onpointerup=e=>{
      points.delete(e.pointerId);
      const g=gesture;
      if(!points.size)gesture=null;
      if(!g||g.pinch||g.drag||current()?.version!==g.p.version)return;
      const coords={x:(g.x-g.r.left)*g.p.width/g.r.width,y:(g.y-g.r.top)*g.p.height/g.r.height};
      if(picking)void send("pick",coords,g.p);
      else {
        const ticket=++focusTicket;
        void send("click",coords,g.p).then(r=>{
          if(ticket!==focusTicket||!active()||current()?.version!==g.p.version||!popup.hidden)return;
          if(r?.editable){
            focusPage=g.p;ime.focus({preventScroll:true});
            window.__cePageKeyboard?.();
          }else ime.blur();
        });
      }
      picking=false;pick.setAttribute("aria-pressed","false");
    };
    function update(){
      clearTimeout(timer);epoch++;
      if(!active()){
        canvas.onpointercancel();
        frame.hidden=true;showing="";canvas.width=canvas.height=1;
        panel.classList.remove("ce-browser-full");
        ime.blur();input.value="";keyboard.hidden=true;
        dismiss();return;
      }
      render();revealTab();schedule(0);
    }
    document.addEventListener("visibilitychange",update);
    return {visible(value){if(visible!==value){visible=value;update();}},
      back(){
        if(!visible)return false;
        if(!popup.hidden){dismiss();return true;}
        if(!keyboard.hidden){keyboard.hidden=true;return true;}
        if(panel.classList.contains("ce-browser-full")){panel.classList.remove("ce-browser-full");return true;}
        return false;
      }};
  };
})();
