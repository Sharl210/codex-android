"use strict";

// Exercise the extension-host transaction shipped alongside the WebView manager.
const assert = require("node:assert/strict");
const source = require("node:fs").readFileSync(process.argv[2], "utf8");
function extract(start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  assert(a >= 0 && b > a, start);
  return source.slice(a,b);
}
const started = Function("n","i","UU","return " + extract(
  'n==="thread/started"&&i!=null&&UU(i)', ')return this.markEphemeralThreadId'));
const created = Function("n","r","return " + extract(
  'n&&"ephemeral"in r&&r.ephemeral===!0', '){let i=Cy(o);'));
for (const threadSource of ["side_chat", "user", undefined]) {
  const thread = {threadSource, ephemeral:true};
  assert.equal(started("thread/started",thread,t=>t.ephemeral),threadSource!=="side_chat");
  assert.equal(created(true,thread),threadSource!=="side_chat");
}

const prepare = extract("let v=ceSideSnapshot&&a.ceDirect", ",S=a.trace");
const request = extract("await (async (o,r,i,v) => await (async () =>", ",T=w.thread.id;g.thread=w.thread");
const open = Function("a","i","h","return (async()=>{const ceSideSnapshot=true,b=undefined;" +
  prepare + ";return " + request + "})()");

async function test() {
  const first = {type:"message",role:"user",content:[{type:"input_text",text:"first"}]};
  const calls = [];
  const options = {ceOpening:true,sideConversation:true,ephemeral:true,sourceConversationId:"parent",
    ceDirect:true,lastTurnId:"old",ceSeed:[first],cwd:"/project",workspaceRoots:["/project"]};
  const manager = {getHostId:()=>"local",async sendRequest(method,params) {
    calls.push(method);
    if(method==="thread/fork")throw Error("no rollout found for thread id");
    if(method==="thread/turns/list")return {data:[{id:"old",items:[{type:"userMessage",content:[{type:"text",text:"first"}]}]}]};
    if(method==="thread/start"){
      assert.equal(params.threadSource,"side_chat");
      assert.equal(params.ephemeral,true);
      return {thread:{id:"child",ephemeral:true}};
    }
    assert.deepEqual(params,{threadId:"child",items:[first]});
  }};
  assert.equal((await open(options,manager)).thread.id,"child");
  assert.deepEqual(calls,["thread/start","thread/inject_items"]);
  calls.length=0;
  await open({...options,ceDirect:false,ceSeed:undefined},manager,{prepareRequest:async()=>({
    request:{threadId:"parent",threadSource:"side_chat",ephemeral:true}})});
  assert.deepEqual(calls,["thread/fork","thread/turns/list","thread/start","thread/inject_items"]);
  console.log("Extension side chat snapshots, missing rollouts and notification delivery verified");
}
test().catch(error=>{console.error(error);process.exitCode=1;});
