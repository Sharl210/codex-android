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
  w.rf = {ceReady:true};
  w.T = {y:v=>v};
  w.innerHeight = 648;
  const Outline = w.eval(read("web/__ce_outline.js")+"\nCeOutline");
  const body = document.querySelector("main");
  const items = Array.from({length:50},(_,i)=>({id:"m"+i,bookmarkId:"b"+i,turnKey:"t"+i,getLabel:()=>"Question "+i}));
  const scroll = () => body;
  let ticks=0, rejectSave=false;
  w.__ceOutlineTick = () => ticks++;
  function render(count) {
    dom.flushSync(()=>root.render(React.createElement(Outline,{thread:"chat",items:items.slice(0,count),scroll,hold:()=>{},
      onBookmarkChange:(item,value)=>{
        if (rejectSave) return Promise.reject(Error("offline"));
        item.isBookmarked=value;
        render(count);
      }})));
  }
  render(1);
  assert.equal(document.querySelectorAll(".ce-rail i").length,1);
  render(50);
  const rail = document.querySelector(".ce-rail");
  assert.equal(rail.style.height,"216px");
  assert.ok(rail.querySelectorAll("i").length<items.length);
  const pointerNode=rail.querySelector(".ce-rail-pointer");
  assert.ok(pointerNode);
  let jumps=0;
  w.rC=()=>body;
  body.scrollIntoView=()=>jumps++;
  rail.getBoundingClientRect = () => ({top:50,height:216,bottom:266});
  body.dispatchEvent(new w.Event("scroll"));
  assert(rail.classList.contains("ce-reading"));
  await wait(3100);
  assert(!rail.classList.contains("ce-reading"));
  assert.equal(ticks,0);
  assert.equal(rail.style.pointerEvents,"none");
  rail.getBoundingClientRect = () => ({top:50,height:216,bottom:266,left:0,right:16});
  body.textContent="选中文字";
  const select=w.getSelection();
  const range=document.createRange();
  range.selectNodeContents(body.firstChild);
  select.addRange(range);
  document.dispatchEvent(new w.Event("selectionchange"));
  pointer(body,"down",160,6);pointer(body,"move",110,6);pointer(body,"up",110,6);
  assert.equal(select.toString(),"选中文字");
  select.removeAllRanges();
  document.dispatchEvent(new w.Event("selectionchange"));
  await wait(25);
  document.caretRangeFromPoint=()=>({startContainer:body.firstChild,startOffset:0,setStart(){},setEnd(){},
    getClientRects:()=>[{left:1,right:15,top:143,bottom:167}]});
  pointer(body,"down",160,5);pointer(body,"move",110,5);pointer(body,"up",110,5);
  await wait(20);
  assert.equal(ticks,0);
  assert.equal(document.querySelector(".ce-wheel-preview"),null);
  delete document.caretRangeFromPoint;
  pointer(body,"down",160);
  pointer(body,"move",114);
  pointer(body,"up",114);
  await wait(25);
  assert(ticks>0);
  assert.equal(jumps,0);
  assert.equal(rail.dataset.selected,"3");
  assert.equal(rail.querySelector(".ce-rail-pointer"),pointerNode);
  await wait(180);
  assert.match(document.querySelector(".ce-wheel-preview").textContent,/Question 3$/);
  pointer(body,"down",132);pointer(body,"move",60);pointer(body,"up",60);
  await wait(25);
  assert.equal(rail.dataset.selected,"7");
  pointer(body,"down",158);pointer(body,"move",-990);pointer(body,"up",-990);
  await wait(25);
  assert.equal(rail.dataset.selected,"49");
  assert.equal(rail.querySelector(".ce-rail-pointer"),pointerNode);
  assert.equal(jumps,0);
  document.querySelector(".ce-wheel-preview small").click();
  await wait(25);
  assert.equal(jumps,1);
  assert.equal(document.querySelector(".ce-wheel-preview"),null);
  const passive=ticks;
  body.innerHTML='<div data-content-search-unit-key="m25"></div>';
  body.dispatchEvent(new w.Event("scroll"));
  await wait(45);
  assert.equal(rail.dataset.selected,"25");
  assert.equal(ticks,passive);
  await wait(180);
  const opacity=i=>Number(rail.querySelector('[data-index="'+i+'"]').style.opacity);
  assert.ok(opacity(24)>opacity(21)&&opacity(21)>opacity(18));
  assert.equal(opacity(21),opacity(29));
  pointer(body,"down",58);await wait(420);
  assert.ok(Number(rail.dataset.selected)>25);
  pointer(body,"cancel",58);await wait(25);
  assert.equal(rail.dataset.selected,"25");
  assert.equal(document.querySelector(".ce-save"),null);
  dom.flushSync(()=>w.__ceOpenOutline());
  items[1].getLabel=()=>"  ";
  items[2].getLabel=()=>null;
  items[3].getLabel=()=>({});
  items[4]={id:"m4",turnKey:"t4",isLoaded:false,bookmarkId:null};
  render(50);
  const rowText=i=>document.querySelectorAll(".ce-outline-row")[i].textContent;
  assert.equal(rowText(1),"第 2 条提问");
  assert.equal(rowText(2),"第 3 条提问");
  assert.equal(rowText(3),"第 4 条提问");
  assert.match(rowText(4),/加载第 5 条/);
  const bookmark = document.querySelector(".ce-save");
  bookmark.click();
  await wait(22);
  assert.equal(bookmark.getAttribute("aria-pressed"),"true");
  assert.equal(bookmark.querySelector("path").getAttribute("fill"),"currentColor");
  assert(items[0].isBookmarked);
  rejectSave=true;
  bookmark.click();await wait(24);
  assert.equal(bookmark.getAttribute("aria-pressed"),"true");
  assert.match(document.querySelector(".ce-return").textContent,/未保存/);
  rejectSave=false;
  bookmark.click();await wait(24);
  assert.equal(bookmark.getAttribute("aria-pressed"),"false");
  assert.equal(bookmark.querySelector("path").getAttribute("fill"),"none");
  assert(!items[0].isBookmarked);
  assert(rail.isConnected);
  w.rf.ceReady=false;
  let resolveAccount;
  w.fetch=()=>new Promise(resolve=>{resolveAccount=resolve;});
  dom.flushSync(()=>root.render(null));
  render(50);await wait(40);
  dom.flushSync(()=>w.__ceOpenOutline());
  document.querySelector(".ce-save").click();
  await wait(25);
  resolveAccount({json:async()=>({scope:"my-account"})});
  await wait(50);
  assert.equal(JSON.parse(w.localStorage.getItem("ce.marks.my-account.chat")).b0,true);
  assert.equal(document.querySelector(".ce-save").getAttribute("aria-pressed"),"true");
  dom.flushSync(()=>root.render(null));
  w.fetch=async()=>({json:async()=>({scope:"my-account"})});
  render(50);await wait(40);dom.flushSync(()=>w.__ceOpenOutline());
  assert.equal(document.querySelector(".ce-save").getAttribute("aria-pressed"),"true");
  document.querySelector(".ce-save").click();await wait(30);
  assert.equal(JSON.parse(w.localStorage.getItem("ce.marks.my-account.chat")).b0,false);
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
  const captures=[];
  w.HTMLElement.prototype.setPointerCapture=function(id){captures.push([this,id]);};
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
  for(let i=0;i<20;i++){
    pointer(row,"down",70);
    assert(actions.pressing());
    pointer(row,"move",75);
    await wait(24);
    pointer(row,"up",75);
    const opened=menu;
    row.dispatchEvent(new w.MouseEvent("contextmenu",{bubbles:true,cancelable:true}));
    await wait(1);
    assert(opened?.items.length);
    assert.equal(menu,opened);
    assert.equal(opened.allowClose(),false);
    let entered=0;
    row.onclick=()=>entered++;
    const tap=()=>row.dispatchEvent(new w.MouseEvent("click",{bubbles:true,cancelable:true,detail:1}));
    tap();
    pointer(row,"down",360);pointer(row,"up",360);tap();
    assert.equal(menu,null);
    assert.equal(entered,0);
    pointer(row,"down",70);pointer(row,"up",70);tap();
    assert.equal(entered,1);
    assert.equal(opened.allowClose(),true);
    w.__ceCloseThreadActions();
  }
  assert.equal(captures.length,40,"each touch press keeps delivering events to its row");
  assert(captures.every(([node,id])=>node===row&&id===1));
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


test("sidebar holds survive late delivery and unavailable providers, but not scrolling or touch cancellation",async t=>{
  const w=page('<section class="ce-wb-scroll"><div class="ce-wb-line"><button><span>Chat</span></button></div></section>');
  t.after(()=>w.close());
  const doc=w.document, row=doc.querySelector("div.ce-wb-line"),target=row.querySelector("span");
  const finger={identifier:3,clientX:15,clientY:72};
  function touch(type){
    const e=new w.Event("touch"+type,{bubbles:true,cancelable:true});
    Object.assign(e,{touches:type==="start"?[finger]:[],changedTouches:[finger]});
    target.dispatchEvent(e);
  }
  let menu=null,opens=0,captured,resolveItems;
  row.querySelector("button").setPointerCapture=function(){captured=this;};
  w.eval(read("web/__ce_thread_menu.js"));
  w.__ceCodexMenu={open:v=>{menu=v;if(v)opens++;},items:()=>new Promise(r=>{resolveItems=r;})};
  const actions=w.__ceCreateChatActions({locale:"zh",holdTime:15,projects:()=>[],fail:assert.fail});
  actions.bind(row,{id:"a",workspace:"/project",title:"A"});
  pointer(target,"down",70);touch("start");
  assert.equal(captured,target.parentNode);
  pointer(target,"move",89);
  pointer(target,"cancel",89);
  await wait(110);
  assert.equal(opens,1);
  assert(menu.items.some(i=>i.id==="archive-thread"));
  assert(menu.items.some(i=>i.id==="rename-thread"));
  touch("end");
  assert(!actions.pressing());
  w.__ceCloseThreadActions();
  resolveItems([{id:"late"}]);await wait(5);
  assert.equal(menu,null);
  w.__ceCodexMenu.items=async()=>{throw Error("offline");};
  pointer(target,"down",70);
  const up=new w.Event("pointerup",{bubbles:true,cancelable:true});
  Object.assign(up,{pointerId:1,clientX:15,clientY:72});
  Object.defineProperty(up,"timeStamp",{value:up.timeStamp+400});
  target.dispatchEvent(up);
  await wait(5);
  assert.equal(opens,2);
  w.__ceCloseThreadActions();
  pointer(target,"down",70);pointer(target,"move",130);
  await wait(30);
  pointer(target,"down",70);touch("start");pointer(target,"cancel",70);touch("cancel");
  await wait(30);
  pointer(target,"down",70);touch("start");pointer(target,"cancel",70);
  row.parentElement.scrollTop=5;
  await wait(30);touch("end");
  assert.equal(opens,2);
  assert(!actions.busyGesture());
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

test("side chat follows pagination and stops at the opening turn",async t=>{
  const w=page();
  t.after(()=>w.close());
  w.eval(read("web/__ce_recover_fork.js"));
  const history=[];
  const send=async(method,p)=>{
    if(method==="thread/turns/list")return p.cursor?{data:[
      {id:"b",items:[{type:"agentMessage",text:"beta"}]},
      {id:"c",items:[{type:"agentMessage",text:"too new"}]}
    ]}:{data:[{id:"a",items:[{type:"userMessage",content:[{type:"text",text:"alpha"}]}]}],nextCursor:"next"};
    if(method==="thread/start")return {thread:{id:"child",ephemeral:p.ephemeral}};
    assert.equal(method,"thread/inject_items");
    assert.equal(p.threadId,"child");
    history.push(...p.items);
  };
  await w.__ceRecoverFork({threadId:"original",ephemeral:true,threadSource:"side_chat"},send,{lastTurnId:"b"});
  assert.deepEqual(history.map(m=>m.content[0].text),["alpha","beta"]);
});

function fragment(source,begin,end) {
  const start=source.indexOf(begin),stop=source.indexOf(end,start+1);
  assert(start>=0 && stop>start);
  return source.slice(start,stop);
}
test("editor and file pane copy unsaved text without committing changes",async t=>{
  const w=page("<aside></aside><section></section><main></main>");
  t.after(()=>w.close());
  const doc=w.document, copied=[], calls=[], toasts=[];
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  Object.assign(w,{
    apiPost:async (url,body)=>{calls.push([url,body]);return {ok:true};},
    basename:p=>p.split("/").pop(), showToast:s=>toasts.push(s),
    openDialog:(title,render)=>render(doc.querySelector('section'),doc.querySelector('aside'))
  });
  Object.defineProperty(w.navigator,"clipboard",{value:{writeText:async text=>copied.push(text)}});
  const boot=read("web/__ce_android_boot.js");
  w.eval("var isZh=true,isAr=false,isEs=false;\n"+fragment(boot,"var STRINGS","function applyDocumentDirection")+
    fragment(boot,"function openFileEditorDialog","var MAX_ATTACHMENT_BYTES"));
  w.openFileEditorDialog("/test/demo.txt","old");
  const [copy,save]=doc.querySelectorAll("aside button");
  assert.equal(copy.textContent,"复制");
  assert.equal(save.textContent,"保存");
  const changes="未保存的修改\n\n<code>&\n末行";
  doc.querySelector("textarea").value=changes;
  copy.click();await tick();
  assert.deepEqual(copied,[changes]);
  assert.equal(calls.length,0);
  assert.deepEqual(toasts,["已复制"]);
  save.click();await tick();
  assert.equal(calls[0][1].content,changes);
  assert.equal(toasts.at(-1),"已保存 demo.txt");
  w.eval(read("web/__ce_file_explorer.js"));
  const api=w.__ceCreateFileExplorer({container:doc.querySelector("main"),workspace:"/demo",locale:"zh",
    notify:m=>toasts.push(m),request:async url=>{
      if(url.startsWith("files?"))return {entries:[{name:"demo.txt",path:"demo.txt",type:"file"}]};
      if(url.startsWith("file?"))return {text:"from disk",revision:"1",workspace:"/demo"};
      calls.push(url);
      throw Error("copy must not write");
    }});
  api.reveal("demo.txt",1,"/demo");await tick();
  const field=doc.querySelector("main textarea");
  field.value=changes+"!";
  field.dispatchEvent(new w.Event("input"));
  const copier=Array.from(doc.querySelectorAll("main button")).find(b=>b.textContent==="复制");
  assert.ok(copier&&!copier.hidden);
  copier.click();await tick();
  assert.equal(copied.at(-1),changes+"!");
  assert.equal(toasts.at(-1),"已复制");
  assert.equal(calls.length,1);
  assert.equal(doc.querySelector("main .ce-fx-save").disabled,false);
});

test("code folding keeps the original source and respects streamed additions",async t=>{
  const w=page("<article></article>");
  global.window=w;
  const doc=global.document=w.document;
  const React=w.l=require("react"),dom=require("react-dom");
  w.r=require("react/jsx-runtime");
  w.h={$:React.forwardRef(({uniform,...props},ref)=>React.createElement("button",{...props,ref}))};
  const Fold=w.eval(fragment(read("build/tools/patch_mobile_controls.py"),"function CeFold(",'\n"""')+"\nCeFold");
  const root=require("react-dom/client").createRoot(doc.querySelector("article")), mk=React.createElement;
  t.after(async()=>{root.unmount();await new Promise(resolve=>setImmediate(resolve));w.close();});
  const render=content=>dom.flushSync(()=>root.render(mk("div",{"data-code-block":""},
    mk(Fold,{content,style:{}}),mk("pre",{"data-code-block-source":""},content))));
  const source=()=>doc.querySelector("[data-code-block-source]");
  const brief=()=>doc.querySelector(".ce-fold-source pre");
  const button=()=>doc.querySelector("article button");
  const rows=Array.from({length:200},(_,i)=>i===3?"":"第 "+(i+1)+" 行 <p>");
  render(rows.slice(0,10).join("\n"));
  assert.equal(button(),null);
  const long=rows.join("\r\n");
  render(long);
  assert.equal(button().title,"收起到 10 行");
  dom.flushSync(()=>button().click());
  assert.equal(brief().textContent,rows.slice(0,10).join("\n"));
  assert.equal(source().textContent,long);
  assert.equal(source().style.display,"none");
  render(long+"\r\n新增");
  assert.equal(brief().textContent.split("\n").length,10);
  assert.equal(source().textContent,long+"\r\n新增");
  dom.flushSync(()=>doc.querySelector(".ce-fold-source button").click());
  assert.equal(brief(),null);
  assert.notEqual(source().style.display,"none");
});

test("project menu toggles, includes anchor bounds, keeps sorting per project",async t=>{
  const w=page("<main><header></header><section></section></main>");
  t.after(()=>w.close());
  const doc=w.document, line=doc.querySelector("section");
  const button=(label,click)=>{
    const b=doc.createElement("button");
    b.onclick=click;
    b.getBoundingClientRect=()=>({top:110,left:230,width:42,height:42});
    return b;
  };
  let menu;
  w.__ceCodexMenu={open:value=>menu=value};
  w.eval(read("web/__ce_thread_menu.js"));
  const host={locale:"zh",button,render(){},fail:e=>assert.fail(e)};
  const actions=w.__ceCreateChatActions(host);
  const rows=[{id:"a",title:"A",updatedAt:1},{id:"b",title:"B",updatedAt:5}];
  const order=(source,key)=>source.byLane("chats:"+key,rows.slice()).map(x=>x.id);
  actions.projectMenu(line,"/a",rows);
  const buttonNode=line.querySelector("button");
  const trigger=async()=>{
    pointer(buttonNode,"down",121,250);
    buttonNode.click();
    await wait(1);
  };
  await trigger();
  assert.equal(menu.y,104);
  assert.equal(menu.height,54);
  assert.deepEqual(Array.from(menu.items[0].submenu,s=>s.messageValues.label),["最近更新","名称","手动"]);
  assert.equal(menu.items[0].submenu[0].checked,true);
  assert.deepEqual(order(actions,"/a"),["b","a"]);
  await trigger();
  assert.equal(menu,null);
  await trigger();
  await menu.items[0].submenu[1].onSelect();
  const restored=w.__ceCreateChatActions(host);
  assert.deepEqual(order(restored,"/a"),["a","b"]);
  assert.deepEqual(order(restored,"/b"),["b","a"]);
  restored.headerMenu(doc.querySelector("header"),null);
  await wait(1);
  const settings=menu.items.find(i=>i.id==="ce-settings");
  assert.equal(settings.messageValues.label,"设置");
  w.r=require("react/jsx-runtime");
  const glyph=w.eval(fragment(read("build/tools/patch_mobile_controls.py"),"function ceMenuGlyph(","function CeMenuLevel(")+"\nceMenuGlyph");
  const icon=glyph(settings);
  assert.equal(icon.type,"svg");
  assert.equal(icon.props.width,18);
  assert.ok(icon.props.children.props.d);
});

test("side chat realigns a stale one-turn cache and disposes both snapshots",async t=>{
  const w=page();t.after(()=>w.close());
  const script=fragment(read("web/__ce_workbench.js"),"async function snapshotParent","async function saveBase");
  const snapshot=w.eval('(()=>{const rpc=async()=>({data:[{id:"new"},{id:"old"}]});'+script+'return snapshotParent})()');
  let closed=0;
  const result=await snapshot("thread",{history:async(id,refresh)=>({
    turns:[{id:refresh?"new":"old"}],isComplete:false,[w.Symbol.dispose](){closed++;}
  })});
  assert.equal(result.lastTurnId,"new");assert.equal(closed,2);
});
test("app windows do not request screenshot blocking",()=>{
  for(const folder of ["app/src/main/java","ssh/src/com/ce/ssh"]){
    const root=path.resolve(__dirname,"..",folder);
    for(const name of fs.readdirSync(root,{recursive:true}).filter(n=>n.endsWith(".java")))
      assert.doesNotMatch(fs.readFileSync(path.join(root,name),"utf8"),/FLAG_SECURE|setRecentsScreenshotEnabled\(false|setSecure\(true/,name);
  }
});

test("temporary side chat reuses child across a failed sync and injects only once",async t=>{
  const w=page();t.after(()=>w.close());
  const src=fragment(read("web/__ce_workbench.js"),"const sideChats = new Map()","function setTool(");
  w.eval(read("web/__ce_recover_fork.js"));
  let forks=0,sync=0,mount=0,injected=0;
  const bridge={
    async history(id){
      if(id==="parent")return {isComplete:true,turns:[{id:"p",status:"inProgress",items:[{type:"agentMessage",text:"working"}]}]};
      if(!sync++)throw Error("loading");
      return {isComplete:true,turns:[]};
    },
    async create(){forks++;return {conversationId:"child",persistent:false,hostId:"local",creation:{firstTurn:{status:"not-started"}}};},
    mount(chat){assert.equal(chat.id,"child");mount++;}
  };
  w.__ceNativeSide=new Map([["parent",bridge]]);
  w.__ceSideRequest=async(method,p)=>{assert.equal(method,"thread/inject_items");assert.equal(p.threadId,"child");injected++;};
  const start=w.eval(`(()=>{
    const locale="zh",loading="load",threadId="parent",chatBody=document.body;
    const element=(name,cls)=>Object.assign(document.createElement(name),{className:cls});
    const button=(text,onclick)=>Object.assign(element("button"),{textContent:text,onclick});
    ${src}
    return startSideChat;
  })()`);
  start();start();
  await wait(500);
  assert.deepEqual([forks,sync,mount,injected],[1,2,1,1]);
});

test("side chat recovery in manager without a DOM uses the captured turn boundary",async ()=>{
  const recovery={};
  const src=read("web/__ce_recover_fork.js").replaceAll("window.__ce","ceRecovery.__ce");
  require("node:vm").runInNewContext(src,{ceRecovery:recovery,TextEncoder});
  const sent=[];
  const result=await recovery.__ceRecoverFork({threadId:"parent",ephemeral:true,threadSource:"side_chat"},async(method,params)=>{
    sent.push(method);
    if(method==="thread/start")return {thread:{id:"temporary",ephemeral:true}};
    assert.equal(params.threadId,"temporary");
  },{prefix:[{type:"message",role:"user",content:[{type:"input_text",text:"current"}]}]});
  assert.equal(result.thread.id,"temporary");
  assert.deepEqual(sent,["thread/start","thread/inject_items"]);
});

test("side chat bridge works without desktop configuration and rejects a replaced route",async ()=>{
  const src=fragment(read("build/tools/patch_workbench_webview.py"),"async create({lastTurnId,seed,prefix}","history: async");
  const parent="parent",routes=new Map(),seen=[];
  const scope={get(){return null;},value:{pathname:"/local/parent"}};
  const modules={V0vl:{},GaA7:{},ybHr:{I:()=>"side instructions"}};
  const manager=()=>({forkConversationFromLatest:async p=>{
    seen.push(p);
    return {conversationId:"child",ephemeral:true,synchronization:{status:"complete"}};
  }});
  const bridge=Function("scope","parent","routes","n","s","manager","const bridge={"+src+"}; return bridge;")(
    scope,parent,routes,k=>modules[k],{},manager);
  routes.set(parent,bridge);
  const result=await bridge.create({lastTurnId:"turn"},{cwd:"/demo",model:"fixture"});
  assert.equal(result.persistent,false);
  assert.equal(seen[0].lastTurnId,"turn");
  assert.deepEqual(seen[0].workspaceRoots,["/demo"]);
  assert.equal(seen[0].developerInstructions,"side instructions");
  routes.delete(parent);
  await assert.rejects(bridge.create({},{cwd:"/demo"}),{ceStage:"context"});
  assert.equal(seen.length,1);
});

test("completed single-turn cache uses the server turn id, including a forced refresh",async t=>{
  const w=page();t.after(()=>w.close());
  const code=fragment(read("web/__ce_workbench.js"),"async function snapshotParent","async function saveBase");
  const snapshot=w.eval('(()=>{const rpc=async()=>({data:[{id:"server",status:"completed"}]});'+code+'return snapshotParent})()');
  const calls=[];
  const bridge={history:async(id,force)=>{
    calls.push(force);
    return {isComplete:true,turns:[{id:"cached",status:"completed"}]};
  }};
  for(const force of [false,true])assert.equal((await snapshot("parent",bridge,force)).lastTurnId,"server");
  assert.deepEqual(calls,[false,true,true]);
});
test("switch to read leaves the draft alone and stops guarding on deliberate input",t=>{
  const w=page('<main><textarea data-conversation-id="one">draft</textarea></main>');t.after(()=>w.close());
  const code=fragment(read("web/__ce_workbench.js"),"let cancelReading;","async function openSession");
  const guard=w.eval('(()=>{const root=document.querySelector("main");'+code+'return guardReading})()');
  const editor=w.document.querySelector("textarea");
  guard();editor.focus();
  assert.notEqual(w.document.activeElement,editor);
  pointer(editor,"down",60);editor.focus();
  assert.equal(w.document.activeElement,editor);
  assert.equal(editor.value,"draft");
});

test("single completed turn seeds a new local side chat once without a saved fork",async t=>{
  const w=page();t.after(()=>w.close());
  const recovery=read("web/__ce_recover_fork.js");
  w.eval(recovery);
  const code=fragment(read("web/__ce_workbench.js"),"async function snapshotParent","async function saveBase");
  const snapshot=w.eval('(()=>{const rpc=async()=>window.records;'+code+'return snapshotParent})()');
  const only={id:"only",status:"completed",items:[
    {type:"userMessage",content:[{type:"text",text:"数字"}]},{type:"agentMessage",text:"9"}]};
  const bridge={history:async()=>null};
  w.records={data:[only]};
  const result=await snapshot("parent",bridge,false);
  assert.equal(result.lastTurnId,"only");
  assert.equal(result.prefix.length,0);
  assert.equal(result.seed.length,2);
  const source=read("build/tools/patch_workbench_webview.py").match(/FORK_REPLACEMENT = br"""([\s\S]+?)"""/)[1]
    .replace("__CE_RECOVERY__",()=>recovery.replaceAll("window.__ce","ceRecovery.__ce"));
  const open=Function("o","r","i","v","return (async()=>"+source+")()");
  const calls=[];
  const manager={getHostId:()=>"local",sendRequest:async(method,params)=>{
    calls.push({method,params});return {thread:{id:"child",ephemeral:true}};
  }};
  const options={ceOpening:true,sideConversation:true,ephemeral:true,ceSeed:result.seed,lastTurnId:result.lastTurnId};
  const request={threadId:"parent",threadSource:"side_chat",ephemeral:true,cwd:"/work"};
  assert.equal((await open(options,{request},manager)).thread.id,"child");
  assert.deepEqual(calls.map(c=>c.method),["thread/start","thread/inject_items"]);
  assert.equal(calls[0].params.cwd,"/work");
  assert.equal(calls[1].params.threadId,"child");
  assert.deepEqual(Array.from(calls[1].params.items,m=>[m.role,m.content[0].text]),[["user","数字"],["assistant","9"]]);
  await open({...options,ceOpening:false},{request},manager);
  assert.equal(calls[2].method,"thread/fork");
  for(const records of [{data:[only],nextCursor:"more"},{data:[only,{id:"old"}]},
      {data:[{...only,itemsView:"notLoaded"}]},
      {data:[{...only,items:[{type:"userMessage",content:[{type:"unknown"}]},only.items[1]]}]}]){
    w.records=records;
    assert.equal((await snapshot("parent",bridge,true)).seed,undefined);
  }
});

test("agent rank uses only incoming user and parent messages, including restored history",async t=>{
  const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-agent-order-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const {randomUUID}=require("node:crypto"),parent=randomUUID(),a=randomUUID(),b=randomUUID();
  const sessions=path.join(dir,"sessions");
  fs.mkdirSync(sessions);
  const file=id=>path.join(sessions,"rollout-2026-01-01-"+id+".jsonl");
  const row=(type,payload,time)=>JSON.stringify({type,payload,timestamp:time})+"\n";
  for(const id of [parent,a,b]){
    const source=id===parent?"cli":{subagent:{thread_spawn:{parent_thread_id:parent,agent_nickname:id}}};
    fs.writeFileSync(file(id),row("session_meta",{id,cwd:dir,source},1)+
      row("event_msg",{type:"user_message",message:"task"},id===a?10:20)+
      row("event_msg",{type:"agent_message",message:"own reply"},id===a?300:50));
  }
  const ctx=require("../core/host/workbench-sessions.cjs").createWorkbenchSessions({
    codexDir:dir,storageDir:dir,normalizeWorkspace:v=>v,isAllowedWorkspace:()=>true
  });
  const host=require("../core/host/workbench-agents.cjs").createWorkbenchAgents({listHistory:id=>ctx.listChildren(id)});
  const ids=async()=> (await host.list(parent)).agents.map(e=>e.id);
  assert.deepEqual(await ids(),[b,a]);
  fs.appendFileSync(file(a),row("response_item",{type:"message",role:"user",content:[{text:"<subagent_notification>done</subagent_notification>"}]},56));
  await ctx.invalidate(parent);
  assert.deepEqual(await ids(),[b,a]);
  const input=row("event_msg",{type:"collab_agent_interaction_end",sender_thread_id:parent,receiver_thread_id:a},30);
  fs.appendFileSync(file(parent),input.slice(0,20));
  await ctx.invalidate(parent);
  assert.deepEqual(await ids(),[b,a]);
  fs.appendFileSync(file(parent),input.slice(20));
  await ctx.invalidate(parent);
  assert.deepEqual(await ids(),[a,b]);
  const event=(method,threadId,params)=>host.observePanelMessage({type:"mcp-notification",hostId:"local",method,params:{threadId,...params}});
  for(const id of [a,b])event("thread/started",id,{thread:{id,parentThreadId:parent,createdAt:1}});
  event("turn/started",b,{});
  event("item/completed",b,{item:{type:"agentMessage"}});
  event("thread/name/updated",b,{threadName:"new title"});
  assert.deepEqual(await ids(),[a,b]);
  event("item/started",b,{startedAtMs:40000,item:{type:"userMessage",id:"u1"}});
  assert.deepEqual(await ids(),[b,a]);
  const parentTool=(tool,status,completedAtMs,child)=>event("item/completed",parent,{completedAtMs,
    item:{type:"collabAgentToolCall",tool,status,senderThreadId:parent,receiverThreadIds:[child]}});
  parentTool("sendMessage","completed",49000,randomUUID());
  parentTool("wait","completed",50000,a);
  parentTool("sendMessage","failed",51000,a);
  assert.deepEqual(await ids(),[b,a]);
  parentTool("followupTask","completed",52000,a);
  event("item/completed",b,{completedAtMs:53000,item:{type:"userMessage",id:"u1"}});
  assert.deepEqual(await ids(),[a,b]);
  parentTool("sendInput","completed",54000,b);
  assert.deepEqual(await ids(),[b,a]);
  parentTool("sendMessage","completed",55000,a);
  assert.deepEqual(await ids(),[a,b]);
});

test("side chat uses the live input while the server is still publishing the first turn",async t=>{
  const w=page();t.after(()=>w.close());
  w.eval(read("web/__ce_recover_fork.js"));
  const code=fragment(read("web/__ce_workbench.js"),"async function snapshotParent","async function saveBase");
  const snapshot=w.eval('(()=>{const error="empty",rpc=async()=>window.records;'+code+'return snapshotParent})()');
  const input={type:"userMessage",content:[{type:"text",text:"first"}]};
  const live={turnId:"one",status:"inProgress",items:[input]};
  const bridge={history:async()=>({isComplete:false,turns:[live]})};
  w.records={data:[{id:"one",status:"interrupted",items:[]}]};
  for(const force of [true,false]){
    const snap=await snapshot("parent",bridge,force);
    assert.equal(snap.lastTurnId,undefined);
    assert.equal(snap.seed[0].content[0].text,"first");
    assert.equal(snap.prefix,snap.seed);
  }
  await assert.rejects(snapshot("parent",{history:async()=>null}),/empty/);
  w.records={data:[{id:"old",status:"completed",items:[input]}]};
  const next=await snapshot("parent",bridge);
  assert.equal(next.lastTurnId,"old");
  assert.equal(next.seed,undefined);
  assert.equal(next.prefix.length,1);
  live.status="interrupted";
  w.records={data:[{id:"one",status:"interrupted",items:[]}]};
  assert.equal((await snapshot("parent",bridge)).seed[0].role,"user");
});

test("side chat installs live messages before the boundary and never retries a failed transport",async()=>{
  const source=read("build/tools/patch_workbench_webview.py").match(/FORK_REPLACEMENT = br"""([\s\S]+?)"""/)[1]
    .replace("__CE_RECOVERY__",()=>read("web/__ce_recover_fork.js").replaceAll("window.__ce","ceRecovery.__ce"));
  const open=Function("o","r","i","v","return (async()=>"+source+")()");
  const prefix=[{type:"message",role:"user",content:[{type:"input_text",text:"question"}]}];
  const opts={ceOpening:true,sideConversation:true,ephemeral:true,lastTurnId:"old",cePrefix:prefix};
  const req={request:{threadId:"parent",threadSource:"side_chat",ephemeral:true}};
  let fail=null,log=[];
  const manager={getHostId:()=>"local",async sendRequest(method,p){
    log.push(method);
    if(method==="thread/fork"&&fail)throw Error(fail);
    if(method==="thread/turns/list")return {data:[{turnId:"old",items:[{type:"agentMessage",text:"prior"}]}]};
    if(method==="thread/inject_items"){
      assert.equal(p.threadId,"child");
      assert.deepEqual(p.items.map(m=>m.content[0].text),fail?["prior","question"]:["question"]);
    }
    return {thread:{id:"child",ephemeral:true}};
  }};
  await open(opts,req,manager);
  assert.deepEqual(log,["thread/fork","thread/inject_items"]);
  log=[];fail="Forking is not available for threads using paginated history yet.";
  await open(opts,req,manager);
  assert.deepEqual(log,["thread/fork","thread/turns/list","thread/start","thread/inject_items"]);
  log=[];fail="connection interrupted";
  await assert.rejects(open(opts,req,manager),/interrupted/);
  assert.deepEqual(log,["thread/fork"]);
});

function protection(w,scope,entries,running,current=null) {
  const source=read("web/__ce_workbench.js");
  const code=fragment(source,"const protectedChatKey","function setThread(");
  w.__CE_CHAT_SCOPE__=scope;
  const calls=[];
  const api=async route=>{
    if(route==="running")return typeof running==="function"?running():running;
    const id=route.split("=")[1];
    if(!entries[id])throw Error("deleted");
    return {id,...entries[id]};
  };
  return w.Function("api","threadId","calls",source.match(/const UUID = .*;/)[0]+
    'const parents=[],sideChats=new Map(),root=document.body,taskDialog=null;let drawer=true;'+
    'const closeDrawer=()=>{drawer=false;calls.push("close")},openSession=id=>calls.push(id),showError=()=>calls.push("error");'+
    'function setThread(id){if(id!==threadId)routeRevision++;threadId=id;}'+code+
    'return {resumeProtectedChat,rememberMain,setThread,sideChats,calls};')(api,current,calls);
}
test("protection tap waits for the router, restores the right account once and never reloads the running chat",async t=>{
  const w=page();t.after(()=>w.close());
  const [a,b,c,d,e]=Array.from({length:5},()=>require("node:crypto").randomUUID());
  const entries={[a]:{updatedAt:1},[b]:{updatedAt:2},[c]:{isSubagent:true},[d]:{},[e]:{}};
  const running={active:[b,c,d,e,a],scheduled:[d]};
  const hot=protection(w,"first",entries,running,a);
  hot.rememberMain({id:a});
  hot.setThread(c);hot.rememberMain({id:c,isSubagent:true});
  const cold=protection(w,"first",entries,running);
  cold.sideChats.set(a,{id:e});
  cold.resumeProtectedChat();cold.resumeProtectedChat();
  assert.deepEqual(cold.calls,[]);
  w.__ceNavigate=()=>{};
  w.dispatchEvent(new w.Event("ce:route-ready"));await wait(0);
  assert.deepEqual(cold.calls,["close",a]);
  hot.setThread(a);await hot.resumeProtectedChat();
  assert.deepEqual(hot.calls,["close"]);
  const other=protection(w,"second",entries,{active:[]});
  await other.resumeProtectedChat();assert.deepEqual(other.calls,["close"]);
  const done=protection(w,"first",entries,{active:[]});
  await done.resumeProtectedChat();assert.deepEqual(done.calls,["close",a]);
  delete entries[a];
  await done.resumeProtectedChat();assert.deepEqual(done.calls,["close",a]);
  await cold.resumeProtectedChat();assert.deepEqual(cold.calls,["close",a,b]);
});
test("a delayed notification cannot override a later manual switch",async t=>{
  const w=page();t.after(()=>w.close());w.__ceNavigate=()=>{};
  const a=require("node:crypto").randomUUID(),b=require("node:crypto").randomUUID();
  let resolve;
  const home=protection(w,"user",{[a]:{}},()=>new Promise(done=>{resolve=done;}));
  const first=home.resumeProtectedChat();
  home.setThread(b);
  resolve({active:[a]});await first;
  assert.deepEqual(home.calls,["close"]);
});

test("activity file click resolves absolute, sibling and remote links without changing projects",async t=>{
  const w=page();t.after(()=>w.close());
  const code=fragment(read("web/__ce_workbench.js"),"function resolveReadFile","async function refreshFiles");
  const calls=[];
  w.Function("calls",[
    'const workspace="/local",threadId="id",locale="zh",right={outer:{inert:false}};',
    'let tool="files",rightView="tools";',
    'const whenWorkspaceReady=async()=>true,updateFileVisibility=()=>{},showError=()=>calls.push("error");',
    'const notify=s=>calls.push(s),openTarget=(kind,x)=>calls.push([kind,x.id,x.path]);',
    'const explorer={popup:()=>({remote:x=>openTarget("files",x),revealDevice:async(path,line,base,valid)=>calls.push([path,line,base,valid()])})};',
    code].join("\n"))(calls);
  for(const location of [{path:"/sdcard/report.txt",line:9},{cwd:"/local",path:"../other/file",startLine:7},
      {hostId:"ssh",identity:"one",path:"/srv/readme"},{path:"a.txt",line:1}]){
    assert.equal(w.__ceOpenReadFile(location),true);await wait(0);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[
    ["/sdcard/report.txt",9,"/local",true],["/other/file",7,"/local",true],
    ["files","ssh","srv/readme"],["/local/a.txt",1,"/local",true]]);
});

test("side chat handles a failed page with a complete live turn or a direct thread read",async t=>{
  const w=page();t.after(()=>w.close());
  w.eval(read("web/__ce_recover_fork.js"));
  const code=fragment(read("web/__ce_workbench.js"),"async function snapshotParent","async function saveBase");
  const turn={id:"one",status:"completed",items:[{type:"userMessage",content:[{type:"text",text:"hello"}]}]};
  const trace=[];
  w.rpc=async method=>{
    trace.push(method);
    if(method==="thread/read")return {thread:{turns:[turn]}};
    throw Error("page unavailable");
  };
  const snapshot=w.eval('(()=>{const error="empty",rpc=window.rpc;'+code+'return snapshotParent})()');
  const cache={history:async()=>({turns:[turn],isComplete:true})};
  assert.equal((await snapshot("p",cache)).seed[0].content[0].text,"hello");
  assert.equal((await snapshot("p",{history:async()=>null},true)).lastTurnId,"one");
  assert.deepEqual(trace,["thread/turns/list","thread/read"]);
});

test("cold side chat waits past the first empty history reads and creates only one child",async t=>{
  const w=page();t.after(()=>w.close());
  const src=fragment(read("web/__ce_workbench.js"),"const sideChats = new Map()","function setTool(");
  w.eval(read("web/__ce_recover_fork.js"));
  let ready=false,attempts=0,created=0,mounted=0;
  const turn={id:"first",status:"completed",items:[{type:"userMessage",content:[{type:"text",text:"hello"}]}]};
  const bridge={
    async history(){attempts++;return {isComplete:ready,turns:ready?[turn]:[]};},
    async create(snapshot){
      assert.equal(snapshot.seed[0].content[0].text,"hello");
      created++;return {conversationId:"side",persistent:false,hostId:"local",prefixIncluded:true};
    },
    mount(){mounted++;}
  };
  w.__ceNativeSide=new Map([["parent",bridge]]);
  w.__ceSideRequest=async m=>{
    if(!ready)throw Error("not initialized");
    return m==="thread/read"?{thread:{turns:[turn]}}:{data:[turn]};
  };
  const pending=[];
  w.queueRetry=fn=>pending.push(fn);
  const start=w.eval(`(()=>{
    const locale="zh",loading="load",threadId="parent",chatBody=document.body;
    const element=(name,cls)=>Object.assign(document.createElement(name),{className:cls});
    const button=(text,onclick)=>Object.assign(element("button"),{textContent:text,onclick});
    const setTimeout=(fn,delay,...args)=>args.length?null:window.queueRetry(fn);
    ${src}
    return startSideChat;
  })()`);
  start();
  for(let i=0;i<4;i++){
    await wait(10);
    assert.equal(created,0);
    assert.match(w.document.body.textContent,/正在同步主对话/);
    if(i===3)ready=true;
    pending.shift()();
  }
  await wait(10);
  assert.deepEqual([attempts,created,mounted],[5,1,1]);
});

test("sparse rows reconcile real user IDs and re-seek only the requested turn",async()=>{
  const {ceSeekTurn,ceOutlineRows}=Function(read("web/__ce_outline.js")+";return {ceSeekTurn,ceOutlineRows}")();
  const a={turnKey:"a",id:"a:0:user",isLoaded:false};
  const b={turnKey:"b",id:"b:1"},c={turnKey:"a",id:"a:one"},d={turnKey:"a",id:"a:two"};
  assert.deepEqual(ceOutlineRows([a,b,c,d]),[c,d,b]);
  const turns=["new","b","a"].map(id=>({id}));
  const calls=[];
  const data=await ceSeekTurn({turnId:"a",descendingOffset:1},async({cursor=0,limit,itemsView})=>{
    calls.push(itemsView);
    return {response:{data:turns.slice(cursor,cursor+limit),nextCursor:cursor+limit}};
  });
  assert.equal(data.result.response.data[0].id,"a");
  assert.deepEqual(calls,["notLoaded","full","notLoaded","notLoaded","full"]);
});

const {ceSeekTurn,ceTurnInputs,ceChoosePrompt}=Function(read("web/__ce_outline.js")+
  ";return {ceSeekTurn,ceTurnInputs,ceChoosePrompt}")();

test("outline re-reads only the requested inputs if both preview calls fail",async()=>{
  const first={type:"userMessage",id:"one",content:[{type:"text",text:"first"}]};
  const second={...first,id:"two",content:[{type:"text",text:"second"}]};
  const lookups=[];
  const found=await ceSeekTurn({turnId:"t",descendingOffset:2},async()=>{
    throw Error("preview offline");
  },async({turnId,cursor,sortDirection,deferOutput})=>{
    assert.equal(turnId,"t");
    assert.equal(sortDirection,"asc");
    assert.deepEqual(deferOutput,{commandExecution:true,mcpToolCall:true});
    return cursor==null?{data:[{turnId,item:first},{type:"developerMessage"}],nextCursor:"p2"}:
      {data:[first,{type:"commandExecution"},{type:"agentMessage"},{turnId,item:second}],nextCursor:null};
  },async({cursor,limit,itemsView})=>{
    lookups.push([cursor,limit,itemsView]);
    return cursor==null?{data:[{id:"new"},{id:"next"}],nextCursor:"pos"}:
      {data:[{id:"t",items:[]}],backwardsCursor:"anchor"};
  });
  assert.deepEqual(lookups,[[undefined,2,"notLoaded"],["pos",1,"notLoaded"]]);
  assert.equal(found.result.response.backwardsCursor,"anchor");
  assert.deepEqual(found.result.response.data[0].items,[first,second]);
  await assert.rejects(ceTurnInputs("t",async()=>({data:[{turnId:"other",item:first}]})),/Unexpected turn/);
  await assert.rejects(ceTurnInputs("t",async()=>({data:[],nextCursor:"p"})),/Repeated item cursor/);
});

test("outline replaces expired positions and retains the opening input on partial pages",async()=>{
  const opening={openingUserMessageId:"one",oldestUserInput:[{type:"text",text:"one"}],hasLoadedOldest:false};
  const pages=[];
  const fetchPage=async({cursor,limit})=>{
    pages.push(cursor);
    if(cursor==="expired")throw Error("stale cursor");
    if(limit===64)return {response:{data:[{id:"added"},{id:"t"}]}};
    if(!cursor)return {response:{nextCursor:"now"}};
    return {response:{data:[{id:"t",items:[]}]},itemsPaginationByTurnId:{t:opening}};
  };
  const target={turnId:"t",pageBackwardsCursor:"expired"};
  const partial=await ceSeekTurn(target,fetchPage,async()=>{throw Error("offline")});
  assert.deepEqual(pages,["expired","expired",undefined,undefined,"now"]);
  assert.equal(partial.result.itemsPaginationByTurnId.t,opening);
  const msg={type:"userMessage",id:"one",content:opening.oldestUserInput};
  const filled=await ceSeekTurn(target,fetchPage,async()=>({data:[msg]}));
  assert.deepEqual(filled.result.response.data[0].items,[msg]);
  const page={response:{data:[{id:"t",items:[msg]}]}};
  assert.equal((await ceSeekTurn(target,async()=>page,()=>assert.fail("redundant fetch"))).result,page);
});

test("outline selects a specific prompt, never a missing bookmark's neighbour",()=>{
  const rows=[{itemId:"a"},{itemId:"b"}];
  assert.equal(ceChoosePrompt(rows,"t","t:0:user"),rows[0]);
  assert.equal(ceChoosePrompt(rows,"t","t:0:user","t:b"),rows[1]);
  assert.equal(ceChoosePrompt(rows,"t","t:b","legacy"),rows[1]);
  assert.equal(ceChoosePrompt(rows,"t","t:0:user","t:missing"),undefined);
  assert.equal(ceChoosePrompt(rows,"t","t:removed"),undefined);
});

test("a saved prompt survives a cold outline and one failed navigation",async t=>{
  const w=page('<div id="root" data-ce-active-thread="chat"></div><main></main>');
  global.window=w;
  global.document=w.document;
  const dom=require("react-dom"),root=require("react-dom/client").createRoot(document.getElementById("root"));
  t.after(async()=>{root.unmount();await new Promise(resolve=>setImmediate(resolve));w.close();});
  w.c=require("react");w.n=()=>dom;w.rf={ceReady:false};w.T={y:v=>v};
  w.localStorage.setItem("ce.marks.me.chat",JSON.stringify({"t:second":true}));
  w.fetch=async()=>({json:async()=>({scope:"me"})});
  const main=document.querySelector("main"),calls=[];
  w.rC=(el,id)=>el.querySelector('[data-content-search-unit-key="'+id+'"]');
  const Outline=w.eval(read("web/__ce_outline.js")+"\nCeOutline");
  const render=items=>dom.flushSync(()=>root.render(w.c.createElement(Outline,{
    thread:"chat",items,scroll:()=>main,hold:()=>{},
    onRevealItem:async(item,signal,refresh)=>{
      calls.push([item.bookmarkId,refresh]);
      if(!refresh)throw Error("expired");
      main.innerHTML='<b data-content-search-unit-key="t:first">one</b><b data-content-search-unit-key="t:second">two</b>';
      return item.bookmarkId;
    }
  })));
  const row={id:"t:0:user",turnKey:"t",isLoaded:false,bookmarkId:null,previewState:"unavailable"};
  render([row]);await wait(40);
  dom.flushSync(()=>w.__ceOpenOutline());
  dom.flushSync(()=>document.querySelector(".ce-outline-pop header button:nth-child(2)").click());
  assert.match(document.querySelector(".ce-jump").textContent,/点按重试/);
  render([{...row,bookmarkId:"t:first",getLabel:()=>"one"},
    {...row,id:"t:second",bookmarkId:"t:second",getLabel:()=>"two"}]);
  assert.deepEqual([...document.querySelectorAll(".ce-jump")].map(x=>x.textContent),["two"]);
  document.querySelector(".ce-jump").click();
  await wait(35);
  assert.deepEqual(calls,[["t:second",false],["t:second",true]]);
  assert.equal(document.querySelector(".ce-revealed").textContent,"two");
  assert.equal(document.querySelector(".ce-outline-pop"),null);
});

test("the wheel ignores clipped selections and recovers on the next touch after interruption",async t=>{
  const w=page('<div id="root" data-ce-active-thread="chat"></div><main><p>select me</p></main>');
  global.window=w;global.document=w.document;
  const dom=require("react-dom"),root=require("react-dom/client").createRoot(document.getElementById("root"));
  t.after(async()=>{root.unmount();await new Promise(resolve=>setImmediate(resolve));w.close();});
  w.c=require("react");w.n=()=>dom;w.rf={ceReady:true};w.T={y:v=>v};
  w.eval(read("web/__ce_selection.js"));
  const main=document.querySelector("main"),Outline=w.eval(read("web/__ce_outline.js")+"\nCeOutline");
  const items=Array.from({length:15},(_,i)=>({id:"m"+i,turnKey:"t"+i,getLabel:()=>"Q"+i}));
  dom.flushSync(()=>root.render(w.c.createElement(Outline,{thread:"chat",items,scroll:()=>main})));
  const rail=document.querySelector(".ce-rail");
  rail.getBoundingClientRect=()=>({left:0,right:16,width:16,top:200,bottom:400,height:200});
  const selection=w.getSelection(),range=document.createRange();
  range.selectNodeContents(main.firstChild);
  let y=220;
  range.getBoundingClientRect=()=>({top:y,bottom:y+16,left:25,right:132,width:107,height:16});
  selection.addRange(range);
  const preview=()=>document.querySelector(".ce-wheel-preview")?.textContent;
  const gesture=async()=>{
    pointer(main,"down",310,9);pointer(main,"move",274,9);pointer(main,"up",274,9);await wait(25);
  };
  await gesture();
  assert.equal(preview(),undefined);
  y=-220;
  await gesture();
  assert.match(preview(),/Q2$/);
  assert.equal(selection.toString(),"select me");
  pointer(main,"down",310,7);w.dispatchEvent(new w.Event("blur"));await wait(25);
  assert.equal(preview(),undefined);
  pointer(main,"down",310,7);
  pointer(main,"down",310,7);pointer(main,"up",310,7);await wait(25);
  assert.ok(preview());
  pointer(main,"down",310,7);pointer(main,"cancel",310,7);await wait(25);
  assert.equal(preview(),undefined);
  await gesture();
  assert.ok(preview());
});

test("the transcript reading line tracks replies, recycled turns, aliases and the true end", t=>{
  const {ceReadingMap,ceReadingAt}=Function(read("web/__ce_outline.js")+";return {ceReadingMap,ceReadingAt}")();
  const w=page("<main></main>"),main=w.document.querySelector("main");
  t.after(()=>w.close());
  Object.defineProperties(main,{scrollHeight:{value:2700},clientHeight:{value:600}});
  main.scrollTop=975;
  const items=["a:first","b:one","b:two","c:last"].map(id=>({id,turnKey:id.split(":")[0]}));
  const map=ceReadingMap(items);
  const readAt=previous=>ceReadingAt(main,items,map,map.byKey,previous);
  function block(data,top,bottom,parent=main){
    const el=w.document.createElement("div");
    Object.assign(el.dataset,data);
    el.getBoundingClientRect=()=>({top,bottom});
    parent.append(el);
    return el;
  }
  const sparse={turnKey:"b",id:"b:0:user",bookmarkId:"b:two"};
  assert.equal(map.resolve(sparse),"b:two");
  block({contentSearchUnitKey:"c:last"},500,590);
  const row=block({turnKey:"history-content:turn:b"},-850,470);
  block({contentSearchUnitKey:"b:reply"},-200,460,row);
  block({contentSearchUnitKey:"a:first"},-1200,-1100);
  assert.equal(readAt(sparse),"b:two");
  block({contentSearchUnitKey:"b:two"},-460,-390,row);
  block({contentSearchUnitKey:"b:one"},-810,-690,row);
  assert.equal(readAt(),"b:two");
  main.scrollTop=2100;
  main.dataset.virtualizedTurnsBelow="true";
  row.dataset.virtualizedTurnsBelow="true";
  assert.equal(readAt(),"b:two");
  delete row.dataset.virtualizedTurnsBelow;
  delete main.dataset.virtualizedTurnsBelow;
  assert.equal(readAt(),"c:last");
  main.replaceChildren();
  assert.equal(readAt(sparse),undefined);
  block({turnKey:"history-content:turn:b"},-250,1300);
  assert.equal(readAt(sparse),"b:two");
});

test("reading a sparse prompt does not depend on its navigation page",async()=>{
  const readPage=Function(read("web/__ce_outline.js")+";return ceReadPromptPage")();
  const item={turnId:"turn",descendingOffset:33};
  const msg={type:"userMessage",id:"p",content:[{type:"text",text:"question"}]};
  const direct=await readPage(item,()=>assert.fail("unexpected page seek"),
    async({turnId})=>({data:[{turnId,item:msg}]}),null,true);
  assert.deepEqual(direct.result.response.data[0].items,[msg]);
  const fallback=await readPage({...item,descendingOffset:0},async()=>({
    response:{data:[{id:"turn",items:[msg]}],backwardsCursor:"source"}
  }),async()=>{throw Error("resuming")},null,true);
  assert.equal(fallback.result.response.backwardsCursor,"source");
});

test("live agent ancestry is available before a rollout and respects stored parentage",()=>{
  const agents=require("../core/host/workbench-agents.cjs").createWorkbenchAgents();
  const [root,agent,leaf]=[1,2,3].map(i=>"77777777-0000-0000-0000-00000000000"+i);
  agents.observeThread({id:agent,source:{subAgent:{threadSpawn:{parentThreadId:root,agentNickname:"txt"}}}});
  agents.observePanelMessage({type:"mcp-notification",hostId:"local",method:"thread/started",
    params:{thread:{id:leaf,parent_thread_id:agent,agentNickname:"csv"}}});
  assert.equal(agents.withParent(null,agent).parentThreadId,root);
  assert.equal(agents.withParent(null,leaf).parentThreadId,agent);
  assert.equal(agents.withParent(null,root),null);
  assert.deepEqual(agents.withParent({id:leaf,title:"A",workspace:"/demo",parentThreadId:root},leaf),
    {id:leaf,title:"A",workspace:"/demo",isSubagent:true,parentThreadId:root,agentNickname:"csv",agentRole:""});
});

test("agent replies cannot turn the main chat into a child", async()=>{
  const agents=require("../core/host/workbench-agents.cjs").createWorkbenchAgents();
  const [root,child,leaf,peer]=[1,2,3,4].map(i=>"77777777-0000-0000-0000-00000000000"+i);
  const main={id:root,title:"解析别名",workspace:"/root",isSubagent:false,parentThreadId:null};
  agents.observeThread({id:child,parentThreadId:root,agentNickname:"Pasteur"});
  const activity=(kind,agentThreadId,agentPath)=>agents.observePanelMessage({
    type:"mcp-notification",hostId:"local",method:"item/completed",
    params:{threadId:child,item:{type:"subAgentActivity",kind,agentThreadId,agentPath}}
  });
  activity("interacted",root,"/root");
  assert.deepEqual(agents.withParent(main,root),main);
  activity("completed",root,"/root");
  activity("started",root,"/root");
  activity("started",root,"unexpected");
  activity("interacted",peer,"/root/other");
  activity("completed",peer,"/root/other");
  activity("started",leaf,"/root/Pasteur/worker");
  activity("completed",leaf,"/root/Pasteur/worker");
  assert.equal(agents.withParent(null,root),null);
  assert.deepEqual((await agents.list(root)).agents.map(a=>a.id),[child]);
  assert.deepEqual((await agents.list(child)).agents.map(a=>[a.id,a.title,a.status]),[[leaf,"worker","completed"]]);
  assert.equal(agents.withParent({...main,id:leaf},leaf).isSubagent,false);
});
