"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {JSDOM} = require("jsdom");
const tick=()=>new Promise(r=>setImmediate(r));
const hosts=["one","two"].map(id=>({id,name:"Builder",user:id,address:"test",identity:"key-"+id}));
function view(t,extra) {
  const {window:w}=new JSDOM('<main class="ce-wb"></main>', {runScripts:"outside-only", pretendToBeVisual:true});
  t.after(()=>w.close());
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event("close"));};
  w.eval(fs.readFileSync(path.join(__dirname,"..","web","__ce_file_explorer.js"),"utf8"));
  const ui=w.document, calls=[],traces=[];
  const fake=async r=>{
    calls.push(r);
    if(r.op==="hosts")return {hosts};
    assert.equal(r.identity,"key-"+r.host);
    if(extra){const v=extra(r);if(v)return v;}
    if(r.op==="home")return {path:"/srv"};
    if(r.op==="files")return {entries:[{name:"app.js",type:"file",path:"srv/app.js"}]};
    if(r.op==="file")return {text:r.host+"\nremote",revision:"v1"};
    if(r.op==="save")return {revision:"v2"};
    throw Error("unexpected file operation");
  };
  const api=w.__ceCreateFileExplorer({container:ui.querySelector("main"),request:async(url,body)=>{
    traces.push([url,body]);
    if(url.startsWith("files?"))return {entries:url.endsWith("=srv")?
        [{name:"app.js",path:"srv/app.js",type:"file"}]:[{name:"srv",path:"srv",type:"directory"}]};
    if(url.startsWith("file?"))return {text:"local",revision:"local",workspace:"/local"};
    throw Error("unwanted local write");
  },workspace:"/local",locale:"zh",remoteFiles:fake,notify:m=>traces.push(m)});
  const edit=()=>ui.querySelector("textarea");
  const type=text=>{edit().value=text;edit().dispatchEvent(new w.Event("input"));};
  return {api,ui,edit,type,calls,traces};
}

test("same path on two hosts: preserve separate drafts and never use a local viewer or save route",async t=>{
  const {api,ui,edit,type,calls,traces}=view(t);
  await api.remote(hosts[0]);
  ui.querySelector(".ce-fx-row").click();await tick();
  assert.equal(edit().value,"one\nremote");
  type("my changes");
  assert.equal(api.busyHosts(),"one");
  await api.remote({...hosts[1],path:"srv/app.js",line:2});await tick();
  assert.equal(edit().value,"two\nremote");
  assert.equal(ui.querySelector(".ce-fx-top .ce-fx-edit").hidden,true);
  type("two changes");ui.querySelector(".ce-fx-save").click();await tick();
  const saved=calls.find(x=>x.op==="save");
  assert.equal(saved.host,"two");assert.equal(saved.path,"/srv/app.js");
  assert.equal(saved.text,"two changes");assert.equal(saved.revision,"v1");
  await api.remote(hosts[0]);await tick();
  assert.equal(edit().value,"my changes");assert.deepEqual(traces,[]);
  api.local();api.reveal("srv/app.js",1,"/local");await tick();
  assert.equal(edit().value,"local");
  await assert.rejects(api.remote({...hosts[0],identity:"old"}),/身份/);
  assert.equal(edit().value,"local");
});

test("an obsolete remote response cannot replace another host's preview, conflicts keep edits",async t=>{
  let release;
  const {api,ui,edit,type}=view(t,r=>{
    if(r.op==="file"&&r.host==="one")return new Promise(resolve=>{release=resolve;});
    if(r.op==="save")throw Error("文件版本冲突");
  });
  const open=h=>api.remote({...h,path:"srv/app.js"});
  await open(hosts[0]);await tick();await open(hosts[1]);await tick();
  release({text:"late",revision:"old"});await tick();
  assert.equal(edit().value,"two\nremote");
  type("draft");ui.querySelector(".ce-fx-save").click();await tick();
  const dialog=ui.querySelector("dialog");
  assert.match(dialog.textContent,/另存为/);dialog.querySelector("button").click();await tick();
  assert.equal(edit().value,"draft");
  assert.deepEqual([...ui.querySelectorAll(".ce-fx-comparison")].map(x=>x.textContent),["two\nremote","draft"]);
});
