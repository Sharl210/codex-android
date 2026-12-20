"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {createToolHost,configure,reloader}=require("../core/host/tool-host.cjs");
const {monitor}=require("../core/host/process-monitor.cjs");
test("config changes only the two exact managed commands and preserves other definitions",()=>{
  const cfg={node:"/ce/node",extensionDir:"/ce/host",port:19991};
  const original='[mcp_servers.android_terminal]\ncommand = "/ce/node"\nargs = ['+JSON.stringify(path.join(cfg.extensionDir,"terminal.cjs"))+', "--mcp"]\n';
  const custom='[mcp_servers.android_automations]\ncommand = "custom"\nargs = ["this user data stays"]\n';
  const managed=configure(original+'\n'+custom,cfg);
  assert(managed.includes(custom));
  assert(managed.includes("ce-tools/android_terminal"));
  assert.equal(configure(managed,cfg),managed);
  const changed=configure(managed,{...cfg,port:19994});
  assert(!changed.includes("19991"));
  assert.equal(changed.split("[mcp_servers.android_terminal]").length,2);
});
test("no dispatch for mismatched calls, stale accounts, unverified tools or duplicate mutations",async()=>{
  const threadId=randomUUID(),other=randomUUID();
  let calls=0,account="a";
  const service="android_terminal", name="terminal_open";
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
  const threadId=randomUUID(), name="terminal_list", service="android_terminal";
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
  event("wrong","item/started","terminal_open");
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
