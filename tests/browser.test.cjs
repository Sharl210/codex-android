"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {once}=require("node:events");
const {JSDOM}=require("jsdom");
const {createBrowserHost}=require("../core/host/browser-host.cjs");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const release=require("../web/__ce_plugins_catalog.json").plugins.find(p=>p.id==="chrome-devtools-plugin");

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
test("Android host uses verified modules, no Chrome on discovery and no cross-chat access",
{skip:!process.env.CE_PLUGIN_TEST||!process.env.CHROME,timeout:40000},async t=>{
  const directory=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"ce-host-"));
  const dir=path.join(directory,"plugins-hub",release.id);
  fs.cpSync(process.env.CE_PLUGIN_TEST,dir,{recursive:true});
  const state=enabled=>fs.writeFileSync(path.join(directory,"android-plugins.json"),JSON.stringify({plugins:{
    [release.id]:{enabled,servers:["android_browser"],version:release.version}
  }}));
  state(true);
  let starts=0;
  const registry=new Map();
  const server=require("node:http").createServer((q,r)=>r.end("<html><title>fixture</title><p>Shared</p></html>"));
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const cfg={directory,registry,chrome:process.env.CHROME,temporary:path.join(directory,"temp"),release,accountId:()=>"owner",
    observe:()=>starts++,session:async id=>id==="A"?{workspace:directory}:null};
  const browser=createBrowserHost(cfg);
  t.after(async()=>{await browser.ui({action:"clear"});server.close();fs.rmSync(directory,{recursive:true,force:true,maxRetries:8});});
  assert.equal((await browser.ui({action:"list"})).state,"ready");
  const entry=registry.get("android_browser");
  assert.ok(entry.tools.length>0);
  assert.equal(starts,0);
  const url="http://127.0.0.1:"+server.address().port;
  const a=await browser.ui({action:"open",url}),b=await browser.ui({action:"open",url});
  assert.equal(a.tab,"B1");assert.equal(b.tab,"B2");assert.equal(starts,1);
  await sleep(250);
  const p=(await browser.ui({action:"list"})).tabs[0];
  const invoke=threadId=>entry.call({name:"browser_tabs"},{threadId,owner:"owner",workspace:directory,validate:()=>true});
  assert.equal((await invoke("A")).tabs.length,0);
  const info={tab:p.tab,version:p.version};
  const bad=await browser.ui({...info,action:"share",threadId:"B",recipient:{threadId:"A",workspace:directory,owner:"owner"}});
  assert.equal(bad.error,"identity");
  const r=await browser.ui({...info,action:"share",threadId:"A",write:true});
  assert.equal(r.error,undefined);
  assert.deepEqual((await invoke("A")).tabs.map(x=>x.tab),["B1"]);
  assert.equal((await invoke("B")).tabs.length,0);
  assert.ok((await browser.ui({...info,action:"frame"})).image);
  await browser.ui({...info,action:"take"});
  assert.equal((await invoke("A")).tabs[0].write,false);
  await browser.ui({...info,action:"revoke"});
  assert.equal((await invoke("A")).tabs.length,0);
  await browser.ui({action:"clear"});
  state(false);browser.refresh();
  assert.equal(registry.size,0);
  fs.appendFileSync(path.join(dir,"pipe.cjs"),"\n");
  state(true);browser.refresh();
  assert.equal((await browser.ui({action:"list"})).state,"invalid");
});

test("browser submits IME, persists bookmarks and UA independently of history and keeps exit after last tab",async t=>{
  const {window:w}=new JSDOM("<main><section></section></main>",{url:"https://localhost",runScripts:"outside-only",pretendToBeVisual:true});
  t.after(()=>w.close());
  const host=w.document.querySelector("section");
  w.eval(fs.readFileSync(path.join(__dirname,"../web/__ce_browser.js"),"utf8"));
  let tabs=[],ops=[];
  const app=w.__ceBrowser({host,panel:host.parentElement,locale:"zh",sessions:()=>[],thread:()=>"abc",notify:assert.fail,
    api:async(_,q)=>{
      ops.push(q);
      if(q.action==="open")tabs=[{tab:"B1",url:q.url,title:"Example",grants:[],version:"A"}];
      if(q.action==="close")tabs=[];
      return {scope:"example",state:"ready",tabs,tab:tabs[0]?.tab};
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
  assert.equal(stored().books[0].title,"Saved");
  press("UA");press("新建 UA",sheet);
  sheet.querySelector("input").value="Custom";sheet.querySelector("textarea").value="Mobile/1.0";press("保存",sheet);
  assert.equal(stored().devices[0].name,"Custom");app.back();
  press("更多");press("历史",sheet);press("清除全部历史",sheet);press("清除",sheet);
  assert.equal(stored().history.length,0);
  assert.equal(stored().books.length,1);app.back();
  address.value="搜索词";address.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Enter",cancelable:true}));
  await sleep(25);assert.equal(new URL(ops.find(q=>q.action==="navigate").url).searchParams.get("q"),"搜索词");
  press("全屏");press("关闭标签");await sleep(25);
  assert.equal(host.querySelector(".ce-b-footer").hidden,false);
  press("退出全屏");assert.equal(host.parentElement.classList.contains("ce-browser-full"),false);
  app.visible(false);
});
