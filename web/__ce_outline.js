// Injected in QE2t next to rA. rC resolves a search unit inside a virtual turn.
// Resolve labels and navigation independently, always by the same turn ID.
async function ceTurnInputs(turnId,readItems){
  const users=new Map(),seen=new Set();
  let cursor=null;
  do{
    if(seen.has(cursor))throw Error("Repeated item cursor");
    seen.add(cursor);
    const page=await readItems({turnId,cursor,limit:32,sortDirection:"asc",
      deferOutput:{commandExecution:true,mcpToolCall:true}});
    if(!Array.isArray(page?.data))throw Error("Missing turn items");
    for(const entry of page.data){
      if(entry.turnId!=null&&entry.turnId!==turnId)throw Error("Unexpected turn");
      const item=entry.item??entry;
      if(item.type==="userMessage"&&item.id)users.set(item.id,item);
    }
    cursor=page.nextCursor;
  }while(cursor!=null);
  return [...users.values()];
}
// Directory labels don't need a pagination cursor. Resolve them by turn ID,
// including all user inputs in multi-prompt turns, before loading navigation.
async function ceReadPromptPage(item,fetchPage,readItems,readTurns,preview){
  if(preview){
    try{
      const items=await ceTurnInputs(item.turnId,readItems);
      if(items.length)return {result:{response:{data:[{id:item.turnId,items,itemsView:"full"}]}}};
    }catch{
      // A resumed thread may only expose turns until item paging is ready.
    }
  }
  return ceSeekTurn(item,fetchPage,readItems,readTurns);
}
async function ceSeekTurn(item,fetchPage,readItems,readTurns){
  const page=async(cursor,limit,itemsView)=>{
    const args={cursor,limit,itemsView,sortDirection:"desc"};
    try{return await fetchPage(args);}
    catch(error){
      if(!readTurns||itemsView!=="notLoaded")throw error;
      return {response:await readTurns(args)};
    }
  };
  const read=async(cursor,offset)=>{
    if(offset>0){
      const {response}=await page(cursor,offset,"notLoaded");
      cursor=response.nextCursor;
      if(cursor==null)return null;
    }
    let result;
    try{result=await page(cursor,1,"full");}
    catch(error){
      if(!readItems)throw error;
      result=await page(cursor,1,"notLoaded");
    }
    const turn=result.response.data[0];
    if(turn?.id!==item.turnId)return null;
    const opening=result.itemsPaginationByTurnId?.[turn.id];
    const usable=turn.items?.some(v=>v.type==="userMessage"&&v.content?.length);
    if(readItems&&(opening?.hasLoadedOldest===false||!usable)){
      let items;
      try{items=await ceTurnInputs(turn.id,readItems);}
      catch(error){
        // A partial page may still carry the original input separately.
        if(!usable&&!(opening?.openingUserMessageId&&opening.oldestUserInput?.length))throw error;
      }
      if(items?.length)
        result={response:{...result.response,data:[{...turn,items,itemsView:"full"}]}};
    }
    return {result,cursor};
  };
  try{
    const current=await read(item.pageBackwardsCursor,item.descendingOffset);
    if(current)return current;
  }catch(error){
    if(item.pageBackwardsCursor==null&&!item.descendingOffset)throw error;
  }
  const seen=new Set();
  let cursor;
  while(!seen.has(cursor)){
    seen.add(cursor);
    const {response}=await page(cursor,64,"notLoaded");
    const i=response.data.findIndex(t=>t.id===item.turnId);
    if(i>=0)return read(cursor,i);
    if(response.nextCursor==null)break;
    cursor=response.nextCursor;
  }
  return null;
}
function ceChoosePrompt(previews,turnKey,id,bookmarkId){
  const exact=key=>previews?.find(v=>turnKey+":"+v.itemId===key);
  const placeholder=id===turnKey+":0:user";
  if(!placeholder)return exact(id)??exact(bookmarkId);
  return bookmarkId?exact(bookmarkId):previews?.[0];
}
function ceOutlineRows(source){
  const actual=new Map();
  for(const row of source)if(row.isLoaded!==false){
    if(!actual.has(row.turnKey))actual.set(row.turnKey,[]);
    actual.get(row.turnKey).push(row);
  }
  const used=new Set();
  return source.flatMap(row=>{
    const rows=actual.get(row.turnKey);
    if(!rows)return [row];
    if(used.has(row.turnKey))return [];
    used.add(row.turnKey);
    return rows;
  });
}
// DOM order is not chronological when the transcript recycles turns. Use the
// actual reading line, including when only a reply or a tool is mounted.
function ceReadingMap(items){
  const byKey=new Map(),byTurn=new Map(),missing=new Map();
  for(const item of items){
    byKey.set(item.id,item.id);
    if(item.bookmarkId)byKey.set(item.bookmarkId,item.id);
    if(!byTurn.has(item.turnKey))byTurn.set(item.turnKey,[]);
    byTurn.get(item.turnKey).push(item.id);
    if(item.isLoaded===false&&!item.bookmarkId&&item.id===item.turnKey+":0:user")
      missing.set(item.turnKey,item.id);
  }
  const resolve=position=>{
    if(!position)return;
    const rows=byTurn.get(position.turnKey);
    return byKey.get(position.bookmarkId)??byKey.get(position.id)??
      (rows?.length===1||position.id===position.turnKey+":0:user"?rows?.[0]:undefined);
  };
  return {byKey,byTurn,missing,resolve};
}
function ceReadingAt(root,items,aliases,keyed,previous){
  if(!items.length)return;
  const {byTurn}=aliases;
  const start=root.getBoundingClientRect().top,height=root.clientHeight;
  const line=start+Math.min(64,height/3),bottom=start+height;
  const tail=items.at(-1);
  const atEnd=height>0&&root.scrollHeight-height-root.scrollTop<=2&&
    !root.querySelector('[data-virtualized-turns-below="true"]');
  let before,after,atTail=false;
  const prompts=new Map();
  for(const el of root.querySelectorAll("[data-content-search-unit-key],[data-turn-key],[data-content-search-turn-key]")){
    const unit=el.dataset.contentSearchUnitKey;
    const exact=keyed.get(unit);
    const turn=el.dataset.contentSearchTurnKey??el.dataset.turnKey?.replace(/^history-content:turn:/,"")??
      el.closest("[data-content-search-turn-key]")?.dataset.contentSearchTurnKey??unit?.split(":")[0];
    if(!exact&&!byTurn.has(turn))continue;
    const box=el.getBoundingClientRect();
    if(height&&box.bottom<=box.top)continue;
    if(exact&&box.top<=line&&(!prompts.has(turn)||box.top>prompts.get(turn).top))
      prompts.set(turn,{top:box.top,id:exact});
    if(height&&(box.bottom<=start||box.top>=bottom))continue;
    if(exact===tail?.id||turn===tail?.turnKey)atTail=true;
    const candidate={turn,exact,top:box.top};
    if(box.top<=line){
      if(!before||box.top>before.top||box.top===before.top&&exact)before=candidate;
    }else if(!after||box.top<after.top||box.top===after.top&&exact)after=candidate;
  }
  if(atEnd&&atTail)return tail.id;
  const hit=before??after;
  if(!hit)return;
  const rows=byTurn.get(hit.turn);
  return hit.exact??prompts.get(hit.turn)?.id??
    (previous?.turnKey===hit.turn?aliases.resolve(previous):undefined)??rows?.[0];
}
function CeOutline({thread,items:source,scroll,hold,onBookmarkChange,onRevealItem,onPreviewItem}) {
  const items=c.useMemo(()=>ceOutlineRows(source),[source]);
  const h=c.createElement, portal=n("vuOj").createPortal;
  const zh=(window.__CE_HOST_LOCALE__ || document.documentElement.lang || navigator.language).startsWith("zh");
  const tr=(a,b)=>zh?a:b;
  const [view,setView]=c.useState(null), [position,highlight]=c.useState(null);
  const [pending,setPending]=c.useState(false), [notice,setNotice]=c.useState("");
  const [origin,setOrigin]=c.useState(null), operation=c.useRef(null);
  const [active,show]=c.useState(false);
  const panel=c.useRef(null), finger=c.useRef(null), rail=c.useRef(null);
  const official=T.y(rf.ceReady);
  const [scope,setScope]=c.useState(null),[localMarks,updateMarks]=c.useState({});
  const [queued,queue]=c.useState(null);
  const [unavailable,setUnavailable]=c.useState(false);
  const key=scope&&"ce.marks."+scope+"."+thread;
  c.useEffect(()=>{
    let live=true;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),6000);
    const load=async()=>{
      try{
        const data=await fetch("/api/workbench/mark-scope",{signal:controller.signal}).then(r=>r.json());
        if(!live)return;
        if(!data.scope)throw Error();
        const k="ce.marks."+data.scope+"."+thread;
        const saved=JSON.parse(localStorage.getItem(k)||"{}");
        updateMarks(saved && typeof saved==="object" && !Array.isArray(saved)?saved:{});
        setScope(data.scope);
      }catch{if(live&&!unavailable)setUnavailable(true);}finally{clearTimeout(timeout);}
    };
    if(window.fetch)void load();
    return ()=>{live=false;clearTimeout(timeout);controller.abort();};
  },[thread,active,unavailable]);
  const canSave=!!official||!!key;
  const [saving,setSaving]=c.useState(null);
  const [screen,setScreen]=c.useState(()=>window.visualViewport?.height||innerHeight);
  const idle=c.useRef(0);
  const [fraction,setFraction]=c.useState(0);
  const snap=c.useRef(0), reading=c.useRef(null);
  function settle(offset){
    cancelAnimationFrame(snap.current);
    if(!offset || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches){setFraction(0);return;}
    const start=performance.now();
    const frame=now=>{
      const left=Math.max(0,1-(now-start)/135);
      setFraction(offset*left*left*left);
      if(left)snap.current=requestAnimationFrame(frame);
    };
    snap.current=requestAnimationFrame(frame);
  }
  const brighten=()=>{
    clearTimeout(idle.current);
    rail.current?.classList.add("ce-reading");
    idle.current=setTimeout(()=>{if(!finger.current)rail.current?.classList.remove("ce-reading");},3000);
  };
  const stopWheel=(cancel=false)=>{
    const state=finger.current;
    finger.current=null;
    clearTimeout(state?.timer);
    state?.release?.();
    if(state)settle(cancel?0:state.position-state.i);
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
      finger.current?.release?.();
      cancelAnimationFrame(snap.current);
      clearTimeout(idle.current);
      finger.current=null;
    };
  },[]);
  c.useEffect(()=>{
    if (!saving||!official) return;
    const match=items.find(item=>(item.bookmarkId??item.id)===saving.id);
    if (match && !!match.isBookmarked===saving.value) {setSaving(null);return;}
    const timer=setTimeout(()=>{
      setSaving(null);
      setNotice(tr("书签未保存，请重试","Bookmark was not saved. Try again."));
    },2000);
    return ()=>clearTimeout(timer);
  },[items,saving]);
  const index=c.useMemo(()=>new Map(items.map((item,i)=>[item.id,i])),[items]);
  const aliases=c.useMemo(()=>ceReadingMap(items),[items]);
  const current=aliases.resolve(position);
  const [visible,bindVisible]=c.useState(()=>new Map());
  function mounted(root){
    const found=new Map(),ambiguous=new Set();
    for(const bubble of root.querySelectorAll("[data-user-message-bubble]")){
      const key=bubble.closest("[data-content-search-unit-key]")?.dataset.contentSearchUnitKey;
      if(!key)continue;
      const exact=aliases.byKey.get(key);
      const id=exact||aliases.missing.get(bubble.closest("[data-content-search-turn-key]")?.dataset.contentSearchTurnKey??key.split(":")[0]);
      if(!id)continue;
      if(!exact&&found.has(id)&&found.get(id).key!==key)ambiguous.add(id);
      found.set(id,{key,text:bubble.textContent.trim()});
    }
    for(const id of ambiguous)found.delete(id);
    return found;
  }
  function locate(root,item){
    const id=item?.id;
    if(!id)return null;
    const key=item.bookmarkId||visible.get(id)?.key||full.get(id)?.key;
    return rC(root,id)||(key&&key!==id?rC(root,key):null);
  }
  const close=()=>{search("");operation.current?.abort();setPending(false);setView(null);setNotice("");};
  const local=()=>document.getElementById("root")?.dataset.ceActiveThread===thread;
  const list=view==="all" || view==="saved";
  const [query,search]=c.useState(""), [retry,reload]=c.useState(0);
  const [history,receive]=c.useState(null);
  const term=query.trim().toLocaleLowerCase();
  const sparse=c.useMemo(()=>items.some(item=>item.isLoaded===false),[items]);
  const scan=active && list && !!term && sparse;
  c.useEffect(()=>{
    if (!scan||history?.complete&&items.every(i=>i.isLoaded!==false||history.turns.has(i.turnKey))) return;
    let cancelled=false;
    const timer=setTimeout(async()=>{
      const turns=new Map(history?.turns),seen=new Set();
      try {
        let cursor;
        do {
          if (seen.has(cursor)) throw Error();
          seen.add(cursor);
          const page=await window.__ceSideRequest("thread/turns/list",{
            threadId:thread,limit:12,cursor,sortDirection:"desc",itemsView:"full",
            deferOutput:{commandExecution:true,mcpToolCall:true}
          });
          if (cancelled || !local()) return;
          for (const turn of page.data) {
            turns.set(turn.id,turn.items.filter(v=>v.type==="userMessage").map(v=>({
              id:v.id,text:v.content.filter(part=>part.type==="text").map(part=>part.text).join("\n")
            })));
          }
          cursor=page.nextCursor;
          receive({turns:new Map(turns),complete:!cursor});
        } while(cursor);
      } catch {
        if (!cancelled) receive({turns,failed:true});
      }
    },180);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[scan,thread,retry,items.at(-1)?.turnKey]);
  const full=c.useMemo(()=>{
    const map=new Map(),counts=new Map();
    for (const item of items) {
      const i=counts.get(item.turnKey)||0;
      counts.set(item.turnKey,i+1);
      if (item.isLoaded!==false) continue;
      const messages=history?.turns?.get(item.turnKey);
      const match=item.bookmarkId?messages?.find(v=>v.id && item.bookmarkId===item.turnKey+":"+v.id):messages?.[i];
      if (match) map.set(item.id,{text:match.text,key:item.turnKey+":"+match.id});
    }
    return map;
  },[items,history]);
  const searching=scan && !history?.complete && !history?.failed;
  const incomplete=scan && !searching && history && (history.failed || items.some(i=>i.isLoaded===false && !full.has(i.id)));
  const text=item=>{
    // Virtual turns and attachment-only messages can both have an empty label.
    const value=full.get(item.id)?.text || visible.get(item.id)?.text || item.getLabel?.();
    return typeof value==="string"?value.trim():"";
  };
  const excerpt=item=>{
    const value=text(item);
    if(!value){
      const number=index.get(item.id)+1;
      if(item.isLoaded===false&&!ready(item)&&!full.has(item.id)&&item.previewState==="unavailable")
        return tr("提问暂未载入，点按重试","Message unavailable. Tap to retry");
      return item.isLoaded===false && !ready(item) && !full.has(item.id)
        ? tr("正在加载第 "+number+" 条提问…","Loading question "+number+"…")
        : tr("第 "+number+" 条提问","Question "+number);
    }
    const at=term?value.toLocaleLowerCase().indexOf(term):-1;
    return at>22 ? "…"+value.slice(at-18,at+100) : value.slice(0,160);
  };
  const preview=view?.id!=null?items[index.get(aliases.resolve(view))]:null;
  const ready=item=>item.bookmarkId!=null || (!("bookmarkId" in item) && item.isLoaded!==false && !!item.id);
  const idFor=item=>item.bookmarkId??item.id;
  const marked=item=>queued?.id===item.id?queued.value:saving?.id===idFor(item)?saving.value:localMarks[idFor(item)]??!!item.isBookmarked;
  // Local bookmarks use item IDs, which sparse rows don't have until observed.
  const savedTurns=c.useMemo(()=>new Set(Object.keys(localMarks)
    .filter(id=>localMarks[id]).map(id=>id.split(":",1)[0])),[localMarks]);
  const inSaved=item=>marked(item)||(!ready(item)&&item.isLoaded===false&&savedTurns.has(item.turnKey));
  function storeMark(id,value){
    const next={...localMarks};
    if(value==null)delete next[id];else next[id]=value;
    const data=JSON.stringify(next);
    localStorage.setItem(key,data);
    if(localStorage.getItem(key)!==data)throw Error();
    updateMarks(next);
  }
  const toggle=(item,value=!marked(item))=>{
    if(!local()||saving)return;
    setNotice("");
    if(!ready(item)||!canSave){
      queue({id:item.id,turn:item.turnKey,value});
      if(!ready(item))Promise.resolve().then(()=>onPreviewItem?.(item)).catch(()=>{queue(null);setNotice(tr("载入失败，请重试","Unable to load. Retry."));});
      return;
    }
    const id=idFor(item);
    const failed=()=>{setSaving(null);setNotice(tr("书签未保存，请重试","Bookmark failed. Try again."));};
    try{
      if(!official||!onBookmarkChange){storeMark(id,value);return;}
      if(key&&Object.hasOwn(localMarks,id))storeMark(id,null);
      setSaving({id,value});
      Promise.resolve(onBookmarkChange(item,value)).catch(failed);
    }catch{failed();}
  };
  c.useEffect(()=>{
    if(!queued)return;
    const timer=setTimeout(()=>{queue(null);setNotice(tr("书签未保存，点按重试","Not saved. Tap to retry."));},6000);
    return ()=>clearTimeout(timer);
  },[queued]);
  c.useEffect(()=>{
    if(!queued||!canSave||!active)return;
    const row=items.find(r=>r.id===queued.id)??(items.filter(r=>r.turnKey===queued.turn).length===1?items.find(r=>r.turnKey===queued.turn):null);
    if(row&&ready(row)){queue(null);toggle(row,queued.value);}
  },[queued,canSave,active,items]);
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
      if (!finger.current&&!e.target.closest(".ce-outline,[data-ce-outline-title],.ce-agent-path .ce-wb-current")) back();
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
    let frame, root, disposed=false, changed=true, keyed=new Map();
    const scrolled=()=>{
      if(!finger.current){
        if(!root)return;
        setView(value=>value?.id!=null?null:value);
      }
      brighten();schedule();
    };
    const update=()=>{
      frame=0;
      if(changed){
        changed=false;
        const found=mounted(root);
        keyed=new Map(aliases.byKey);
        for(const [id,v] of found)keyed.set(v.key,id);
        bindVisible(prev=>prev.size===found.size&&[...found].every(([id,v])=>
          prev.get(id)?.key===v.key&&prev.get(id)?.text===v.text)?prev:found);
      }
      const next=ceReadingAt(root,items,aliases,keyed,reading.current);
      if(next&&!finger.current){
        const item=items[index.get(next)];
        if(reading.current?.id===next&&reading.current.bookmarkId===item.bookmarkId)return;
        const prev=index.get(aliases.resolve(reading.current));
        reading.current={id:next,turnKey:item.turnKey,bookmarkId:item.bookmarkId};
        if(prev!=null&&prev!==index.get(next)){
          const delta=prev-index.get(next);
          const offset=Math.max(-3,Math.min(3,delta));
          setFraction(offset);settle(offset);
        }
        highlight(reading.current);
      }
    };
    const schedule=()=>{if (!frame) frame=requestAnimationFrame(update);};
    const observer=new MutationObserver(()=>{changed=true;schedule();});
    const size=typeof ResizeObserver!=="undefined"?new ResizeObserver(schedule):null;
    const attach=()=>{
      if (disposed) return;
      root=scroll();
      if (!root) {frame=requestAnimationFrame(attach);return;}
      root.addEventListener("scroll",scrolled,{passive:true});
      size?.observe(root);
      observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["data-content-search-unit-key","data-turn-key","data-content-search-turn-key","data-virtualized-turns-below"]});
      update();
    };
    attach();
    return ()=>{
      disposed=true;
      observer.disconnect();size?.disconnect();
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
  // Center only inside the popover. Never scroll the transcript, or steal
  // the list back from a reader while background previews change its height.
  const browsing=c.useRef(false),centered=c.useRef(null);
  c.useLayoutEffect(()=>{browsing.current=false;centered.current=null;},[view,term]);
  c.useLayoutEffect(()=>{
    if(!list||term||!current||browsing.current)return;
    const box=panel.current?.querySelector(".ce-outline-rows");
    if(!box)return;
    const anchor=centered.current;
    if(anchor?.box===box&&Math.abs(box.scrollTop-anchor.top)>1){
      browsing.current=true;
      return;
    }
    let node=box.querySelector('[aria-current="true"]');
    if(!node&&view==="saved"){
      const distance=el=>Math.abs(index.get(el.dataset.preview)-index.get(current));
      for(const row of box.querySelectorAll("[data-preview]"))
        if(!node||distance(row)<distance(node))node=row;
    }
    if(node){
      box.scrollTop+=node.getBoundingClientRect().top-box.getBoundingClientRect().top+
        (node.offsetHeight-box.clientHeight)/2;
      centered.current={box,top:box.scrollTop};
    }
  },[view,term,current,items,history,localMarks]);
  const attempted=c.useRef(new Set());
  const work=c.useRef({waiting:new Map(),running:new Set()});
  c.useEffect(()=>{attempted.current.clear();},[list,thread,retry]);
  c.useEffect(()=>{
    if(!view||!onPreviewItem||typeof IntersectionObserver==="undefined")return;
    const {waiting,running}=work.current;
    let live=true;
    const pump=()=>{
      while(live&&running.size<3&&waiting.size){
        const [id,item]=waiting.entries().next().value;
        waiting.delete(id);
        if(running.has(id)||attempted.current.has(id))continue;
        attempted.current.add(id);
        running.add(id);
        Promise.resolve().then(()=>onPreviewItem(item)).catch(()=>{
          // The controller publishes the failed state on this row.
        }).finally(()=>{
          running.delete(id);
          work.current.pump?.();
        });
      }
    };
    work.current.pump=pump;
    const observer=new IntersectionObserver(entries=>{
      if(!live)return;
      for(const {target,isIntersecting} of entries){
        const item=items[index.get(target.dataset.preview)];
        if(!item||ready(item)||item.isLoaded!==false)continue;
        if(isIntersecting)waiting.set(item.turnKey,item);
        else waiting.delete(item.turnKey);
      }
      pump();
    },{root:list?panel.current?.querySelector(".ce-outline-rows"):null,rootMargin:"140px 0px"});
    for(const el of panel.current?.querySelectorAll("[data-preview]")||[])observer.observe(el);
    return ()=>{live=false;observer.disconnect();waiting.clear();work.current.pump=null;};
  },[view,onPreviewItem,index,retry,term,localMarks,history]);
  // The overlay never takes the touch target. Yield to selectable glyphs under the ticks.
  const gesture=c.useRef(null);
  gesture.current={beginWheel,move,stopWheel};
  c.useEffect(()=>{
    if(!active)return;
    const selecting=origin=>window.__ceSelectionBlocksGesture?.(origin) ?? window.getSelection()?.isCollapsed===false;
    const down=e=>{
      if(finger.current)gesture.current.stopWheel(true);
      if(e.isPrimary===false||e.button!==0||e.clientX>16||!rail.current)return;
      const rect=rail.current.getBoundingClientRect();
      if(e.clientY<rect.top||e.clientY>rect.bottom||e.clientX<rect.left||e.clientX>rect.right)return;
      if(e.target.closest?.("button,a,input,textarea,select,[contenteditable=true],.ce-wb,dialog,.ce-outline-pop"))return;
      const root=scroll();
      if(!root?.contains(e.target)||selecting(e.target))return;
      const range=document.caretRangeFromPoint?.(e.clientX,e.clientY);
      const node=range?.startContainer;
      if(node?.nodeType===3&&root.contains(node)){
        const offset=range.startOffset;
        range.setStart(node,Math.max(0,offset-1));
        range.setEnd(node,Math.min(node.length,offset+1));
        for(const r of range.getClientRects()){
          if(e.clientX>=r.left-3&&e.clientX<=r.right+3&&e.clientY>=r.top-2&&e.clientY<=r.bottom+2)return;
        }
      }
      gesture.current.beginWheel(e);
      if(finger.current){
        document.addEventListener("touchmove",touch,{capture:true,passive:false});
        finger.current.release=()=>document.removeEventListener("touchmove",touch,true);
      }
    };
    const moving=e=>{if(finger.current)gesture.current.move(e);};
    const up=e=>{if(e.pointerId===finger.current?.id)gesture.current.stopWheel();};
    const cancel=()=>{if(finger.current)gesture.current.stopWheel(true);};
    const touch=e=>{
      if(!finger.current)return;
      if(e.touches.length!==1)return cancel();
      if(e.cancelable&&finger.current.scrolling)e.preventDefault();
    };
    const change=()=>{if(finger.current&&selecting(rail.current))cancel();};
    const hooks={pointerdown:down,pointermove:moving,pointerup:up,pointercancel:cancel,
      selectionchange:change,touchcancel:cancel,touchend:()=>gesture.current.stopWheel()};
    window.addEventListener("blur",cancel);
    window.addEventListener("pagehide",cancel);
    for(const [key,fn] of Object.entries(hooks))document.addEventListener(key,fn,{capture:true,passive:true});
    return ()=>{
      window.removeEventListener("blur",cancel);
      window.removeEventListener("pagehide",cancel);
      cancel();
      for(const [key,fn] of Object.entries(hooks))document.removeEventListener(key,fn,true);
      document.removeEventListener("touchmove",touch,true);
    };
  },[active,scroll]);
  if (!active) return null;
  async function jump(item,restore) {
    const root=scroll();
    if (!root || !local() || pending) return;
    const before={item:items[index.get(current)],top:root.scrollTop,
      delta:locate(root,items[index.get(current)])?.getBoundingClientRect().top};
    operation.current?.abort();
    const job=new AbortController();
    operation.current=job;
    const valid=()=>!job.signal.aborted && local() && root.isConnected;
    setPending(true);
    setNotice("");
    try {
      hold();
      if (item) {
        let node=locate(root,item);
        if(!node&&onRevealItem){
          const known=full.get(item.id)?.key;
          const target=known&&!item.bookmarkId?{...item,bookmarkId:known}:item;
          for(let attempt=0;attempt<2&&!node&&valid();attempt++){
            let id;
            try{id=await onRevealItem(target,job.signal,attempt===1);}
            catch(error){if(attempt||!valid())throw error;}
            if(!valid())return;
            const find=()=>locate(root,target)||(id&&rC(root,id));
            node=find();
            if(!node&&!id)continue;
            const end=performance.now()+1800;
            while(!node&&valid()&&performance.now()<end){
              await new Promise(requestAnimationFrame);
              node=find();
            }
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
    list && btn(h("svg",{viewBox:"0 0 24 24",width:19,height:19,"aria-hidden":true},
      h("path",{d:"M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17L6 21Z",fill:marked(item)?"currentColor":"none",stroke:"currentColor",strokeWidth:1.7})),
      ()=>toggle(item),
      {className:"ce-save","aria-label":bookmark(item),"aria-pressed":marked(item),
        "aria-busy":!canSave||!ready(item)||saving?.id===(item.bookmarkId??item.id),disabled:!!saving||!!queued}));
  const pitch=18;
  const height=Math.min(screen/3,Math.max(54,(items.length*2-1)*pitch));
  const radius=height/2;
  const extent=Math.ceil(radius*Math.PI/(2*pitch));
  const selected=index.get(preview?.id??current)??(items.length===1?0:-1);
  const center=Math.max(0,selected)+fraction;
  const ticks=[];
  for(let i=Math.max(0,selected-extent);i<=Math.min(items.length-1,selected+extent);i++){
    const angle=(i-center)*pitch/radius;
    if(Math.abs(angle)>=Math.PI/2)continue;
    const scale=Math.cos(angle);
    const item=items[i];
    ticks.push(h("i",{key:item.id,"data-index":i,"data-saved":marked(item),
      style:{transform:"translateY("+radius*Math.sin(angle)+"px) scale("+(.45+.55*scale)+","+scale+")",
        opacity:Math.min(1,Math.abs(i-center)*1.4)*scale*scale*.85}}));
  }
  function point(d,position) {
    if (!local()||!items.length)return;
    d.position=Math.min(items.length-1,Math.max(0,position));
    const next=Math.round(d.position);
    setFraction(d.position-next);
    if(d.i===next&&d.previewing)return;
    if(next!==d.i){
      const now=performance.now();
      if(!d.tick||now-d.tick>=32){
        d.tick=now;
        window.__ceOutlineTick?.(d.speed>.6);
      }
    }
    d.i=next;d.previewing=true;
    setView({id:items[next].id,turnKey:items[next].turnKey,bookmarkId:items[next].bookmarkId});
  }
  function repeat(d){
    clearTimeout(d.timer);
    if(!d.edge)return;
    d.timer=setTimeout(()=>{
      if(finger.current!==d||!local()||!d.edge)return;
      const next=d.i+d.edge;
      if(!items[next])return;
      point(d,next);
      repeat(d);
    },Math.max(55,Math.round(350/(1+d.speed*2.3))));
  }
  function move(e){
    const d=finger.current;
    if(!d||d.id!==e.pointerId)return;
    const dx=Math.abs(e.clientX-d.x),dy=Math.abs(e.clientY-d.y);
    if(!d.scrolling){
      if(Math.max(dx,dy)<4)return;
      if(dx>dy*1.4){stopWheel(true);return;}
      d.scrolling=true;
    }
    const diff=d.lastY-e.clientY,stamp=performance.now();
    d.speed=Math.min(3,d.speed*.45+.55*Math.abs(diff)/Math.max(8,stamp-d.time));
    d.lastY=e.clientY;d.time=stamp;
    point(d,d.position+diff/pitch);
    const band=Math.min(32,d.rect.height*.18);
    const edge=d.lastY<d.rect.top+band?1:d.lastY>d.rect.bottom-band?-1:0;
    if(edge!==d.edge){d.edge=edge;repeat(d);}
  }
  function beginWheel(e){
    if(finger.current||pending||list)return;
    const target=rail.current;
    if(!target)return;
    cancelAnimationFrame(snap.current);
    const rect=target.getBoundingClientRect();
    const d=finger.current={id:e.pointerId,x:e.clientX,y:e.clientY,lastY:e.clientY,i:selected,
      position:center,rect,speed:0,time:performance.now(),edge:0};
    brighten();
    point(d,center);
    const band=Math.min(32,rect.height*.18);
    d.edge=e.clientY<rect.top+band?1:e.clientY>rect.bottom-band?-1:0;
    repeat(d);
  }
  const rows=list?items.filter(e=>(view!=="saved" || inSaved(e)) && (!term || text(e).toLocaleLowerCase().includes(term))):[];
  return portal(h("div",{className:"ce-outline"},
    items.length>0 && h("button",{ref:rail,type:"button",className:"ce-rail","aria-label":tr("对话目录","Conversation outline"),
      style:{height:height+"px",pointerEvents:"none"},
      "data-selected":selected<0?undefined:selected,tabIndex:list?-1:0,
      onClick:e=>{if (!e.detail) setView("all");}
    },ticks,h("b",{className:"ce-rail-pointer","aria-hidden":true,"data-saved":!!items[selected]&&marked(items[selected])})),
    (list || preview) && h("section",{ref:panel,className:"ce-outline-pop",style:preview?{top:"50%",left:34,transform:"translateY(-50%)",maxHeight:"36dvh",overflow:"auto"}:undefined},
      list && h("header",null,btn(tr("全部提问","All"),()=>setView("all"),{"aria-pressed":view==="all"}),
        btn(tr("书签","Bookmarks"),()=>setView("saved"),{"aria-pressed":view==="saved"}),
        btn("×",close,{"aria-label":tr("关闭","Close")})),
      list && h("input",{type:"search",value:query,className:"ce-outline-search",
        placeholder:tr("搜索本对话中我的提问","Search my messages"),
        "aria-label":tr("搜索我的提问","Search my messages"),onChange:e=>search(e.target.value)}),
      list && !canSave && (unavailable?btn(tr("书签载入失败，点此重试","Retry bookmarks"),()=>setUnavailable(false)):h("p",{role:"status"},notice||tr("正在载入书签…","Loading bookmarks…"))),
      list && searching && h("p",{role:"status"},tr("正在搜索历史提问…","Searching history…")),
      list && incomplete && btn(tr("部分历史未加载，点此重试","Some history unavailable. Retry"),()=>{receive(v=>({turns:v?.turns}));reload(i=>i+1);}),
      preview?btn([h("small",{key:"position"},(selected+1)+" / "+items.length),h("span",{key:"label"},excerpt(preview))],
        ()=>jump(preview),{className:"ce-wheel-preview ce-jump","data-preview":preview.id,disabled:pending}):h("div",{className:"ce-outline-rows",onPointerDown:()=>{browsing.current=true;},onWheel:()=>{browsing.current=true;}},rows.length?rows.map(row):
        searching || incomplete || !canSave ? null : h("p",null,term?tr("没有匹配的提问","No matches"):view==="saved"?tr("暂无书签","No bookmarks"):tr("暂无提问","No messages")))),
    pending?btn(tr("正在定位 · 取消","Locating · Cancel"),close,{className:"ce-return"}):
      notice&&canSave?h("div",{className:"ce-return",role:"status"},notice):
      !view && origin && !document.activeElement?.closest("textarea,input,[contenteditable]") && btn(tr("回到原位置","Return to previous position"),()=>jump(origin.item,origin),{className:"ce-return"})
  ),document.body);
}
