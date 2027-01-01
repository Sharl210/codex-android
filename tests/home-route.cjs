"use strict";

// Run the pinned WebView's home wrapper and its onboarding hook, including
// the redirect that happens after the workbench has navigated to "/".
const assert = require("node:assert/strict");
const source = require("node:fs").readFileSync(process.argv[2], "utf8");
const panel = {__CE_PANEL_ID__:"sidebar", __CE_IS_SUBPANEL__:false};
let status, authMethod;
const dependencies = {
  Kkz8:{jsx:(type,props)=>type==="Fragment" ? props.children : {type,...props}, Fragment:"Fragment"},
  tB0X:{c:size=>Array(size).fill(Symbol.for("react.memo_cache_sentinel"))},
  tUnq:{C:"Navigate"}, qhrG:{c:"Loading"},
  fo2r:{y:()=>status}, rJmX:{B:"ide-onboarding"}, GaA7:{y:{ideOnboarding:{}}},
  jwbD:{T:method=>method==="chatgpt"}, h6fL:{A:()=>({authMethod})}
};
function load(id,next) {
  const begin = source.indexOf(id+"(e,t,n){");
  const end = source.indexOf("},"+next+"(e,t,n){",begin);
  assert.ok(begin>=0 && end>begin, "Missing route module "+id);
  const run = Function("window","return function "+source.slice(begin,end+1))(panel);
  const exports = {};
  const resolve = name => dependencies[name];
  resolve.d = (target,_,values) => Object.assign(target,values);
  run({},exports,resolve);
  return exports;
}
dependencies.bW0f = load("bW0f","eTkM");
const home = load("t5BG","vRpa").R;
const children = {type:"Home"};
const render = () => home({children});
for (authMethod of ["chatgpt","apiKey",null]) {
  for (status of [{isLoading:true},{},{data:{completed:false}},{data:{completed:true}},{isError:true}]) {
    assert.equal(render(),children,JSON.stringify({authMethod,status}));
  }
}
// Explicit login still uses the original hook. Other panels retain the IDE gate.
authMethod = "chatgpt";
status = {};
assert.equal(dependencies.bW0f.z(),"2025-09-15-full-chatgpt-auth");
panel.__CE_IS_SUBPANEL__ = true;
assert.deepEqual(render(),{type:"Navigate",to:"/first-run",replace:true});
panel.__CE_IS_SUBPANEL__ = false;
panel.__CE_PANEL_ID__ = "other";
status = {isLoading:true};
assert.equal(render().type,"Loading");
status = {data:{completed:true}};
assert.equal(render(),children);
console.log("PASS Android home, pending/missing/failed IDE state, explicit onboarding and other panels");
