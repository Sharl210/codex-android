// Injected in k557 next to rw. rg resolves a search unit inside a virtual turn.
function CeOutline({thread,items,scroll,hold,onBookmarkChange,onRevealItem,onPreviewItem}) {
  const h=c.createElement, portal=n("vuOj").createPortal;
  const zh=(window.__CE_HOST_LOCALE__ || document.documentElement.lang || navigator.language).startsWith("zh");
  const tr=(a,b)=>zh?a:b;
  const [view,setView]=c.useState(null), [current,highlight]=c.useState(null);
  const [pending,setPending]=c.useState(false), [notice,setNotice]=c.useState("");
  const [origin,setOrigin]=c.useState(null), operation=c.useRef(null);
  const [active,show]=c.useState(false);
  const panel=c.useRef(null), finger=c.useRef(null), rail=c.useRef(null);
  const canSave=T.y(ri.ceReady);
  const [saving,setSaving]=c.useState(null);
  const [screen,setScreen]=c.useState(()=>window.visualViewport?.height||innerHeight);
  const idle=c.useRef(0);
  const brighten=()=>{
    clearTimeout(idle.current);
    rail.current?.classList.add("ce-reading");
    idle.current=setTimeout(()=>{if(!finger.current)rail.current?.classList.remove("ce-reading");},3000);
  };
  const stopWheel=(cancel=false)=>{
    const state=finger.current;
    finger.current=null;
    clearTimeout(state?.timer);
    if (state && cancel) setView(null);
    if (state) brighten();
  };
  c.useEffect(()=>{
    const resize=()=>setScreen(window.visualViewport?.height||innerHeight);
    const reset=()=>stopWheel(true);
    window.addEventListener("resize",resize);
    window.visualViewport?.addEventListener("resize",resize);
    document.addEventListener("visibilitychange",reset);
    return ()=>{
      window.removeEventListener("resize",resize);
      window.visualViewport?.removeEventListener("resize",resize);
      document.removeEventListener("visibilitychange",reset);
      clearTimeout(finger.current?.timer);
      clearTimeout(idle.current);
      finger.current=null;
    };
  },[]);
  c.useEffect(()=>{
    if (!saving) return;
    const match=items.find(item=>(item.bookmarkId??item.id)===saving.id);
    if (match && !!match.isBookmarked===saving.value) {setSaving(null);return;}
    const timer=setTimeout(()=>{
      setSaving(null);
      setNotice(tr("书签未保存，请重试","Bookmark was not saved. Try again."));
    },2000);
    return ()=>clearTimeout(timer);
  },[items,saving]);
  const index=c.useMemo(()=>new Map(items.map((item,i)=>[item.id,i])),[items]);
  const close=()=>{search("");operation.current?.abort();setPending(false);setView(null);setNotice("");};
  const local=()=>document.getElementById("root")?.dataset.ceActiveThread===thread;
  const list=view==="all" || view==="saved";
  const [query,search]=c.useState(""), [retry,reload]=c.useState(0);
  const [history,receive]=c.useState(null);
  const term=query.trim().toLocaleLowerCase();
  const sparse=items.some(item=>item.isLoaded===false);
  const scan=active && list && !!term && sparse;
  c.useEffect(()=>{
    if (!scan) {receive(null);return;}
    let cancelled=false;
    const timer=setTimeout(async()=>{
      const turns=new Map(),seen=new Set();
      try {
        let cursor;
        do {
          if (seen.has(cursor)) throw Error();
          seen.add(cursor);
          const page=await window.__ceSideRequest("thread/turns/list",{
            threadId:thread,limit:24,cursor,sortDirection:"desc",itemsView:"full"
          });
          if (cancelled || !local()) return;
          for (const turn of page.data) {
            turns.set(turn.id,turn.items.filter(v=>v.type==="userMessage").map(v=>({
              id:v.id,text:v.content.filter(part=>part.type==="text").map(part=>part.text).join("\n")
            })));
          }
          cursor=page.nextCursor;
        } while(cursor);
        receive({turns});
      } catch {
        if (!cancelled) receive({failed:true});
      }
    },180);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[scan,thread,retry]);
  const full=c.useMemo(()=>{
    const map=new Map(),counts=new Map();
    for (const item of items) {
      const i=counts.get(item.turnKey)||0;
      counts.set(item.turnKey,i+1);
      if (item.isLoaded!==false) continue;
      const messages=history?.turns?.get(item.turnKey);
      const match=messages?.find(v=>v.id && item.bookmarkId?.endsWith(":"+v.id)) || messages?.[i];
      if (match) map.set(item.id,match.text);
    }
    return map;
  },[items,history]);
  const searching=scan && !history;
  const incomplete=scan && history && (history.failed || items.some(i=>i.isLoaded===false && !full.has(i.id)));
  const text=item=>full.get(item.id) ?? item.getLabel() ?? "";
  const excerpt=item=>{
    const value=text(item);
    const at=value.toLocaleLowerCase().indexOf(term);
    return term && at>22 ? "…"+value.slice(at-18,at+100) : (value.trim() || label(item)).slice(0,160);
  };
  const preview=view?.id!=null?items[index.get(view.id)]:null;
  const ready=item=>item.bookmarkId!=null || (!("bookmarkId" in item) && item.isLoaded!==false && !!item.id);
  const marked=item=>saving && saving.id===(item.bookmarkId??item.id)?saving.value:!!item.isBookmarked;
  const toggle=item=>{
    if (!local() || saving) return;
    if (!canSave || !ready(item)) {
      setNotice(tr("提问或账号信息尚未就绪，请稍后重试","Waiting for message or account. Try again shortly."));
      if (!ready(item)) Promise.resolve(onPreviewItem?.(item)).catch(()=>setNotice(tr("载入失败，请重试","Unable to load. Retry.")));
      return;
    }
    const value=!item.isBookmarked;
    const failed=()=>{setSaving(null);setNotice(tr("书签未保存，请重试","Bookmark failed. Try again."));};
    setSaving({id:item.bookmarkId??item.id,value});
    try {Promise.resolve(onBookmarkChange(item,value)).catch(failed);} catch {failed();}
  };
  const label=item=>item.getLabel()?.trim() || (item.previewState==="unavailable"?
    tr("无法加载预览","Preview unavailable"):!ready(item)?tr("加载提问…","Loading…"):tr("附件消息","Attachment"));
  const bookmark=item=>tr(marked(item)?"移除书签":"添加书签",marked(item)?"Remove bookmark":"Bookmark");
  c.useLayoutEffect(()=>{
    const root=document.getElementById("root");
    const sync=()=>show(local());
    const observer=new MutationObserver(sync);
    observer.observe(root,{attributes:true,attributeFilter:["data-ce-active-thread"]});
    sync();
    return ()=>{observer.disconnect();operation.current?.abort();};
  },[thread]);
  c.useLayoutEffect(()=>{
    if (!active) {close();setOrigin(null);return;}
    const open=()=>{if(list) close();else {search("");setView("all");}return true;};
    const back=()=>{if (!view && !pending) return false;close();return true;};
    const outside=e=>{
      if (!e.target.closest(".ce-outline,[data-ce-outline-title]")) back();
    };
    const escape=e=>{if (e.key==="Escape" && back()) {e.preventDefault();e.stopPropagation();}};
    window.__ceOpenOutline=open;
    window.__ceOutlineBack=back;
    document.body.classList.add("ce-has-outline");
    document.addEventListener("pointerdown",outside,true);
    document.addEventListener("keydown",escape,true);
    return ()=>{
      document.removeEventListener("pointerdown",outside,true);
      document.removeEventListener("keydown",escape,true);
      if (window.__ceOpenOutline===open) {
        delete window.__ceOpenOutline;
        delete window.__ceOutlineBack;
        document.body.classList.remove("ce-has-outline");
      }
    };
  },[active,view,pending]);
  c.useEffect(()=>{
    if (!active) return;
    let frame, root, disposed=false;
    const scrolled=()=>{brighten();schedule();};
    const update=()=>{
      frame=0;
      const top=root.getBoundingClientRect().top+64;
      let last,first;
      for (const el of root.querySelectorAll("[data-content-search-unit-key]")) {
        const id=el.dataset.contentSearchUnitKey;
        if (!index.has(id)) continue;
        first??=id;
        if (el.getBoundingClientRect().top<=top) last=id;
      }
      if (last || first) highlight(last || first);
    };
    const schedule=()=>{if (!frame) frame=requestAnimationFrame(update);};
    const observer=new MutationObserver(schedule);
    const attach=()=>{
      if (disposed) return;
      root=scroll();
      if (!root) {frame=requestAnimationFrame(attach);return;}
      root.addEventListener("scroll",scrolled,{passive:true});
      observer.observe(root,{subtree:true,childList:true});
      update();
    };
    attach();
    return ()=>{
      disposed=true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      root?.removeEventListener("scroll",scrolled);
    };
  },[active,index,scroll]);
  c.useEffect(()=>{stopWheel(true);},[active,thread,items.length]);
  c.useEffect(()=>{
    if (!origin) return;
    const timer=setTimeout(()=>setOrigin(null),6000);
    return ()=>clearTimeout(timer);
  },[origin]);
  c.useEffect(()=>{
    if (!notice) return;
    const timer=setTimeout(()=>setNotice(""),3200);
    return ()=>clearTimeout(timer);
  },[notice]);
  c.useLayoutEffect(()=>{
    if (list) panel.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:"center"});
  },[view]);
  c.useEffect(()=>{
    if (!view || !onPreviewItem) return;
    const observer=new IntersectionObserver(entries=>{
      for (const {target,isIntersecting} of entries) if (isIntersecting) {
        const item=items[index.get(target.dataset.preview)];
        observer.unobserve(target);
        if (item && !ready(item) && item.previewState!=="unavailable") Promise.resolve(onPreviewItem(item)).catch(()=>setNotice(tr("无法加载提问","Cannot load message")));
      }
    });
    for (const el of panel.current?.querySelectorAll("[data-preview]") || []) observer.observe(el);
    return ()=>observer.disconnect();
  },[view,onPreviewItem,index]);
  if (!active) return null;
  async function jump(item,restore) {
    const root=scroll();
    if (!root || !local() || pending) return;
    const before={item:items[index.get(current)],top:root.scrollTop,
      delta:current?rg(root,current)?.getBoundingClientRect().top:null};
    operation.current?.abort();
    const job=new AbortController();
    operation.current=job;
    const valid=()=>!job.signal.aborted && local() && root.isConnected;
    setPending(true);
    setNotice("");
    try {
      hold();
      if (item) {
        let node=rg(root,item.id);
        if (!node) {
          const id=await onRevealItem(item,job.signal);
          if (!valid()) return;
          if (!id) throw Error();
          node=rg(root,id);
          const end=performance.now()+1800;
          while (!node && valid() && performance.now()<end) {
            await new Promise(requestAnimationFrame);
            node=rg(root,id);
          }
        }
        if (!valid()) return;
        if (!node) throw Error();
        node.scrollIntoView({block:"start",behavior:"instant"});
        if (restore && restore.delta!=null) root.scrollTop+=node.getBoundingClientRect().top-restore.delta;
        node.classList.add("ce-revealed");
        setTimeout(()=>node.classList.remove("ce-revealed"),1300);
      } else if (restore) root.scrollTop=restore.top;
      setView(null);
      search("");
      setOrigin(restore?null:before);
    } catch {
      if (valid()) setNotice(tr("无法定位这条提问，请重试","Message unavailable. Try again."));
    } finally {if (operation.current===job) setPending(false);}
  }
  const btn=(text,onClick,props={})=>h("button",{type:"button",onClick,...props},text);
  const row=item=>h("div",{key:item.id,className:"ce-outline-row","aria-current":item.id===current,
    "data-preview":item.id},
    btn(h("span",null,excerpt(item)),()=>jump(item),{className:"ce-jump",disabled:pending}),
    list && onBookmarkChange && btn(h("svg",{viewBox:"0 0 24 24",width:19,height:19,"aria-hidden":true},
      h("path",{d:"M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17L6 21Z",fill:marked(item)?"currentColor":"none",stroke:"currentColor",strokeWidth:1.7})),
      ()=>toggle(item),
      {className:"ce-save","aria-label":bookmark(item),"aria-pressed":marked(item),
        "aria-busy":!canSave||!ready(item)||saving?.id===(item.bookmarkId??item.id),disabled:!!saving}));
  const count=Math.min(items.length,Math.max(1,Math.floor(screen/54)));
  const selected=index.get(preview?.id??current)??0;
  const first=Math.min(Math.max(0,selected-Math.floor(count/2)),items.length-count);
  function point(d,i) {
    if (!local() || !items[i]) return;
    d.i=i;
    setView({id:items[i].id,y:Math.max(56,Math.min(screen-165,d.lastY-30))});
  }
  function step(d,delta) {
    const next=Math.max(0,Math.min(items.length-1,d.i+delta));
    if (next===d.i) return false;
    point(d,next);
    const now=performance.now();
    if (!d.tick || now-d.tick>=32) {
      d.tick=now;
      window.__ceOutlineTick?.(d.speed>.6);
    }
    return true;
  }
  function repeat(d) {
    clearTimeout(d.timer);
    if (!d.edge) return;
    d.timer=setTimeout(()=>{
      if (finger.current===d && local() && step(d,d.edge)) repeat(d);
    },Math.max(50,Math.round(340/(1+d.speed*3))));
  }
  function move(e) {
    const d=finger.current;
    if (!d || d.id!==e.pointerId) return;
    const dx=Math.abs(e.clientX-d.x),dy=Math.abs(e.clientY-d.y);
    if (!d.scrolling) {
      if (Math.max(dx,dy)<5) return;
      if (dx>=dy) {stopWheel(true);return;}
      d.scrolling=true;
      point(d,d.i);
    }
    const diff=d.lastY-e.clientY;
    const stamp=performance.now();
    d.speed=Math.min(3,d.speed*.35+.65*Math.abs(diff)/Math.max(8,stamp-d.time));
    d.lastY=e.clientY;
    d.time=stamp;
    if (diff*d.distance<0) d.distance=0;
    d.distance+=diff;
    const pitch=Math.max(6,20-8*d.speed);
    const delta=Math.trunc(d.distance/pitch);
    if (delta) {d.distance-=delta*pitch;step(d,delta);}
    const band=Math.min(28,d.rect.height/4);
    const edge=d.lastY<d.rect.top+band&&d.i<items.length-1?1:
      d.lastY>d.rect.bottom-band&&d.i>0?-1:0;
    if (edge!==d.edge) {d.edge=edge;repeat(d);}
  }
  const rows=items.filter(e=>(view!=="saved" || marked(e)) && (!term || text(e).toLocaleLowerCase().includes(term)));
  return portal(h("div",{className:"ce-outline"},
    items.length>0 && h("button",{ref:rail,type:"button",className:"ce-rail","aria-label":tr("对话目录","Conversation outline"),
      style:{height:Math.min(screen/3,Math.max(44,count*18))+"px",pointerEvents:list?"none":undefined},
      "data-top":first>0,"data-bottom":first+count<items.length,tabIndex:list?-1:0,
      onPointerDown:e=>{
        if (e.isPrimary===false || finger.current) {stopWheel(true);return;}
        const rect=e.currentTarget.getBoundingClientRect();
        const offset=Math.min(count-1,Math.max(0,Math.floor((e.clientY-rect.top)*count/rect.height)));
        finger.current={id:e.pointerId,x:e.clientX,y:e.clientY,lastY:e.clientY,i:first+offset,
          rect,speed:0,distance:0,time:performance.now(),edge:0};
        brighten();
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove:move,
      onPointerCancel:()=>stopWheel(true),
      onLostPointerCapture:()=>stopWheel(true),
      onPointerUp:e=>{
        const d=finger.current;
        if (d && d.id===e.pointerId && !d.scrolling) point(d,d.i);
        stopWheel();
      },
      onClick:e=>{if (!e.detail) setView("all");}
    },items.slice(first,first+count).map(item=>h("i",{key:item.id,"data-active":item.id===items[selected]?.id,"data-saved":marked(item)}))),
    (list || preview) && h("section",{ref:panel,className:"ce-outline-pop",style:preview?{top:view.y,left:26}:undefined},
      list && h("header",null,btn(tr("全部提问","All"),()=>setView("all"),{"aria-pressed":view==="all"}),
        btn(tr("书签","Bookmarks"),()=>setView("saved"),{"aria-pressed":view==="saved"}),
        btn("×",close,{"aria-label":tr("关闭","Close")})),
      list && h("input",{type:"search",value:query,className:"ce-outline-search",
        placeholder:tr("搜索本对话中我的提问","Search my messages"),
        "aria-label":tr("搜索我的提问","Search my messages"),onChange:e=>search(e.target.value)}),
      list && !canSave && h("p",{role:"status"},tr("正在载入书签…","Loading bookmarks…")),
      list && searching && h("p",{role:"status"},tr("正在搜索历史提问…","Searching history…")),
      list && incomplete && btn(tr("部分历史未加载，点此重试","Some history unavailable. Retry"),()=>{receive(null);reload(i=>i+1);}),
      preview?row(preview):h("div",{className:"ce-outline-rows"},rows.length?rows.map(row):
        searching || incomplete ? null : h("p",null,term?tr("没有匹配的提问","No matches"):view==="saved"?tr("暂无书签","No bookmarks"):tr("暂无提问","No messages")))),
    pending?btn(tr("正在定位 · 取消","Locating · Cancel"),close,{className:"ce-return"}):
      notice?h("div",{className:"ce-return",role:"status"},notice):
      !view && origin && btn(tr("回到原位置","Return to previous position"),()=>jump(origin.item,origin),{className:"ce-return"})
  ),document.body);
}
