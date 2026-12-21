"use strict";
const fs=require("node:fs");
const crypto=require("node:crypto");
const path=require("node:path");
const vm=require("node:vm");
const id="chrome-devtools-plugin";
const service="android_browser";

function load(dir,release){
  const exportsByFile=new Map();
  for(const file of ["pipe.cjs","browser.cjs"]) {
    const name=path.join(dir,file);
    const bytes=fs.readFileSync(name);
    if(crypto.createHash("sha256").update(bytes).digest("hex")!==release.modules[file])throw Error("Plugin mismatch");
    const mod={exports:{}};
    // Compile the verified bytes directly. Node's filename cache can outlive a plugin update.
    const run=vm.compileFunction(bytes.toString("utf8"),["require","module"],{filename:name});
    run(key=>{
      if(key==="./pipe.cjs")return exportsByFile.get("pipe.cjs");
      if(key.startsWith("node:"))return require(key);
      throw Error("Missing plugin dependency");
    },mod);
    exportsByFile.set(file,mod.exports);
  }
  return exportsByFile.get("browser.cjs");
}

const field={type:"string",minLength:1};
const urlField={...field,description:"Full HTTP(S) URL"};
const idField={...field,description:"Stable bookmark ID from browser_bookmarks"};
const tabField={...field,description:"Shared tab from browser_tabs"};
function tool(name,description,properties,required=[],readOnlyHint=false){
  return {name:"browser_"+name,description,annotations:{readOnlyHint,destructiveHint:["bookmark_delete","tab_close"].includes(name)},
    inputSchema:{type:"object",properties,required,additionalProperties:false}};
}
const extraTools=[
  tool("bookmarks","Search web bookmarks by title or URL when any tab is shared. Omit query for all. Returns IDs, titles and full URLs, never browsing history.",
    {query:{type:"string"},offset:{type:"integer",minimum:0},limit:{type:"integer",minimum:1,default:25}},[],true),
  tool("bookmark_add","Save a URL or specify tab to save its full URL and title. Requires a writable shared tab. Existing bookmarks keep their title.",
    {tab:tabField,title:field,url:urlField}),
  tool("bookmark_edit","Change the title or URL of a web bookmark.",{id:idField,title:field,url:urlField},["id"]),
  tool("bookmark_delete","Remove one web bookmark by ID.",{id:idField},["id"]),
  tool("bookmark_open","Open a bookmark in a new visible tab, or specify an existing shared tab to navigate it.",
    {id:idField,tab:tabField},["id"]),
  tool("tab_open","Open a new shared tab for this chat. Requires an existing writable tab.",{url:urlField},["url"]),
  tool("tab_close","Close a writable shared browser tab.",{tab:tabField},["tab"]),
  tool("tab_action","Go back, forward, reload, zoom, switch device or answer a page dialog in a shared tab.",
    {tab:tabField,action:{type:"string",enum:["back","forward","reload","zoom","mobile","desktop","custom","accept","dismiss"]},
     scale:{type:"number"},ua:field},["tab","action"])
];
function bookmarkURL(value){
  const u=new URL(value);
  if(!["http:","https:"].includes(u.protocol)||u.username||u.password)throw Error("Use a web address without inline credentials");
  return u.href;
}
function createBrowserHost({directory,chrome,temporary,observe,registry,session,accountId,release}) {
  const dir=path.join(directory,"plugins-hub",id);
  let state="missing", plugin, hash, activeOwner;
  const profiles=path.join(directory,"browser-profiles");
  const profile=()=>activeOwner?path.join(profiles,crypto.createHash("sha256").update(activeOwner).digest("hex")):undefined;
  const scopeOf=owner=>owner?crypto.createHash("sha256").update(owner).digest("hex"):"guest";
  let cache=null;
  function library(owner){
    const scope=scopeOf(owner);
    if(cache?.scope===scope)return cache;
    const file=path.join(directory,"browser-bookmarks",scope+".json");
    let saved={rows:[],revision:0};
    if(owner&&fs.existsSync(file)){
      try{
        saved=JSON.parse(fs.readFileSync(file,"utf8"));
        if(!Number.isSafeInteger(saved.revision)||!Array.isArray(saved.rows)||
          !saved.rows.every(r=>r.id&&typeof r.title==="string"&&bookmarkURL(r.url)===r.url))throw Error();
      }catch{throw Error("Cannot read the bookmark library");}
    }
    cache={scope,file,rows:saved.rows,revision:saved.revision,migrated:saved.migrated===true};
    return cache;
  }
  function updateBooks(owner,method,args){
    const lib=library(owner),rows=lib.rows.slice();
    function makeRow(item,url){
      return {id:crypto.randomUUID(),url,title:String(item.title||"").trim()||new URL(url).hostname};
    }
    let result;
    if(method==="migrate"){
      if(lib.migrated)return;
      if(!Array.isArray(args.books))throw Error("Invalid bookmark list");
      const existing=new Set(rows.map(row=>row.url));
      const imported=[];
      for(const item of args.books){
        const url=bookmarkURL(item.url);
        if(existing.has(url))continue;
        imported.push(makeRow(item,url));
        existing.add(url);
      }
      for(const row of imported)rows.push(row);
    }else if(method==="add"){
      const url=bookmarkURL(args.url);
      const old=rows.find(r=>r.url===url);
      if(old){
        if(args.previous===null)throw Error("Address already bookmarked");
        return old;
      }
      result=makeRow(args,url);
      rows.unshift(result);
    }else{
      const i=rows.findIndex(row=>row.id===args.id);
      if(i<0||args.previous&&(args.previous.title!==rows[i].title||args.previous.url!==rows[i].url))
        throw Error("Bookmark changed. Refresh browser_bookmarks.");
      if(method==="delete")result=rows.splice(i,1)[0];
      else if(method==="edit"){
        const url=bookmarkURL(args.url??rows[i].url);
        if(rows.some((r,j)=>j!==i&&r.url===url))throw Error("Address already bookmarked");
        result=rows[i]={...rows[i],url,title:String(args.title??rows[i].title).trim()||new URL(url).hostname};
      }else throw Error("Unknown bookmark action");
    }
    const next={rows,revision:lib.revision+1,migrated:lib.migrated||method==="migrate"};
    if(owner){
      fs.mkdirSync(path.dirname(lib.file),{recursive:true,mode:0o700});
      const tmp=lib.file+"."+crypto.randomUUID()+".tmp";
      try{
        fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600,flag:"wx",flush:true});
        fs.renameSync(tmp,lib.file);
      }finally{fs.rmSync(tmp,{force:true});}
    }
    Object.assign(lib,next);
    return result;
  }
  const recent=new Map();
  function bookData(owner,input){
    const lib=library(owner);
    return {scope:lib.scope,bookRevision:lib.revision,migrated:lib.migrated,
      ...(input.bookRevision===lib.revision&&input.scope===lib.scope?{}:{books:lib.rows})};
  }
  const handoffs=new Map();
  const takeover=()=>({status:"user_takeover",executed:false,message:"用户正在接手中",retryable:false});
  async function collaborate(instance,p,ctx){
    const action=p.name.slice(8),args=p.arguments||{};
    const {tabs}=await instance.call({name:"browser_tabs"},ctx);
    if(!ctx.validate()||!tabs.length)throw Error("Share a tab with this chat first.");
    const live=(await instance.ui({action:"list"})).tabs;
    if(!ctx.validate())throw Error("Browser request expired");
    const allowed=tabs.filter(t=>live.some(v=>v.tab===t.tab&&v.version===t.version));
    if(!allowed.length)throw Error("Page changed. Refresh browser_tabs.");
    if(action==="bookmarks"){
      const lib=library(ctx.owner);
      const q=String(args.query||"").toLowerCase();
      const rows=lib.rows.filter(r=>(r.title+" "+r.url).toLowerCase().includes(q));
      const start=args.offset??0,limit=args.limit??25;
      if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(limit)||limit<1)throw Error("Invalid bookmark range");
      const bookmarks=rows.slice(start,start+limit);
      return {bookmarks,total:rows.length,nextOffset:start+bookmarks.length<rows.length?start+bookmarks.length:null};
    }
    if((action==="tab_close"||action==="tab_action"||args.tab!==undefined)&&!args.tab)
      throw Error("Specify a tab from browser_tabs.");
    const grant=allowed.find(t=>t.write&&(!args.tab||t.tab===args.tab));
    if(!grant){
      if(allowed.some(t=>t.held&&(!args.tab||t.tab===args.tab)))return takeover();
      throw Error("Select a writable shared tab");
    }
    if(ctx.handoffs.get(grant.tab)!==handoffs.get(grant.tab))return takeover();
    const page=live.find(t=>t.tab===grant.tab);
    const record=tab=>recent.set(tab,{op:action,threadId:ctx.threadId,chain:ctx.chain,time:Date.now()});
    if(action==="bookmark_add"||action==="bookmark_edit"||action==="bookmark_delete"){
      if(action==="bookmark_add"&&!args.url&&!args.tab&&allowed.filter(t=>t.write).length>1)
        throw Error("Specify which shared tab to bookmark.");
      const body=action==="bookmark_add"?{url:args.url||page.url,title:args.title||(args.url?null:page.title)}:args;
      const bookmark=updateBooks(ctx.owner,action.slice(9),body);
      record(page.tab);
      return {bookmark};
    }
    const target={tab:page.tab,version:page.version};
    if(action==="bookmark_open"||action==="tab_open"){
      const url=action==="bookmark_open"?library(ctx.owner).rows.find(x=>x.id===args.id)?.url:args.url;
      if(!url)throw Error("Check the bookmark ID or address");
      if(args.tab&&action==="bookmark_open")return instance.call({name:"browser_navigate",arguments:{...target,url}},ctx);
      const inherited=page.grants.find(g=>g.write&&!g.all&&!g.project&&ctx.parents.includes(g.threadId));
      const threadId=inherited?.threadId||ctx.threadId;
      const label=inherited?.label||ctx.chain.at(-1)||threadId;
      const result=await instance.ui({action:"open",agentCreated:true,url:bookmarkURL(url),write:true,debug:grant.debug,
        recipient:{owner:ctx.owner,workspace:ctx.workspace,threadId,label}});
      if(!ctx.validate())throw Error("Browser request expired");
      record(result.tab);
      return {tab:result.tab,opened:true};
    }
    let input;
    if(action==="tab_close")input={action:"close"};
    else if(action==="tab_action"){
      if(["back","forward","reload"].includes(args.action))input={action:args.action};
      if(args.action==="zoom"&&Number.isFinite(args.scale))input={action:"zoom",scale:args.scale};
      if(["accept","dismiss"].includes(args.action))input={action:"dialog",accept:args.action==="accept"};
      if(["mobile","desktop","custom"].includes(args.action))input={action:"device",mode:args.action,ua:args.ua};
    }
    if(!input)throw Error("Choose an available tab action");
    if(page.active)throw Error("Tab is busy");
    const reply=await instance.ui({...target,...input,controlRevision:page.controlRevision},ctx);
    if(reply.status==="user_takeover")return reply;
    if(!ctx.validate())throw Error("Browser request expired");
    if(action==="tab_close")recent.delete(page.tab);
    else record(page.tab);
    return {tab:page.tab,submitted:true};
  }
  async function clear(){
    const target=profile();
    if(!target||!fs.existsSync(target))return;
    if(fs.realpathSync(target)!==path.resolve(target))throw Error("Invalid profile directory");
    await fs.promises.rm(target,{force:true,recursive:true,maxRetries:6});
  }
  const json=file=>JSON.parse(fs.readFileSync(file,"utf8"));
  function refresh(updated) {
    if(updated)release=updated;
    let current;
    try{current=json(path.join(directory,"android-plugins.json")).plugins?.[id];}catch{}
    let next="missing";
    if(current&&fs.existsSync(dir)) {
      if(!current.enabled)next="disabled";
      else if(!current.servers?.includes(service)||current.version!==release?.version)next="upgrade";
      else next="ready";
    }
    if(next==="ready" && state==="ready" && hash===release.sha256)return;
    if(plugin){
      const old=plugin;
      registry.delete(service);
      plugin=null;
      recent.clear();cache=null;
      void old.stop().catch(()=>{});
    }
    state=next;
    if(state!=="ready")return;
    try {
      const manifest=json(path.join(dir,"plugin.json"));
      if(manifest.apiVersion!==1||manifest.name!==id||manifest.version!==current.version||
         release.id!==id||!release.sha256)throw Error();
      const api=load(dir,release);
      const instance=api.create({chrome,temporary,observe,profile,clear});
      plugin=instance;
      hash=release.sha256;
      activeOwner=accountId();
      registry.set(service,{tools:[...instance.tools,...extraTools],version:manifest.version.replace(/-android$/, ''),call:async(p,c)=>{
        if(instance!==plugin||activeOwner!==c.owner)throw Error("Reopen the browser after switching accounts");
        const initial=new Map(handoffs);
        const seen=new Set(),chain=[],parents=[];
        let id=c.threadId;
        while(id&&!seen.has(id)){
          seen.add(id);
          const item=await session(id);
          if(!item)break;
          if(id!==c.threadId)parents.push(id);
          chain.unshift(item.agentNickname||item.title||item.agentRole||id);
          id=item.parentThreadId;
        }
        const ctx={...c,parents,chain,handoffs:initial,validate:()=>instance===plugin&&activeOwner===c.owner&&accountId()===c.owner&&c.validate()};
        if(extraTools.some(t=>t.name===p.name)){
          return collaborate(instance,p,ctx);
        }
        const tab=p.arguments?.tab;
        if(tab&&initial.get(tab)!==handoffs.get(tab)&&!["browser_snapshot","browser_screenshot","browser_debug","browser_element"].includes(p.name)){
          const {tabs}=await instance.call({name:"browser_tabs"},ctx);
          if(tabs.some(t=>t.tab===tab&&(t.write||t.held)))return takeover();
        }
        return instance.call(p,ctx);
      }});
    }catch{state="invalid";}
  }
  async function handle(body) {
    if(!plugin)return {state,tabs:[]};
    const instance=plugin;
    const owner=accountId();
    if(activeOwner!==owner) {
      activeOwner=owner;
      recent.clear();cache=null;
      await instance.stop();
      return {state,tabs:[],error:"account"};
    }
    const input={...body};
    delete input.recipient;delete input.agentCreated;
    if(input.action==="open"&&owner&&input.autoShare){
      input.all=!input.threadId;
      input.write=input.write!==false;input.debug=input.debug!==false;
      input.project=false;
    }
    if(input.action==="share"||input.action==="open"&&owner&&input.autoShare){
      const threadId=String(input.threadId||"");
      const row=threadId?await session(threadId):null,workspace=row?.workspace;
      if(!owner||!input.all&&(!workspace||!path.isAbsolute(workspace))||instance!==plugin||owner!==accountId())
        return {state,error:"identity"};
      input.recipient={threadId,workspace,owner,label:input.all?"":input.project?workspace:row.title||threadId};
    }
    try{
      if(input.action==="books"){
        if(input.scope!==scopeOf(owner))return {state,error:"account"};
        if(input.method!=="list")updateBooks(owner,input.method,input);
        return {state,...bookData(owner,input.method==="list"?input:{})};
      }
      const data=await instance.ui(input);
      if(instance!==plugin||owner!==accountId())return {state,error:"account"};
      if(input.stream&&(input.action==="frame"||input.action==="scroll"))return {state,...data};
      if(data.tabs&&recent.size){
        for(const tab of recent.keys())if(!data.tabs.some(t=>t.tab===tab&&t.grants.length))recent.delete(tab);
        for(const page of data.tabs){
          const last=recent.get(page.tab);
          if(last&&last.time>(page.last?.time||0))page.last=last;
        }
      }
      let books;
      try{books=bookData(owner,input);}
      catch{books={scope:scopeOf(owner),bookError:true};}
      return {state,persistent:!!owner,...books,...data};
    }catch(e){
      const error=/Bookmark changed/.test(e.message)?"bookChanged":
        /Address already bookmarked/.test(e.message)?"duplicate":
        /Cannot locate control/.test(e.message)?"control":
        /Page changed|Tab unavailable/.test(e.message)?"stale":
        /Invalid URL|Address unavailable|web address/.test(e.message)?"url":input.action==="books"?"bookError":"unavailable";
      return {state,error};
    }
  }
  let queue=Promise.resolve();
  function ui(body){
    const owner=accountId();
    if(owner===activeOwner){
      if(body.action==="take"||body.action==="resume"){
        handoffs.set(body.tab,Symbol());
        return handle(body);
      }
      if(["list","frame","resize","reconnect","scroll","pick"].includes(body.action))return handle(body);
    }
    const run=queue.then(()=>owner===accountId()?handle(body):{state,error:"account"});
    queue=run.catch(()=>{});
    return run;
  }
  refresh();
  function localCookie(body){
    const instance=plugin,owner=accountId();
    const valid=()=>instance&&instance===plugin&&owner===activeOwner&&owner===accountId()&&body.scope===scopeOf(owner);
    const run=queue.then(async()=>{
      if(!valid())return {error:"account"};
      try{
        const result=await instance.localCookie(body);
        return valid()?result:{error:"account"};
      }catch{return {error:"changed"};}
    });
    queue=run.catch(()=>{});
    return run;
  }
  return {ui,refresh,localCookie};
}
// One binary reply per pull. The client sends the next pull before decoding.
function screenStream(host){
  let page,channel,reading=false,closed=false,credit=0;
  function stop(){closed=true;}
  async function receive(buf,ws){
    if(closed)return;
    try{
      const q=JSON.parse(buf.toString("utf8"));
      if(!page){
        const {tab,version,layout}=q;
        if(typeof tab!=="string"||typeof version!=="string"||!Number.isInteger(layout))return ws.close();
        channel=q.action;
        page={tab,version,layout,stream:true};
      }
      if(channel!==q.action||page.tab!==q.tab||page.version!==q.version||page.layout!==q.layout)return ws.close();
      if(channel==="scroll"){
        const {x,y,delta,horizontal}=q;
        if(reading||![x,y,delta,horizontal].every(Number.isFinite))return ws.close();
        reading=true;
        const motion=q.gesture==null?{}:{gesture:q.gesture,phase:q.phase};
        const result=await host.ui({...page,action:"scroll",controlRevision:q.controlRevision,x,y,delta,horizontal,...motion});
        reading=false;
        if(!closed){
          if(result.state!=="ready"||result.error)return ws.close();
          ws.sendText(result.scroll?JSON.stringify(result.scroll):"ok");
        }
        return;
      }
      if(channel!=="frame"||credit>=2)return ws.close();
      // WebView may finish its vsync sample after the first frame request.
      if(Number.isFinite(q.refreshHz)&&q.refreshHz>=0)page.refreshHz=q.refreshHz;
      credit++;
      if(reading)return;
      reading=true;
      while(credit&&!closed){
        const r=await host.ui({...page,action:"frame",motion:true});
        if(closed)return;
        if(r.error||r.state!=="ready")return ws.close();
        credit--;
        if(r.image)ws.sendBinary(Buffer.from(r.image,"base64"));
        else ws.sendText("idle");
      }
      reading=false;
    }catch{ws.close();}
  }
  return {receive,stop};
}
module.exports={createBrowserHost,screenStream};
