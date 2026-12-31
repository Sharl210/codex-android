(() => {
  "use strict";
  window.__ceBrowser=({host,panel,locale,notify,api,sessions,thread,finish,engineStatus,positionBrowser})=>{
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
    const tabs=el("div","ce-b-tabs"),address=el("input");
    address.enterKeyHint="go";address.inputMode="text";
    address.placeholder=t("网址或搜索","Address or search");
    address.dir="ltr";
    address.autocomplete="off";
    address.spellcheck=false;
    const canvas=el("canvas"),screen=el("div","ce-b-screen"),hint=el("div","ce-b-hint"),popup=el("div","ce-b-sheet");
    const marker=el("div","ce-b-mark");
    marker.hidden=popup.hidden=true;
    const frame=el("div","ce-b-frame");
    frame.append(canvas,marker);
    screen.append(frame,hint);
    const fullscreen=btn("",()=>setFull(!panel.classList.contains("ce-browser-full")));
    function symbol(button,d,fill="none"){
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");
      svg.setAttribute("width",20);svg.setAttribute("height",20);
      const path=document.createElementNS(svg.namespaceURI,"path");
      for(const [k,v] of Object.entries({d,fill,stroke:"currentColor","stroke-width":1.8,"stroke-linejoin":"round","stroke-linecap":"round"}))path.setAttribute(k,v);
      svg.append(path);button.replaceChildren(svg);
    }
    function setFull(full){
      panel.classList.toggle("ce-browser-full",full);
      fullscreen.setAttribute("aria-label",fullscreen.title=full?t("退出全屏","Exit fullscreen"):t("全屏","Fullscreen"));
      symbol(fullscreen,full?"M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6":"M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6");
    }
    setFull(false);
    const pick=btn(t("选取","Pick"),()=>setPicking(!picking));
    pick.setAttribute("aria-pressed","false");
    const takeover=btn(t("接手","Take"),async()=>{
      const p=current();
      if(!p?.paused&&!p?.writer)return shareSheet();
      setPicking(false);
      takeover.disabled=true;
      try{await send(p.paused?"resume":"take");}
      finally{takeover.disabled=false;}
    });
    const share=btn(t("共享","Share"),()=>shareSheet());
    const details=btn("",()=>{},t("详情","Details"));
    const stateRow=line(details,takeover);
    stateRow.classList.add("ce-b-state");
    const ua=btn("UA",deviceSheet),bookmark=btn("",()=>editBookmark(),t("书签","Bookmark"));
    const footer=line(share,pick,ua,bookmark,fullscreen);
    footer.classList.add("ce-b-footer");
    // Resizing invalidates frame coordinates, not tab creation or sleep.
    let opens=Promise.resolve(),panelEpoch=0;
    const newTab=btn("+",()=>{
      const view=panelEpoch;
      opens=opens.then(()=>active()&&view===panelEpoch?send("open"):undefined);
    },t("新建标签","New tab"));
    const menu=btn("",more,t("更多","More"));
    symbol(menu,"M5 12h.4M12 12h.4M19 12h.4");
    menu.firstChild.firstChild.setAttribute("stroke-width","3");
    const head=line(tabs,newTab,stateRow,menu);
    const controls=el("form","ce-b-row");
    const visit=btn("→",null,t("访问","Go"));visit.type="submit";
    const refresh=btn("",()=>{
      const p=current();
      if(p?.loading||navigation){awaiting=null;draft=false;void send("stop");}
      else if(p?.failed)retryPage();
      else if(p)void send("reload");
    },t("刷新","Reload"));
    function retryPage(){
      const p=current(),url=p?.retry||p?.url;
      if(url)void send("navigate",{url});
    }
    controls.append(btn("‹",()=>send("back"),t("后退","Back")),btn("›",()=>send("forward"),t("前进","Forward")),
      refresh,address,visit);
    let draft=false,submitting=false,editing=false,awaiting=null;
    address.onfocus=()=>{if(!draft){address.value=current()?.url==="about:blank"?"":current()?.url||"";address.select();}};
    address.onblur=()=>{if(!draft)render();};
    [ "M14 6l-6 6 6 6","M10 6l6 6-6 6","M20 5v6h-6M20 11a8 8 0 1 0-1 5","M4 12h16m-6-6 6 6-6 6" ]
      .forEach((d,i)=>symbol(controls.querySelectorAll("button")[i],d));
    const [backward,forward]=controls.querySelectorAll("button");
    forward.className="ce-b-forward";
    address.oninput=()=>{draft=true;awaiting=null;};
    address.oncompositionstart=()=>{editing=true;};
    address.oncompositionend=()=>{editing=false;};
    controls.onsubmit=e=>{e.preventDefault();if(!editing)go();};
    address.onkeydown=e=>{if(e.key==="Enter"&&!editing&&!e.isComposing&&e.keyCode!==229){e.preventDefault();go();}};
    address.onbeforeinput=e=>{if(!editing&&["insertLineBreak","insertParagraph"].includes(e.inputType)){e.preventDefault();go();}};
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
    ime.onblur=()=>{host.classList.remove("ce-b-typing");focusPage=null;composing=false;ime.value="";};
    const feedback=el("div","ce-b-feedback"),reason=el("span");
    const recover=btn(t("重新连接","Reconnect"),()=>{clearFeedback();reconnect();});
    feedback.hidden=true;
    feedback.setAttribute("role","status");
    feedback.append(reason,recover);
    screen.append(feedback);
    host.append(head,controls,screen,footer,popup,ime);
    let hideFeedback,staleTimer,navTimer,navigation,paintNo=0,gestureId=0,actionId=0;
    function clearFeedback(){
      delete feedback.dataset.frame;
      clearTimeout(hideFeedback);feedback.hidden=true;reason.textContent="";
    }
    function explain(text,retry=true){
      if(!active())return;
      clearTimeout(hideFeedback);
      delete feedback.dataset.frame;
      if(reason.textContent!==text)reason.textContent=text;
      recover.hidden=!retry;feedback.hidden=false;
      hideFeedback=setTimeout(clearFeedback,retry?5500:1350);
    }
    function resetFeedback(){
      actionId++;gestureId++;clearTimeout(staleTimer);clearTimeout(navTimer);
      navigation=null;clearFeedback();
    }
    let selected="", state="", items=[], epoch=0, visible=false, picking=false, follow=true;
    let quiet=0,panX=0,panY=0,modeKey="",previous="",idle=0,moving=0;
    const views=new Map();
    host.addEventListener("pointerdown",()=>{quiet=Date.now()+1600;},true);
    let resizeUntil=0,shownLayout,focusRect,animation=0;
    let timer, inflight=null, lastActivity=0, pending=null, gesture=null, zoom=1, revision=0, showing="";
    const current=()=>items.find(p=>p.tab===selected);
    const target=p=>p?{tab:p.tab,version:p.version,controlRevision:p.controlRevision}:{};
    const watching=(p=current())=>p?.control==="ai";
    const writes=new Set(["scroll","click","input","key","navigate","back","forward","reload","stop","device","dialog","zoom","close"]);
    const active=()=>visible&&!!window.document&&!window.document.hidden;
    const who=id=>sessions().find(s=>s.id===id)?.title||id?.slice(0,8)||"";
    const actions={snapshot:t("读取页面","Read page"),screenshot:t("取图","Screenshot"),debug:t("调试","Inspect"),
      input:t("输入","Type"),click:t("点击","Tap"),scroll:t("滚动","Scroll"),navigate:t("访问","Navigate"),key:t("按键","Key"),
      element:t("定位元素","Locate element"),styles:t("检查样式","Inspect styles"),accessibility:t("无障碍检查","Accessibility"),
      evaluate:t("运行脚本","Evaluate script"),bookmark_add:t("添加书签","Add bookmark"),bookmark_edit:t("编辑书签","Edit bookmark"),
      bookmark_delete:t("删除书签","Remove bookmark"),bookmark_open:t("打开书签","Open bookmark"),
      tab_open:t("新建标签","Open tab"),tab_action:t("操作标签","Tab action")};
    let scope="guest",library=loadLibrary(scope),bookRevision=null,bookTimer,bookFailure=false;
    let migration=null;
    const visited=new Map();
    let measuredHz=0,rateSample=0;
    const displayHz=()=>Math.min(measuredHz,Number(window.__ceDisplayHz)||0);
    // Sample actual WebView vsync. A requested display mode may not have been granted.
    function measureRate(){
      if(rateSample||!active()||!(window.__ceDisplayHz>100))return;
      let last=0;
      const times=[];
      const tick=now=>{
        rateSample=0;
        if(!active())return;
        if(last&&now>last)times.push(now-last);
        last=now;
        if(times.length<8){rateSample=requestAnimationFrame(tick);return;}
        times.sort((a,b)=>a-b);
        measuredHz=Math.round(1000/times[3]);
      };
      rateSample=requestAnimationFrame(tick);
    }
    function viewport(){
      return screen.clientWidth&&screen.clientHeight?{refreshHz:displayHz(),width:Math.max(240,screen.clientWidth),dpr:window.devicePixelRatio||1,height:Math.max(80,screen.clientHeight)}:{};
    }
    function loadLibrary(key){
      const data=key==="guest"?null:JSON.parse(localStorage.getItem("ce.browser."+key));
      return {books:[],history:[],devices:[],sites:[],...data};
    }
    function persist(changes){
      const next={...library,...changes};
      try{
        if(scope!=="guest")localStorage.setItem("ce.browser."+scope,JSON.stringify(
          bookRevision===null?next:{...next,books:undefined}));
      }catch{return notify(t("保存失败，请检查可用空间","Insufficient storage"));}
      library=next;return true;
    }
    function bookWarning(){
      if(!bookFailure)notify(messages.bookError);
      bookFailure=true;
    }
    async function request(data,signal){
      const r=await api("browser",{scope,bookRevision,...data},signal);
      if(signal?.aborted)throw Error("Cancelled");
      if(r.error==="account"){
        scope="guest";library=loadLibrary(scope);bookRevision=null;bookFailure=false;
        visited.clear();items=[];choose("");dismiss();render();
      }
      if(!r.scope||r.migrated!==false||r.error)return r;
      // v18 stored bookmarks alongside local history. Only migrate the two bookmark fields.
      if(migration?.scope!==r.scope){
        const job={scope:r.scope};
        migration=job;
        job.promise=Promise.resolve().then(()=>{
          const books=loadLibrary(r.scope).books.map(({title,url})=>({title,url}));
          return api("browser",{action:"books",method:"migrate",scope:r.scope,books});
        }).finally(()=>{if(migration===job)migration=null;});
      }
      try{
        const out=await migration.promise;
        if(out.error==="account"){dismiss();return out;}
        if(out.migrated&&out.scope===r.scope)return {...r,...out};
      }catch{}
      return {...r,bookError:true};
    }
    function acceptBooks(r){
      if(r.scope!==scope)return false;
      if(r.bookError){bookWarning();return false;}
      if(!Array.isArray(r.books)||!r.migrated||bookRevision!==null&&r.bookRevision<=bookRevision)return false;
      const first=bookRevision===null;
      bookRevision=r.bookRevision;
      bookFailure=false;
      library.books=r.books;
      if(first)persist({});
      return true;
    }
    async function booksRequest(method,data={}){
      const key=scope;
      try{
        const r=await request({action:"books",method,...data});
        if(key!==scope)return;
        if(r.error){
          notify(messages[r.error]||messages.bookError);
          return;
        }
        if(r.scope!==scope||r.bookError||!r.migrated){bookWarning();return;}
        if(acceptBooks(r)&&active())render();
        return true;
      }catch{bookWarning();}
    }
    function recordVisits(){
      for(const p of items){
        if(!/^https?:\/\//i.test(p.url))continue;
        const token=p.version+" "+p.url,old=visited.get(p.tab);
        if(old?.token===token&&old.title===p.title)continue;
        const row={title:p.title||p.url,url:p.url,time:Date.now(),version:p.version};
        const origin=new URL(p.url).origin;
        const history=library.history.slice();
        if(old?.token===token){
          const i=history.findIndex(h=>h.version===p.version);
          if(i<0)continue;
          history[i]=row;
        }else history.unshift(row);
        persist({history,sites:[origin,...library.sites.filter(s=>s!==origin)]});
        visited.set(p.tab,{token,title:p.title});
      }
      for(const key of visited.keys())if(!items.some(p=>p.tab===key))visited.delete(key);
    }
    const field=(label,value="")=>{
      const input=el("input");input.placeholder=label;input.setAttribute("aria-label",label);input.value=value;
      return input;
    };
    function more(){
      if(!popup.hidden)return outside();
      sheet(t("浏览器","Browser"),btn(t("历史","History"),()=>collection(false)),
        btn(t("书签","Bookmarks"),()=>collection(true)),btn(t("凭据","Credentials"),credentials),
        ...(current()?[btn(t("重新连接","Reconnect"),()=>{dismiss();reconnect();})]:[]));
    }
    function moreClosed(){dismiss();more();}
    function editBookmark(row,back=dismiss){
      const page=row||current();if(!page)return;
      if(bookRevision===null){notify(messages.bookError);return;}
      const old=row||library.books.find(b=>b.url===page.url);
      const name=field(t("标题","Title"),old?.title||page.title||page.url);
      const url=field(t("网址","URL"),page.url);
      let busy=false;
      async function apply(method,data){
        if(busy)return;
        busy=true;
        try{
          const ok=await booksRequest(method,{...data,id:old?.id,previous:old||null});
          if(ok&&popup.contains(name))back();
        }finally{busy=false;}
      }
      const save=()=>{
        let address;
        try{address=new URL(url.value);if(!/^https?:$/.test(address.protocol)||address.username||address.password)throw Error();}
        catch{return notify(messages.url);}
        return apply(old?"edit":"add",{title:name.value.trim()||address.hostname,url:address.href});
      };
      sheet(old?t("编辑书签","Edit bookmark"):t("添加书签","Add bookmark"),name,url,
        ...(old?[btn(t("取消收藏","Remove bookmark"),()=>apply("delete"))]:[]),
        line(btn(t("取消","Cancel"),back),btn(t("保存","Save"),save)));
      returnTo=back;
    }
    function collection(books){
      const filter=field(t("搜索","Search")),rows=el("div","ce-b-options");
      async function sync(){
        const last=bookRevision;
        await booksRequest("list");
        if(!active()||!popup.contains(rows))return;
        if(last!==bookRevision){
          const position=rows.scrollTop;
          filter.oninput();
          rows.scrollTop=position;
        }
        bookTimer=setTimeout(sync,1100);
      }
      const expanded=new Set();
      filter.oninput=()=>{
        const data=books?library.books:library.history;
        rows.replaceChildren();
        const expandedUrls=new Set();
        for(let index=0;index<data.length;index++){
          const item=data[index];
          let end=index;
          if(expanded.has(item))expandedUrls.add(item.url);
          if(!books&&!filter.value&&!expandedUrls.has(item.url))while(data[end+1]?.url===item.url)end++;
          if(end>index&&!expanded.has(item)){
            const count=end-index+1;
            const group=btn("",()=>{expanded.add(item);filter.oninput();},item.title+" × "+count);
            group.className="ce-b-entry";
            group.append(el("span","",item.title||item.url),el("small","","× "+count));
            rows.append(group);
            index=end;continue;
          }
          if(expanded.has(item))end=index;
          if(!(item.title+" "+item.url).toLowerCase().includes(filter.value.trim().toLowerCase()))continue;
          let hold,start,held;
          const cancel=()=>clearTimeout(hold);
          const open=btn(item.title,()=>{
            if(held)return;
            dismiss();
            const p=current();
            void send(p?.url==="about:blank"&&!p.loading?"navigate":"open",{url:item.url});
          });
          open.onpointerdown=e=>{
            held=false;start=e;cancel();
            hold=setTimeout(()=>{
              if(!open.isConnected)return;
              held=true;
              sheet(item.title,btn(t("在新标签中打开","Open in new tab"),()=>{
                dismiss();void send("open",{url:item.url});
              }));
              returnTo=()=>collection(books);
            },450);
          };
          open.onpointermove=e=>{if(start&&Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>9)cancel();};
          open.onpointerup=open.onpointercancel=open.onpointerleave=cancel;
          open.oncontextmenu=e=>e.preventDefault();
          open.className="ce-b-entry";
          open.replaceChildren(el("span","",item.title||item.url),el("small","",(books?"":new Date(item.time).toLocaleString()+" · ")+item.url));
          rows.append(line(open,books?btn(t("编辑","Edit"),()=>editBookmark(item,()=>collection(true))):
            btn("×",()=>{if(persist({history:data.filter(h=>h!==item)}))filter.oninput();},t("删除","Delete"))));
        }
        if(!rows.children.length)rows.append(el("small","",t("没有记录","No records")));
      };
      filter.oninput();
      sheet(books?t("书签","Bookmarks"):t("历史","History"),filter,
        ...(!books&&library.history.length?[btn(t("清除全部历史","Clear history"),()=>
          sheet(t("清除全部浏览历史？","Clear history?"),line(btn(t("取消","Cancel"),()=>collection(false)),
            btn(t("清除","Clear"),()=>{if(persist({history:[]}))collection(false);})) ))]:[]),rows);
      returnTo=moreClosed;
      if(books)void sync();
    }
    function deviceSheet(){
      const p=current();if(!p)return;
      const apply=async(mode,ua)=>{
        if(await send("device",{mode,ua,...viewport()},p))dismiss();
      };
      const choice=(label,mode,ua)=>{
        const b=btn(label,()=>apply(mode,ua));
        b.setAttribute("aria-pressed",String((p.mode||"mobile")===mode&&(!ua||p.ua===ua)));
        if(b.getAttribute("aria-pressed")==="true")b.textContent="✓ "+label;
        return b;
      };
      function edit(old){
        const name=field(t("名称","Name"),old?.name),value=el("textarea");
        value.placeholder="User-Agent";value.value=old?.ua||"";
        sheet(t("自定义 UA","Custom UA"),name,value,line(btn(t("取消","Cancel"),deviceSheet),btn(t("保存","Save"),()=>{
          const ua=value.value.trim();
          if(!ua||/[\r\n]/.test(ua)||!name.value.trim())return notify(t("请输入名称和单行 UA","Enter a name and single-line UA"));
          if(persist({devices:[{name:name.value.trim(),ua},...library.devices.filter(d=>d!==old)]}))deviceSheet();
        })));
        returnTo=deviceSheet;
      }
      sheet("User-Agent",line(btn(t("适合宽度","Fit width"),()=>{scaleAt(1);dismiss();}),
        btn(t("实际大小","Actual size"),()=>{scaleAt(p.width/screen.clientWidth);dismiss();})),choice(t("手机","Mobile"),"mobile"),choice(t("电脑","Desktop"),"desktop"),
        ...library.devices.map(d=>line(choice(d.name,"custom",d.ua),btn(t("编辑","Edit"),()=>edit(d)),
          btn("×",()=>{if(persist({devices:library.devices.filter(v=>v!==d)}))deviceSheet();},t("删除","Delete")))),
        btn(t("新建 UA","New UA"),()=>edit()));
    }
    async function credentials(domain){
      const list=el("div","ce-b-options"),context=scope;
      sheet(t("凭据","Credentials"),btn(t("保存的密码","Saved passwords"),()=>{
        if(!window.__cePasswords?.(scope,current()?.url||""))notify(t("请先登录账号","Sign in first"));
      }),el("small","",t("站点 Cookie","Site cookies")),list);
      list.textContent=t("正在读取…","Loading…");
      const reply=await request({action:"cookies"}).catch(()=>null);
      if(context!==scope||!popup.contains(list))return;
      if(!reply?.cookies){list.textContent=messages.unavailable;return;}
      const groups=new Map();
      for(const c of reply.cookies){
        if(!groups.has(c.domain))groups.set(c.domain,[]);
        groups.get(c.domain).push(c);
      }
      list.replaceChildren();
      async function edit(c){
        const meta=[c.name,c.domain+c.path,c.secure&&"Secure",c.httpOnly&&"HttpOnly",c.sameSite,c.partition,
          c.expires>0?new Date(c.expires*1000).toLocaleString():t("会话","Session")].filter(Boolean);
        if(!c.editable)return notify(t("无法定位此分区的条目","Cannot address this partition"));
        const entry=popup.firstChild;
        try{
          await window.__ceSiteItem(scope,c.key,meta.join(" · "));
          if(context===scope&&popup.contains(entry))credentials(c.domain);
        }catch{notify(messages.unavailable);}
      }
      function show(key){
        const url="https://"+key.replace(/^\./,"");
        sheet(key,...groups.get(key).map(c=>btn(c.name+" · "+c.path,()=>edit(c))),
          btn(t("清除此站点数据","Clear site data"),()=>sheet(key,el("p","",t("清除 Cookie 和登录数据？","Clear cookies and sign-in data?")),
            line(btn(t("取消","Cancel"),()=>show(key)),btn(t("清除","Clear"),async()=>{
              if(await send("forgetSite",{url}))credentials();
            })))),btn(t("返回","Back"),()=>credentials()));
        returnTo=()=>credentials();
      }
      if(groups.has(domain))return show(domain);
      returnTo=moreClosed;
      for(const [name,items] of groups)list.append(btn(name+" · "+items.length,()=>show(name)));
      if(!groups.size)list.textContent=t("暂无 Cookie","No cookies");
    }
    function destination(value){
      const s=value.trim();
      if(/^https?:\/\//i.test(s))return new URL(s).href;
      if(!/\s/.test(s)&&/^(?:localhost|\[[\da-f:]+\]|(?:[^/:?#]+\.)+[^/:?#]+|[\w-]+:\d+)(?:[:/?#]|$)/i.test(s)){
        return new URL((/^(?:localhost|\[|[\d.]+(?:[:/]|$)|[^/]+:\d+)/i.test(s)?"http://":"https://")+s).href;
      }
      if(/^[a-z]+:\/\//i.test(s))throw Error();
      return "https://www.google.com/search?q="+encodeURIComponent(s);
    }
    async function go(){
      const raw=address.value.trim();
      if(!raw||submitting||editing)return;
      let url;
      try{url=destination(raw);}catch{return notify(messages.url);}
      submitting=true;draft=true;address.blur();
      const p=current();
      awaiting={version:p?.version,url:p?.url,raw};
      try{
        const ok=await send(p?"navigate":"open",{url});
        if(!ok){awaiting=null;draft=true;address.value=raw;}
      }finally{submitting=false;}
    }
    let dirty=false,returnTo=null;
    function outside(){
      if(dirty){
        const fields=[...popup.querySelectorAll("input,textarea")];
        if(fields.some(v=>v.value!==v.defaultValue)){
          const keep=[...popup.childNodes],parent=returnTo;
          const resume=()=>{popup.replaceChildren(...keep);dirty=true;returnTo=parent;};
          sheet(t("放弃未保存的修改？","Discard changes?"),line(btn(t("继续编辑","Continue editing"),resume),
            btn(t("放弃","Discard"),parent||dismiss)));
          returnTo=resume;
          return;
        }
      }
      (returnTo||dismiss)();
    }
    const shield=el("div","ce-b-shield");
    shield.hidden=true;
    host.insertBefore(shield,popup);
    shield.onpointerdown=e=>{e.preventDefault();e.stopPropagation();};
    shield.onclick=e=>{e.preventDefault();e.stopPropagation();outside();};
    popup.addEventListener("input",e=>{
      if(!e.target.matches('[aria-label="搜索"],[aria-label="Search"]'))dirty=true;
    });
    // The native surface sits above the WebView. Keep one still behind the sheet
    // while it is unmounted so outside taps go to the shield, never the page.
    const still=el("div","ce-b-still");
    still.hidden=true;screen.append(still);
    let stillRequest;
    function freezeSurface(){
      const p=current();
      if(!positionBrowser||!p?.surface||p.sleeping||!popup.hidden)return;
      stillRequest?.abort();
      const job=stillRequest=new AbortController();
      still.textContent=p.title||address.value;
      still.hidden=false;
      request({action:"frame",...target(p),sharp:true},job.signal).then(r=>{
        if(job!==stillRequest||popup.hidden||current()?.tab!==p.tab||current()?.version!==p.version||!r.image)return;
        const image=new Image();
        image.src="data:"+(r.mime||"image/jpeg")+";base64,"+r.image;
        still.replaceChildren(image);
      }).catch(()=>{ /* A detached surface keeps the page title as its placeholder. */ });
    }
    function dismiss(){
      stillRequest?.abort();stillRequest=null;
      still.hidden=true;still.replaceChildren();
      dirty=false;returnTo=null;shield.hidden=true;
      window.__ceClearSelection?.(popup);
      clearTimeout(bookTimer);
      popup.hidden=true;popup.replaceChildren();marker.hidden=true;reposition();
      schedule(0);
    }
    function sheet(title,...children){
      setPicking(false);
      freezeSurface();
      window.__ceClearSelection?.(popup);
      clearTimeout(bookTimer);
      cancelFrame();endStream();
      const h=el("strong","",title);
      shield.hidden=false;dirty=false;returnTo=null;
      popup.replaceChildren(line(h,btn("×",outside,t("关闭","Close"))),...children);
      for(const f of popup.querySelectorAll("input,textarea"))f.defaultValue=f.value;
      popup.hidden=false;popup.scrollTop=0;mount();
    }
    function choose(tab){
      if(selected===tab)return;
      resetFeedback();
      cancelFrame();cool();endStream();stopMotion();focusRect=null;points.clear();
      selected=tab;revision++;schedule(0);gesture=null;modeKey="";previous=showing="";
      ime.blur();draft=false;awaiting=null;address.blur();setPicking(false);
      marker.hidden=frame.hidden=true;
      if(!popup.hidden)dismiss();
    }
    const closing=new Set();
    async function closeTab(id){
      const p=items.find(item=>item.tab===id);
      if(!p||watching(p)||closing.has(id))return;
      closing.add(id);
      const at=items.indexOf(p),view=epoch;
      const neighbour=items[at+1]||items[at-1];
      try{
        const r=await bounded(request({...target(p),action:"close"}),5000);
        if(!active()||epoch!==view)return;
        if(r.error||!r.tabs){explain(messages[r.error]||messages.unavailable);return;}
        revision++;quiet=Date.now()+1600;
        if(selected===id)choose(neighbour?.tab||"");
        accept(r);
      }catch{if(active()&&epoch===view)explain(messages.unavailable);}
      finally{closing.delete(id);schedule(0);}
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
    let placementFrame,pickToken=0;
    function setPicking(value){
      pickToken++;
      if(value===picking)return;
      picking=value;
      pick.setAttribute("aria-pressed",String(value));
      mount();
    }
    function pickAt(coords,p=current()){
      if(!picking||!active()||!popup.hidden||!p)return;
      // Picking consumes a single tap, not the whole lifetime of a tab.
      // Release the native touch guard even if lookup fails or times out.
      setPicking(false);
      const token=pickToken;
      void send("pick",coords,p).then(r=>{
        if(token===pickToken&&active()&&popup.hidden&&current()?.tab===p.tab&&
          current()?.version===p.version&&r?.element)preview(p,r.element,r.crop,token);
      });
    }
    function mount(){
      if(!positionBrowser)return;
      const p=current(),rect=screen.getBoundingClientRect();
      const tracking=panel.classList.contains("ce-tracking");
      const moving=panel.getAnimations?.().some(a=>(a.transitionProperty==="transform"||a.id==="ce-drawer-settle")&&a.playState==="running");
      const sliding=!host.hidden&&!document.hidden&&(tracking||moving);
      const show=(active()&&!panel.inert||sliding)&&popup.hidden&&hint.hidden&&p?.surface&&!p.sleeping&&rect.width&&rect.height;
      const fraction=(v,n)=>Math.round(10000*Math.min(1,Math.max(0,v/n)));
      // Animate the same full-width viewport. Clipping its width to the
      // visible strip on every frame forces Chromium to reflow and clear.
      const x=Math.sign(rect.left)*fraction(Math.abs(rect.left),innerWidth),y=fraction(rect.top,innerHeight);
      const args=show?[p.surface,watching()||sliding,picking&&!sliding,x,y,fraction(rect.width,innerWidth),fraction(rect.bottom,innerHeight)-y]:["",true,false,0,0,0,0];
      // Posting to Android does not confirm delivery. Reconcile on each
      // visible list refresh. The native panel skips unchanged placements.
      positionBrowser(...args);
      if(sliding&&moving)reposition();
    }
    function reposition(){
      if(!positionBrowser)return;
      cancelAnimationFrame(placementFrame);
      placementFrame=requestAnimationFrame(mount);
    }
    if(positionBrowser){
      window.__ceNativePick=value=>{
        const [,surface,x,y]=value.split(":");
        if(current()?.surface===surface)pickAt({x:Number(x),y:Number(y),relative:true});
      };
      for(const event of ["transitionrun","transitionend","transitioncancel"])panel.addEventListener(event,reposition);
      window.addEventListener("resize",reposition);
      window.addEventListener("pagehide",()=>{
        cancelAnimationFrame(placementFrame);
        setPicking(false);
        positionBrowser("",true,false,0,0,0,0);
      });
      window.addEventListener("pageshow",()=>{if(active())update();});
    }
    function preparation(stage){
      const failed=stage==="unavailable"||stage==="failed";
      hint.replaceChildren(el("strong","",failed?t("浏览器启动失败","Browser unavailable"):t("正在启动浏览器…","Starting browser…")));
    }
    const changing=new Set();
    async function setSleep(id,sleeping,select=false){
      const page=items.find(p=>p.tab===id);
      if(!page||changing.has(id))return;
      if(select){quiet=Date.now()+1600;choose(id);render();}
      if(!!page.sleeping===sleeping){schedule(0);return;}
      changing.add(id);
      const view=panelEpoch;
      revision++;
      if(id===selected){setPicking(false);cancelFrame();endStream();}
      try{
        const r=await bounded(request({...target(page),action:sleeping?"sleep":"wake"}),6500);
        if(!active()||view!==panelEpoch)return;
        if(r.error||!r.tabs){notify(messages[r.error]||messages.unavailable);return;}
        revision++;
        accept(r);
      }catch{if(active()&&view===panelEpoch)notify(messages.unavailable);}
      finally{changing.delete(id);if(active())schedule(0);}
    }
    let cancelTabHold=()=>{};
    function tabActions(group,b,id){
      let timer,down,held=false;
      const cancel=()=>{clearTimeout(timer);down=null;};
      const menu=()=>{
        cancel();
        const page=items.find(p=>p.tab===id);
        if(!active()||!popup.hidden||!page||!b.isConnected)return;
        held=true;
        const sleep=!page.sleeping;
        const label=sleep?t("休眠标签页","Sleep tab"):t("唤醒标签页","Wake tab");
        sheet(page.title||t("新标签","New tab"),btn(label,()=>{dismiss();void setSleep(id,sleep);}));
      };
      b.onpointerdown=e=>{
        cancelTabHold();held=false;
        if(e.button!==0||e.isPrimary===false)return;
        down=e;cancelTabHold=cancel;timer=setTimeout(menu,440);
      };
      b.onpointermove=e=>{
        if(down&&Math.hypot(down.clientX-e.clientX,down.clientY-e.clientY)>9)cancel();
      };
      b.onpointerup=b.onpointercancel=b.onlostpointercapture=b.onpointerleave=cancel;
      b.oncontextmenu=e=>{e.preventDefault();menu();};
      group.onclick=e=>{
        if(held){held=false;e.preventDefault();return;}
        void setSleep(id,false,true);
      };
    }
    function render(){
      const p=current();
      const engine=active()&&engineStatus ? engineStatus() : "ready";
      const ready=state==="ready"&&engine==="ready";
      const structure=JSON.stringify(items.map(v=>[v.tab,v.title,v.writer,v.grants.length,v.control,!!v.sleeping]));
      const changed=tabs.dataset.active!==selected;
      const resized=tabs.dataset.state!==structure;
      const oldButton=resized&&tabs.querySelector('[aria-pressed=true]');
      const bounds=oldButton&&tabs.getBoundingClientRect(),previousRect=oldButton&&oldButton.getBoundingClientRect();
      const keepVisible=previousRect&&previousRect.left>=bounds.left-1&&previousRect.right<=bounds.right+1;
      if(resized){
        const offset=tabs.scrollLeft;
        tabs.dataset.state=structure;
        tabs.replaceChildren(...items.map(v=>{
          const group=el("div","ce-b-tab");
          group.dataset.tab=v.tab;
          const title=v.title||t("新标签","New tab");
          group.classList.toggle("sleeping",!!v.sleeping);
          const b=btn(title,null,title);
          b.dataset.tab=v.tab;
          b.setAttribute("aria-haspopup","dialog");
          if(v.sleeping)b.setAttribute("aria-label",title+t("，已休眠",", sleeping"));
          tabActions(group,b,v.tab);
          const remove=btn("",e=>{e.stopPropagation();void closeTab(v.tab);},t("关闭标签","Close tab")+" · "+title);
          remove.disabled=watching(v);
          symbol(remove,"M6 6l12 12M18 6L6 18");
          group.append(b,remove);
          return group;
        }));
        tabs.scrollLeft=offset;
      }
      head.hidden=controls.hidden=!ready;
      if(changed||resized){
        tabs.dataset.active=selected;
        for(const b of tabs.children){
          const on=String(b.dataset.tab===selected);
          b.setAttribute("aria-pressed",on);
          b.firstChild.setAttribute("aria-pressed",on);
        }
        if(changed||keepVisible)revealTab();
      }
      const locked=watching(p)||!!p?.sleeping;
      if(locked&&!ime.readOnly){
        focusTicket++;canvas.onpointercancel();ime.blur();address.blur();draft=false;awaiting=null;
      }
      if(!locked&&address.readOnly){
        canvas.onpointercancel();
        if(!positionBrowser)scaleAt(1);
      }
      ime.readOnly=address.readOnly=locked;
      for(const b of controls.querySelectorAll("button"))b.disabled=locked;
      backward.disabled=locked||!p?.canBack||!!navigation||!!p?.loading;
      forward.disabled=locked||!p?.canForward||!!navigation||!!p?.loading;
      refresh.disabled=locked||!p;
      share.hidden=!p;footer.hidden=!ready&&!panel.classList.contains("ce-browser-full");
      pick.disabled=!p||!!p.sleeping;ua.disabled=!p||locked;bookmark.disabled=!p||!/^https?:/.test(p.url);
      if(awaiting&&p&&(p.version!==awaiting.version||p.url!==awaiting.url)){draft=false;awaiting=null;}
      if(!draft&&document.activeElement!==address)address.value=p&&p.url!=="about:blank"?new URL(p.url).host:"";
      const saved=!!p&&library.books.some(row=>row.url===p.url);
      if(bookmark.getAttribute("aria-pressed")!==String(saved)){
        bookmark.setAttribute("aria-pressed",String(saved));
        symbol(bookmark,"M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17L6 21Z",saved?"currentColor":"none");
      }
      const loading=!!p?.loading||!!navigation;
      const busy=loading||!positionBrowser&&!!p&&!p.failed&&!p.dialog&&p.url!=="about:blank"&&(!validated||showing!==p.version||shownLayout!==p.layout);
      controls.classList.toggle("ce-loading",busy);
      controls.setAttribute("aria-busy",String(busy));
      const label=loading?t("停止加载","Stop loading"):p?.failed?t("重试","Retry"):t("刷新","Reload");
      if(refresh.title!==label){
        refresh.title=label;refresh.setAttribute("aria-label",label);
        symbol(refresh,loading?"M6 6l12 12M18 6L6 18":"M20 5v6h-6M20 11a8 8 0 1 0-1 5");
      }
      hint.hidden=!!p&&!p.sleeping&&p.url!=="about:blank"&&!p.dialog&&!p.failed;
      if(showing&&(showing!==p?.version||shownLayout!==p?.layout)){
        endStream();dropFrame();canvas.onpointercancel();marker.hidden=true;
        if(!p||p.url!==paintedUrl)showing="";
        validated=false;previous="";canvas.style.pointerEvents="none";
      }
      frame.hidden=!hint.hidden||!showing;
      if(p?.sleeping){
        delete hint.dataset.engine;
        hint.replaceChildren(btn(t("唤醒标签页","Wake tab"),()=>setSleep(p.tab,false)));
      }else if(!hint.hidden && engine!=="ready"){
        preparation(engine);
      }else if(!hint.hidden){
        delete hint.dataset.engine;
        hint.removeAttribute("role");
        const states={
          unavailable:t("暂时无法连接浏览器","Browser unavailable"),
          ready:persistent?t("浏览器","Browser"):t("临时浏览","Temporary browsing")
        };
        hint.replaceChildren(el("strong","",states[state]||t("正在连接…","Connecting…")));
        if(ready)hint.append(el("p","",t("网站数据保存在此设备上。","Site data is stored on this device.")));
        if(loading)hint.replaceChildren(el("strong","",t("正在加载…","Loading…")));
        else if(p?.failed)hint.replaceChildren(el("strong","",t("网页加载失败","Page failed to load")),el("div",""),btn(t("重试","Retry"),retryPage));
        if(p?.dialog)hint.replaceChildren(el("p","",p.dialog.message),line(
          btn(t("取消","Cancel"),()=>send("dialog",{accept:false})),btn(t("确定","OK"),()=>send("dialog",{accept:true}))));
      }
      stateRow.hidden=!p;reposition();
      if(!p)return;
      const a=p.active||p.last;
      const identity=a?.chain?.join(" → ")||who(a?.threadId);
      const groups=p.grants.map(labelFor);
      share.textContent=groups.length>1?t("已共享 ","Shared ")+groups.length:groups[0]||t("仅自己","Private");
      if(groups.length===1){
        const short=groups[0].split(/[\\/]/).filter(Boolean).pop()||groups[0];
        share.replaceChildren(el("span","",short),el("small","",p.grants[0].write?t("可操作","Control"):t("只读","Read")));
      }
      share.title=groups.join("、")||share.textContent;
      restoreView(p);
      details.textContent=watching(p)?(p.active?t("AI 操作中","AI active"):t("AI 控制","AI control")):p.paused?t("我已接手","In control"):p.writer?t("手动","Manual"):a?t("最近操作","Last action"):t("仅查看","View only");
      details.hidden=!a&&!p.paused&&!watching(p);
      details.disabled=!a;
      details.onclick=()=>sheet(p.active?t("正在操作","Active"):t("最近操作","Last activity"),
        el("p","",identity),el("small","",new Date(a.time).toLocaleTimeString()+" · "+(actions[a.op]||a.op)),
        btn(t("管理共享","Sharing"),shareSheet));
      takeover.textContent=p.paused?t("交还 AI","Resume AI"):t("接手","Take");
      takeover.title=p.paused?t("允许 AI 操作","Allow AI input"):t("仅我可以操作，AI 仍可查看","Keep AI in read-only mode");
      takeover.hidden=!p.writer&&!p.paused;
      takeover.setAttribute("aria-label",takeover.textContent);
      takeover.classList.toggle("ce-b-active",watching(p));
      share.setAttribute("aria-pressed",String(!!p.grants.length));
      if(focusPage&&focusPage.version!==p.version)ime.blur();
      if(p.pending&&p.pending!==pending&&popup.hidden){
        pending=p.pending;
        sheet(t("网页请求打开新标签","Page requests a tab"),el("p","",pending),btn(t("打开","Open"),()=>{dismiss();send("open",{url:pending});}));
      }
      if(p.marker&&validated&&Date.now()-p.marker.time<750&&popup.hidden){
        mark(p,p.marker.x-10,p.marker.y-10,20,20);
        clearTimeout(markerTimer);
        markerTimer=setTimeout(()=>{if(popup.hidden)marker.hidden=true;},750-(Date.now()-p.marker.time));
      }
      else if(popup.hidden)marker.hidden=true;
    }
    let markerTimer,paintedUrl;
    function mark(p,x,y,w,h){
      clearTimeout(markerTimer);
      Object.assign(marker.style,{left:100*x/p.width+"%",top:100*y/p.height+"%",width:100*w/p.width+"%",height:100*h/p.height+"%"});
      marker.hidden=false;
    }
    function accept(r){
      state=r.state;
      persistent=r.persistent!==false;
      if(!Array.isArray(r.tabs))return;
      if(r.scope&&scope!==r.scope){
        scope=r.scope;visited.clear();bookRevision=null;bookFailure=false;
        try{library=loadLibrary(scope);}catch{library=loadLibrary("guest");bookWarning();}
        dismiss();
      }
      follow=library.follow!==false;
      acceptBooks(r);
      const old=current();
      items=r.tabs.map(tab=>{
        const prior=items.find(v=>v.tab===tab.tab);
        return prior?.controlRevision>tab.controlRevision?prior:tab;
      });
      if(old&&(old.version!==current()?.version||old.controlRevision!==current()?.controlRevision))setPicking(false);
      if(old&&old.controlRevision!==current()?.controlRevision){
        resetFeedback();endStream();canvas.onpointercancel();focusTicket++;ime.blur();
      }
      recordVisits();
      if(!current())choose(items[0]?.tab||"");
      if(follow){
        const latest=items.filter(p=>p.last?.time>lastActivity).sort((a,b)=>b.last.time-a.last.time)[0];
        if(latest&&!latest.sleeping){lastActivity=latest.last.time;
          if(active()&&!gesture&&!focusPage&&popup.hidden&&!current()?.paused&&document.activeElement!==address&&Date.now()>quiet)choose(latest.tab);}
      }
      render();
    }
    const messages={
      busy:t("标签页正在操作中，请稍后重试","Tab busy. Try again shortly"),
      sleeping:t("请先唤醒标签页","Wake the tab first"),
      aiControl:t("请先接手再操作","Take control first"),
      bookError:t("书签暂时不可用，请重试","Bookmarks unavailable. Try again."),
      bookChanged:t("书签已变化，请重新打开","Bookmark changed. Reopen it."),
      duplicate:t("此网址已收藏","Address already bookmarked"),
      account:t("账号已切换，请重新打开","Account changed. Reopen the tab."),
      control:t("无法定位这个控件，请点选其他位置","Cannot locate control. Pick another point."),
      stale:t("页面已变化，请重新选择","Page changed. Select it again."),
      identity:t("打开并登录一个对话后再共享","Open a signed-in chat first"),
      url:t("请输入有效的网址","Invalid URL"),
      unavailable:t("操作结果未确认，请检查页面","Action not confirmed. Check the page")};
    async function send(action,data={},page=current()){
      if(writes.has(action)&&(watching()||page?.controlRevision!==current()?.controlRevision))return;
      if(action==="open"){
        if(newTab.hasAttribute("aria-busy"))return;
        newTab.setAttribute("aria-busy","true");
      }
      if(action!=="scroll"){cancelFrame();endStream();clearTimeout(staleTimer);}
      const original=page?.tab,view=epoch,session=panelEpoch,pickAtStart=pickToken;
      const nav=["reload","back","forward","navigate"].includes(action);
      if(nav&&navigation){schedule(0);return;}
      if(nav)setPicking(false);
      const id=action==="scroll"?actionId:++actionId;
      const live=()=>active()&&(action==="open"?session===panelEpoch:view===epoch)&&
        id===actionId&&(!original||selected===original)&&
        (action!=="pick"||pickAtStart===pickToken);
      if(action==="stop"){navigation=null;clearTimeout(navTimer);}
      if(nav){
        navigation=id;clearFeedback();render();
        clearTimeout(navTimer);
        navTimer=setTimeout(()=>{
          if(navigation!==id||!active()||selected!==original)return;
          navigation=null;render();explain(t("页面未响应","Page not responding"));
        },6500);
      }
      const serial=action==="scroll"?revision:++revision;
      if(["scroll","click","input","key","navigate","back","forward","reload"].includes(action)){
        moving=Date.now()+320;if(!stream)schedule(0);
      }
      try{
        const defaults=action==="open"?{autoShare:true,write:library.write!==false,debug:library.debug!==false,threadId:thread()||"",...viewport()} : {};
        const r=await bounded(request({...target(page),action,interactive:action==="open"||action==="navigate",...defaults,...data}),nav?6500:action==="open"?30000:5000);
        if(!live())return;
        if(r.error){
          if(page?.version!==current()?.version)return;
          if(original&&selected!==original)return;
          if((r.error==="stale"||r.error==="aiControl")&&action!=="pick"){
            const list=await request({action:"list"});
            if(active()&&serial===revision)accept(list);
          }else explain(messages[r.error]||messages.unavailable);
          return;
        }
        if(action!=="scroll")clearFeedback();
        if(serial===revision&&active()||action==="open"||action==="pick"){
          if(action==="open"){quiet=Date.now()+1600;choose(r.tab);}
          if(action!=="scroll")accept(r);
        }
        return r;
      }catch{if(live())explain(messages.unavailable);}
      finally{
        if(action==="open")newTab.removeAttribute("aria-busy");
        if(nav&&navigation===id){navigation=null;clearTimeout(navTimer);if(active())render();}
        if(!stream&&active())schedule(0);
      }
    }
    let nextPaint=0,queuedFrame,expire,validated=false;
    function dropFrame(){
      cancelAnimationFrame(nextPaint);nextPaint=0;
      queuedFrame?.image.close?.();queuedFrame=null;
    }
    function present(){
      nextPaint=0;
      const {image,valid,version,layout}=queuedFrame;
      queuedFrame=null;
      try{
        if(!valid())return;
        const p=current(),size=viewport();
        const first=!validated||showing!==version||shownLayout!==layout;
        if(p?.width&&size.width&&(p.dpr!==size.dpr||
          Math.abs(p.height-Math.round(size.height*p.width/size.width))>1)){
          validated=false;canvas.style.pointerEvents="none";schedule(0);return;
        }
        const width=image.displayWidth||image.width,height=image.displayHeight||image.height;
        if(canvas.width!==width||canvas.height!==height){
          canvas.width=width;canvas.height=height;
          frame.style.aspectRatio=width+" / "+height;
        }
        canvas.getContext("2d",{alpha:false,desynchronized:displayHz()>100}).drawImage(image,0,0);
        paintNo++;
        if(feedback.dataset.frame==="waiting"){delete feedback.dataset.frame;clearFeedback();}
        paintedUrl=current()?.url;
        showing=version;shownLayout=layout;frame.hidden=false;
        if(!navigation&&!current()?.loading&&controls.classList.contains("ce-loading")){
          controls.classList.remove("ce-loading");controls.setAttribute("aria-busy","false");
        }
        validated=true;failures=0;canvas.style.pointerEvents="";
        if(!stream&&idle===0&&moving<=Date.now()&&!first)preconnect(p);
        if(!stream&&!p.dialog&&(first||moving>Date.now())){
          startStream(p);
          if(first&&stream)moving=Math.max(moving,Date.now()+520);
        }
        if(focusRect&&focusPage&&zoom>1){
          const scale=screen.clientWidth*zoom/current().width;
          const top=focusRect.top*scale+panY,bottom=top+focusRect.height*scale;
          if(top<0)panY-=top;
          else if(bottom>screen.clientHeight)panY+=screen.clientHeight-bottom;
          transform();
        }
        focusRect=null;
      }finally{image.close?.();}
    }
    let stream,blockedUntil=0,warm,failures=0,health;
    function cancelFrame(){
      const job=inflight;
      inflight=null;
      job?.abort();
    }
    function bounded(task,ms,signal){
      return new Promise((resolve,reject)=>{
        let done=false;
        const timeout=setTimeout(cancel,ms);
        function finish(){
          done=true;clearTimeout(timeout);signal?.removeEventListener("abort",cancel);
        }
        function cancel(){finish();reject(Error("Frame expired"));}
        signal?.addEventListener("abort",cancel,{once:true});
        task.then(v=>{
          if(done){v?.close?.();return;}
          finish();resolve(v);
        },err=>{finish();reject(err);});
        if(signal?.aborted)cancel();
      });
    }
    function reconnect(){
      setPicking(false);
      cancelFrame();cool();endStream();dropFrame();canvas.onpointercancel();
      epoch++;watch();blockedUntil=0;previous="";idle=0;
      validated=false;canvas.style.pointerEvents="none";
      const p=current();
      if(p)void bounded(request({...target(p),action:"reconnect"}),1100).catch(()=>{});
      schedule(0);
    }
    function cool(){
      if(!warm)return;
      clearTimeout(warm.timer);warm.ws.close();warm.control?.close();warm=null;
    }
    function preconnect(p){
      if(warm||stream||!active()||!popup.hidden||!p||p.dialog||!window.WebSocket||
         !window.createImageBitmap||location.protocol!=="http:"||Date.now()<blockedUntil)return;
      const url="ws://"+location.host+"/ws/browser";
      try{
        const pair=warm={ws:new WebSocket(url)};
        pair.control=new WebSocket(url);
        pair.timer=setTimeout(cool,6000);
        pair.ws.onclose=()=>{if(warm===pair)cool();};
      }catch{cool();}
    }
    async function monitor(){
      if(!active())return;
      const seq=revision,view=epoch;
      try{
        if(current()&&popup.hidden&&(stream||inflight||idle||watching())){
          const reply=await bounded(request({action:"list"}),1200);
          if(active()&&seq===revision&&view===epoch&&popup.hidden){
            const prev=current();
            const next=reply.tabs?.find(x=>x.tab===selected);
            if(!next||!prev||prev.canBack!==next.canBack||prev.canForward!==next.canForward||prev.loading!==next.loading||prev.failed!==next.failed||prev.dialog?.message!==next.dialog?.message||
               prev.url!==next.url||prev.title!==next.title||prev.controlRevision!==next.controlRevision||prev?.version!==next.version||
               prev?.layout!==next.layout||prev?.last?.time!==next.last?.time||
               reply.tabs?.length!==items.length||next?.active?.time!==prev?.active?.time){
              cancelFrame();endStream();accept(reply);moving=Date.now()+420;schedule(0);
            }
          }
        }
      }catch{/* Keep polling independently of the frame transport. */}
      finally{if(active()&&view===epoch)health=setTimeout(monitor,stream||watching()?320:550);}
    }
    function watch(){
      clearTimeout(health);
      if(active()&&!positionBrowser){measureRate();health=setTimeout(monitor,320);}
    }
    function endStream(){
      const s=stream;
      if(!s)return;
      s.pending=null;
      stream=null;
      clearTimeout(s.timeout);clearTimeout(s.settle);
      s.control?.close();s.ack?.(false);
      s.ws.close();
      schedule(0);
    }
    function settleStream(){
      if(!stream)return;
      clearTimeout(stream.settle);
      stream.settle=setTimeout(()=>{
        if(gesture?.drag||animation||scrolling||scrollTarget||moving>Date.now())settleStream();
        else endStream();
      },Math.max(60,moving-Date.now()));
    }
    function unchanged(last,bytes){
      if(last?.length!==bytes.length)return false;
      for(let i=0;i<bytes.length;i++)if(last[i]!==bytes[i])return false;
      return true;
    }
    function connectControl(s,socket){
      if(stream!==s||s.control)return;
      try{
        const control=s.control=socket||new WebSocket("ws://"+location.host+"/ws/browser");
        control.onmessage=e=>{
          if(s.control!==control)return;
          try{s.ack?.(e.data==="ok"?true:JSON.parse(e.data));}catch{s.ack?.(false);}
        };
        control.onclose=()=>{
          if(s.control!==control)return;
          s.control=null;
          s.ack?.(false);
        };
      }catch{s.control=null;}
    }
    function startStream(p){
      if(stream||Date.now()<blockedUntil||!window.WebSocket||!window.createImageBitmap||
        location.protocol!=="http:"||!Number.isInteger(p.layout))return;
      cancelFrame();
      const pair=warm;warm=null;clearTimeout(pair?.timer);
      let ws;
      try{ws=pair?.ws.readyState<=1?pair.ws:new WebSocket("ws://"+location.host+"/ws/browser");}
      catch{blockedUntil=Date.now()+3000;return;}
      ws.binaryType="arraybuffer";
      const serial=++revision,view=epoch;
      previous="";
      const s=stream={ws};
      connectControl(s,pair?.control?.readyState<=1?pair.control:null);
      clearTimeout(timer);dropFrame();
      const valid=()=>active()&&epoch===view&&serial===revision&&popup.hidden&&
        current()?.version===p.version&&current()?.layout===p.layout;
      const fail=()=>{
        if(stream!==s)return;
        blockedUntil=Date.now()+3000;
        endStream();
      };
      function pull(){
        clearTimeout(s.timeout);
        if(!valid())return endStream();
        s.timeout=setTimeout(fail,1500);
        ws.send(JSON.stringify({action:"frame",...target(p),layout:p.layout,refreshHz:displayHz()}));
      }
      // Decode directly from the socket buffer when WebCodecs is available.
      // Keep the buffer for duplicate detection until a different frame arrives.
      let useCodec=typeof window.ImageDecoder==="function";
      async function bitmap(data){
        if(useCodec){
          let decoder;
          try{
            decoder=new ImageDecoder({data,type:"image/jpeg"});
            const result=await decoder.decode();
            return result.image;
          }catch(err){
            if(stream!==s)throw err;
            useCodec=false;
          }finally{decoder?.close();}
        }
        return createImageBitmap(new Blob([data],{type:"image/jpeg"}));
      }
      async function decode(data){
        s.decoding=true;
        try{
          const image=await bounded(bitmap(data),900);
          if(!valid()||stream!==s){image.close();return;}
          queuedFrame?.image.close?.();
          queuedFrame={image,valid,version:p.version,layout:p.layout};
          if(!nextPaint)nextPaint=requestAnimationFrame(present);
        }catch{fail();}
        finally{
          s.decoding=false;
          if(s.pending&&stream===s){
            const next=s.pending;s.pending=null;pull();void decode(next);
          }
        }
      }
      s.timeout=setTimeout(fail,1500);
      ws.onclose=ws.onerror=fail;
      // One request can wait in Chromium while the previous frame crosses the socket.
      ws.onopen=()=>{if(stream===s){pull();pull();}};
      ws.onmessage=({data})=>{
        if(stream!==s)return;
        if(!valid())return endStream();
        if(data==="idle")return pull();
        clearTimeout(s.timeout);
        // Equal length is common for animations. Compare the actual compressed bytes.
        const bytes=new Uint8Array(data);
        if(unchanged(s.last,bytes))return pull();
        s.last=bytes;
        moving=Date.now()+520;
        if(s.decoding){
          if(s.pending)pull();
          s.pending=data;return;
        }
        pull();void decode(data);
      };
      if(ws.readyState===1)ws.onopen();
      settleStream();
    }
    function schedule(delay){
      clearTimeout(timer);
      if(!stream&&active()&&popup.hidden)timer=setTimeout(pump,delay);
    }
    async function pump(){
      if(newTab.hasAttribute("aria-busy"))return;
      if(positionBrowser){
        if(!active()||!popup.hidden)return;
        const serial=revision,view=epoch;
        try{
          const reply=await bounded(request({action:"list"}),3500);
          if(active()&&serial===revision&&view===epoch&&popup.hidden)accept(reply);
        }catch{if(!current()){state="unavailable";render();}}
        finally{if(active()&&view===epoch&&serial===revision)schedule(current()?.loading?140:current()?.writer?220:550);}
        return;
      }
      if(stream||inflight||!active()||!popup.hidden)return;
      const job=inflight=new AbortController();
      const fetchFrame=data=>bounded(request(data,job.signal),data.action==="frame"?2800:1800,job.signal);
      const serial=revision,view=epoch,p=current();
      const capture=p&&!p.sleeping&&p.url!=="about:blank"&&!p.dialog&&!p.failed;
      let delay=capture?12:p?.loading?90:1100;
      try{
        const size=viewport();
        if(p&&!p.sleeping&&!p.dialog&&size.width&&p.width&&p.height){
          const expected=p.mode==="desktop"||p.mode==="custom"&&p.width===1280?1280:size.width;
          if(p.dpr!==size.dpr||p.width!==expected||Math.abs(p.height-Math.round(size.height*expected/size.width))>1){
            if(Date.now()<resizeUntil){delay=resizeUntil-Date.now();return;}
            validated=false;canvas.style.pointerEvents="none";dropFrame();
            const resize=await fetchFrame({...target(p),action:"resize",...size});
            if(active()&&epoch===view&&serial===revision&&!resize.error){focusRect=resize.focusRect;accept(resize);return;}
          }
        }
        const sharp=!gesture&&!scrolling&&!animation&&Date.now()>moving;
        const motion=!sharp&&!!(gesture?.drag||scrolling||animation||moving>Date.now());
        const r=await fetchFrame(capture?{action:"frame",binary:!!window.createImageBitmap,sharp,motion,keepWarm:Date.now()-moving<700,...target(p)}:{action:"list"});
        if(!active()||epoch!==view||serial!==revision||!popup.hidden)return;
        if(r.error){
          if(r.error!=="stale")throw Error("Frame unavailable");
          const list=await fetchFrame({action:"list"});
          if(active()&&epoch===view&&serial===revision)accept(list);
          return;
        }
        const incoming=r.tabs?.find(v=>v.tab===selected);
        if(!motion||!p||p.loading||p.controlRevision!==incoming?.controlRevision||incoming?.version!==p.version||incoming?.layout!==p.layout)accept(r);
        if(current()?.failed||current()?.dialog||!r.image||current()?.version!==p.version||current()?.layout!==p.layout)return;
        delay=0;
        if(sharp)delay=p.loading?90:180;
        const valid=()=>active()&&epoch===view&&serial===revision&&popup.hidden&&current()?.version===p.version&&current()?.layout===p.layout;
        const same=validated&&showing===p.version&&shownLayout===p.layout;
        const binary=r.image instanceof Blob;
        const sample=sharp&&binary?new Uint8Array(await bounded(r.image.arrayBuffer(),1100,job.signal)):r.image;
        if(!valid())return;
        if(sharp&&same&&previous&&(binary?unchanged(previous,sample):previous===sample)){
          if(!p.loading)delay=Math.min(1050,240+180*idle++);
          return;
        }
        idle=0;
        let image;
        if(binary)image=await bounded(createImageBitmap(r.image),1100,job.signal);
        else{
          image=new Image();
          image.src="data:"+(r.mime||"image/jpeg")+";base64,"+r.image;
          await bounded(image.decode(),1100,job.signal);
        }
        if(!valid()){image.close?.();return;}
        if(sharp&&same&&previous)moving=Date.now()+520;
        previous=sharp?sample:"";
        queuedFrame?.image.close?.();
        queuedFrame={image,valid,version:p.version,layout:p.layout};
        if(!nextPaint)nextPaint=requestAnimationFrame(present);
      }catch{
        if(job!==inflight)return;
        job.abort();previous="";marker.hidden=true;
        failures++;delay=failures<3?150:900;
        if(failures===2&&p){explain(t("画面同步中","Syncing display"));feedback.dataset.frame="waiting";reconnect();return;}
        if(failures>2&&p)explain(t("页面未响应","Page not responding"));
        if(!state){state="unavailable";render();}
      }
      finally{
        if(inflight!==job)return;
        inflight=null;
        if(active())schedule(serial!==revision?0:delay>=180&&delay<=1100&&Date.now()<moving?0:delay);
      }
    }
    const labelFor=g=>g.all?t("全部 AI","All AI"):g.project?t("项目 · ","Project · ")+(g.label||"").split("/").pop():g.label||who(g.threadId);
    function shareSheet(){
      const p=current();
      if(!p)return;
      const track=check(t("跟随 AI 操作","Follow activity"),follow);
      track.box.onchange=()=>{follow=track.box.checked;persist({follow});};
      function permissions(scope,id,name){
        const existing=p.grants.find(g=>scope==="all"?g.all:scope==="project"?g.project&&g.threadId===id:g.key===id);
        const write=check(t("允许操作","Control"),existing?(existing.write||p.paused===existing.key):library.write!==false);
        const debug=check(t("调试信息","Diagnostics"),existing?!!existing.debug:library.debug!==false);
        const every=check(t("全部现有标签","All open tabs"));
        const confirm=btn(t("确认共享","Share"),async()=>{
          confirm.disabled=true;
          const slots=every.box.checked?[...items]:[p];
          let ok=0;
          for(const slot of slots){
            if(!active()||popup.hidden)break;
            if(await send("share",{threadId:id,all:scope==="all",project:scope==="project",write:write.box.checked,debug:debug.box.checked},slot))ok++;
          }
          if(ok)persist({write:write.box.checked,debug:debug.box.checked});
          if(ok)notify(t("已共享 ","Shared ")+ok+"/"+slots.length+" · "+name);
          if(!popup.hidden)shareSheet();
        });
        sheet(name,el("small","",scope==="thread"?t("对话及子代理可查看此页和书签","Chat and child agents can view this tab and bookmarks"):t("可查看此页和书签","View this tab and bookmarks")),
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
      const activeGrants=p.grants.map(g=>line(el("span","",(g.project?g.label:labelFor(g))+(g.threadId&&!g.all?" · "+g.threadId.slice(-6):"")+(g.write?t(" · 可操作"," · Control"):t(" · 只读"," · Read"))+
        (g.debug?t(" · 调试"," · Debug"):"")),btn(t("撤回","Revoke"),async()=>{if(await send("revoke",{key:g.key},p))shareSheet();})));
      const reset=btn(t("清除浏览数据","Clear site data"),()=>{
        sheet(t("关闭全部标签，清除 Cookie、缓存和已打开网站的数据？","Clear tabs and sign-ins?"),
          btn(t("取消","Cancel"),shareSheet),btn(t("确认清除","Clear"),async()=>{if(await send("clear")){persist({sites:[]});dismiss();}}));
      });
      sheet(p.tab+" · "+t("共享","Sharing"),...activeGrants,
        btn(t("当前账号全部 AI","All AI on this account"),()=>permissions("all","",t("全部 AI","All AI"))),
        line(btn(t("选择项目","Project"),()=>chooseScope(true)),btn(t("选择对话","Chat"),()=>chooseScope(false))),
        track.label,...(p.grants.length?[btn(t("停止共享此标签","Stop sharing"),async()=>{await send("revoke",{},p);dismiss();})]:[]),reset);
    }
    function preview(p,e,crop,token){
      if(token!==pickToken||!active()||current()?.tab!==p.tab||current()?.version!==p.version||!popup.hidden)return;
      if(!e)return notify(t("请选择可见文字或控件","Select visible text or a control"));
      const x=Math.max(0,e.left),y=Math.max(0,e.top),w=Math.min(p.width,e.left+e.width)-x,h=Math.min(p.height,e.top+e.height)-y;
      mark(p,x,y,w,h);
      const text=el("textarea");
      const id=thread();
      text.value=[p.tab,p.title,e.role||e.tag,e.type,e.name,e.text].filter(Boolean).join(" · ");
      const initial=text.value;
      if(positionBrowser&&crop){
        const source=new Image();
        source.onload=()=>{
          if(token!==pickToken||current()?.version!==p.version||!active())return;
          canvas.width=source.width;canvas.height=source.height;
          canvas.getContext("2d").drawImage(source,0,0);
          preview(p,e,null,token);
        };
        source.onerror=()=>preview(p,e,null,token);
        source.src="data:image/png;base64,"+crop;
        return;
      }
      const image=el("canvas","ce-b-crop"),s=canvas.width/p.width;
      image.width=Math.max(1,w*s);image.height=Math.max(1,h*s);
      image.getContext("2d").drawImage(canvas,x*s,y*s,w*s,h*s,0,0,image.width,image.height);
      const screenshot=check(t("附带局部截图","Attach crop"));
      const add=btn(t("添加到对话","Add to chat"),async()=>{
        add.disabled=true;
        try{
          const data=screenshot.box.checked?image.toDataURL("image/png").split(",")[1]:null;
          let quote=text.value+"\n"+JSON.stringify({tab:p.tab,version:p.version,ref:e.ref,frameId:e.frameId,selector:e.selector}),crop;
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
      const copy=btn(t("复制","Copy"),async()=>{
        const chosen=text.value.slice(text.selectionStart,text.selectionEnd);
        const content=chosen||(text.value===initial?e.text||e.name||initial:text.value);
        try{
          await navigator.clipboard.writeText(content);
          copy.textContent=t("已复制","Copied");
        }catch{
          const field=el("textarea");
          field.value=content;popup.append(field);
          field.select();
          try{
            if(!document.execCommand?.("copy"))throw Error();
            copy.textContent=t("已复制","Copied");
          }catch{notify(t("复制失败，请长按文字复制","Long press the text to copy"));}
          finally{field.remove();}
        }
      });
      sheet(t("引用网页元素","Quote element"),image,text,screenshot.label,line(copy,add));
    }
    function transform(){
      panX=Math.max((1-zoom)*screen.clientWidth,Math.min(0,panX));
      panY=Math.max((1-zoom)*screen.clientHeight,Math.min(0,panY));
      frame.style.transform="translate("+panX+"px,"+panY+"px) scale("+zoom+")";
      if(modeKey)views.set(modeKey,{zoom,panX,panY});
    }
    function restoreView(p){
      const key=p.tab+"/"+p.mode;
      if(modeKey===key)return;
      modeKey=key;({zoom=1,panX=0,panY=0}=views.get(key)||{});transform();
    }
    function scaleAt(scale,x=screen.clientWidth/2,y=screen.clientHeight/2){
      const next=Math.max(1,Math.min(Math.max(5,(current()?.width||0)/screen.clientWidth),scale));
      panX=x-(x-panX)*next/zoom;panY=y-(y-panY)*next/zoom;zoom=next;transform();
    }
    let fullHeight=0;
    if(window.ResizeObserver)new ResizeObserver(()=>{
      if(positionBrowser){reposition();return;}
      cancelFrame();endStream();dropFrame();canvas.onpointercancel();epoch++;watch();
      marker.hidden=true;validated=false;canvas.style.pointerEvents="none";
      resizeUntil=Date.now()+90;
      transform();schedule(0);
    }).observe(screen);
    if(window.ResizeObserver)new ResizeObserver(()=>{
      const h=host.clientHeight;
      if(!focusPage)fullHeight=h;
      host.classList.toggle("ce-b-typing",!!focusPage&&h<fullHeight-72);
    }).observe(host);
    const points=new Map();
    const gap=()=>{const [a,b]=[...points.values()];return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));};
    let scrolling=false,scrollTarget;
    async function wheel(q){
      const s=stream;
      if(watching()||current()?.controlRevision!==q.p.controlRevision)return false;
      if(s&&!s.control)connectControl(s);
      if(s?.control?.readyState!==1){
        try{
          const res=await bounded(request({...target(q.p),action:"scroll",...q.data}),2200);
          return res.error?false:res.scroll||false;
        }catch{return false;}
      }
      const socket=s.control;
      return new Promise(resolve=>{
        const timer=setTimeout(()=>{socket.close();s.ack?.(false);},2200);
        s.ack=ok=>{clearTimeout(timer);s.ack=null;resolve(ok);};
        try{socket.send(JSON.stringify({action:"scroll",...target(q.p),...q.data}));}
        catch{s.ack(false);}
      });
    }
    function reportMotion(q,result){
      const g=q.owner,p=current();
      if(!active()||g.id!==gestureId||g.view!==epoch||p?.tab!==q.p.tab||p?.version!==q.p.version||
        p.layout!==q.p.layout||p.controlRevision!==q.p.controlRevision||watching())return;
      if(!result||result.id!==g.id){
        g.failed=true;stopMotion();
        explain(t("控制连接中断，操作结果未确认","Control disconnected. Action not confirmed"));
        if(stream&&!stream.control)connectControl(stream);
        return;
      }
      if(result.status==="pending")return;
      if(result.status==="boundary")return explain(t("已到页面边缘","Scroll limit reached"),false);
      if(result.status==="unchanged")return explain(t("网页没有滚动","Page did not scroll"),false);
      clearFeedback();
      if(paintNo!==g.startPaint)return;
      const last=paintNo;
      clearTimeout(staleTimer);
      staleTimer=setTimeout(()=>{
        if(g.id!==gestureId||g.view!==epoch||!active()||!popup.hidden||current()?.version!==q.p.version||
           current()?.layout!==q.p.layout||paintNo!==last)return;
        explain(t("画面同步中","Syncing display"));feedback.dataset.frame="waiting";
        reconnect();
      },520);
    }
    async function flush(){
      if(scrolling)return;
      scrolling=true;
      try{
        while(scrollTarget&&active()) {
          const q=scrollTarget;scrollTarget=null;
          if(current()?.version!==q.p.version||current()?.layout!==q.p.layout)break;
          if(q.owner.id!==gestureId||q.owner.failed)continue;
          const result=await wheel(q);
          reportMotion(q,result);
        }
      }finally{scrolling=false;}
    }
    canvas.onpointerdown=e=>{
      const p=current();
      if(!validated||!p||showing!==p.version||shownLayout!==p.layout||!popup.hidden)return;
      measureRate();
      canvas.setPointerCapture(e.pointerId);
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(points.size>1){
        if(gesture){
          if(gesture.sent&&!watching(p))scrollByPoint(gesture,0,0,true);
          const [a,b]=[...points.values()],rect=screen.getBoundingClientRect();
          gesture.focusX=(a.x+b.x)/2-rect.left;
          gesture.focusY=(a.y+b.y)/2-rect.top;
          gesture.pinch=gap();gesture.zoom=zoom;
        }
        return;
      }
      const r=canvas.getBoundingClientRect();
      const stopped=!!animation;
      if(stopped){endStream();revision++;dropFrame();}
      stopMotion();
      clearTimeout(staleTimer);clearFeedback();
      gesture={p,id:++gestureId,view:epoch,startPaint:paintNo,x:e.clientX,y:e.clientY,r,stopped,at:performance.now(),vx:0,vy:0,
        anchor:{x:(e.clientX-r.left)*p.width/r.width,y:(e.clientY-r.top)*p.height/r.height}};
      quiet=Date.now()+1600;
      if(!watching(p)){moving=Date.now()+260;startStream(p);}
    };
    canvas.onpointermove=e=>{
      const g=gesture;
      if(!points.has(e.pointerId)||!g||current()?.version!==g.p.version)return;
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(g.pinch){
        if(points.size===2){
          const [a,b]=[...points.values()],rect=screen.getBoundingClientRect();
          const x=(a.x+b.x)/2-rect.left,y=(a.y+b.y)/2-rect.top;
          panX+=x-g.focusX;panY+=y-g.focusY;
          scaleAt(g.zoom*gap()/g.pinch,x,y);
          g.focusX=x;g.focusY=y;
        }
        return;
      }
      if(watching()){
        if(!g.drag&&Math.hypot(g.x-e.clientX,g.y-e.clientY)<6)return;
        g.drag=true;
        if(zoom>1){
          panX+=e.clientX-g.x;panY+=e.clientY-g.y;transform();
        }
        g.x=e.clientX;g.y=e.clientY;
        return;
      }
      let dx=g.x-e.clientX,dy=g.y-e.clientY;
      if(!g.drag&&Math.hypot(dx,dy)<6)return;
      g.drag=true;g.x=e.clientX;g.y=e.clientY;
      const now=performance.now(),dt=Math.max(displayHz()>125?1000/displayHz():8,now-g.at);
      g.at=now;
      g.vx=.6*g.vx+.4*dx/dt;g.vy=.6*g.vy+.4*dy/dt;
      scrollByPoint(g,dx,dy);
    };
    function scrollByPoint(g,dx,dy,end=false){
      if(g.failed||g.id!==gestureId||g.view!==epoch)return;
      moving=Date.now()+260;
      if(!end&&zoom>1){
        const x=panX,y=panY;
        panX-=dx;panY-=dy;transform();dx-=x-panX;dy-=y-panY;
        if(Math.abs(dx)+Math.abs(dy)<.5)return;
      }
      g.sent=true;
      const prev=scrollTarget?.owner===g?scrollTarget.data:{};
      scrollTarget={op:"scroll",p:g.p,owner:g,data:{...g.anchor,stream:true,layout:g.p.layout,
        gesture:g.id,phase:end?"end":"move",delta:(prev.delta||0)+dy*g.p.height/g.r.height,
        horizontal:(prev.horizontal||0)+dx*g.p.width/g.r.width}};
      startStream(g.p);
      void flush();
    };
    function stopMotion(){
      if(animation)cancelAnimationFrame(animation);
      animation=0;scrollTarget=null;
    }
    function coast(g){
      let last=performance.now();
      if(!g.sent||g.failed)return;
      if(g.p.mode!=="desktop"||last-g.at>90||Math.hypot(g.vx,g.vy)<.14)return scrollByPoint(g,0,0,true);
      function step(now){
        animation=0;
        if(!active()||!popup.hidden||gesture||current()?.version!==g.p.version||current().layout!==g.p.layout)return;
        const dt=Math.max(.1,Math.min(36,now-last)),decay=Math.exp(-dt/240);
        last=now;g.vx*=decay;g.vy*=decay;
        scrollByPoint(g,dt*g.vx,dt*g.vy);
        if(Math.hypot(g.vx,g.vy)>.04)animation=requestAnimationFrame(step);
        else scrollByPoint(g,0,0,true);
      }
      animation=requestAnimationFrame(step);
    }
    canvas.onpointercancel=()=>{gestureId++;points.clear();gesture=null;stopMotion();};
    canvas.onpointerup=e=>{
      points.delete(e.pointerId);
      const g=gesture;
      if(!points.size)gesture=null;
      if(!g||g.pinch||current()?.version!==g.p.version||current().layout!==g.p.layout)return;
      if(watching()&&(!picking||g.drag))return;
      if(g.drag){coast(g);return;}
      if(g.stopped)return;
      const coords={x:(g.x-g.r.left)*g.p.width/g.r.width,y:(g.y-g.r.top)*g.p.height/g.r.height};
      if(picking)pickAt(coords,g.p);
      else {
        const ticket=++focusTicket;
        void send("click",coords,g.p).then(r=>{
          if(ticket!==focusTicket||!active()||current()?.version!==g.p.version||!popup.hidden)return;
          if(r?.editable&&!watching()){
            focusPage=g.p;ime.focus({preventScroll:true});
            window.__cePageKeyboard?.();
          }else ime.blur();
        });
      }
    };
    function update(){
      panelEpoch++;
      cancelTabHold();
      setPicking(false);
      resetFeedback();cancelAnimationFrame(rateSample);rateSample=0;measuredHz=0;
      cancelFrame();cool();endStream();clearTimeout(timer);clearTimeout(expire);epoch++;watch();
      dropFrame();validated=false;canvas.style.pointerEvents="none";
      if(!active()){
        mount();
        window.__ceClearSelection?.(host);
        canvas.onpointercancel();
        // Keep just this tab's last surface during a short round trip. Never accept stale input.
        expire=setTimeout(()=>{
          if(active())return;
          frame.hidden=true;previous=showing="";canvas.width=canvas.height=1;
        },15000);
        if(!visible)setFull(false);
        ime.blur();
        dismiss();return;
      }
      render();revealTab();schedule(0);
    }
    document.addEventListener("visibilitychange",update);
    window.addEventListener("ce:display-rate",measureRate);
    return {reposition,visible(value){if(visible!==value){visible=value;update();}},
      back(){
        if(!visible)return false;
        if(!popup.hidden){outside();return true;}
        if(picking){setPicking(false);return true;}
        if(document.activeElement===ime){ime.blur();return true;}
        if(panel.classList.contains("ce-browser-full")){setFull(false);return true;}
        return false;
      }};
  };
})();
