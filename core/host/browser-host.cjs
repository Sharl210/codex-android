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

function createBrowserHost({directory,chrome,temporary,observe,registry,session,accountId,release}) {
  const dir=path.join(directory,"plugins-hub",id);
  let state="missing", plugin, hash, activeOwner;
  const profiles=path.join(directory,"browser-profiles");
  const profile=()=>activeOwner?path.join(profiles,crypto.createHash("sha256").update(activeOwner).digest("hex")):undefined;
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
      registry.set(service,{tools:instance.tools,version:instance.version,call:async(p,c)=>{
        if(instance!==plugin||activeOwner!==c.owner)throw Error("Reopen the browser after switching accounts");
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
        return instance.call(p,{...c,parents,chain,validate:()=>instance===plugin&&activeOwner===c.owner&&accountId()===c.owner&&c.validate()});
      }});
    }catch{state="invalid";}
  }
  async function handle(body) {
    if(!plugin)return {state,tabs:[]};
    const instance=plugin;
    const owner=accountId();
    if(activeOwner!==owner) {
      activeOwner=owner;
      await instance.stop();
      return {state,tabs:[],error:"account"};
    }
    const input={...body};
    delete input.recipient;
    if(input.action==="open"&&owner&&input.autoShare){
      input.all=!input.threadId;
      input.write=input.debug=true;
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
      const data=await instance.ui(input);
      if(instance!==plugin||owner!==accountId())return {state,error:"account"};
      return {state,persistent:!!owner,scope:owner?crypto.createHash("sha256").update(owner).digest("hex"):"guest",...data};
    }catch(e){
      const error=/Page changed|Tab unavailable/.test(e.message)?"stale":
        /Invalid URL|Address unavailable/.test(e.message)?"url":"unavailable";
      return {state,error};
    }
  }
  let queue=Promise.resolve();
  function ui(body){
    const owner=accountId();
    const run=queue.then(()=>owner===accountId()?handle(body):{state,error:"account"});
    queue=run.catch(()=>{});
    return run;
  }
  refresh();
  return {ui,refresh};
}
module.exports={createBrowserHost};
