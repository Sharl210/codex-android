// Injected in k557 next to rw. rg resolves a search unit inside a virtual turn.
function CeOutline({thread,items,scroll,hold,onBookmarkChange,onRevealItem,onPreviewItem}) {
  const h=c.createElement, portal=n("vuOj").createPortal;
  const zh=(window.__CE_HOST_LOCALE__ || document.documentElement.lang || navigator.language).startsWith("zh");
  const tr=(a,b)=>zh?a:b;
  const [view,setView]=c.useState(null), [current,highlight]=c.useState(null);
  const [pending,setPending]=c.useState(false), [notice,setNotice]=c.useState("");
  const [origin,setOrigin]=c.useState(null), operation=c.useRef(null);
  const [active,show]=c.useState(false);
  const panel=c.useRef(null), finger=c.useRef(null);
  const index=c.useMemo(()=>new Map(items.map((item,i)=>[item.id,i])),[items]);
  const close=()=>{operation.current?.abort();setPending(false);setView(null);setNotice("");};
  const local=()=>document.getElementById("root")?.dataset.ceActiveThread===thread;
  const list=view==="all" || view==="saved";
  const preview=view?.id!=null?items[index.get(view.id)]:null;
  const ready=item=>item.isLoaded!==false || item.bookmarkId!=null;
  const label=item=>item.getLabel()?.trim() || (item.previewState==="unavailable"?
    tr("无法加载预览","Preview unavailable"):!ready(item)?tr("加载提问…","Loading…"):tr("附件消息","Attachment"));
  const bookmark=item=>tr(item.isBookmarked?"移除书签":"添加书签",item.isBookmarked?"Remove bookmark":"Bookmark");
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
    const open=()=>{setView("all");return true;};
    const back=()=>{if (!view && !pending) return false;close();return true;};
    const outside=e=>{
      if (!e.target.closest(".ce-outline,[data-ce-outline-title],.ce-message-save")) back();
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
    const buttons=new Map();
    const update=()=>{
      frame=0;
      const top=root.getBoundingClientRect().top+64;
      let last,first;
      for (const el of root.querySelectorAll("[data-content-search-unit-key]")) {
        const id=el.dataset.contentSearchUnitKey;
        if (!index.has(id)) continue;
        first??=id;
        if (el.getBoundingClientRect().top<=top) last=id;
        const bubble=el.matches("[data-user-message-bubble]")?el:el.querySelector("[data-user-message-bubble]");
        const item=items[index.get(id)];
        if (!bubble || !onBookmarkChange || buttons.has(bubble) || !ready(item)) continue;
        const button=document.createElement("button");
        button.type="button";
        button.className="ce-message-save";
        button.setAttribute("aria-label",bookmark(item));
        button.setAttribute("aria-pressed",!!item.isBookmarked);
        button.onclick=e=>{e.stopPropagation();if (local()) onBookmarkChange(item,!item.isBookmarked);};
        bubble.after(button);
        buttons.set(bubble,button);
      }
      for (const [bubble,button] of buttons) if (!root.contains(bubble)) {button.remove();buttons.delete(bubble);}
      if (last || first) highlight(last || first);
    };
    const schedule=()=>{if (!frame) frame=requestAnimationFrame(update);};
    const observer=new MutationObserver(schedule);
    const attach=()=>{
      if (disposed) return;
      root=scroll();
      if (!root) {frame=requestAnimationFrame(attach);return;}
      root.addEventListener("scroll",schedule,{passive:true});
      observer.observe(root,{subtree:true,childList:true});
      update();
    };
    attach();
    return ()=>{
      disposed=true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      root?.removeEventListener("scroll",schedule);
      buttons.forEach(button=>button.remove());
    };
  },[active,index,scroll,onBookmarkChange]);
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
      setOrigin(restore?null:before);
    } catch {
      if (valid()) setNotice(tr("无法定位这条提问，请重试","Message unavailable. Try again."));
    } finally {if (operation.current===job) setPending(false);}
  }
  const btn=(text,onClick,props={})=>h("button",{type:"button",onClick,...props},text);
  const row=item=>h("div",{key:item.id,className:"ce-outline-row","aria-current":item.id===current,
    "data-preview":item.id},
    btn(h("span",null,label(item)),()=>jump(item),{className:"ce-jump",disabled:pending}),
    onBookmarkChange && btn(h("svg",{viewBox:"0 0 24 24",width:19,height:19,"aria-hidden":true},
      h("path",{d:"M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17L6 21Z",fill:item.isBookmarked?"currentColor":"none",stroke:"currentColor",strokeWidth:1.7})),
      ()=>{if (local()) onBookmarkChange(item,!item.isBookmarked);},
      {className:"ce-save","aria-label":bookmark(item),"aria-pressed":!!item.isBookmarked,disabled:!ready(item)}));
  const pick=e=>{
    const rect=e.currentTarget.getBoundingClientRect();
    const i=Math.max(0,Math.min(items.length-1,Math.floor(items.length*(e.clientY-rect.top)/rect.height)));
    setView({id:items[i].id,y:Math.max(80,Math.min(innerHeight-170,e.clientY-32))});
  };
  const rows=view==="saved"?items.filter(e=>e.isBookmarked):items;
  return portal(h("div",{className:"ce-outline"},
    items.length>=4 && !list && h("button",{type:"button",className:"ce-rail","aria-label":tr("对话目录","Conversation outline"),
      style:{height:"min(48dvh,"+Math.max(90,items.length*17)+"px)"},
      onPointerDown:e=>{finger.current=[e.clientX,e.clientY];e.currentTarget.setPointerCapture(e.pointerId);},
      onPointerMove:e=>{
        if (!finger.current) return;
        const [x,y]=finger.current;
        if (Math.abs(e.clientX-x)>Math.max(6,Math.abs(e.clientY-y))) finger.current=null;
        else if (Math.abs(e.clientY-y)>5) pick(e);
      },
      onPointerCancel:()=>{finger.current=null;},
      onPointerUp:e=>{if(finger.current) pick(e);finger.current=null;},
      onClick:e=>{if (!e.detail) setView("all");}
    },items.map(item=>h("i",{key:item.id,"data-active":item.id===(preview?.id || current),"data-saved":!!item.isBookmarked}))),
    (list || preview) && h("section",{ref:panel,className:"ce-outline-pop",style:preview?{top:view.y,left:26}:undefined},
      list && h("header",null,btn(tr("全部提问","All"),()=>setView("all"),{"aria-pressed":view==="all"}),
        btn(tr("书签","Bookmarks"),()=>setView("saved"),{"aria-pressed":view==="saved"}),
        btn("×",close,{"aria-label":tr("关闭","Close")})),
      preview?row(preview):h("div",{className:"ce-outline-rows"},rows.length?rows.map(row):
        h("p",null,view==="saved"?tr("暂无书签","No bookmarks"):tr("暂无提问","No messages")))),
    pending?btn(tr("正在定位 · 取消","Locating · Cancel"),close,{className:"ce-return"}):
      notice?h("div",{className:"ce-return",role:"status"},notice):
      !view && origin && btn(tr("回到原位置","Return to previous position"),()=>jump(origin.item,origin),{className:"ce-return"})
  ),document.body);
}
