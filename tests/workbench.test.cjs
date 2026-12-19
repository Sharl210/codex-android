"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {JSDOM} = require("jsdom");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const read = file => fs.readFileSync(path.join(__dirname,"..",file),"utf8");
function page(body = "") {
  const {window:w} = new JSDOM('<html lang="zh"><body>'+body+"</body></html>",{
    runScripts:"outside-only", pretendToBeVisual:true, url:"https://localhost"
  });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLElement.prototype.setPointerCapture = () => {};
  w.matchMedia = () => ({matches:false});
  w.Range.prototype.getBoundingClientRect = () => ({top:70,left:8,right:96,bottom:110});
  w.TextEncoder = TextEncoder;
  return w;
}
function pointer(el, type, y, x=15) {
  const e = new el.ownerDocument.defaultView.Event("pointer"+type,{bubbles:true,cancelable:true});
  Object.assign(e,{clientX:x, clientY:y, button:0, pointerId:1,isPrimary:true,pointerType:"touch"});
  el.dispatchEvent(e);
}

test("single rail, visible range, active tick only and bookmark readback", async t => {
  const w = page('<div id="root" data-ce-active-thread="chat"></div><main></main>');
  global.window = w;
  global.document = w.document;
  const React = require("react");
  const dom = require("react-dom");
  const root = require("react-dom/client").createRoot(document.getElementById("root"));
  t.after(async () => {root.unmount();await new Promise(resolve=>setImmediate(resolve));w.close();});
  w.c = React;
  w.n = () => dom;
  w.ri = {ceReady:true};
  w.T = {y:v=>v};
  w.innerHeight = 648;
  const Outline = w.eval(read("web/__ce_outline.js")+"\nCeOutline");
  const body = document.querySelector("main");
  const items = Array.from({length:50},(_,i)=>({id:"m"+i,bookmarkId:"b"+i,turnKey:"t"+i,getLabel:()=>"Question "+i}));
  const scroll = () => body;
  let ticks=0;
  w.__ceOutlineTick = () => ticks++;
  function render(count) {
    dom.flushSync(()=>root.render(React.createElement(Outline,{thread:"chat",items:items.slice(0,count),scroll,
      onBookmarkChange:(item,value)=>{ item.isBookmarked=value; render(count); }})));
  }
  render(1);
  assert.equal(document.querySelectorAll(".ce-rail i").length,1);
  render(50);
  const rail = document.querySelector(".ce-rail");
  assert.equal(rail.style.height,"216px");
  assert.equal(rail.querySelectorAll("i").length,12);
  rail.getBoundingClientRect = () => ({top:50,height:216,bottom:266});
  body.dispatchEvent(new w.Event("scroll"));
  assert(rail.classList.contains("ce-reading"));
  assert.equal(ticks,0);
  pointer(rail,"down",160);
  pointer(rail,"move",114);
  pointer(rail,"up",114);
  await wait(25);
  assert(ticks>0);
  assert.equal(document.querySelector(".ce-save"),null);
  dom.flushSync(()=>w.__ceOpenOutline());
  const bookmark = document.querySelector(".ce-save");
  bookmark.click();
  await wait(22);
  assert.equal(bookmark.getAttribute("aria-pressed"),"true");
  assert.equal(bookmark.querySelector("path").getAttribute("fill"),"currentColor");
  assert(items[0].isBookmarked);
  assert(rail.isConnected);
});

test("only read-only messages can quote, never forward to a different composer", async t=>{
  const w = page('<p>settings</p><div data-user-message-bubble>quoted</div><div contenteditable="true" class="ProseMirror">existing</div><aside class="ce-side-native"><div contenteditable="true" class="ProseMirror">side</div></aside>');
  t.after(()=>w.close());
  const doc = w.document;
  w.eval(read("web/__ce_selection.js").replace('document.currentScript?.dataset.ceHost === "true"','true'));
  const [add,copy] = doc.querySelectorAll("#ce-selection-bar button");
  async function select(selector) {
    const r = doc.createRange();
    r.selectNodeContents(doc.querySelector(selector));
    w.getSelection().removeAllRanges();
    w.getSelection().addRange(r);
    doc.dispatchEvent(new w.Event("selectionchange"));
    await wait(27);
  }
  await select("p");
  assert.equal(add.style.display,"none");
  assert.equal(copy.parentElement.style.display,"flex");
  await select("[data-user-message-bubble]");
  assert.equal(add.style.display,"block");
  const main=doc.querySelector(".ProseMirror");
  for (const el of doc.querySelectorAll(".ProseMirror")) el.getClientRects=()=>[{}];
  let quoted;
  main.addEventListener("ce:quote",e=>{quoted=e.detail.text;e.preventDefault();});
  add.click();
  assert.equal(quoted,"quoted");
  await select(".ProseMirror");
  assert.equal(copy.parentElement.style.display,"none");
});
test("press opens before release, reorder makes a full gap, cancel leaves the list untouched", async t=>{
  const w=page('<section class="ce-wb-scroll"></section>');
  const doc=w.document;
  t.after(()=>w.close());
  w.eval(read("web/__ce_thread_menu.js"));
  let menu=null;
  w.__ceCodexMenu={open:v=>menu=v,items:async()=>[]};
  const scroll=doc.querySelector("section");
  scroll.getBoundingClientRect=()=>({top:0,bottom:480});
  const sessions=[1,3,2].map(i=>({id:"s"+i,workspace:"/a",title:"t"+i,updatedAt:i}));
  const actions=w.__ceCreateChatActions({locale:"zh",holdTime:15,projects:()=>[],sessions:()=>sessions,render(){},fail:e=>assert.fail(e)});
  const ordered=actions.byLane("chats:/a",sessions.slice());
  assert.deepEqual(ordered.map(e=>e.id),["s3","s2","s1"]);
  const rows=ordered.map((s,i)=>{
    const row=doc.createElement("div");
    row.className="ce-wb-line";
    row.getBoundingClientRect=()=>({left:6,top:50+48*i,width:270,height:48});
    scroll.append(row);
    actions.bind(row,s);
    return row;
  });
  doc.elementFromPoint=()=>rows[2];
  const row=rows[0];
  pointer(row,"down",70);
  pointer(row,"move",79);
  await wait(34);
  assert(menu?.items?.length);
  assert(menu.height>48);
  pointer(row,"move",195);
  assert(doc.querySelector(".ce-floating-row"));
  assert.equal(rows[1].style.getPropertyValue("--ce-y"),"-48px");
  assert.equal(menu,null);
  pointer(row,"cancel",195);
  assert.equal(rows[1].style.getPropertyValue("--ce-y"),"");
  assert.equal(doc.querySelector(".ce-floating-row"),null);
  assert.equal(w.localStorage.length,0);
  w.confirm=()=>true;
  pointer(row,"down",70);
  await wait(35);
  pointer(row,"move",195);
  pointer(row,"up",195);
  await wait(1);
  assert.deepEqual(actions.byLane("chats:/a",sessions.slice()).map(e=>e.id),["s2","s1","s3"]);
});

test("rollout activity ignores rename and config timestamps",async t=>{
  const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-workbench-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const sessions=path.join(dir,"sessions");
  fs.mkdirSync(sessions);
  const id=require("node:crypto").randomUUID();
  const file=path.join(sessions,"rollout-2026-01-01-"+id+".jsonl");
  const row=(type,payload,time)=>JSON.stringify({type,payload,timestamp:time})+"\n";
  fs.writeFileSync(file,row("session_meta",{id,cwd:dir},1)+row("event_msg",{type:"user_message",message:"hello"},2)
      +row("event_msg",{type:"task_complete"},20)+row("event_msg",{type:"thread_name_updated",name:"later"},40)
      +row("turn_context",{config:"x".repeat(103000)},50));
  const ctx=require("../core/host/workbench-sessions.cjs").createWorkbenchSessions({
    codexDir:dir,storageDir:dir,normalizeWorkspace:v=>v,isAllowedWorkspace:()=>true
  });
  assert.equal((await ctx.get(id)).updatedAt,20000);
});

test("recovery fails closed on incomplete history and releases a partial child",async t=>{
  const w=page();
  t.after(()=>w.close());
  w.eval(read("web/__ce_recover_fork.js"));
  const src={threadId:"p",ephemeral:true,threadSource:"side_chat"};
  const log=[];
  let incomplete=true;
  const send=async(method,params)=>{
    log.push(method);
    if(method==="thread/turns/list")return {data:incomplete?[]:[{id:"a",items:[{type:"agentMessage",text:"hello"}]}]};
    if(method==="thread/start")return {thread:{id:"child",ephemeral:true}};
    if(method==="thread/inject_items")throw Error("transport");
  };
  await assert.rejects(w.__ceRecoverFork(src,send,{lastTurnId:"a"}));
  assert.deepEqual(log,["thread/turns/list"]);
  incomplete=false;
  await assert.rejects(w.__ceRecoverFork(src,send,{lastTurnId:"a"}),/transport/);
  assert.deepEqual(log.slice(-3),["thread/start","thread/inject_items","thread/unsubscribe"]);
});
test("read links resolve exact cwd, refuse sibling directories and foreign hosts",()=>{
  const source=read("web/__ce_workbench.js");
  const resolve=Function(source.slice(source.indexOf("function resolveReadFile"),source.indexOf("window.__ceOpenReadFile ="))+"; return resolveReadFile")();
  assert.equal(resolve({path:"./two/test.txt",cwd:"/work/a"},"/work"),"a/two/test.txt");
  for (const item of [{path:"/work2/x"},{path:"../x"},{path:"/work/x",hostId:"remote"},{path:"https://example.org/"}]) {
    assert.equal(resolve(item,"/work"),null);
  }
});
