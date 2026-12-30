"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const host = fs.readFileSync(path.join(__dirname, "../core/host/codex-serve.cjs"), "utf8");
const source = host.slice(host.indexOf("window.__ceStartHomeFlags ="), host.indexOf("var STATE_KEY ="));
function setup(status = "Uninitialized") {
  let userID = "one", timer, idle, calls = [];
  const window = new EventTarget();
  const client = {
    loadingStatus:status,
    initializeSync(options) { calls.push(options); this.loadingStatus = "Ready"; },
    getContextHandle:() => ({user:{userID, customIDs:{workspace:"project"}}}),
    async refreshValuesAsync() { calls.push("network"); }
  };
  const idleCallback = cb => { idle = cb; };
  window.requestIdleCallback = idleCallback;
  new Function("window","requestIdleCallback","setTimeout","clearTimeout",source)(
    window,idleCallback,cb => (timer=cb),() => { timer=null; });
  window.__ceStartHomeFlags(client);
  return {
    calls, window, switchAccount() { userID = "two"; },
    interactive() { window.dispatchEvent(new Event("ce:interactive")); },
    elapsed() { timer?.(); }, idle() { const cb=idle; idle=null; cb?.(); }
  };
}

test("home uses local flags, then refreshes once when the editor is interactive and idle", () => {
  const s=setup();
  s.idle();
  s.interactive();
  assert.deepEqual(s.calls,[{disableBackgroundCacheRefresh:true}]);
  s.idle();
  s.interactive(); s.elapsed(); s.idle();
  assert.deepEqual(s.calls,[{disableBackgroundCacheRefresh:true},"network"]);
});

test("home flag refresh waits for a return from an active conversation", t=>{
  const s=setup();
  const root={dataset:{ceActiveThread:"chat"}};
  s.window.document={getElementById:()=>root};
  let update,closed=false;
  global.MutationObserver=class{
    constructor(callback){update=callback;}
    observe(el){assert.equal(el,root);}
    disconnect(){closed=true;}
  };
  t.after(()=>{delete global.MutationObserver;});
  s.interactive();s.idle();
  root.dataset.ceActiveThread="next";update();s.idle();
  assert.equal(s.calls.length,1);
  root.dataset.ceActiveThread="";update();s.idle();
  assert.ok(closed);
  assert.equal(s.calls.at(-1),"network");
});

test("a late initial refresh cannot run for a switched account or reinitialize a ready client", () => {
  const s=setup();
  s.interactive(); s.switchAccount(); s.idle();
  assert.equal(s.calls.length,1);
  const ready=setup("Ready");
  ready.interactive(); ready.elapsed(); ready.idle();
  assert.deepEqual(ready.calls,[]);
});

test("a page without a composer still refreshes once", () => {
  const s=setup();
  s.elapsed(); s.idle(); s.interactive(); s.idle();
  assert.deepEqual(s.calls,[{disableBackgroundCacheRefresh:true},"network"]);
});

test("startup waits for a visible history title and signals exactly once", () => {
  const boot = fs.readFileSync(path.join(__dirname, "../web/__ce_android_boot.js"), "utf8");
  const body = boot.slice(boot.indexOf("function watchHome("), boot.lastIndexOf("if (document.readyState"));
  let tick, mutation, timeout, ready = 0, stopped = 0, hidden = false;
  class Observer {
    constructor(fn) { mutation = fn; }
    observe() {}
    disconnect() { stopped++; }
  }
  const doc = {hidden:false};
  const node = {getClientRects:()=>hidden ? [] : [{}], closest:()=>null, textContent:"新聊天"};
  const watch = Function("document","MutationObserver","requestAnimationFrame","setTimeout","clearTimeout",
    body+";return watchHome;")(doc,Observer,fn=>{tick=fn;},fn=>{timeout=fn;},()=>{});
  watch({querySelector:()=>node,querySelectorAll:()=>[node]},()=>ready++);
  tick();
  node.textContent="Recent project";
  hidden=true;
  mutation();tick();
  hidden=false;
  doc.hidden=true;
  mutation();tick();
  assert.equal(ready,0);
  doc.hidden=false;
  mutation();tick();timeout();
  assert.equal(stopped,1);
  assert.equal(ready,1);
});

test("native recent history routes one selected thread through the normal session opener", () => {
  const page = fs.readFileSync(path.join(__dirname, "../web/__ce_workbench.js"), "utf8");
  const uuid = page.match(/const UUID = .*;/)[0];
  const body = page.slice(page.indexOf("fromStartup(target) {"), page.indexOf("pages, validPage,"));
  const calls = [];
  const open = Function("openSession","left","activate","root","threadId",uuid+"return ({"+body+"}).fromStartup;")(
    id=>calls.push(id),{outer:{inert:true}},kind=>calls.push(kind),
    {querySelector:()=>({focus:()=>calls.push("focus")})},null);
  const id="019923ab-95a1-7b12-abcd-000000000001";
  for (const bad of ["",null,{},[id],"/other",id+"/extra"]) open(bad);
  assert.deepEqual(calls,[]);
  open("list");open(id);open("new");
  assert.deepEqual(calls,["left",id,"focus"]);
});
