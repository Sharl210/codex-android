"use strict";
// Run against the release's app-server binary, with a loopback-only model fixture.
const fs=require("node:fs");
const path=require("node:path");
const http=require("node:http");
const {spawn}=require("node:child_process");
const assert=require("node:assert/strict");
const {createInterface}=require("node:readline");
const {once}=require("node:events");
const {createToolHost,configure,interactiveArgs}=require("../core/host/tool-host.cjs");

async function main(deferStart,readOnly=false) {
  let pendingStart,waitingForStart=false;
  function deliverStart() {
    if(!waitingForStart||!pendingStart)return;
    tools.observe(pendingStart);
    pendingStart=null;
    waitingForStart=false;
  }
  const home=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-test-"));
  const requests=[],notifications=[],sent=[],acted=[],contexts=[];
  const delivered=[];
  let allowCompletion=false,reconnect=false,attempts=0;
  const userMessages=[];
  const requestCore=async(method,params)=>{
    const ack=await rpc(method,params);
    delivered.push({method,params});
    return ack;
  };
  const logText="start-"+"a".repeat(40954)+"inside-"+"z".repeat(40949)+"-end";
  assert.equal(Buffer.byteLength(logText),81920);
  const registry=new Map([
    ["terminal",require("../core/host/terminal.cjs")({requestCore,send:async request=>{if(!["status","result"].includes(request.verb))acted.push(request);if(request.verb==="list")return {tabs:[],hosts:[{id:"linux"},{id:"server-a",name:"Lab"}]};if(request.verb==="status")return allowCompletion?{state:"exited",exitCode:0}:{state:"running"};if(request.verb==="result")return {job:request.args.job,state:"exited",commandState:"completed",stdout:logText,stderr:""};if(request.verb==="open")return {tab:1,stdout:logText};return {job:"fixture-"+acted.length,host:request.args.host,command:request.args.command,state:"submitted",commandState:"submitted"};}})],
    ["android_automations",require("../core/host/automation-mcp.cjs")(()=>[])],
  ]);
  const tools=createToolHost({registry,session:async()=>({workspace:home}),accountId:()=>"test",
    monitor:{start:()=>()=>{}}});
  const server=http.createServer(async(req,res)=>{
    const send=(code,data)=>{res.writeHead(code,{"Content-Type":"application/json"});res.end(data&&JSON.stringify(data));};
    if(req.url.startsWith("/ce-tools/")){
      const service=req.url.split("/").at(-1);
      if(!tools.authorized(req)) {requests.push(["denied",service]);return send(403,{});}
      if(req.method!=="POST")return send(405,{});
      const chunks=[];for await(const chunk of req) chunks.push(chunk);
      const msg=JSON.parse(Buffer.concat(chunks));
      requests.push([msg.method,service]);
      const result=tools.rpc(service,msg,req.headers["mcp-protocol-version"]);
      if(deferStart&&msg.method==="tools/call"){
        waitingForStart=true;
        deliverStart();
      }
      const data=await result;
      if(msg.method==="tools/call")console.log("call",msg.params.name,Object.keys(msg.params._meta||{}),data.result?.isError,data.result?.isError&&data.result.content[0].text);
      if(!data)return send(202);
      return send(200,data);
    }
    if(req.url.startsWith("/v1/responses")){
      const chunks=[];for await(const chunk of req) chunks.push(chunk);
      const input=JSON.parse(Buffer.concat(chunks));
      const names=(input.tools||[]).map(t=>t.name);
      const number=sent.length;
      if(!number)console.log(input.tools.filter(x=>x.name?.includes("terminal")).map(x=>[x.type,x.name,x.tools?.map(t=>t.name)]));
      contexts.push(JSON.stringify(input.input));
      sent.push(names);
      console.log("model turn",number,names.filter(n=>/terminal|automations/.test(n)));
      if(reconnect){
        attempts++;
        res.writeHead(503,{"Content-Type":"application/json"});
        res.end('{"error":{"message":"temporary error"}}');
        return;
      }
      if(number===2&&!deferStart&&!readOnly){
        allowCompletion=true;
        for(let i=0;i<100&&!delivered.length;i++)await new Promise(resolve=>setTimeout(resolve,50));
      }
      const emit=event=>res.write("event: "+event.type+"\ndata: "+JSON.stringify(event)+"\n\n");
      res.writeHead(200,{"Content-Type":"text/event-stream"});
      const response={id:"resp_"+number,object:"response",model:"gpt-5.4",status:"in_progress",output:[]};
      emit({type:"response.created",response});
      const item=number===0 ? {type:"function_call",id:"fc_1",namespace:"mcp__terminal",name:"terminal_list",arguments:"{}",call_id:"call_test1",status:"completed"}:
        number===1 ? {type:"function_call",id:"fc_2",namespace:"mcp__terminal",name:"terminal_linux_sandbox_exec",
          arguments:JSON.stringify({command:"cat /etc/debian_version",execution:"background"}),call_id:"call_test2",status:"completed"}:
        number===2&&!readOnly ? {type:"function_call",id:"fc_3",namespace:"mcp__terminal",name:"terminal_ssh_exec",
          arguments:JSON.stringify({host:"server-a",command:"pwd",execution:"background"}),call_id:"call_test3",status:"completed"}:
        number===3&&!readOnly ? {type:"function_call",id:"fc_4",namespace:"mcp__terminal",name:"terminal_device_open",
          arguments:"{}",call_id:"call_test4",status:"completed"}:
        {type:"message",id:"m2",role:"assistant",content:[{type:"output_text",text:"done"}],status:"completed"};
      emit({type:"response.output_item.added",output_index:0,item});
      emit({type:"response.output_item.done",output_index:0,item});
      emit({type:"response.completed",response:{...response,status:"completed",output:[item]}});
      return res.end();
    }
    send(404,{});
  });
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const port=server.address().port;
  const config=configure('model="gpt-5.4"\nmodel_provider="fixture"\n[model_providers.fixture]\nname="fixture"\nbase_url="http://127.0.0.1:'+port+'/v1"\nwire_api="responses"\n[features]\ncode_mode=false\ncode_mode_only=false\n[projects.'+JSON.stringify(home)+']\ntrust_level="trusted"\n',
    {port,extensionDir:home,node:process.execPath});
  fs.writeFileSync(path.join(home,"config.toml"),config);
  const child=spawn(process.argv[2],interactiveArgs(["app-server","--listen","stdio://"]),{env:{PATH:process.env.PATH,HOME:home,
    CODEX_HOME:home,...tools.environment(),RUST_LOG:"error"},cwd:home,stdio:["pipe","pipe","pipe"]});
  const pending=new Map();
  let sequence=0,finished;
  const done=new Promise(resolve=>{finished=resolve;});
  child.stderr.on("data",b=>console.error(b.toString().slice(0,460)));
  const write=x=>child.stdin.write(JSON.stringify({...x,jsonrpc:"2.0"})+"\n");
  const rpc=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence;
    pending.set(id,reply=>reply.error?reject(Error(method+" "+JSON.stringify(reply.error))):resolve(reply.result));
    const packet=registry.get("terminal").forTurn({type:"mcp-request",hostId:"local",request:{id,method,params}});
    write(packet.request);
  });
  createInterface({input:child.stdout}).on("line",line=>{
    const msg=JSON.parse(line);
    if(msg.method&&msg.id!=null){write({id:msg.id,error:{code:-32601,message:"unsupported"}});return;}
    if(msg.id!=null){pending.get(msg.id)?.(msg);pending.delete(msg.id);return;}
    if(msg.method==="item/started"||msg.method==="item/completed"){
      const i=msg.params.item;
      if(msg.method==="item/started"&&i.type==="userMessage")userMessages.push(i.content[0].text);
      notifications.push([msg.method,i.type,i.server,i.tool,i.id]);
    }
    const event={type:"mcp-notification",...msg};
    registry.get("terminal").observe(event);
    if(deferStart&&msg.method==="item/started"&&msg.params.item.type==="mcpToolCall"){
      pendingStart=event;
      deliverStart();
    }else tools.observe(event);
    if(msg.method==="turn/completed")finished();
  });
  let timeout;
  const run=async()=>{
    await rpc("initialize",{clientInfo:{name:"ce_test",title:"Test",version:"0.0.1"},capabilities:{experimentalApi:true}});
    write({method:"initialized"});
    const thread=(await rpc("thread/start",{cwd:home,approvalPolicy:"never",sandbox:readOnly?"read-only":"danger-full-access"})).thread;
    const status=await rpc("mcpServerStatus/list");
    console.log(status.data.map(s=>[s.name,Object.keys(s.tools||{}).length]));
    const initial=await rpc("turn/start",{threadId:thread.id,input:[{type:"text",text:"List attached terminals.",text_elements:[]}]});
    await done;
    assert.match(contexts[0],/terminal_linux_sandbox_exec/);
    assert.match(contexts[0],/未指定时默认 Linux 沙盒.*terminal_transfer_status/);
    for(const names of sent) {
      assert(!names.some(n=>["exec_command","write_stdin","shell","shell_command","local_shell"].includes(n)));
      assert(names.includes("mcp__terminal"));
      assert(!names.includes("mcp__android_terminal"));
    }
    if(!readOnly){
      allowCompletion=true;
      for(let i=0;i<100&&delivered.length<2;i++)await new Promise(resolve=>setTimeout(resolve,50));
      assert.equal(delivered.length,2,"app-server did not acknowledge both background completions");
      assert(delivered.every(d=>d.method==="thread/inject_items"&&d.params.threadId===thread.id));
      assert.deepEqual(userMessages,["List attached terminals."]);
      const rows=registry.get("terminal").terminalEvents(thread.id);
      assert.equal(rows.length,2);
      assert(rows.every(row=>row.turnId===initial.turn.id&&row.notified));
      const direct=JSON.parse(contexts[4]).find(m=>m.type==="function_call_output"&&m.call_id==="call_test4");
      assert(JSON.stringify(direct)?.includes(logText),"direct tool output truncated");
      assert(rows.every(row=>row.deliveredAt&&row.displayTurnId===initial.turn.id));
      if(!deferStart){
        assert.equal(rows.find(row=>row.id==="fixture-2").afterItemId,"call_test2");
        const during=JSON.parse(contexts[3]);
        assert(during.some(m=>m.role==="developer"&&m.content.some(c=>c.text?.includes("终端后台任务 fixture-2 已结束"))));
        assert(during.some(m=>m.type==="function_call_output"&&m.call_id==="call_test3"));
        console.log("in-flight developer receipt and tool output preserved");
      }
      const followup=new Promise(resolve=>{finished=resolve;});
      await rpc("turn/start",{threadId:thread.id,input:[{type:"text",text:"Review finished jobs.",text_elements:[]}]});
      await followup;
      assert.deepEqual(userMessages,["List attached terminals.","Review finished jobs."]);
      const notices=JSON.parse(contexts.at(-1)).filter(m=>m.role==="developer").flatMap(m=>m.content.map(c=>c.text));
      for(const job of ["fixture-2","fixture-4"])assert.equal(notices.filter(s=>s?.includes("终端后台任务 "+job+" 已结束")).length,1);
      assert.equal(notices.filter(s=>s?.includes(logText)).length,2);
      // A pre-upgrade host only saved receipt metadata. Read the real rollout with a fresh host.
      const storage=path.join(home,"legacy-host");
      const {scope}=require("../core/host/terminal-history.cjs");
      const sessions=require("../core/host/workbench-sessions.cjs").createWorkbenchSessions({codexDir:home,storageDir:storage});
      const receipts=path.join(storage,"terminal-events");
      fs.mkdirSync(receipts,{recursive:true});
      fs.writeFileSync(path.join(receipts,scope("test",thread.id)+".jsonl"),rows.map(row=>JSON.stringify(row)).join("\n"));
      const priorHost=require("../core/host/terminal.cjs")({accountId:()=>"test",storage,
        readSession:sessions.sessionRows,send:()=>assert.fail("replayed a command"),requestCore:()=>assert.fail("duplicate notification")});
      const priorJobs=await priorHost.listBackground(thread.id);
      assert.equal(priorJobs.length,2);
      for(const [id,command] of [["fixture-2","cat /etc/debian_version"],["fixture-4","pwd"]]){
        const detail=await priorHost.backgroundOutput(id,null,thread.id);
        assert.equal(detail.command,command);
        assert.equal(detail.stdout,logText);
        assert(detail.notified&&detail.archived);
      }
      console.log("Recovered both 81920-byte outputs from a live app-server rollout without replay");
      console.log("app-server delivered both 81920-byte completion notices to the originating model context");
    }
    if(!deferStart&&!readOnly){
      const prior=(await rpc("thread/turns/list",{threadId:thread.id,limit:1,sortDirection:"desc",itemsView:"full"})).data[0];
      await rpc("thread/revert",{threadId:thread.id,beforeTurnId:prior.id});
      const retry=new Promise(resolve=>{finished=resolve;});
      const text="你有自己的终端环境吗就是不是我真机的是你自己的沙盒那种";
      await rpc("turn/start",{threadId:thread.id,input:[{type:"text",text,text_elements:[]}]});
      await retry;
      const messages=JSON.parse(contexts.at(-1));
      assert(messages.some(m=>m.role==="developer" && m.content.some(c=>c.text?.includes("独立的用户空间")&&c.text.includes("terminal_linux_sandbox_open"))));
      assert.equal(messages.at(-1).content[0].text,text);
      console.log("regenerated turn includes on-device Debian context");
      const threadId=thread.id;
      reconnect=true;
      const stop=new Promise(resolve=>{finished=resolve;});
      const before=await rpc("turn/start",{threadId,input:[{type:"text",text:"Original before stop",text_elements:[]}]});
      for(let i=0;i<150&&attempts<2;i++)await new Promise(resolve=>setTimeout(resolve,20));
      assert(attempts>=2);
      await rpc("turn/interrupt",{threadId,turnId:before.turn.id});
      await stop;
      reconnect=false;
      const list=async()=> (await rpc("thread/turns/list",{threadId,limit:10,sortDirection:"desc",itemsView:"summary"})).data;
      const old=await list();
      assert.equal(old[0].status,"interrupted");
      assert.equal(old[0].id,before.turn.id);
      await rpc("thread/revert",{threadId,beforeTurnId:before.turn.id});
      const revised=new Promise(resolve=>{finished=resolve;});
      const updated=await rpc("turn/start",{threadId,input:[{type:"text",text:"Edited after stop",text_elements:[]}]});
      await revised;
      assert.deepEqual((await list()).map(t=>t.id),[updated.turn.id,...old.slice(1).map(t=>t.id)]);
      assert(!contexts.at(-1).includes("Original before stop"));
      assert(contexts.at(-1).includes("Edited after stop"));
      assert(contexts.at(-1).includes(text));
      console.log("provider retry, manual stop, revert, resend and original prefix verified");
    }
    const parent=thread.id;
    const latest=(await rpc("thread/turns/list",{threadId:parent,limit:1,sortDirection:"desc",itemsView:"full"})).data[0];
    const opts={threadId:parent,cwd:home,runtimeWorkspaceRoots:[home],threadSource:"side_chat",
      lastTurnId:latest.id,excludeTurns:true,ephemeral:true};
    const recovery=fs.readFileSync(path.join(__dirname,"../web/__ce_recover_fork.js"),"utf8");
    const patch=fs.readFileSync(path.join(__dirname,"../build/tools/patch_workbench_webview.py"),"utf8");
    const replacement=patch.match(/FORK_REPLACEMENT = br"""([\s\S]+?)"""/)[1]
      .replace("__CE_RECOVERY__",()=>recovery.replaceAll("window.__ce","ceRecovery.__ce"));
    const create=Function("o","r","i","v","return (async()=>"+replacement+")()");
    const calls=[];
    const result=await create({ceOpening:true,sideConversation:true,ephemeral:true,ceSeed:[
      {type:"message",role:"user",content:[{type:"input_text",text:"Opening turn"}]}
    ]},{request:{threadId:parent,cwd:home,runtimeWorkspaceRoots:[home],threadSource:"side_chat",ephemeral:true}},
      {getHostId:()=>"local",sendRequest(method,params){calls.push(method);return rpc(method,params);}});
    assert.deepEqual(calls,["thread/start","thread/inject_items"]);
    assert.equal(result.thread.ephemeral,true);
    assert.notEqual(result.thread.id,parent);
    await rpc("thread/unsubscribe",{threadId:result.thread.id});
    console.log("first-turn side chat verified against the embedded manager request");
    const side=(await rpc("thread/fork",opts)).thread;
    assert.notEqual(side.id,parent);
    assert.equal(side.ephemeral,true);
    const boundary={type:"message",role:"user",content:[{type:"input_text",text:"Side chat"}]};
    await rpc("thread/inject_items",{threadId:side.id,items:[boundary]});
    const answer=new Promise(resolve=>{finished=resolve;});
    await rpc("turn/start",{threadId:side.id,input:[{type:"text",text:"Check side chat.",text_elements:[]}]});
    await answer;
    assert.equal(notifications.at(-1)[1],"agentMessage");
    assert.match(contexts.at(-1),/未指定时默认 Linux 沙盒.*terminal_linux_sandbox_open/);
    const saved=(await rpc("thread/fork",{...opts,threadSource:"user",ephemeral:false})).thread;
    assert.equal(saved.ephemeral,false);
    assert.notEqual(saved.id,side.id);
    await rpc("thread/inject_items",{threadId:saved.id,items:[boundary,
      {type:"message",role:"assistant",content:[{type:"output_text",text:"done"}]}]});
    await rpc("thread/unsubscribe",{threadId:side.id});
    const reopened=(await rpc("thread/fork",opts)).thread;
    assert.notEqual(reopened.id,side.id);
    await rpc("thread/unsubscribe",{threadId:reopened.id});
    assert.equal((await rpc("thread/turns/list",{threadId:parent,limit:1,sortDirection:"desc",itemsView:"full"})).data[0].id,latest.id);
    console.log("side chat verified: open, answer, save, release and reopen");
    await rpc("config/mcpServer/reload");
    const terminal=status.data.find(s=>s.name==="terminal");
    assert(terminal,"terminal not registered");
    assert.deepEqual(Object.keys(terminal.tools||{}).sort(),[
      "terminal_close","terminal_device_exec","terminal_device_open","terminal_input","terminal_key","terminal_linux_sandbox_exec","terminal_linux_sandbox_open","terminal_list","terminal_read",
      "terminal_result","terminal_run","terminal_ssh_exec","terminal_ssh_open","terminal_transfer","terminal_transfer_status","terminal_wait"
    ]);
    if(readOnly){
      assert.equal(acted.length,1);
      assert.match(contexts[2],/requires approval/);
    }else{
      assert.deepEqual(acted.map(a=>a.verb),["list","exec","list","exec","open"]);
      assert.deepEqual(acted[3].args,{host:"server-a",command:"pwd",execution:"background"});
      assert.deepEqual(acted[4].args,{});
      assert(acted.every(a=>a.thread===thread.id));
      assert.equal(acted[1].thread,thread.id);
      assert.equal(acted[1].verb,"exec");
      assert.deepEqual(acted[1].args,{host:"linux",command:"cat /etc/debian_version",execution:"background"});
    }
    assert.equal(acted[0].thread,thread.id);
    assert.equal(acted[0].verb,"list");
  };
  try {
    await Promise.race([run(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error("timeout")),30000);})]);
    console.log("app-server verified",deferStart?"request first":"normal delivery");
  }finally{
    clearTimeout(timeout);child.kill();server.closeAllConnections();server.close();
    console.log(requests.slice(0,20),notifications.slice(-8));
    await Promise.race([once(child,"exit"),new Promise(r=>setTimeout(r,1500))]);
    fs.rmSync(home,{recursive:true,force:true});
  }
}
main(false).then(()=>main(true)).then(()=>main(false,true)).catch(e=>{console.error(e.message);process.exitCode=1;});
