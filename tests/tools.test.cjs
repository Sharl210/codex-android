"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {createToolHost,configure,reloader}=require("../core/host/tool-host.cjs");
const {monitor}=require("../core/host/process-monitor.cjs");
const {createWorkbenchTools}=require("../core/host/workbench-tools.cjs");

test("read-only file roots can preview entries but reject writes",async t=>{
  const dir=await fs.promises.mkdtemp(path.join(require("node:os").tmpdir(),"ce-read-only-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  await fs.promises.writeFile(path.join(dir,"root.txt"),"preview");
  const tools=createWorkbenchTools({getWorkspace:()=>dir,isAllowedWorkspace:real=>real===dir,
    readOnly:true,isAllowedEntry:entry=>!entry.startsWith(path.join(dir,"blocked"))});
  const listing=await tools.listFiles("");
  assert.deepEqual(listing.entries.map(entry=>entry.name),["root.txt"]);
  const file=await tools.readFile("root.txt");
  assert.equal(file.text,"preview");
  assert.equal(file.revision,null);
  await assert.rejects(tools.saveFile({workspace:dir,path:"root.txt",text:"changed",revision:"unused"}),/read-only/);
  assert.equal(await fs.promises.readFile(path.join(dir,"root.txt"),"utf8"),"preview");
});
test("file path lookup distinguishes directories and files and listings expose modification times",async t=>{
  const dir=await fs.promises.mkdtemp(path.join(require("node:os").tmpdir(),"ce-entry-info-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  await fs.promises.mkdir(path.join(dir,"sub"));
  await fs.promises.writeFile(path.join(dir,"item.txt"),"x");
  const tools=createWorkbenchTools({getWorkspace:()=>dir,isAllowedWorkspace:real=>real===dir});
  assert.deepEqual(await tools.entryInfo("sub"),{path:"sub",type:"directory"});
  assert.deepEqual(await tools.entryInfo("item.txt"),{path:"item.txt",type:"file"});
  const listing=await tools.listFiles("");
  assert.deepEqual(listing.entries.map(entry=>entry.name).sort(),["item.txt","sub"]);
  assert.ok(listing.entries.every(entry=>Number.isFinite(entry.mtimeMs)));
});
test("large listings retain every regular entry across APK renames, including the tail",async t=>{
  const dir=await fs.promises.mkdtemp(path.join(require("node:os").tmpdir(),"ce-download-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(let i=0;i<2150;i++)fs.writeFileSync(path.join(dir,"entry-"+i),"x");
  const tools=createWorkbenchTools({getWorkspace:()=>dir,isAllowedWorkspace:real=>real===dir});
  const original="示例应用_4.2.1.apk";
  let previous=original;
  fs.writeFileSync(path.join(dir,original),"apk");
  fs.writeFileSync(path.join(dir,".env"),"");
  fs.symlinkSync(original,path.join(dir,"not-an-apk"));
  for(const name of [original,"000-"+original,"示例应用_4.2.1cjdjdjd.apk",original]){
    if(name!==previous)fs.renameSync(path.join(dir,previous),path.join(dir,name));
    const {entries,truncated}=await tools.listFiles("");
    const names=new Set(entries.map(e=>e.name));
    assert.equal(truncated,false);
    assert.equal(entries.length,2151);
    assert.equal(names.size,entries.length);
    assert.ok(names.has(name)&&names.has("entry-2149"));
    assert.ok(!names.has(".env")&&!names.has("not-an-apk"));
    if(name!==previous)assert.ok(!names.has(previous));
    assert.ok(entries.every(entry=>Number.isFinite(entry.mtimeMs)));
    previous=name;
  }
});
test("the Android filesystem root stays browsable through direct paths",{skip:!(["linux","android"].includes(process.platform))},async()=>{
  const tools=createWorkbenchTools({getWorkspace:()=>"/",isAllowedWorkspace:real=>real==="/",
    readOnly:true,isAllowedEntry:entry=>!/^\/(?:proc|sys|dev)(?:\/|$)/.test(entry)});
  const listing=await tools.listFiles("");
  assert.ok(listing.entries.length>0);
  assert.ok(listing.entries.every(entry=>!/^\/(?:proc|sys|dev)(?:\/|$)/.test(entry.path)));
});
test("config changes only the two exact managed commands and preserves other definitions",()=>{
  const cfg={node:"/ce/node",extensionDir:"/ce/host",port:19991};
  const original='[mcp_servers.android_terminal]\ncommand = "/ce/node"\nargs = ['+JSON.stringify(path.join(cfg.extensionDir,"terminal.cjs"))+', "--mcp"]\n';
  const custom='[mcp_servers.android_automations]\ncommand = "custom"\nargs = ["this user data stays"]\n';
  const managed=configure(original+'\n'+custom,cfg);
  assert(managed.includes(custom));
  assert(managed.includes("ce-tools/terminal")&&!managed.includes("android_terminal"));
  assert.equal(configure(managed,cfg),managed);
  const changed=configure(managed,{...cfg,port:19994});
  assert(!changed.includes("19991"));
  assert.equal(changed.split("[mcp_servers.terminal]").length,2);
  const previous=managed.replaceAll("mcp_servers.terminal","mcp_servers.android_terminal").replaceAll("/ce-tools/terminal","/ce-tools/android_terminal");
  for(const legacy of [previous,previous.replace("tool_timeout_sec = 2147483\n",""),previous.replaceAll("\n","\r\n")]){
    const migrated=configure(legacy,cfg);
    assert(!migrated.includes("android_terminal"));
    assert.equal(migrated.split("[mcp_servers.terminal]").length,2);
    assert(migrated.includes("tool_timeout_sec = 2147483"));
    assert.equal(configure(migrated,cfg),migrated);
  }
  const user='[mcp_servers.android_terminal]\ncommand = "custom"\n';
  assert(configure(user,cfg).includes(user));
});
test("upgrades retire the bundled browser launcher without touching unrelated browser tools",()=>{
  const cfg={node:"/ce/node",extensionDir:"/ce/host",codexDir:"/ce/.codex",port:19991};
  const dir=path.join(cfg.codexDir,"plugins-hub","chrome-devtools-plugin");
  const block=(name,file,cmd="/system/bin/sh")=>"[mcp_servers."+name+"]\ncommand = "+JSON.stringify(cmd)+
    "\nargs = "+JSON.stringify([file])+"\n";
  const old=block("chrome-devtools",path.join(dir,"mcp","bin","start-mcp.sh"))+
    '[mcp_servers.chrome-devtools.env]\nA = "B"\n'+block("android_browser",path.join(dir,"live-browser-mcp.mjs"),cfg.node);
  const keep=block("mine",path.join(dir+"-custom","mcp","bin","start-mcp.sh"))+
    block("other",path.join(dir,"mcp","custom.sh"))+
    block("external",path.join(dir,"live-browser-mcp.mjs"),"custom")+
    '[mcp_servers.chrome-devtools-new]\nurl = "http://localhost:12345"\n[preferences]\nkeep = true\n';
  for(const eol of ["\n","\r\n"]){
    const doc=(old+keep).replaceAll("\n",eol);
    const migrated=configure(doc,cfg);
    assert.ok(migrated.startsWith(keep.trimEnd().replaceAll("\n",eol)));
    assert.ok(migrated.includes("ce-tools/android_browser"));
    assert.equal(configure(migrated,cfg),migrated);
  }
});
test("no dispatch for mismatched calls, stale accounts, unverified tools or duplicate mutations",async()=>{
  const threadId=randomUUID(),other=randomUUID();
  let calls=0,account="a";
  const service="terminal", name="terminal_device_open";
  const registry=new Map([[service,require("../core/host/terminal.cjs")({send:async r=>{
    assert.equal(r.thread,threadId);calls++;return {ok:true};
  }})]]);
  const host=createToolHost({registry,session:async()=>({workspace:"/local"}),accountId:()=>account,startTimeoutMs:30,monitor:{start:()=>()=>{}}});
  const request={jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:{},_meta:{threadId,callId:"one"}}};
  const call=(r=request)=>host.rpc(service,r).then(x=>x.result);
  assert.equal(host.authorized({headers:{}}),false);
  assert.equal(host.authorized({headers:{authorization:"Bearer "+host.environment().CE_TOOL_HOST_TOKEN,origin:"http://localhost"}}),false);
  assert((await call()).isError);
  const event={type:"mcp-notification",method:"item/started",params:{threadId,item:{id:"one",type:"mcpToolCall",tool:name,server:service}}};
  host.observe(event);
  const forged=structuredClone(request);
  forged.params._meta.threadId=other;
  assert((await call(forged)).isError);
  account="b";
  assert((await call()).isError);
  account="a";
  assert(!(await call()).isError);
  assert(!(await call()).isError);
  assert.equal(calls,1);
  host.observe({...event,method:"item/completed"});
  assert((await call()).isError);
  const version="2026-07-28";
  const discovery=await host.rpc(service,{jsonrpc:"2.0",method:"server/discover",id:9,params:{_meta:{"io.modelcontextprotocol/protocolVersion":version}}});
  assert.equal(discovery.result.resultType,"complete");
  assert.deepEqual(discovery.result.supportedVersions,[version]);
});

test("a reordered MCP start correlates exactly once or stops on cancel, expiry and identity changes",async()=>{
  const threadId=randomUUID(), name="terminal_list", service="terminal";
  let account="a";
  const actions=[];
  const registry=new Map([[service,require("../core/host/terminal.cjs")({send:async r=>{
    actions.push(r.callId);return {tabs:[]};
  }})]]);
  const host=createToolHost({registry,session:async()=>({workspace:"/local"}),accountId:()=>account,
    startTimeoutMs:50,monitor:{start:()=>()=>{}}});
  const call=(callId,signal)=>host.rpc(service,{jsonrpc:"2.0",id:1,method:"tools/call",
    params:{name,arguments:{},_meta:{threadId,callId}}},undefined,signal).then(r=>r.result);
  const event=(id,method="item/started",tool=name)=>host.observe({type:"mcp-notification",
    method,params:{threadId,item:{id,type:"mcpToolCall",server:service,tool}}});
  const first=call("ok");
  assert((await call("ok")).isError);
  event("unrelated");
  assert.deepEqual(actions,[]);
  event("ok");
  event("ok");
  assert(!(await first).isError);
  assert(!(await call("ok")).isError);
  event("ok","item/completed");
  const controller=new AbortController();
  const closed=call("closed",controller.signal);
  controller.abort();
  event("closed");
  assert((await closed).isError);
  for(const method of ["item/completed","turn/completed","thread/closed"]){
    const stopped=call(method);
    event(method,method);
    event(method);
    assert((await stopped).isError);
  }
  const pending=call("changed");
  account="b";event("changed");
  assert((await pending).isError);
  const wrongTool=call("wrong");
  event("wrong","item/started","terminal_device_open");
  assert((await wrongTool).isError);
  const removed=call("removed");
  event("removed");
  registry.set(service,{...registry.get(service)});
  assert((await removed).isError);
  assert((await call("late")).isError);
  event("late");
  assert.deepEqual(actions,["ok"]);
});

test("only successful reloads are deduplicated",async()=>{
  let text="A",runs=0,fail=false;
  const request=reloader({contents:()=>text,delay:2,send:async()=>{runs++;if(fail)throw Error("unavailable");}});
  const [first,second]=await Promise.all([request(),request()]);
  assert.deepEqual(first,second);assert.equal(runs,1);
  assert((await request()).unchanged);
  text="B";fail=true;
  assert.equal((await request()).ok,false);
  fail=false;assert((await request()).reloaded);
  assert.equal(runs,3);
});
test("procfs excludes foreign UIDs, redacts argv and notices reused PIDs",async t=>{
  const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-proc-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,"uptime"),"123.4 400");
  const sample=monitor({uid:10,directory:dir,clock:()=>1e6}).sample;
  for(const pid of [1,2]){
    const p=path.join(dir,String(pid));fs.mkdirSync(p);
    fs.writeFileSync(path.join(p,"status"),"Uid:\t"+(pid===1?10:12)+"\t20\nVmRSS: 100 kB\n");
    fs.writeFileSync(path.join(p,"stat"),pid+" (example ) spaced) S 42 "+"0 ".repeat(17)+"1700 0");
    fs.writeFileSync(path.join(p,"cmdline"),"/private/bin/node\0/tmp/mcp.mjs\0private URL\0");
    fs.writeFileSync(path.join(p,"smaps_rollup"),"Pss: 20 kB\nSwapPss: 77 kB\nPrivate_Dirty: 44 kB\n");
  }
  const first=await sample();
  assert.equal(first.rows.length,1);
  const row=first.rows[0];
  assert.deepEqual([row.start,row.ppid,row.pss,row.swap,row.dirty,row.rss],[1700,42,20,77,44,100]);
  assert(!JSON.stringify(first).includes("private"));
  fs.writeFileSync(path.join(dir,"1","stat"),"1 (test) S 42 "+"0 ".repeat(17)+"1900 0");
  const next=await sample();
  assert.deepEqual(next.added,["1-1900"]);assert.deepEqual(next.gone,["1-1700"]);
});

test("every automation tool against a temporary scheduler and cancellable local worker",{skip:process.platform!=="linux"},async t=>{
  const storage=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-schedule-"));
  t.after(()=>fs.rmSync(storage,{recursive:true,force:true}));
  const binary=path.join(storage,"worker");
  fs.writeFileSync(binary,"#!/bin/sh\nexec sleep 20\n",{mode:0o700});
  const handler=require("../core/host/workbench-automations.cjs")({
    storage,binary,workspace:()=>storage,allowed:dir=>dir===storage,projects:()=>[storage],
    allSessions:async()=>({sessions:[{id:"main",workspace:storage,title:"example"}]})
  });
  const agent=require("../core/host/automation-mcp.cjs")(handler),seen=new Set();
  async function invoke(action,args={}){
    const name="automation_"+action;
    const result=await agent.call({name,arguments:args});
    assert.equal(result.error,undefined,action+" "+result.error);
    seen.add(name);
    return result;
  }
  assert.equal((await invoke("sessions")).sessions[0].threadId,"main");
  const {id}=await invoke("create",{name:"fixture",prompt:"local test",target:"project",minutes:30});
  assert.ok(id);
  assert.equal((await invoke("update",{id,name:"changed"})).name,"changed");
  assert.equal((await invoke("pause",{id})).enabled,false);
  assert.equal((await invoke("resume",{id})).enabled,true);
  assert.equal((await invoke("run",{id})).state,"running");
  await invoke("cancel",{id});
  for(let i=0;i<40&&(await invoke("view",{id})).state==="running";i++)
    await new Promise(r=>setTimeout(r,25));
  assert.equal((await invoke("delete",{id})).removed,id);
  assert.deepEqual((await invoke("list")).tasks,[]);
  assert.deepEqual(seen,new Set(agent.tools.map(t=>t.name)));
});

test("terminal tool adapter: persistent local PTY and one-shot job contract",{skip:process.platform!=="linux",timeout:15000},async t=>{
  const {spawn,execFile}=require("node:child_process");
  const {once}=require("node:events");
  const {promisify}=require("node:util");
  const context={threadId:"A",owner:"fixture",workspace:"/tmp",validate:()=>true};
  let child,output="",job;
  t.after(()=>{if(child&&child.exitCode==null)child.kill();});
  // Substitute the Android socket with an isolated local receiver. Real SSH
  // transport and host verification run separately in tests/ssh/fixture.py.
  const agent=require("../core/host/terminal.cjs")({session:async()=>null,send:async request=>{
    const {verb,args}=request;
    assert.equal(request.thread,"A");
    if(args.host==="linux"){
      assert.equal(args.cwd,"/work");
      if(verb==="open")return {tab:2};
      assert.equal(verb,"exec");
      assert.equal(args.command,"pwd");
      return {job:"linux-test"};
    }
    if(verb==="list")return {tabs:child?[1]:[],hosts:[{id:"linux"},{id:"fixture",name:"Test"}]};
    if(verb==="open"&&args.host==="fixture")return {tab:3};
    if(verb==="open"){
      child=spawn("script",["-qefc","/bin/sh","/dev/null"],{cwd:context.workspace,env:{PATH:"/usr/bin:/bin",PS1:"$ "}});
      child.stdout.setEncoding("utf8").on("data",s=>output+=s);
      return {tab:1};
    }
    if(verb==="status")return {job:args.job,state:"exited",exitCode:0};
    if(verb==="device_exec")return {job:"device-test",state:"submitted",command:args.command,commandState:"submitted"};
    if(verb==="exec"){
      assert.equal(args.host,"fixture");
      assert.equal(args.command,"test-output");
      job=promisify(execFile)("/bin/sh",["-c","printf ordinary; printf diagnostic >&2"]);
      return {job:"test"};
    }
    if(verb==="result"){
      assert.ok(["test","linux-test"].includes(args.job));
      if(args.job==="linux-test")return {job:"linux-test",state:"exited",commandState:"completed",stdout:"/work\n",stderr:""};
      return job;
    }
    if(verb==="transfer"){
      assert.equal(request.cwd,"/tmp");
      assert.deepEqual(args,{direction:"import",device:"project",linux:"/work/project"});
      return {id:"import1",queued:true};
    }
    if(verb==="transfer_status"){assert.equal(args.id,"import1");return {state:"completed"};}
    assert.equal(args.tab,1);
    if(verb==="wait"||verb==="read"){
      if(verb==="wait")for(let i=0;i<80&&!output.includes("hello-42");i++)await new Promise(r=>setTimeout(r,25));
      return {text:output.slice(Number(args.cursor||0)),cursor:String(output.length)};
    }
    if(verb==="close"){
      const closed=once(child,"close");
      child.stdin.end("exit\n");
      return (await closed)[0];
    }
    const input={input:args.text,run:args.command+"\n",key:args.key==="enter"?"\r":null}[verb];
    assert.ok(input);
    child.stdin.write(input);
    return true;
  }});
  const seen=new Set();
  async function call(action,args={}){
    const name="terminal_"+action;
    const result=await agent.call({name,arguments:args},context);
    seen.add(name);
    return result;
  }
  const {tab}=await call("device_open");
  assert.deepEqual((await call("list")).tabs,[tab]);
  const deviceJob=await call("device_exec",{command:"printf device" ,execution:"background"});
  assert.equal(deviceJob.command,"printf device");
  assert.equal(deviceJob.commandState,"submitted");
  await call("run",{tab,command:"n=42"});
  await call("input",{tab,text:'echo hello-$n'});
  await call("key",{tab,key:"enter"});
  const {text,cursor}=await call("wait",{tab,seconds:2});
  assert.match(text,/hello-42/);
  assert.doesNotMatch((await call("read",{tab,cursor})).text,/hello-42/);
  assert.equal(await call("close",{tab}),0);
  const queued=await call("transfer",{direction:"import",device:"project",linux:"/work/project"});
  assert.equal(queued.queued,true);
  assert.equal((await call("transfer_status",{id:queued.id})).state,"completed");
  await assert.rejects(call("transfer",{direction:"invalid",device:"file",linux:"/work/file"}));
  assert.equal((await call("linux_sandbox_open",{cwd:"/work"})).tab,2);
  assert.equal((await call("linux_sandbox_exec",{cwd:"/work",command:"pwd"})).job,"linux-test");
  await assert.rejects(call("linux_sandbox_exec",{command:"pwd",host:"fixture"}),/Invalid/);
  await assert.rejects(call("linux_sandbox_open",{cwd:"relative"}),/absolute/);
  assert.equal((await call("ssh_open",{host:"fixture"})).tab,3);
  const j=await call("ssh_exec",{host:"fixture",command:"test-output",execution:"background"});
  assert.deepEqual(await call("result",{job:j.job}),{stdout:"ordinary",stderr:"diagnostic"});
  assert(!agent.tools.some(t=>t.name==="terminal_open"||t.name==="terminal_exec"));
  assert.deepEqual(seen,new Set(agent.tools.map(t=>t.name)));
});

test("sandbox discovery preserves project context and only augments local turns",()=>{
  const agent=require("../core/host/terminal.cjs")({});
  const request={method:"turn/start",params:{threadId:"A",additionalContext:{project:{kind:"application",value:"project"}}}};
  const packet={type:"mcp-request",hostId:"local",request};
  const turn=agent.forTurn(packet);
  const extra=turn.request.params.additionalContext;
  assert.equal(extra.project.value,"project");
  assert.equal(extra.ce_terminals.kind,"application");
  assert.match(extra.ce_terminals.value,/未指定时默认 Linux 沙盒.*terminal_linux_sandbox_exec.*terminal_list/);
  assert.match(extra.ce_terminals.value,/terminal_device_open.*terminal_ssh_open.*terminal_ssh_exec/);
  assert.match(extra.ce_terminals.value,/切勿用终端拼接 sshpass/);
  assert.deepEqual(agent.forTurn(turn),turn);
  assert.equal(request.params.additionalContext.ce_terminals,undefined);
  for(const msg of [{...packet,hostId:"remote"},{...packet,request:{...request,method:"thread/start"}}])
    assert.equal(agent.forTurn(msg),msg);
});

test("sandbox state follows installation and reset without opening a terminal",t=>{
  const linuxHome=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-state-"));
  t.after(()=>fs.rmSync(linuxHome,{recursive:true,force:true}));
  const agent=require("../core/host/terminal.cjs")({linuxHome});
  const packet={type:"mcp-request",request:{method:"turn/start",params:{threadId:"a"}}};
  const context=()=>agent.forTurn(packet).request.params.additionalContext.ce_terminals.value;
  assert.match(context(),/首次使用会按需初始化/);
  assert.deepEqual(fs.readdirSync(linuxHome),[]);
  for (const file of ["debian-13/usr/bin/bash","tools-v2/proot"]){
    const full=path.join(linuxHome,"active",file);
    fs.mkdirSync(path.dirname(full),{recursive:true});
    fs.writeFileSync(full,"fixture");
  }
  assert.match(context(),/已检测到初始化/);
  fs.unlinkSync(path.join(linuxHome,"active/tools-v2/proot"));
  assert.match(context(),/运行文件不全/);
  fs.renameSync(path.join(linuxHome,"active"),path.join(linuxHome,"previous"));
  assert.match(context(),/首次使用会按需初始化/);
});

test("sandbox CLI and terminal tool preserve both transfer directions and conversation scope",async()=>{
  const {parse}=require("../core/host/sandbox.cjs");
  const location=path.join(fs.realpathSync("."),"demo");
  for(const direction of ["import","export"]){
    const linux="/work/demo";
    const args=direction==="import"?[direction,"demo",linux]:[direction,linux,"demo"];
    assert.deepEqual(parse(args),{direction,linux,device:location});
  }
  assert.deepEqual(parse(["status","job1"]),{id:"job1"});
  assert.throws(()=>parse(["import","demo","relative"]));
  const ctx={owner:"owner",workspace:"/project",threadId:"T",validate:()=>true};
  const calls=[];
  const agent=require("../core/host/terminal.cjs")({send:async req=>{calls.push(req);return req.verb==="list"?{hosts:[{id:"configured-id",name:"Remote"}]}:{id:"x"};}});
  const call=(verb,args)=>agent.call({name:"terminal_"+verb,arguments:args},ctx);
  const guidance=agent.tools.find(tool=>tool.name==="terminal_list").description;
  assert.match(guidance,/user paths.*device terminal/);
  assert.match(guidance,/terminal_linux_sandbox_open.*terminal_device_open.*terminal_ssh_open/);
  assert.match(guidance,/Never construct sshpass/);
  assert.match(agent.tools.find(tool=>tool.name==="terminal_ssh_open").inputSchema.properties.host.description,/Exact SSH host id/);
  assert.deepEqual(agent.tools.find(tool=>tool.name==="terminal_device_open").inputSchema.required,[]);
  await call("linux_sandbox_open");
  await call("linux_sandbox_exec",{command:"pwd"});
  await call("ssh_open",{host:"configured-id"});
  await call("ssh_exec",{host:"configured-id",command:"pwd"});
  await call("transfer",{direction:"export",linux:"/work/out",device:"out"});
  await call("transfer_status",{id:"x"});
  await assert.rejects(call("transfer",{direction:"bad",device:"out",linux:"/work/out"}));
  assert.deepEqual(calls.map(req=>[req.verb,req.args]),[
    ["open",{host:"linux"}],["exec",{host:"linux",command:"pwd",execution:"blocking",timeoutSeconds:120}],
    ["list",{}],["open",{host:"configured-id"}],["list",{}],["exec",{host:"configured-id",command:"pwd",execution:"blocking",timeoutSeconds:120}],
    ["transfer",{direction:"export",linux:"/work/out",device:"out"}],["transfer_status",{id:"x"}]
  ]);
  assert.ok(calls.every(req=>req.thread==="T"&&req.cwd==="/project"&&req.owner==="owner"));
});

test("SSH opens only an exact, still authorized host, never a fallback environment",async()=>{
  let valid=true, expire=false, hosts=[{id:"linux"},{id:"one",name:"Lab"},{id:"two",name:"Lab"}];
  const writes=[];
  const agent=require("../core/host/terminal.cjs")({send:async req=>{
    if(req.verb==="list"){if(expire)valid=false;return {hosts,tabs:[]};}
    writes.push([req.verb,req.args]);
    return {ok:true};
  }});
  const ctx={threadId:"T",owner:"a",workspace:"/project",validate:()=>valid};
  const invoke=(tool,args)=>agent.call({name:"terminal_"+tool,arguments:args},ctx);
  for(const host of [undefined,"","linux","Lab","missing","user@example","ssh://one","sshpass -p","one "]) {
    await assert.rejects(invoke("ssh_open",{host}));
    await assert.rejects(invoke("ssh_exec",{host,command:"pwd"}));
  }
  await assert.rejects(invoke("device_open",{host:"two"}));
  await assert.rejects(invoke("ssh_exec",{host:"two",password:"invalid",command:"pwd"}));
  await invoke("ssh_exec",{host:"two",cwd:"/srv",command:"pwd"});
  hosts.pop();
  await assert.rejects(invoke("ssh_open",{host:"two"}),/terminal_list/);
  hosts=[{id:"one"},{id:"one"}];
  await assert.rejects(invoke("ssh_open",{host:"one"}),/terminal_list/);
  expire=true;hosts=[{id:"one"}];
  await assert.rejects(invoke("ssh_open",{host:"one"}),/expired/);
  assert.deepEqual(writes,[["exec",{host:"two",cwd:"/srv",command:"pwd",execution:"blocking",timeoutSeconds:120}]]);
});

test("six active terminal choices, default waits, independent background output and completion delivery",async()=>{
  let owner="A",next=0,done=false;
  const calls=[],notices=[];
  const host=require("../core/host/terminal.cjs")({accountId:()=>owner,requestCore:async(method,params)=>notices.push({method,params}),
    send:async r=>{
      calls.push(r);
      const a=r.args;
      if(r.verb==="list")return {hosts:[{id:"lab"}]};
      if(r.verb==="status")return {job:a.job,state:done?"exited":"running",exitCode:done?17:undefined};
      if(r.verb==="cancel")return {job:a.job,state:"stopping"};
      if(r.verb==="result")return {job:a.job,stdout:a.monitor?"drawer":"model",stderr:"",cursor:"c"};
      return {job:String(++next),tab:a.tab,instance:"unique",commandSequence:next,state:"running"};
    }});
  const context={threadId:"origin",workspace:"/work",owner,validate:()=>true,budget:4096};
  const call=(name,args)=>host.call({name:"terminal_"+name,arguments:args},context);
  assert.equal(host.tools.filter(t=>/_(exec|open)$/.test(t.name)).length,6);
  done=true;
  for(const [verb,more] of [["device_exec",{}],["linux_sandbox_exec",{execution:""}],["ssh_exec",{host:"lab",execution:null}],["run",{tab:2,timeoutSeconds:3601}]]){
    const result=await call(verb,{command:"echo hello",...more});
    assert.equal(result.command,"echo hello");
    assert.equal(result.execution,"blocking");
    assert.equal(result.stdout,"model");
    assert.equal(result.exitCode,17);
    assert.equal(calls.at(-3).args.timeoutSeconds,more.timeoutSeconds||120);
  }
  assert.equal(host.backgroundTasks().length,0);
  await assert.rejects(call("run",{command:"bad",tab:1,timeoutSeconds:-2}));
  done=false;
  host.observe({type:"mcp-notification",method:"turn/started",params:{threadId:"origin",turn:{id:"active"}}});
  const reply=await call("run",{tab:3,command:"make",execution:"background",timeoutSeconds:-1});
  assert.equal(reply.execution,"background");
  assert.equal(calls.at(-1).args.timeoutSeconds,undefined);
  assert.equal((await host.backgroundOutput(reply.job)).stdout,"drawer");
  assert.equal((await call("result",{job:reply.job})).stdout,"model");
  owner="B";
  assert.equal(host.backgroundTasks().length,0);
  await assert.rejects(host.cancelBackground(reply.job));
  owner="A";
  assert.equal((await host.cancelBackground(reply.job)).state,"stopping");
  done=true;
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  for(let i=0;i<60&&!notices.length;i++)await wait(25);
  assert.equal(notices[0].method,"thread/inject_items");
  assert.equal(notices[0].params.items[0].role,"developer");
  assert.equal(notices[0].params.threadId,"origin");
  assert(!("input" in notices[0].params));
  assert.equal(host.terminalEvents("origin")[0].turnId,"active");
  assert.equal(host.terminalEvents("origin")[0].exitCode,17);
  host.observe({type:"mcp-notification",method:"turn/completed",params:{threadId:"origin",turn:{id:"active"}}});
  done=false;
  const promoted=await call("device_exec",{command:"slow",timeoutSeconds:1});
  assert.equal(promoted.autoBackground,true);
  assert.equal(calls.filter(r=>r.args.command==="slow").length,1);
  done=true;
  for(let i=0;i<60&&notices.length<2;i++)await wait(25);
  assert.equal(notices.length,2);
  assert.equal(notices[1].method,"thread/inject_items");
  assert.equal(notices[1].params.threadId,"origin");
  assert(notices[1].params.items[0].content[0].text.includes(promoted.job));
  assert(!JSON.stringify(host.backgroundTasks()).includes("request"));
});

test("compact terminal results keep command, output and usable continuation across hosts",()=>{
  const agent=require("../core/host/terminal.cjs")({});
  assert.match(agent.instructions,/非交互.*持久交互.*最简传 \{"command":"pwd"\}.*81920 字节.*40960 字节/);
  const output="start"+"a".repeat(81912)+"end";
  for(const [name,host] of [["linux_sandbox_exec","linux"],["device_exec","device"],["ssh_exec","lab"],["run","linux"],["result","lab"]]){
    const original={host,environment:host==="lab"?"ssh":host,mode:name==="run"?"persistent":"one-shot",command:"pwd",
      state:"exited",commandState:"completed",stdout:output,stderr:"",exitCode:0,startedAt:1234,job:"one",cursor:"unused",
      snapshot:true,outRange:{offset:0,end:81920,more:false},errRange:{offset:0,end:0,more:false}};
    if(name==="run")Object.assign(original,{tab:5,instance:"instance",commandSequence:3});
    const value=agent.compactResult("terminal_"+name,original);
    assert.equal(value.command,original.command);
    assert.equal(value.stdout,output);
    assert.equal(value.exitCode,0);
    assert.equal(value.commandState,"completed");
    assert.equal(value.tab,original.tab);
    assert.equal(value.host,host==="lab"?host:undefined);
    assert(!("cursor" in value)&&!("outRange" in value)&&!("stderr" in value));
    assert(JSON.stringify(value).length<JSON.stringify(original).length);
    assert.equal(agent.compactResult("terminal_result",{...original,stderr:"oops"}).stderr,"oops");
    assert.equal(agent.compactResult("terminal_result",{...original,outRange:{more:true}}).cursor,"unused");
    assert.equal(agent.compactResult("terminal_result",{...original,errRange:{found:false}}).errRange.found,false);
    assert.equal(agent.compactResult("terminal_result",{...original,error:"offline"}).error,"offline");
  }
});

test("missed completion is attached only to the next acknowledged turn of its owner",async()=>{
  const host=require("../core/host/terminal.cjs")({requestCore:async()=>{throw Error("offline");},
    send:async req=>req.verb==="status"?{state:"exited",exitCode:0}:req.verb==="result"?{stdout:"missed-output",stderr:"warn"}:{job:"missed",state:"running"}});
  await host.call({name:"terminal_device_exec",arguments:{command:"pwd",execution:"background"}},
    {threadId:"origin",owner:"A",workspace:"/work",validate:()=>true,budget:2048});
  for(let i=0;i<60&&host.backgroundTasks()[0].notified!==false;i++)await new Promise(resolve=>setTimeout(resolve,25));
  const next=threadId=>host.forTurn({type:"mcp-request",request:{method:"turn/start",params:{threadId}}})
    .request.params.additionalContext.ce_terminals.value;
  assert(!next("other").includes("后台任务 missed"));
  assert(next("origin").includes("后台任务 missed"));
  assert.match(next("origin"),/pwd.*missed-output.*warn/);
  assert(!JSON.stringify(host.backgroundTasks()).includes("missed-output"));
  host.observe({type:"mcp-notification",method:"turn/started",params:{threadId:"origin",turn:{id:"active"}}});
  assert(!next("origin").includes("后台任务 missed"));
});

test("job ordering follows execution start, including a delayed background promotion",async()=>{
  const host=require("../core/host/terminal.cjs")({send:async req=>{
    if(req.verb==="status")return {state:req.args.job==="early"?"running":"exited"};
    return {job:req.args.command,state:"running",startedAt:req.args.command==="early"?1000:2000};
  }});
  const call=(command,execution)=>host.call({name:"terminal_device_exec",arguments:{command,execution,timeoutSeconds:1}},
    {threadId:"origin",owner:"A",workspace:"/work",validate:()=>true,budget:2048});
  const early=call("early","blocking");
  await call("later","background");
  assert((await early).autoBackground);
  assert.deepEqual(host.backgroundTasks().map(t=>t.id),["later","early"]);
});

test("receipts survive reopening, preserve the origin and never persist commands or output",async t=>{
  const storage=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-receipt-"));
  t.after(()=>fs.rmSync(storage,{recursive:true,force:true}));
  let owner="A",release;
  const ack=new Promise(resolve=>{release=resolve;});
  const deliveries=[],states=[];
  const options={storage,accountId:()=>owner,auth:"hidden-auth",
    changed:id=>states.push(host.terminalEvents(id).map(r=>r.notified)),
    requestCore:async(method,params)=>{
      deliveries.push([method,params]);
      await ack;
      if(params.items[0].content[0].text.includes("job-2"))throw Error("offline");
    },
    send:async r=>r.verb==="status"?{state:r.args.job==="job-2"?"cancelled":"exited",exitCode:1,stdout:"hidden-output"}:
      r.verb==="result"?{stdout:"hidden-output",stderr:"warn"}:{job:r.callId,state:"running",environment:"device-root"}};
  const host=require("../core/host/terminal.cjs")(options);
  for(const callId of ["job-1","job-2"])await host.call({name:"terminal_device_exec",
    arguments:{command:"hidden-command",execution:"background"}},
    {threadId:"original",turnId:"old",owner,callId,validate:()=>true});
  const start=id=>({type:"mcp-notification",method:"turn/started",params:{threadId:id,turn:{id:"new"}}});
  host.observe(start("original"));
  const wait=async condition=>{
    for(let i=0;i<100&&!condition();i++)await new Promise(resolve=>setTimeout(resolve,20));
    assert(condition());
  };
  await wait(()=>deliveries.length===2);
  assert.deepEqual(states.at(-1),[undefined,undefined]);
  assert(deliveries.every(([method,p])=>method==="thread/inject_items"&&p.items[0].role==="developer"));
  host.observe({type:"mcp-notification",method:"item/started",params:{threadId:"original",turnId:"new",item:{type:"mcpToolCall",id:"tool-a"}}});
  release();
  await wait(()=>states.length===4);
  host.observe({type:"mcp-notification",method:"item/started",params:{threadId:"original",turnId:"new",item:{type:"agentMessage",id:"later"}}});
  const reopened=require("../core/host/terminal.cjs")(options);
  const rows=reopened.terminalEvents("original");
  assert.equal(rows.length,2);
  assert(rows.every(r=>r.turnId==="old"&&!r.available));
  assert.equal(rows.find(r=>r.id==="job-2").notified,false);
  assert.equal(rows.find(r=>r.id==="job-1").displayTurnId,"new");
  assert.equal(rows.find(r=>r.id==="job-1").afterItemId,"tool-a");
  assert.deepEqual(reopened.terminalEvents("other"),[]);
  owner="B";
  assert.deepEqual(reopened.terminalEvents("original"),[]);
  const next=()=>reopened.forTurn({type:"mcp-request",request:{method:"turn/start",params:{threadId:"original"}}})
    .request.params.additionalContext.ce_terminals.value;
  assert(!next().includes("job-2"));
  owner="A";
  assert(next().includes("job-2")&&!next().includes("job-1"));
  reopened.observe(start("original"));
  assert(!next().includes("job-2"));
  const dir=path.join(storage,"terminal-events");
  for(const file of fs.readdirSync(dir))assert(!fs.readFileSync(path.join(dir,file),"utf8").includes("hidden-"));
  assert(deliveries.every(d=>/hidden-command.*hidden-output.*warn/.test(JSON.stringify(d))));
  assert(!JSON.stringify(deliveries).includes("hidden-auth"));
  assert(require("../core/host/terminal.cjs")(options).terminalEvents("original").every(r=>r.notified));
});

test("text and image limits include the last byte and preserve encoded Markdown",async t=>{
  const dir=await fs.promises.mkdtemp(path.join(require("node:os").tmpdir(),"ce-preview-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const tools=createWorkbenchTools({getWorkspace:()=>dir,isAllowedWorkspace:p=>p===dir});
  const name=".ocp-tail.md",file=path.join(dir,name);
  const limit=50*1024*1024;
  fs.writeFileSync(file,Buffer.alloc(limit,65));
  const full=await tools.readFile(name);
  assert.equal(full.text.length,limit);
  assert.ok(full.revision);
  const edited="B"+full.text.slice(1);
  const saved=await tools.saveFile({...full,text:edited});
  assert.equal(fs.statSync(file).size,limit);
  assert.equal(fs.readFileSync(file)[0],66);
  await assert.rejects(tools.saveFile({...full,revision:saved.revision,text:edited+"!"}),{statusCode:413});
  assert.equal(fs.statSync(file).size,limit);
  fs.appendFileSync(file,"!");
  assert.equal((await tools.readFile(name)).tooLarge,"text");
  fs.writeFileSync(file,Buffer.from("89504e470d0a1a0a0000000d","hex"));
  fs.truncateSync(file,limit*2);
  assert.equal((await tools.readFile(name)).image,"image/png");
  fs.appendFileSync(file,"!");
  assert.equal((await tools.readFile(name)).tooLarge,"image");
  await assert.rejects(tools.streamImage(name,dir,{}),{statusCode:413});
  for(const encoding of ["utf-16le","utf-16be","utf-8"]){
    const encode=s=>{
      const bytes=Buffer.from("\ufeff"+s,encoding==="utf-8"?"utf8":"utf16le");
      return encoding==="utf-16be"?bytes.swap16():bytes;
    };
    const content="# 日志\r\n\u001b[32m成功\u001b[0m\r\n"+"记录\n".repeat(20000);
    fs.writeFileSync(file,encode(content));
    const entry=await tools.readFile(name);
    assert.equal(entry.encoding,encoding);
    assert.equal(entry.text,content);
    await tools.saveFile({...entry,text:content+"完成"});
    assert.deepEqual(fs.readFileSync(file),encode(content+"完成"));
  }
  fs.writeFileSync(file,Buffer.from("d6d0cec4","hex"));
  const gb=await tools.readFile(name);
  assert.equal(gb.text,"中文");
  assert.equal(gb.revision,null);
  fs.writeFileSync(file,Buffer.from([0,1,4,255,0]));
  assert.equal((await tools.readFile(name)).binary,true);
  const manual=await tools.readFile(name,true);
  assert.equal(manual.binary,false);
  assert.equal(manual.revision,null);
  assert.ok(manual.text.includes("␀"));
  for(const buf of [Buffer.from("# 示例文档\r\nText", "utf16le"),Buffer.from("# 示例文档\r\nText","utf16le").swap16()]){
    fs.writeFileSync(file,buf);
    const inferred=await tools.readFile(name);
    assert.equal(inferred.text,"# 示例文档\r\nText");
    assert.equal(inferred.revision,null);
  }
  fs.writeFileSync(file,Buffer.from("int main() {return 0;}\0"));
  const mixed=await tools.readFile(name);
  assert.equal(mixed.text,"int main() {return 0;}␀");
  assert.equal(mixed.revision,null);
  fs.writeFileSync(file,Buffer.from("89504e470d0a1a0a0000000d","hex"));
  assert.equal((await tools.readFile(name,true)).binary,false);
  fs.truncateSync(file,limit+1);
  assert.equal((await tools.readFile(name,true)).tooLarge,"text");
});

test("archives open by path and stream with bounded chunks and Unicode names",async t=>{
  const {disposition,sendRawFile}=require("../core/host/workbench-tools.cjs");
  const {createVSCodeShim}=require("../core/host/vscode-shim.cjs");
  const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-export-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const name="实测 '资源包' (1).apk",target=path.join(dir,name);
  const data=Buffer.alloc(2*1024*1024+9,65);
  data.write("PK\x03\x04");
  fs.writeFileSync(target,data);
  const files=createWorkbenchTools({getWorkspace:()=>dir,isAllowedWorkspace:p=>p===dir});
  const info=await files.readFile(name);
  assert.equal(info.binary,true);
  assert.equal(info.size,data.length);
  assert.equal(info.text,undefined);
  assert.equal((await files.readFile(name,true)).binary,false);
  const events=[];
  const {vscodeApi:vscode}=createVSCodeShim({extensionPath:dir,storageDir:dir,initialWorkspace:dir,onOpenPreview:p=>events.push(p)});
  await vscode.commands.executeCommand("vscode.open",vscode.Uri.file(target));
  assert.equal(events.length,1);
  assert.equal(events[0].byPath,true);
  assert.equal(events[0].filePath,target);
  assert.equal(events[0].content,undefined);
  const header=disposition(target);
  assert.match(header,/^attachment; filename="[ -~]+"; filename\*=UTF-8''/);
  assert.equal(decodeURIComponent(header.split("''")[1]),name);
  assert.doesNotMatch(disposition("x\r\n\".zip"),/[\r\n]/);
  for(const size of [data.length,0]){
    const handle=await fs.promises.open(target);
    let total=0,status;
    const sink=new (require("node:stream").Writable)({write(chunk,enc,done){
      assert.ok(chunk.length<=65536);
      assert.deepEqual(chunk,data.subarray(total,total+chunk.length));
      total+=chunk.length;setImmediate(done);
    }});
    sink.writeHead=code=>{status=code;};
    try{await sendRawFile(handle,size,sink,{});}finally{await handle.close();}
    assert.equal(status,200);
    assert.equal(total,size);
  }
  fs.writeFileSync(target,"text, despite the extension");
  assert.equal((await files.readFile(name)).binary,false);
});
