"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {once}=require("node:events");
const {JSDOM}=require("jsdom");
const {createBrowserHost}=require("../core/host/browser-host.cjs");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

test("history buttons reflect Chrome and delayed failures stay in the browser",async t=>{
  const {window:w}=new JSDOM("<main><section></section></main>",{runScripts:"outside-only",pretendToBeVisual:true});
  t.after(()=>w.close());
  const host=w.document.querySelector("section"),notes=[],requests=[];
  w.eval(fs.readFileSync(path.join(__dirname,"../web/__ce_browser.js"),"utf8"));
  const tabs=[{tab:"B1",url:"https://example.org",version:"A",grants:[],canBack:true,canForward:false}];
  const view=w.__ceBrowser({host,panel:host.parentElement,locale:"zh",sessions:()=>[],thread:()=>null,
    notify:x=>notes.push(x),api:async(_,q)=>q.action==="back"?new Promise(r=>requests.push(r)):{state:"ready",tabs}});
  view.visible(true);await sleep(40);
  const [back,forward]=host.querySelectorAll("form button");
  back.click();await sleep(5);view.visible(false);
  assert.equal(requests.length,1);requests[0]({error:"unavailable"});await sleep(20);
  assert.deepEqual(notes,[]);
  view.visible(true);await sleep(40);
  assert.equal(forward.disabled,true);assert.equal(back.disabled,false);
  back.click();await sleep(5);requests[1]({error:"unavailable"});await sleep(20);
  assert.deepEqual(notes,[]);
  assert.match(host.textContent,/重新连接/);
  view.visible(false);
  assert.equal(host.querySelector(".ce-b-feedback")?.hidden,true);
});

test("visible panels pull frames one at a time and hidden panels stop",async t=>{
  const {window:w}=new JSDOM("<main><section></section></main>",{runScripts:"outside-only",pretendToBeVisual:true});
  t.after(()=>w.close());
  const host=w.document.querySelector("section");
  w.eval(fs.readFileSync(path.join(__dirname,"../web/__ce_browser.js"),"utf8"));
  const tabs=[];
  let count=0,busy=0;
  const view=w.__ceBrowser({host,panel:host.parentElement,locale:"zh",sessions:()=>[],thread:()=>null,notify:assert.fail,
    api:async(route,q)=>{
      assert.equal(route,"browser");
      if(q.action==="open")tabs.push({tab:"B1",url:"https://example.org",grants:[],version:"A"});
      if(q.action==="frame"){count++;busy++;assert.equal(busy,1);await sleep(30);busy--;}
      return {state:"ready",tabs,tab:tabs[0]?.tab};
    }});
  view.visible(true);
  await sleep(20);
  const address=host.querySelector("input");
  address.value="https://example.org";
  address.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Enter"}));
  await sleep(250);
  assert.ok(count>0);
  view.visible(false);
  const paused=count;
  await sleep(300);
  assert.equal(count,paused);
  view.visible(true);await sleep(100);
  assert.ok(count>paused);
});
test("WebView samples granted vsync before enabling direct frames",async t=>{
  for(const hz of [60,120,240]){
    const {window:w}=new JSDOM("<main><section></section></main>",{runScripts:"outside-only",pretendToBeVisual:true});
    t.after(()=>w.close());
    const host=w.document.querySelector("section");
    w.__ceDisplayHz=240;
    let now=0,seq=0;
    w.requestAnimationFrame=callback=>{queueMicrotask(()=>callback(now+=1000/hz));return ++seq;};
    w.eval(fs.readFileSync(path.join(__dirname,"../web/__ce_browser.js"),"utf8"));
    const screen=()=>host.querySelector(".ce-b-screen");
    let sampled;
    const view=w.__ceBrowser({host,panel:host.parentElement,locale:"zh",sessions:()=>[],thread:()=>null,notify:assert.fail,
      api:async(_,q)=>{
        if(q.action==="open")sampled=q.refreshHz;
        return {state:"ready",tabs:[]};
      }});
    Object.defineProperties(screen(),{clientWidth:{value:375},clientHeight:{value:812}});
    view.visible(true);await sleep(25);
    host.querySelector('[aria-label="新建标签"]').click();
    await sleep(10);
    assert.equal(sampled,hz);
    view.visible(false);w.close();
  }
});

test("Android host uses bundled modules, no Chrome on discovery and no cross-chat access",
{skip:!process.env.CHROME,timeout:40000},async t=>{
  const directory=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-host-"));
  let starts=0;
  const registry=new Map();
  const server=require("node:http").createServer((q,r)=>r.end("<html><title>fixture</title><p>Shared</p></html>"));
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const cfg={directory,registry,chrome:process.env.CHROME,temporary:path.join(directory,"temp"),launch:require("./fixtures/pipe.cjs").launch,accountId:()=>"owner",
    observe:()=>starts++,session:async id=>id==="A"?{workspace:directory,title:"Parent"}:id==="child"?{workspace:directory,parentThreadId:"A",agentNickname:"Reader"}:null};
  const browser=createBrowserHost(cfg);
  t.after(async()=>{await browser.ui({action:"clear"});server.close();fs.rmSync(directory,{recursive:true,force:true,maxRetries:8});});
  assert.equal((await browser.ui({action:"list"})).state,"ready");
  const entry=registry.get("android_browser");
  assert.ok(entry.tools.length>0);
  assert.equal(entry.version,require("../core/host/chromium.cjs").create({}).version);
  assert.equal(starts,0);
  const url="http://127.0.0.1:"+server.address().port;
  async function openFixture(settings={}){
    const opened=await browser.ui({action:"open",url,interactive:true,...settings});
    assert.equal(opened.error,undefined);
    for(let n=0;n<80;n++){
      const tab=(await browser.ui({action:"list"})).tabs.find(t=>t.tab===opened.tab);
      if(tab?.url===url+"/"&&!tab.loading&&tab.title==="fixture")return opened;
      await sleep(50);
    }
    assert.fail("Fixture navigation did not finish on "+opened.tab);
  }
  const a=await openFixture(),b=await openFixture();
  assert.equal(a.tab,"B1");assert.equal(b.tab,"B2");assert.equal(starts,1);
  const p=(await browser.ui({action:"list"})).tabs[0];
  const invoke=(threadId,name="tabs",args={})=>entry.call({name:"browser_"+name,arguments:args},
    {threadId,owner:"owner",workspace:directory,validate:()=>true});
  assert.ok(entry.tools.some(t=>t.name==="browser_bookmarks"));
  assert.ok(!entry.tools.some(t=>t.name.includes("history")));
  await assert.rejects(invoke("A","bookmarks"),/Share a tab/);
  const scope=a.scope;
  const legacy=[{url:url+"/old?q=one#two",title:"Guide"}];
  const saved=await browser.ui({action:"books",method:"migrate",books:legacy,scope});
  assert.equal(saved.books.length,1);
  assert.equal((await browser.ui({action:"books",method:"list",scope:"other"})).error,"account");
  assert.equal((await browser.ui({action:"list",scope,bookRevision:saved.bookRevision})).books,undefined);
  assert.equal((await invoke("A")).tabs.length,0);
  const info={tab:p.tab,version:p.version};
  const bad=await browser.ui({...info,action:"share",threadId:"B",recipient:{threadId:"A",workspace:directory,owner:"owner"}});
  assert.equal(bad.error,"identity");
  const r=await browser.ui({...info,action:"share",threadId:"A",write:true});
  assert.equal(r.error,undefined);
  assert.deepEqual((await invoke("A")).tabs.map(x=>x.tab),["B1"]);
  assert.equal((await invoke("B")).tabs.length,0);
  assert.ok((await browser.ui({...info,action:"frame"})).image);
  await assert.rejects(invoke("B","bookmarks"),/Share a tab/);
  await browser.ui({...info,action:"sleep"});
  const blocked=await invoke("A","tab_close",{tab:a.tab});
  assert.equal(blocked.executed,false);
  assert.equal(blocked.tabs,undefined);
  assert.equal((await invoke("A")).tabs[0].sleeping,true);
  await browser.ui({...info,action:"wake"});
  await assert.rejects(invoke("A","tab_close"),/Specify a tab/);
  await assert.rejects(invoke("A","tab_close",{tab:b.tab}),/writable/);
  await assert.rejects(invoke("A","bookmark_add",{tab:b.tab}),/writable/);
  await assert.rejects(invoke("A","bookmark_add",{url:"file:///test"}),/web address/);
  const id=saved.books[0].id;
  assert.equal((await invoke("child","bookmarks",{query:"GUIDE"})).bookmarks[0].id,id);
  const data=await browser.ui({action:"books",method:"add",scope,url:url+"/mobile",title:"Mobile"});
  const books=await invoke("A","bookmarks",{limit:1});
  assert.equal(books.nextOffset,1);
  assert.equal(books.total,2);
  assert.equal(books.bookmarks[0].id,data.books[0].id);
  assert.equal((await invoke("A","bookmarks",{offset:1})).bookmarks[0].id,id);
  assert.deepEqual(Object.keys(books).sort(),["bookmarks","nextOffset","total"]);
  const edited=(await invoke("child","bookmark_edit",{id,title:"Revised"})).bookmark;
  assert.equal(edited.url,legacy[0].url);
  const sync=await browser.ui({action:"list",scope,bookRevision:data.bookRevision});
  assert.equal(sync.books[1].title,"Revised");
  assert.deepEqual(sync.tabs[0].last.chain,["Parent","Reader"]);
  assert.equal((await browser.ui({action:"books",method:"edit",scope,id,title:"Conflict",previous:saved.books[0]})).error,"bookChanged");
  const current=await invoke("A","bookmark_add",{tab:a.tab});
  assert.equal(current.bookmark.url,url+"/");
  assert.equal((await invoke("A","bookmark_add",{url})).bookmark.id,current.bookmark.id);
  const opened=await invoke("child","bookmark_open",{id});
  assert.deepEqual(Object.keys(opened).sort(),["opened","tab"]);
  assert.deepEqual((await invoke("A")).tabs.map(t=>t.tab),[a.tab,opened.tab]);
  assert.equal((await invoke("B")).tabs.length,0);
  for(let n=0;n<50;n++){
    if((await browser.ui({action:"list"})).tabs.find(t=>t.tab===opened.tab)?.url===edited.url)break;
    await sleep(50);
  }
  const openedTab=(await browser.ui({action:"list"})).tabs.find(t=>t.tab===opened.tab);
  assert.equal(openedTab.url,edited.url);
  assert.equal(openedTab.control,"ai");
  assert.equal((await browser.ui({...openedTab,action:"reload"})).error,"aiControl");
  assert.equal(openedTab.last.op,"bookmark_open");
  await invoke("A","tab_action",{tab:opened.tab,action:"zoom",scale:1.1});
  assert.equal((await invoke("A","bookmark_open",{id:data.books[0].id,tab:opened.tab})).submitted,true);
  await sleep(100);
  await invoke("A","tab_close",{tab:opened.tab});
  const extra=await invoke("A","tab_open",{url:url+"/another"});
  await sleep(100);
  await invoke("A","tab_close",{tab:extra.tab});
  await invoke("A","bookmark_delete",{id});
  const again=await browser.ui({action:"books",method:"migrate",books:legacy,scope});
  assert.ok(!again.books.some(x=>x.url===legacy[0].url));
  await browser.ui({...info,action:"take"});
  assert.equal((await invoke("A")).tabs[0].write,false);
  assert.equal((await invoke("child","bookmarks")).total,2);
  for(const method of ["bookmark_open","bookmark_delete","tab_close"]){
    const held=await invoke("A",method,{tab:p.tab,id:current.bookmark.id});
    assert.deepEqual(held,{status:"user_takeover",executed:false,message:"用户正在接手中",retryable:false});
  }
  await browser.ui({...info,action:"resume"});
  assert.equal((await invoke("A")).tabs[0].control,"ai");
  await browser.ui({...info,action:"revoke"});
  await assert.rejects(invoke("child","bookmarks"),/Share a tab/);
  assert.equal((await invoke("A")).tabs.length,0);
  const threadId=require("node:crypto").randomUUID();
  const service="android_browser",name="browser_bookmarks";
  const tools=require("../core/host/tool-host.cjs").createToolHost({...cfg,
    session:async()=>({workspace:directory}),monitor:{start:()=>()=>{}}});
  const rpc=(method,params)=>tools.rpc(service,{jsonrpc:"2.0",id:1,method,params}).then(m=>m.result);
  const list=await rpc("tools/list",{});
  assert.ok(list.tools.some(t=>t.name==="browser_bookmark_open"));
  const event={type:"mcp-notification",method:"item/started",params:{threadId,item:{id:"find",type:"mcpToolCall",tool:name,server:service}}};
  tools.observe(event);
  const homepage=await openFixture({autoShare:true});
  assert.equal(homepage.tabs.find(t=>t.tab===homepage.tab).control,"manual");
  assert.ok(homepage.tabs.find(t=>t.tab===homepage.tab).grants[0].all);
  const found=await rpc("tools/call",{name,arguments:{query:"Mobile"},_meta:{threadId,callId:"find"}});
  assert.equal(found.isError,false);
  assert.deepEqual(JSON.parse(found.content[0].text).bookmarks,[data.books[0]]);
  tools.observe({...event,method:"item/completed"});
  await browser.ui({action:"clear"});
  await assert.rejects(invoke(threadId,"bookmarks"),/Share a tab/);
  const restart=createBrowserHost({...cfg,registry:new Map()});
  assert.deepEqual((await restart.ui({action:"list"})).books,again.books);
  const other=createBrowserHost({...cfg,registry:new Map(),accountId:()=>"other"});
  assert.deepEqual((await other.ui({action:"list"})).books,[]);
  fs.writeFileSync(path.join(directory,"android-plugins.json"),JSON.stringify({plugins:{"chrome-devtools-plugin":{enabled:false}}}));
  const upgraded=new Map();
  assert.equal((await createBrowserHost({...cfg,registry:upgraded}).ui({action:"list"})).state,"ready");
  assert.ok(upgraded.has("android_browser"));
});

test("browser submits IME, persists bookmarks and UA independently of history and keeps exit after last tab",async t=>{
  const {window:w}=new JSDOM("<main><section></section></main>",{url:"https://localhost",runScripts:"outside-only",pretendToBeVisual:true});
  t.after(()=>w.close());
  const host=w.document.querySelector("section");
  w.eval(fs.readFileSync(path.join(__dirname,"../web/__ce_browser.js"),"utf8"));
  let tabs=[],ops=[],books=[],bookRevision=0;
  const legacy={url:"https://example.org/",title:"Previous"};
  w.localStorage.setItem("ce.browser.example",JSON.stringify({books:[legacy],history:[{title:"Not shared",url:"https://local.invalid/"}]}));
  const app=w.__ceBrowser({host,panel:host.parentElement,locale:"zh",sessions:()=>[],thread:()=>"abc",notify:assert.fail,
    api:async(_,q)=>{
      ops.push(q);
      if(q.action==="open")tabs=[{tab:"B1",url:q.url,title:"Example",grants:[],version:"A"}];
      if(q.action==="close")tabs=[];
      if(q.method==="migrate"){books=q.books.map(row=>({...row,id:"old"}));bookRevision++;}
      if(q.method==="add"){books.unshift({title:q.title,url:q.url,id:"new"});bookRevision++;}
      if(q.method==="edit"){books=books.map(b=>b.id===q.id?{...b,title:q.title,url:q.url}:b);bookRevision++;}
      if(q.method==="delete"){books=books.filter(b=>b.id!==q.id);bookRevision++;}
      return {scope:"example",state:"ready",...(q.action==="books"?{}:{tabs,tab:tabs[0]?.tab}),
        migrated:bookRevision>0,bookRevision,...(q.bookRevision===bookRevision?{}:{books:structuredClone(books)})};
    }});
  app.visible(true);await sleep(25);
  const press=(label,root=host)=>root.querySelector('[aria-label="'+label+'"]').click();
  const address=host.querySelector("form input");
  address.value="localhost:8000";
  address.form.dispatchEvent(new w.Event("submit",{cancelable:true}));
  await sleep(25);
  const q=ops.find(r=>r.action==="open");
  assert.equal(q.url,"http://localhost:8000/");
  assert.equal(q.threadId,"abc");assert.equal(q.autoShare,true);
  const stored=()=>JSON.parse(w.localStorage.getItem("ce.browser.example"));
  const sheet=host.querySelector(".ce-b-sheet");
  press("书签");sheet.querySelector("input").value="Saved";press("保存",sheet);
  await sleep(30);
  assert.equal(books[0].title,"Saved");
  assert.equal(books[1].title,"Previous");
  assert.equal(stored().books,undefined);
  assert.equal(ops.filter(q=>q.method==="migrate").length,1);
  assert.ok(!JSON.stringify(ops).includes("Not shared"));
  assert.equal(host.querySelector('[aria-label="书签"]').getAttribute("aria-pressed"),"true");
  press("共享");press("当前账号全部 AI",sheet);
  assert.equal(sheet.querySelector('[aria-label="允许操作"]').getAttribute("aria-pressed"),"true");
  app.back();
  press("UA");press("新建 UA",sheet);
  sheet.querySelector("input").value="Custom";sheet.querySelector("textarea").value="Mobile/1.0";press("保存",sheet);
  assert.equal(stored().devices[0].name,"Custom");app.back();
  press("更多");press("历史",sheet);press("清除全部历史",sheet);press("清除",sheet);
  assert.equal(stored().history.length,0);
  assert.equal(books.length,2);app.back();
  assert.match(sheet.textContent,/凭据/);app.back();
  press("更多");press("书签",sheet);await sleep(25);
  const search=sheet.querySelector("input");
  search.value="Revised";search.dispatchEvent(new w.Event("input"));
  books[0].title="Revised by AI";bookRevision++;
  await sleep(1200);
  assert.equal(search.value,"Revised");
  assert.match(sheet.textContent,/Revised by AI/);
  press("编辑",sheet);sheet.querySelector("input").value="Revised on mobile";press("保存",sheet);
  await sleep(25);
  assert.equal(books[0].title,"Revised on mobile");
  app.back();app.back();press("书签");press("取消收藏",sheet);
  await sleep(25);
  assert.deepEqual(Array.from(books,b=>b.title),["Previous"]);
  assert.equal(host.querySelector('[aria-label="书签"]').getAttribute("aria-pressed"),"false");
  address.value="搜索词";address.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Enter",cancelable:true}));
  await sleep(25);assert.equal(new URL(ops.find(q=>q.action==="navigate").url).searchParams.get("q"),"搜索词");
  press("全屏");host.querySelector(".ce-b-tab[aria-pressed=true] button:last-child").click();await sleep(25);
  assert.equal(host.querySelector(".ce-b-footer").hidden,false);
  press("退出全屏");assert.equal(host.parentElement.classList.contains("ce-browser-full"),false);
  app.visible(false);
});

test("browser stream overlaps transport with one capture, drops closed or outdated responses",async()=>{
  const {screenStream}=require("../core/host/browser-host.cjs");
  const q={tab:"B1",version:"one",layout:7,refreshHz:240,action:"frame"};
  const data=obj=>Buffer.from(JSON.stringify(obj));
  const calls=[],packets=[];
  let close=0;
  const host={ui:args=>new Promise(resolve=>calls.push({args,resolve}))};
  const stream=screenStream(host);
  const ws={close(){close++;stream.stop();},sendBinary:b=>packets.push(b.toString()),sendText:t=>packets.push(t)};
  const first=stream.receive(data({...q,refreshHz:0}),ws);
  await stream.receive(data(q),ws);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].args,{...q,refreshHz:0,stream:true,motion:true});
  calls[0].resolve({state:"ready",image:Buffer.from("first").toString("base64")});
  await sleep(0);
  assert.equal(calls.length,2);
  assert.equal(calls[1].args.refreshHz,240);
  calls[1].resolve({state:"ready"});
  await first;
  assert.deepEqual(packets,["first","idle"]);
  const pending=stream.receive(data({...q,refreshHz:60}),ws);
  assert.equal(calls[2].args.refreshHz,60);
  await stream.receive(data({...q,layout:8}),ws);
  assert.equal(close,1);
  calls[2].resolve({state:"ready",image:Buffer.from("late").toString("base64")});
  await pending;
  assert.deepEqual(packets,["first","idle"]);
  const fresh=screenStream({ui:async()=>({state:"ready",error:"stale"})});
  await fresh.receive(data(q),ws);
  assert.equal(close,2);
});

test("scroll acknowledgements stay on their own tab and layout",async()=>{
  const {screenStream}=require("../core/host/browser-host.cjs");
  const calls=[],out=[];
  const s=screenStream({ui:async q=>{calls.push(q);return {state:"ready"};}});
  const ws={sendText:m=>out.push(m),close:()=>{out.push("closed");s.stop();}};
  const q={action:"scroll",tab:"B1",version:"one",layout:1,controlRevision:4,x:10,y:21,delta:11,horizontal:0};
  await s.receive(Buffer.from(JSON.stringify({...q,write:true})),ws);
  await s.receive(Buffer.from(JSON.stringify({...q,layout:2})),ws);
  assert.deepEqual(calls,[{...q,stream:true}]);
  assert.deepEqual(out,["ok","closed"]);
  const responses=[];
  const channel=screenStream({ui:async q=>({state:"ready",scroll:{id:q.gesture,status:q.phase==="end"?"moved":"pending"}})});
  for(const phase of ["move","end"])await channel.receive(Buffer.from(JSON.stringify({...q,gesture:11,phase})),
    {sendText:m=>responses.push(JSON.parse(m)),close:assert.fail});
  assert.deepEqual(responses,[{id:11,status:"pending"},{id:11,status:"moved"}]);
});

test("Live Chromium checks every shared document tool and verifies effects",
{skip:!process.env.CHROME,timeout:40000},async t=>{
  const directory=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-host-"));
  let starts=0;
  const registry=new Map();
  const server=require("node:http").createServer((q,r)=>r.end("<!doctype html><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>fixture</title><body style=\"height:3800px\"><input id=\"entry\" aria-label=\"Search\" style=\"height:50px;width:160px\"><button>OK</button><p>Shared</p>"));
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const cfg={directory,registry,chrome:process.env.CHROME,temporary:path.join(directory,"temp"),launch:require("./fixtures/pipe.cjs").launch,accountId:()=>"owner",
    observe:()=>starts++,session:async id=>id==="A"?{workspace:directory,title:"Parent"}:id==="child"?{workspace:directory,parentThreadId:"A",agentNickname:"Reader"}:null};
  const browser=createBrowserHost(cfg);
  t.after(async()=>{await browser.ui({action:"clear"});server.close();fs.rmSync(directory,{recursive:true,force:true,maxRetries:8});});
  assert.equal((await browser.ui({action:"list"})).state,"ready");
  const entry=registry.get("android_browser");
  assert.ok(entry.tools.length>0);
  assert.equal(entry.version,require("../core/host/chromium.cjs").create({}).version);
  assert.equal(starts,0);
  const url="http://127.0.0.1:"+server.address().port;
  async function openFixture(settings={}){
    const opened=await browser.ui({action:"open",url,interactive:true,...settings});
    assert.equal(opened.error,undefined);
    for(let n=0;n<80;n++){
      const tab=(await browser.ui({action:"list"})).tabs.find(t=>t.tab===opened.tab);
      if(tab?.url===url+"/"&&!tab.loading&&tab.title==="fixture")return opened;
      await sleep(50);
    }
    assert.fail("Fixture navigation did not finish on "+opened.tab);
  }
  await openFixture();
  const p=(await browser.ui({action:"list"})).tabs[0];
  const info={tab:p.tab,version:p.version};
  await browser.ui({...info,action:"share",threadId:"A",write:true,debug:true});
  const invoke=(threadId,name,args={})=>entry.call({name:"browser_"+name,arguments:args},
    {threadId,owner:"owner",workspace:directory,validate:()=>true});
  const seen=new Set();
  const runTool=async(name,args={})=>{
    const result=await invoke("A",name,{...info,...args});
    seen.add("browser_"+name);
    return result;
  };
  const selector="#entry";
  const snap=await runTool("snapshot");
  const input=snap.content.controls.find(c=>c.tag==="INPUT");
  assert.ok(input);
  const point={x:Math.round(input.x),y:Math.round(input.y)};
  const picked=await browser.ui({...info,action:"pick",...point});
  assert.equal((await runTool("element",{ref:picked.element.ref})).element.tag,"input");
  assert.ok((await runTool("screenshot")).content[0].data.length>100);
  assert.equal((await runTool("click",point)).status,"confirmed");
  assert.equal((await runTool("input",{text:"中文测试"})).status,"confirmed");
  assert.equal((await runTool("evaluate",{expression:"Promise.resolve(document.querySelector('#entry').value)"})).value,"中文测试");
  await runTool("key",{key:"Backspace"});
  assert.equal((await runTool("evaluate",{expression:"document.querySelector('#entry').value"})).value,"中文测");
  const style=await runTool("styles",{selector});
  assert.ok(style.rect.width>0&&style.value.display);
  const ax=await runTool("accessibility",{selector});
  assert.equal(ax.nodes[0].role,"textbox");
  await runTool("evaluate",{expression:"console.warn('fixture');fetch('/echo').then(r=>r.status)"});
  const debug=await runTool("debug");
  assert.ok(debug.diagnostics.metrics.length>0&&debug.diagnostics.viewport.clientWidth>0);
  assert.ok(debug.diagnostics.events.some(v=>v.status===200)&&debug.diagnostics.events.some(v=>v.console==="warning"));
  const scroll=await runTool("scroll",{delta:210});
  assert.ok(scroll.delta>0,JSON.stringify(scroll));
  const held=(await browser.ui({action:"take",...info})).tabs.find(v=>v.tab===info.tab);
  assert.equal((await runTool("input",{text:"blocked"})).executed,false);
  assert.ok((await runTool("styles",{selector})).rect.width);
  await browser.ui({action:"resume",...info,controlRevision:held.controlRevision});
  const asleep=await browser.ui({action:"sleep",...info});
  assert.equal(asleep.tabs.find(v=>v.tab===info.tab).sleeping,true);
  assert.equal((await runTool("input",{text:"blocked"})).executed,false);
  const awake=await browser.ui({action:"wake",...info});
  assert.equal(awake.tabs.find(v=>v.tab===info.tab).sleeping,false);
  assert.equal((await runTool("evaluate",{expression:"document.querySelector('#entry').value"})).value,"中文测");
  const nav=await runTool("navigate",{url:url+"/next"});
  assert.equal(nav.status,"confirmed");
  assert.ok((await invoke("A","tabs")).tabs.length>0);
  seen.add("browser_tabs");
  assert.deepEqual(seen,new Set(require("../core/host/chromium.cjs").create({}).tools.map(v=>v.name)));
});

test("native placement recovers lost updates, cancels picking, and respects user takeover",async t=>{
  const {window:w}=new JSDOM("<main><section></section></main>",{runScripts:"outside-only",pretendToBeVisual:true});
  t.after(()=>w.close());
  const host=w.document.querySelector("section");
  w.eval(fs.readFileSync(path.join(__dirname,"../web/__ce_browser.js"),"utf8"));
  const tab={tab:"B1",version:"one",surface:"ce-sample",width:300,height:558,title:"Test",url:"https://example.org/",
    grants:[{all:true,write:true}],writer:"all",control:"manual",controlRevision:1};
  let mounted=null,drop=true,resolvePick;
  const ops=[];
  const view=w.__ceBrowser({host,panel:host.parentElement,locale:"zh",sessions:()=>[],thread:()=>null,
    positionBrowser:(id,ai,picking)=>{
      // AndroidBridge returns true once posted, even if the Activity drops this update.
      if(id&&drop){drop=false;return true;}
      mounted={id,ai,picking};return true;
    },
    notify:assert.fail,api:async(_,q)=>{
      ops.push(q.action);
      if(q.action==="pick")return new Promise(resolve=>resolvePick=resolve);
      if(q.action==="take")Object.assign(tab,{control:"user",writer:null,paused:"all",controlRevision:tab.controlRevision+1});
      if(q.action==="resume")Object.assign(tab,{control:"ai",writer:"all",paused:null,controlRevision:tab.controlRevision+1});
      return {state:"ready",tabs:[structuredClone(tab)]};
    }});
  host.querySelector(".ce-b-screen").getBoundingClientRect=()=>({left:0,top:42,right:300,bottom:600,width:300,height:558});
  const press=label=>host.querySelector('[aria-label="'+label+'"]').click();
  const wait=async condition=>{
    for(let i=0;i<100;i++){if(condition())return;await sleep(25);}
    assert.fail(String(condition));
  };
  const manual=()=>mounted?.id===tab.surface&&!mounted.ai&&!mounted.picking;
  view.visible(true);
  await wait(manual);
  assert.equal(drop,false);
  assert.equal(host.textContent.includes("锁定"),false);
  assert.equal(host.querySelector("form input").readOnly,false);
  press("选取");assert.ok(mounted.picking);
  view.visible(false);view.visible(true);
  await wait(manual);
  press("选取");assert.ok(view.back());assert.ok(manual());
  press("选取");w.__ceNativePick("pick:ce-sample:0.3:0.5");
  assert.ok(manual());
  await wait(()=>!!resolvePick);
  resolvePick({error:"control"});
  await wait(()=>!host.querySelector(".ce-b-feedback").hidden);
  assert.ok(manual());
  // A fresh pick supersedes a lookup even before the user taps its next target.
  w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}});
  const target={tab:tab.tab,version:tab.version,element:{name:"Second",left:10,top:20,width:15,height:25}};
  const tapPick=async()=>{
    resolvePick=null;
    w.__ceNativePick("pick:ce-sample:0.1:0.2");
    await wait(()=>!!resolvePick);
    assert.ok(manual());
    return resolvePick;
  };
  const sheet=host.querySelector(".ce-b-sheet");
  press("选取");const late=await tapPick();
  press("选取");late(target);
  await sleep(30);
  assert.ok(sheet.hidden&&mounted.picking);
  const fresh=await tapPick();
  fresh(target);
  await wait(()=>!sheet.hidden);
  assert.match(sheet.querySelector("textarea").value,/Second/);
  let copied;
  Object.defineProperty(w.navigator,"clipboard",{value:{writeText:async text=>{copied=text;}}});
  press("复制");
  await wait(()=>copied==="Second");
  sheet.querySelector("textarea").setSelectionRange(0,2);
  press("复制");
  await wait(()=>copied==="B1");
  assert.ok(view.back());await wait(manual);
  press("选取");const abandoned=await tapPick();
  view.visible(false);view.visible(true);await wait(manual);
  abandoned(target);await sleep(30);
  assert.ok(sheet.hidden&&manual());
  assert.equal(ops.filter(a=>a==="take"||a==="resume").length,0);
  press("选取");press("接手");
  await wait(()=>tab.control==="user"&&manual());
  view.visible(false);view.visible(true);
  await wait(manual);
  press("交还 AI");
  await wait(()=>mounted?.id===tab.surface&&mounted.ai);
  press("选取");view.visible(false);view.visible(true);
  await wait(()=>mounted?.id===tab.surface&&mounted.ai&&!mounted.picking);
  press("接手");await wait(manual);
  assert.deepEqual(ops.filter(a=>a==="take"||a==="resume"),["take","resume","take"]);
  view.visible(false);
});

test("drawer keeps full native width; long press sleeps one tab and tap or hold wakes it",async t=>{
  const {window:w}=new JSDOM("<main><section></section></main>",{runScripts:"outside-only",pretendToBeVisual:true});
  t.after(()=>w.close());
  const host=w.document.querySelector("section"),panel=host.parentElement;
  w.eval(fs.readFileSync(path.join(__dirname,"../web/__ce_browser.js"),"utf8"));
  const tabs=["B1","B2"].map(tab=>({tab,title:tab,version:tab,surface:"ce-"+tab,width:300,height:558,
    url:"https://example.org/",grants:[],control:"manual",controlRevision:1}));
  const changes=[];
  let mounted,left=950;
  const view=w.__ceBrowser({host,panel,locale:"zh",sessions:()=>[],thread:()=>null,
    positionBrowser:(...args)=>{mounted=args;return true;},notify:assert.fail,api:async(_,q)=>{
      if(["sleep","wake"].includes(q.action)){
        changes.push([q.tab,q.action]);
        tabs.find(p=>p.tab===q.tab).sleeping=q.action==="sleep";
      }
      return {state:"ready",tabs:structuredClone(tabs)};
    }});
  host.querySelector(".ce-b-screen").getBoundingClientRect=()=>({left,top:42,right:left+300,bottom:600,width:300,height:558});
  const until=async fn=>{for(let i=0;i<100;i++){if(fn())return;await sleep(20);}assert.fail(String(fn));};
  view.visible(true);
  await until(()=>mounted?.[0]);
  panel.classList.add("ce-tracking");
  for(left of [950,710,60]){
    view.reposition();
    await until(()=>mounted[3]===Math.round(10000*left/w.innerWidth)&&mounted[1]);
    assert.equal(mounted[5],Math.round(10000*300/w.innerWidth));
  }
  panel.classList.remove("ce-tracking");view.reposition();
  await until(()=>!mounted[1]);
  const button=()=>host.querySelector('.ce-b-tab[data-tab="B1"] button');
  const sleeping=()=>button().parentElement.classList.contains("sleeping");
  const press=()=>button().onpointerdown({button:0,isPrimary:true,clientX:10,clientY:10});
  const sheet=host.querySelector(".ce-b-sheet");
  const menu=async label=>{
    press();
    await until(()=>!sheet.hidden);
    button().onpointerup();
    button().click();
    const command=Array.from(sheet.querySelectorAll("button")).find(b=>b.textContent===label);
    assert.ok(command);command.click();
  };
  press();button().onpointermove({clientX:45,clientY:11});
  await sleep(490);assert.ok(sheet.hidden);
  await menu("休眠标签页");await until(sleeping);
  view.visible(false);view.visible(true);
  await sleep(100);assert.ok(sleeping());
  button().click();await until(()=>!sleeping());
  await menu("休眠标签页");await until(sleeping);
  await menu("唤醒标签页");await until(()=>!sleeping());
  assert.deepEqual(changes,[["B1","sleep"],["B1","wake"],["B1","sleep"],["B1","wake"]]);
  view.visible(false);
});

test("a viewport resize during new-tab creation does not drop selection or the next queued tap",async t=>{
  const {window:w}=new JSDOM("<main><section></section></main>",{runScripts:"outside-only",pretendToBeVisual:true});
  t.after(()=>w.close());
  const host=w.document.querySelector("section");
  let resize;
  w.ResizeObserver=class{
    constructor(cb){this.cb=cb;}
    observe(node){if(node.classList.contains("ce-b-screen"))resize=this.cb;}
  };
  w.eval(fs.readFileSync(path.join(__dirname,"../web/__ce_browser.js"),"utf8"));
  const pages=[{tab:"B1",title:"first",version:"one",grants:[],url:"about:blank"}];
  const open=[];
  const view=w.__ceBrowser({host,panel:host.parentElement,locale:"zh",sessions:()=>[],thread:()=>null,
    notify:assert.fail,api:async(_,q)=>{
      if(q.action==="open"){
        await new Promise(resolve=>open.push(resolve));
        const tab="B"+(pages.length+1);
        pages.push({tab,title:tab,version:tab,grants:[],url:"about:blank"});
      }
      return {state:"ready",tabs:structuredClone(pages),tab:pages.at(-1).tab};
    }});
  const wait=async fn=>{for(let i=0;i<60;i++){if(fn())return;await sleep(10);}assert.fail(String(fn));};
  const selected=()=>host.querySelector(".ce-b-tab[aria-pressed=true]")?.dataset.tab;
  view.visible(true);
  await wait(()=>selected()==="B1");
  const add=host.querySelector('[aria-label="新建标签"]');
  add.click();add.click();
  await wait(()=>open.length===1);
  resize();open[0]();
  await wait(()=>selected()==="B2"&&open.length===2);
  resize();open[1]();
  await wait(()=>selected()==="B3");
  add.click();add.click();
  await wait(()=>open.length===3);
  view.visible(false);open[2]();
  await sleep(40);
  assert.equal(open.length,3,"hidden views must cancel queued opens");
  assert.equal(selected(),"B3");
});

test("AI creates a visible tab from an empty browser without changing private or held tabs",
{skip:!process.env.CHROME,timeout:40000},async t=>{
  const directory=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-first-"));
  const registry=new Map(),requests=[];
  let signedIn=false;
  const server=require("node:http").createServer((req,res)=>res.end("<title>First</title><p id=body>Ready</p>"));
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const url="http://127.0.0.1:"+server.address().port+"/";
  const bridge=require("../core/host/terminal.cjs")({send:async req=>{
    requests.push(req.verb);return {status:"ready"};
  }});
  const cfg={directory,registry,chrome:process.env.CHROME,temporary:path.join(directory,"temp"),
    launch:require("./fixtures/pipe.cjs").launch,accountId:()=>signedIn?"owner":null,prepare:bridge.prepareBrowser,
    session:async id=>id==="child"?{agentNickname:"Reader",parentThreadId:"A"}:{title:id,workspace:directory}};
  const browser=createBrowserHost(cfg);
  t.after(async()=>{await browser.ui({action:"clear"});server.close();fs.rmSync(directory,{recursive:true,force:true,maxRetries:8});});
  const entry=registry.get("android_browser");
  const invoke=(threadId,name="tabs",args={})=>entry.call({name:"browser_"+name,arguments:args},
    {threadId,owner:"owner",workspace:directory,validate:()=>true});
  const packet={type:"mcp-request",request:{method:"turn/start",params:{threadId:"A"}}};
  const context=browser.forTurn(bridge.forTurn(packet)).request.params.additionalContext;
  assert.ok(context.ce_terminals);
  assert.match(context.ce_android_browser.value,/browser_tab_open/);
  const remote={...packet,hostId:"remote"};
  assert.equal(browser.forTurn(remote),remote);
  await assert.rejects(invoke("A","tab_open"),/expired/);
  signedIn=true;
  assert.equal((await invoke("A")).next,"browser_tab_open");
  await assert.rejects(invoke("A","tab_open",{url:"file:///tmp/secret"}));
  assert.deepEqual(requests,[]);
  const first=await invoke("A","tab_open");
  assert.equal(first.opened,true);
  assert.equal((await invoke("A")).tabs[0].version,first.version);
  assert.deepEqual(requests,["browser_start"]);
  await invoke("A","tab_close",{tab:first.tab});
  const privatePage=await browser.ui({action:"open",url:"about:blank"});
  assert.deepEqual((await invoke("A")).tabs,[]);
  const second=await invoke("child","tab_open",{url});
  const read=async()=> (await invoke("A")).tabs.find(tab=>tab.tab===second.tab);
  for(let i=0;i<100&&(await read())?.title!=="First";i++)await sleep(50);
  const page=await read();
  assert.ok(page.write&&page.debug);
  assert.equal(page.control,"ai");
  assert.deepEqual((await invoke("B")).tabs,[]);
  const ref={tab:page.tab,version:page.version};
  assert.equal((await invoke("child","evaluate",{...ref,expression:"document.querySelector('#body').textContent"})).value,"Ready");
  const visible=(await browser.ui({action:"list"})).tabs;
  assert.equal(visible[0].tab,privatePage.tab);
  assert.deepEqual(visible[0].grants,[]);
  assert.equal(visible[1].grants[0].threadId,"A");
  assert.deepEqual(visible[1].last.chain,["A","Reader"]);
  await browser.ui({...ref,action:"take"});
  await invoke("A","tab_open");
  assert.equal((await read()).held,true);
  assert.equal((await invoke("A","tab_close",{tab:page.tab})).status,"user_takeover");
});

test("an unavailable app window never falls back to a separate engine",async()=>{
  const registry=new Map();
  const bridge=require("../core/host/terminal.cjs")({send:async()=>({status:"no_window"})});
  createBrowserHost({directory:__dirname,registry,accountId:()=>"owner",session:async()=>null,
    prepare:bridge.prepareBrowser,launch:()=>assert.fail("Unexpected launch")});
  await assert.rejects(registry.get("android_browser").call({name:"browser_tab_open"},
    {owner:"owner",threadId:"A",workspace:__dirname,validate:()=>true}),/restore its window/);
});
