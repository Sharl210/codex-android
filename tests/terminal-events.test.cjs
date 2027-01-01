"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {JSDOM}=require("jsdom");
const {randomUUID}=require("node:crypto");
const read=name=>fs.readFileSync(path.join(__dirname,"..",name),"utf8");
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test("terminal receipts use a single per-thread feed, never a user bubble or a duplicate segment",async t=>{
  const {window:w}=new JSDOM('<html lang="zh"><body><div id="root"></div></body></html>',{
    runScripts:"outside-only",pretendToBeVisual:true,url:"https://localhost"
  });
  global.window=w;global.document=w.document;
  const React=require("react");
  const {flushSync}=require("react-dom");
  const root=require("react-dom/client").createRoot(document.getElementById("root"));
  t.after(async()=>{root.unmount();await pause(5);w.close();});
  w.eval(read("web/__ce_workbench.js"));
  const thread=randomUUID(),other=randomUUID();
  const requests=[];
  const row={turnId:"a",id:randomUUID(),finishedAt:Date.now(),environment:"ssh",state:"exited",exitCode:17,available:true};
  let rows=[row],hold;
  w.fetch=async url=>{
    requests.push(url);
    const snapshot=rows;
    if(hold)await hold;
    return {ok:true,json:async()=>({events:snapshot})};
  };
  const original="终端后台任务 "+row.id+" 已结束，状态 exited，退出码 17。按需用 terminal_result 查询原任务，不要重跑。";
  const turn=(id,turnId,extras,content)=>w.__ceTaskTurn(React,{conversationId:id,turnId,includeTranscriptTurnExtras:extras},content);
  const render=id=>flushSync(()=>root.render(React.createElement("main",null,
    turn(id,"a",false,React.createElement("div",{"data-user-message-bubble":""},original)),
    turn(id,"a",true,"Original tool output"),turn(id,"b",true,"Second turn"))));
  const all=q=>Array.from(document.querySelectorAll(q));
  const event=()=>w.dispatchEvent(new w.CustomEvent("ce:host-event",{detail:{__ce_host_event:"terminal_events"}}));
  async function until(fn){
    for(let i=0;i<100&&!fn();i++)await pause(10);
    assert(fn());
  }
  render(thread);
  await until(()=>all("details").length===1);
  assert.equal(requests.length,1);
  assert(requests[0].endsWith("threadId="+thread));
  assert.equal(all("[data-user-message-bubble]")[0].textContent,original);
  const box=all(".ce-receipt")[0];
  assert.match(box.textContent,/注入中/);
  assert.match(box.textContent,/退出码 17/);
  assert.equal(box.closest("[data-user-message-bubble]"),null);
  box.querySelector("summary").click();
  assert(box.open);
  let output;
  w.__ceReceiptOutput=id=>{output=id;};
  box.parentElement.querySelector(".ce-receipt-output").click();
  assert.equal(output,row.id);
  rows=[{...row,notified:true},{...row,id:randomUUID(),state:"cancelled",notified:false,available:false}];
  event();event();
  await until(()=>all("details").length===2);
  assert.match(box.textContent,/已注入 AI/);
  assert(box.open);
  assert.match(all("details")[1].textContent,/待补送/);
  assert.equal(all(".ce-receipt-output").length,2);
  assert.equal(all("[data-user-message-bubble]").length,1);
  let release;
  hold=new Promise(resolve=>{release=resolve;});
  event();
  hold=null;rows=[];render(other);release();
  await pause(30);
  assert.equal(all("details").length,0);
  rows=[{...row,notified:true}];
  w.dispatchEvent(new w.Event("ce:host-connected"));
  await until(()=>all("details").length===1);
  assert(requests.at(-1).endsWith("threadId="+other));
  assert.equal(w.__ceTaskTurn(React,{hostId:"remote",conversationId:thread,turnId:"a"},"x"),"x");

  let count=0;
  const submit=async()=>{count++;await pause(25);};
  const send=()=>w.__ceSubmitEdit(thread,"a","edit",submit);
  const p=send();
  assert.equal(send(),p);
  await assert.rejects(w.__ceSubmitEdit(thread,"a","new",submit),/pending/);
  await assert.rejects(w.__ceSubmitEdit(thread,"a","edit",submit,"different-item"),/pending/);
  await p;
  assert.equal(count,1);
  await assert.rejects(w.__ceSubmitEdit(thread,"a","edit",async()=>{throw Error("offline");}));
  await send();
  assert.equal(count,2);
});

test("receipts stay between grouped calls, later text and reloaded history",t=>{
  const {window:w}=new JSDOM("<body></body>",{runScripts:"outside-only",url:"https://localhost"});
  t.after(()=>w.close());
  w.eval(read("web/__ce_workbench.js"));
  const items=[{type:"user-message"},{type:"mcp-tool-call",callId:"a"},{type:"mcp-tool-call",callId:"b"},
    {type:"assistant-message",searchItemId:"answer"},{type:"mcp-tool-call",callId:"c"}];
  const slots=[{row:{id:"one",afterItemId:"a"},node:"job1"},{row:{id:"two",afterItemId:"answer"},node:"job2"}];
  for(const history of [items,JSON.parse(JSON.stringify(items))]){
    const plan=w.__ceReceiptSlots(slots,history),rows=[];
    const group={kind:"group",key:"tools",items:items.slice(1,3).map(item=>({item}))};
    const parts=plan.split(group);
    assert.equal(parts.length,2);
    assert.equal(group.items.length,2);
    for(const part of parts){
      const item=part.items[0].item;
      plan.before(item,rows);
      rows.push({node:item.callId});
      plan.after(item,rows);
    }
    plan.before(items[3],rows);rows.push({node:"answer"});plan.after(items[3],rows);
    rows.push({node:"c"});plan.finish(rows);
    assert.deepEqual(rows.map(r=>r.node),["a","job1","b","answer","job2","c"]);
  }
  const rows=[];
  const plan=w.__ceReceiptSlots([{row:{id:"3",afterIndex:0},node:"replayed"}],items);
  plan.after(items[0],rows);
  assert.equal(rows[0].node,"replayed");
  const source=read("build/tools/patch_mobile_controls.py");
  assert.match(source,/ceSlots\?\.split\(e\)/);
  assert.match(source,/ceSlots\?\.finish\(iy\)/);
});

test("a late segment must not borrow another segment's receipts while a thread reloads",t=>{
  const {window:w}=new JSDOM("<body></body>",{runScripts:"outside-only",url:"https://localhost"});
  t.after(()=>w.close());
  w.eval(read("web/__ce_workbench.js"));
  const react=require("react");
  const thread=randomUUID();
  const slot={row:{id:"fb74f9",afterItemId:"tool-1",afterIndex:1},node:"receipt"};
  const later={type:"assistant-message",searchItemId:"answer"};
  const earlier={type:"mcp-tool-call",callId:"tool-1"};
  function render(items,raw){
    const rows=[];
    const plan=w.__ceReceiptSlots([slot],items,raw);
    for(const item of items){
      plan.before(item,rows);
      rows.push({node:item.callId||item.searchItemId});
      plan.after(item,rows);
    }
    plan.finish(rows);
    return rows.map(x=>x.node);
  }
  const props={conversationId:thread,turnId:"turn",includeTranscriptTurnExtras:false,mcpTurn:{items:[{id:"tool-1"}]}};
  assert.notEqual(w.__ceTaskTurn(react,props,"work"),"work");
  assert.deepEqual(render([],[]),[]);
  assert.deepEqual(render([later],[{id:"answer"}]),["answer"]);
  assert.deepEqual(render([earlier],[{id:"tool-1"}]),["tool-1","receipt"]);
  assert.deepEqual(render([earlier,later],[{id:"tool-1"},{id:"answer"}]),["tool-1","receipt","answer"]);
  slot.row={id:"fb74f9",afterIndex:55};
  assert.deepEqual(render([later],[]),["answer"]);
});

test("one pencil owns one draft, including identical prompts and split history rows",()=>{
  const source=read("build/tools/patch_mobile_controls.py");
  const block=name=>source.split(name+' = br"""')[1].split('"""')[0];
  const bind=new Function(block("EDIT_ITEM")+"return ceEditItem")();
  const key=new Function("window","eX","e7","e9","e4","e5","return "+block("EDIT_DRAFT"));
  const env={__CE_WORKBENCH_ENABLED__:true};
  const draft=(callback,thread="chat")=>key(env,null,"turn","local",thread,callback);
  const rows=["first","next","next"].map(message=>({message,clientUserMessageId:"same"}));
  const calls=[];
  const send=(...args)=>calls.push(args);
  const callbacks=rows.map((item,i)=>bind(send,"segment",rows,i,item));
  const keys=callbacks.map(cb=>draft(cb));
  assert.equal(new Set(keys).size,3);
  assert.notEqual(keys[0],draft(callbacks[0],"elsewhere"));
  assert.equal(keys[1],draft(bind(send,"segment",rows,1,{...rows[1]})));
  assert.equal(key(env,{draftId:"followup"},"turn","local","chat",callbacks[0]),"followup");
  assert.equal(key({},null,"turn","local","chat",callbacks[0]),"turn");
  assert.equal(key(env,null,null,"local","chat",callbacks[0]),null);
  assert.equal(bind(undefined,"segment",rows,0,rows[0]),undefined);
  callbacks[1]("edited","markdown","hints","latest");
  assert.deepEqual(calls.pop(),["edited",{key:callbacks[1].ceEditKey,previous:["first"],original:"next"},"hints","latest"]);
  callbacks[0]("edited");
  assert.deepEqual(calls.pop()[1].previous,[]);

  const project=turn=>({items:[{type:"user-message",message:turn.params.input},...turn.items]});
  const split=new Function("re",block("EDIT_SPLIT")+"return ceSplitEdit")(project);
  const turn={params:{input:"first"},items:[{id:"a",type:"user-message",message:"second"},
    {type:"user-message",isToolOutput:true,message:"tool"},{id:"b",type:"user-message",message:"next"}]};
  const edit=split(send,turn,"b",{}).bind(null,"turn","model");
  const cb=bind(edit,"split-b",[rows[2]],0,rows[2]);
  assert.notEqual(draft(cb),keys[0]);
  cb("final",undefined,undefined,"latest");
  assert.deepEqual(calls.pop(),["turn","model","final",{key:cb.ceEditKey,previous:["first","second"],original:"next"},undefined,"latest"]);
  turn.items.pop();
  assert.throws(()=>cb("invalid"),/history changed/);
  assert.equal(calls.length,0);
});

test("Android edit restores dropped subscriptions, checks stop with the server and rejects drift",async()=>{
  const source=read("build/tools/patch_mobile_controls.py");
  const block=name=>source.split(name+' = br"""')[1].split('"""')[0];
  const run=new Function("globalThis","e","eq","r","s","n",
    "return (async()=>{"+block("EDIT_RESUME")+"const ceTurns=eq.t(e.getConversation(r));"+block("EDIT_CHECK")+"return c;})()");
  let rows=[{turnId:"a",status:"interrupted"}],active=false,latest={id:"a",status:"interrupted"};
  const manager={getHostId:()=>"local",getConversation:()=>({rows,cwd:"/project"}),needsResume:()=>!active,
    hasLocalHistorySubscription:()=>active,resumeConversationForExecution:async opts=>{
      assert.deepEqual(opts.workspaceRoots,["/project"]);
      active=true;return {status:"ready"};
    },sendRequest:async(method,params)=>{
      assert.equal(method,"thread/turns/list");assert.equal(params.sortDirection,"desc");
      return {data:[latest]};
    }};
  const send=()=>run({__CE_WORKBENCH_ENABLED__:true},manager,{t:c=>c.rows,h:c=>c.rows[0]},"thread",{turnId:"a"});
  assert.equal(await send(),rows[0]);
  assert(active);
  latest={id:"b",status:"completed"};
  await assert.rejects(send(),/history changed/);
  latest={id:"a",status:"inProgress"};
  await assert.rejects(send(),/still running/);
  const pending=send();
  setTimeout(()=>{latest.status="interrupted";},20);
  assert.equal(await pending,rows[0]);
  rows[0].status="inProgress";
  assert.equal(await send(),rows[0]);
  active=false;
  manager.resumeConversationForExecution=async()=>({status:"not-ready"});
  await assert.rejects(send(),/reconnect/);
});
