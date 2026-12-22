"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const path=require("node:path");
const {JSDOM}=require("jsdom");
const tick=()=>new Promise(r=>setImmediate(r));

test("Linux settings use the page header and unwind the editor, page and list in order",async t=>{
  const {window:w}=new JSDOM('<html lang="zh"><body><div id="root"></div></body></html>',{
    url:"https://localhost",runScripts:"outside-only",pretendToBeVisual:true
  });
  t.after(()=>w.close());
  const doc=w.document, $=q=>doc.querySelector(q), calls=[];
  w.matchMedia=()=>({matches:true});
  w.fetch=async()=>({ok:true,json:async()=>({})});
  w.AndroidBridge={remoteFilesAuth(token,id,json){
    calls.push(JSON.parse(json));
    w.__ceOnPluginOpDone(id,{storage:102174720,storagePartial:calls.length===1,pss:14050918,processes:2,sampled:2,sessions:{},env:{HOME:"/root"},
      cwd:"/work",packages:[["bash","5","arm64",1200]],count:1});
    return true;
  }};
  w.eval(readFileSync(path.join(__dirname,"../web/__ce_android_boot.js"),"utf8"));
  await tick();
  function event(kind){
    w.dispatchEvent(new w.CustomEvent("ce:host-event",{detail:{
      __ce_host_event:kind,kind:"subpanel",title:"设置",panelId:"prefs"
    }}));
  }
  event("open_preview");
  const frame=$("#ce-subpanel-frame");
  frame.contentDocument.write('<body><nav data-settings-nav-scroll-container><button data-ce-linux>Linux 沙盒</button></nav></body>');
  frame.contentDocument.close();
  w.__ceSettingsReady();
  const list=frame.contentDocument.querySelector("nav");
  list.scrollTop=75;
  w.__ceLinuxSettings();w.__ceLinuxSettings();await tick();
  const page=$("main.ce-settings-page");
  assert.ok(page);
  assert.equal(frame.hidden,true);
  assert.equal($(".ce-sub-hdr > span:nth-child(2)").textContent,"Linux 沙盒");
  assert.equal($(".ce-linux-reset").textContent,"重置沙盒");
  assert.equal($("#ce-dialog-backdrop.open"),null);
  assert.equal($(".ce-linux-stats strong").textContent,"97.4 MiB");
  assert.equal($(".ce-linux-stats > div:last-child strong").textContent,"13.4 MiB");
  assert.equal($(".ce-linux-stats strong + small").textContent,"仅计可读部分");
  assert.equal($(".ce-linux-stats strong + small").hidden,false);
  assert.equal(calls.length,1);
  assert.equal(calls[0].op,"linuxSettings");
  $(".ce-sub-hdr .ce-linux-refresh").click();await tick();
  assert.equal(calls.at(-1).refresh,true);
  assert.equal(calls.length,2);
  assert.equal($(".ce-linux-stats strong + small").hidden,true);
  page.scrollTop=101;
  $(".ce-linux-var").click();
  assert.equal($(".ce-linux form").hidden,false);
  w.__ceSystemBack();await tick();
  assert.equal($(".ce-linux form").hidden,true);
  assert.equal(page.scrollTop,101);
  $(".ce-sub-back").click();
  assert.equal(frame.hidden,false);
  assert.equal(list.scrollTop,75);
  assert.equal($(".ce-sub-hdr > span:nth-child(2)").textContent,"设置");
  assert.equal($(".ce-linux-refresh"),null);
  assert.equal($(".ce-settings-page"),null);
  const previous=calls.length;
  doc.dispatchEvent(new w.Event("visibilitychange"));
  assert.equal(calls.length,previous);
  w.__ceLinuxSettings();await tick();
  w.dispatchEvent(new w.PopStateEvent("popstate"));
  assert.equal(frame.hidden,false);
  assert.ok($("#ce-subpanel-sheet.open"));
  w.__ceLinuxSettings();await tick();
  event("panel_disposed");
  assert.equal($("#ce-subpanel-sheet.open"),null);
  assert.equal($(".ce-linux-refresh"),null);
  assert.equal($(".ce-settings-page"),null);
});
