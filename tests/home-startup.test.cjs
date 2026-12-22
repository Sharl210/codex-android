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
    calls, switchAccount() { userID = "two"; },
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
