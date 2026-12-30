"use strict";

const {randomBytes,createHash,timingSafeEqual}=require("node:crypto");
const path=require("node:path");
const fs=require("node:fs");
const version="2026-07-28";
const supported=["2025-11-25","2025-06-18","2025-03-26"];
const ID=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const envName="CE_TOOL_HOST_TOKEN";
const services={android_terminal:"terminal.cjs",android_automations:"automation-mcp.cjs",android_browser:"chromium.cjs"};
function section(name,port,legacy=false) {
  return "[mcp_servers."+name+"]\nurl = "+JSON.stringify("http://127.0.0.1:"+port+"/ce-tools/"+name)+
    '\nbearer_token_env_var = "'+envName+'"\n'+(name==="android_terminal"&&!legacy?"tool_timeout_sec = 2147483\n":"");
}

// EngineBridge writes a command/args pair followed by optional env and header tables.
function retireBrowserPlugin(text,codexDir) {
  if(!codexDir||!text.includes("chrome-devtools-plugin"))return text;
  const root=path.join(codexDir,"plugins-hub","chrome-devtools-plugin")+path.sep;
  const legacy=file=>typeof file==="string"&&file.startsWith(root)&&path.normalize(file)===file&&
    ["start-mcp.sh","live-browser-mcp.mjs","chrome-devtools-mcp","chrome-devtools-mcp.js","mcp.mjs"].includes(path.basename(file));
  const blocks=text.split(/(?=^\[)/m);
  const obsolete=new Set();
  for(const block of blocks){
    const match=block.match(/^\[mcp_servers\.([\w-]+)\]\r?\ncommand = (.+)\r?\nargs = (.+)\r?\n?/);
    if(!match)continue;
    let command,args;
    try{command=JSON.parse(match[2]);args=JSON.parse(match[3]);}catch{continue;}
    if(typeof command!=="string"||!Array.isArray(args))continue;
    if(legacy(command)||(["sh","bash","node"].includes(path.basename(command))&&legacy(args[0])))
      obsolete.add(match[1]);
  }
  if(!obsolete.size)return text;
  return blocks.filter(block=>{
    const table=block.match(/^\[mcp_servers\.([\w-]+)(?:\.(?:env|http_headers))?\]\r?(?:\n|$)/);
    return !table||!obsolete.has(table[1]);
  }).join("");
}

function configure(text,{port,extensionDir,node,codexDir}) {
  text=retireBrowserPlugin(text,codexDir);
  for(const [name,file] of Object.entries(services)) {
    const header="[mcp_servers."+name+"]";
    const block=new RegExp("^\\[mcp_servers\\."+name+"\\][^\\n]*\\n(?:[^\\[\\n][^\\n]*\\n|\\n|[^\\[\\n][^\\n]*$)*","m");
    const found=block.exec(text);
    if(!found) {
      if(!file)continue;
      if(!new RegExp("^\\s*\\[\\s*mcp_servers\\.[\"']?"+name+"\\b","m").test(text))
        text=text.trimEnd()+"\n\n"+section(name,port);
      continue;
    }
    const previous=file&&header+"\ncommand = "+JSON.stringify(node)+"\nargs = ["+JSON.stringify(path.join(extensionDir,file))+
      (name==="android_terminal"?', "--mcp"':"")+"]";
    const exact=found[0].replace(/\r/g,"").trim();
    const oldPort=Number(exact.match(/http:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
    if(exact===previous||oldPort&&[section(name,oldPort),section(name,oldPort,true)].some(x=>exact===x.trim())) {
      const next=section(name,port).trimEnd();
      if(next!==exact)text=text.replace(block,next+found[0].slice(found[0].trimEnd().length));
    }
  }
  return text;
}

function account(directory) {
  try {
    const file=JSON.parse(fs.readFileSync(path.join(directory,"auth.json"),"utf8"));
    const identity=file.tokens?.id_token?.split(".")[1];
    const claims=identity?JSON.parse(Buffer.from(identity,"base64url")):{};
    const key=file.tokens?.account_id||file.OPENAI_API_KEY||claims.sub;
    if (typeof key==="string"&&key) return createHash("sha256").update(key).digest("hex");
  }catch{}
  return null;
}

function createToolHost({registry,session,accountId,monitor,startTimeoutMs=1500}) {
  const secret=randomBytes(32).toString("hex");
  const authorization=Buffer.from("Bearer "+secret);
  const completed=new Map();
  const calls=new Map();
  const live=new Map();
  const budgets=new Map();
  // MCP HTTP and the app-server notification stream have no shared ordering.
  const waiting=new Map();
  function waitForStart(key,signal) {
    if(signal?.aborted||waiting.has(key)||waiting.size>=128)return null;
    return new Promise(resolve=>{
      const done=active=>{
        clearTimeout(timer);
        waiting.delete(key);
        signal?.removeEventListener("abort",cancel);
        resolve(active);
      };
      const cancel=()=>done(null);
      const timer=setTimeout(cancel,startTimeoutMs);
      waiting.set(key,done);
      signal?.addEventListener("abort",cancel,{once:true});
    });
  }
  function observe(message) {
    if (message?.type!=="mcp-notification" || message.hostId && message.hostId!=="local")return;
    const {method,params}=message;
    const id=params?.threadId||params?.thread?.id;
    if(!ID.test(id))return;
    if(method==="thread/started" && params.thread?.cwd) live.set(id,{workspace:params.thread.cwd,account:accountId()});
    if(method==="thread/closed") live.delete(id);
    if(method==="turn/started")budgets.set(id,{bytes:0});
    if(method==="thread/tokenUsage/updated"){
      const usage=params.tokenUsage;
      const item=budgets.get(id);
      if(item&&usage?.modelContextWindow&&usage?.last?.totalTokens)
        item.remaining=Math.max(0,usage.modelContextWindow-usage.last.totalTokens);
    }
    const item=params?.item;
    if(method==="item/started" && item?.type==="mcpToolCall" && registry.has(item.server)) {
      // A started event is for correlation only. A real authorized tools/call request is required.
      const key=id+":"+item.id;
      if(!calls.has(key))calls.set(key,{service:item.server,tool:item.tool,turnId:params.turnId,owner:accountId()});
      waiting.get(key)?.(calls.get(key));
    }
    if(method==="item/completed") {
      const key=id+":"+item?.id;
      calls.delete(key);
      waiting.get(key)?.(null);
    }
    if(method==="turn/completed"||method==="thread/closed") {
      for(const [key,finish] of waiting)if(key.startsWith(id+":"))finish(null);
      for(const key of calls.keys())if(key.startsWith(id+":"))calls.delete(key);
      budgets.delete(id);
    }
  }
  function authorized(req){
    const supplied=Buffer.from(req.headers.authorization||"");
    return !req.headers.origin && supplied.length===authorization.length && timingSafeEqual(supplied,authorization);
  }
  async function run(service,params,entry,signal) {
    const meta=params?._meta||{};
    const {threadId,callId}=meta;
    if(!ID.test(threadId)||typeof callId!=="string"||!callId)throw Error("Codex thread identity is required");
    const key=threadId+":"+callId;
    if(!entry.tools.some(t=>t.name===params.name)) throw Error("Tool not available");
    const owner=accountId();
    const active=owner && (calls.get(key) || await waitForStart(key,signal));
    if(!active||active.owner!==owner||active.service!==service||active.tool!==params.name)
      throw Error("No matching active Codex tool request");
    const saved=await session(threadId);
    const current=live.get(threadId);
    if(current&&current.account!==owner)throw Error("Account changed. Reopen the chat.");
    const workspace=saved?.workspace||current?.workspace;
    if(!workspace||!path.isAbsolute(workspace)||workspace.includes("\0"))throw Error("Thread project unavailable");
    const validate=()=>!signal?.aborted && registry.get(service)===entry && accountId()===owner && calls.get(key)===active;
    if(!validate())throw Error("Request expired");
    const stamp=createHash("sha256").update(JSON.stringify([service,owner,params.name,params.arguments])).digest("hex");
    if(completed.has(key)){
      const prior=completed.get(key);
      if(prior.stamp!==stamp)throw Error("Call ID already used");
      return prior.result;
    }
    const finish=monitor.start(service,threadId,workspace);
    const ledger=budgets.get(threadId)||{bytes:0};
    budgets.set(threadId,ledger);
    const manual=params.arguments?.cursor||params.arguments?.offset!==undefined||params.arguments?.keyword;
    const known=Number.isFinite(ledger.remaining);
    const allowance=known?Math.min(24000,Math.floor(ledger.remaining*.25)):8000;
    const budget=manual?6000:Math.max(0,Math.min(known?6000:2048,allowance-ledger.bytes));
    const reserve=service==="android_terminal"&&!manual?budget:0;
    ledger.bytes+=reserve;
    let actual=0;
    const result=Promise.resolve().then(()=>{
      if(!validate())throw Error("Request expired");
      return entry.call(params,{threadId,turnId:active.turnId,workspace,callId,owner,validate,budget});
    }).then(out=>{
      if(service==="android_terminal"&&!manual)actual=["text","stdout","stderr","errorPreview"].reduce((n,k)=>n+Buffer.byteLength(out[k]||""),0);
      return out;
    }).finally(()=>{
      ledger.bytes+=actual-reserve;
      finish();
      setTimeout(()=>completed.delete(key),60000).unref();
    });
    completed.set(key,{stamp,result});
    return result;
  }
  async function rpc(service,msg,header,signal) {
    const {id,method,params}=msg||{};
    const entry=registry.get(service);
    const error=(code,message)=>({jsonrpc:"2.0",id:id??null,error:{code,message}});
    if(msg?.jsonrpc!=="2.0"||!entry||typeof method!=="string")return error(-32600,"Invalid request");
    if(id===undefined)return null;
    const requested=params?._meta?.["io.modelcontextprotocol/protocolVersion"]||header;
    const modern=requested===version;
    const send=data=>({jsonrpc:"2.0",id,result:modern?{resultType:"complete",...data}:data});
    const serverInfo={name:service,version:entry.version||"2.0.0"};
    if(method==="server/discover")return modern?send({
      supportedVersions:[version],capabilities:{tools:{}},
      _meta:{"io.modelcontextprotocol/serverInfo":serverInfo},ttlMs:0,cacheScope:"private"
    }):error(-32602,"Protocol version required");
    if(method==="initialize")return send({protocolVersion:supported.includes(params?.protocolVersion)?params.protocolVersion:supported[0],
      serverInfo,capabilities:{tools:{}},...(entry.instructions?{instructions:entry.instructions}:{})});
    if(method==="ping")return send({});
    if(method==="tools/list")return send({tools:entry.tools});
    if(method!=="tools/call")return error(-32601,"Unknown method");
    try{
      const out=await run(service,params,entry,signal);
      if(Array.isArray(out?.content))return send(out);
      return send({content:[{type:"text",text:typeof out==="string"?out:JSON.stringify(out)}],isError:!!out?.error});
    }catch(e){
      return send({isError:true,content:[{type:"text",text:String(e.message||"Operation failed")}]});
    }
  }
  return {observe,rpc,authorized,environment:()=>({[envName]:secret})};
}

function reloader({send,contents,delay=300}) {
  let applied,scheduled,chain=Promise.resolve();
  return ()=>{
    if(scheduled)return scheduled;
    scheduled=new Promise(resolve=>setTimeout(resolve,delay)).then(()=>{
      scheduled=null;
      chain=chain.then(async()=>{
        const hash=createHash("sha256").update(contents()).digest("hex");
        if(hash===applied)return {ok:true,reloaded:false,unchanged:true};
        await send();
        applied=hash;
        return {ok:true,reloaded:true};
      }).catch(()=>({ok:false,reloaded:false}));
      return chain;
    });
    return scheduled;
  };
}
// Applies to the interactive app-server and its child agents, not scheduled read-only CLI jobs.
function interactiveArgs(argv) {
  return [...argv,"-c","features.shell_tool=false"];
}
module.exports={interactiveArgs,createToolHost,configure,section,reloader,account};
