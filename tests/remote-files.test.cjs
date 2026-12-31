"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {JSDOM} = require("jsdom");
const tick=()=>new Promise(r=>setImmediate(r));
const hosts=["one","two"].map(id=>({id,name:"Builder",user:id,address:"test",identity:"key-"+id}));
function view(t,extra,projects,targets=hosts,tabs=false) {
  const {window:w}=new JSDOM('<main class="ce-wb"></main>', {runScripts:"outside-only", pretendToBeVisual:true,url:"http://localhost/"});
  t.after(()=>w.close());
  w.HTMLElement.prototype.scrollIntoView=function(options){this.dataset.scrollBlock=options?.block||"";};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event("close"));};
  w.eval(fs.readFileSync(path.join(__dirname,"..","web","__ce_file_explorer.js"),"utf8"));
  const ui=w.document, calls=[],traces=[];
  const fake=async r=>{
    calls.push(r);
    if(r.op==="hosts")return {hosts:targets};
    if(r.host)assert.equal(r.identity,"key-"+r.host);
    if(extra){const v=extra(r);if(v)return v;}
    if(r.op==="deviceRead")throw Error("当前权限无法读取此位置");
    if(r.op==="home")return {path:"/srv"};
    if(r.op==="stat")return r.path.endsWith("app.js")
      ? {path:"srv/app.js",type:"file"} : {path:r.path.replace(/^\/+|\/+$/g,""),type:"directory"};
    if(r.op==="files")return {entries:[{name:"app.js",type:"file",path:"srv/app.js",mtimeMs:1700000000000}]};
    if(r.op==="file")return {text:r.host+"\nremote",revision:"v1"};
    if(r.op==="save")return {revision:"v2"};
    throw Error("unexpected file operation");
  };
  const api=(tabs?w.__ceFileTabs:w.__ceCreateFileExplorer)({container:ui.querySelector("main"),request:async(url,body)=>{
    traces.push([url,body]);
    if(url.includes("path=data&workspace=%2F"))throw Error("HTTP 404");
    if(url.includes("path=%2Fprotected%2Freport")||url.includes("path=protected%2Freport")||
        url.includes("path=protected&"))throw Error("HTTP 403");
    if(url.startsWith("file?")&&url.includes("workspace=%2Fother"))return {
      text:"first\nsecond\nthird",revision:"v2",workspace:"/other"
    };
    if(/workspace=%2F(?:&|$)/.test(url)&&url.startsWith("files?"))return {entries:[{name:"data",path:"data",type:"directory"},{name:"system.txt",path:"system.txt",type:"file"},{name:"etc",path:"etc",type:"directory"}]};
    if(/workspace=%2F(?:&|$)/.test(url)&&url.startsWith("file?"))return {text:"root preview",revision:null,workspace:"/"};
    if(url.startsWith("file-location?")){
      const target=new URLSearchParams(url.split("?")[1]).get("path");
      if(target==="/other/README")return {workspace:"/other",path:"README",type:"file"};
      if(target==="/denied")throw Error("HTTP 403");
      const relative=target.replace(/^\/local\/?/,"");
      return {path:relative,type:relative==="srv"||relative==="child"?"directory":"file",workspace:"/local"};
    }
    if(url.startsWith("files?")&&url.includes("workspace=%2Fother"))return {entries:[{type:"file",name:"README",path:"README"}]};
    if(url.startsWith("files?"))return {entries:url.includes("path=srv")?
        [{name:"app.js",path:"srv/app.js",type:"file",mtimeMs:1700000000000}]:
        [{name:"srv",path:"srv",type:"directory",mtimeMs:1700000000000},{name:"child",path:"child",type:"directory"}]};
    if(url.startsWith("file?"))return {text:"local",revision:"local",workspace:"/local"};
    throw Error("unwanted local write");
  },workspace:"/local",projects,locale:"zh",remoteFiles:fake,notify:m=>traces.push(m)});
  const edit=()=>ui.querySelector("textarea");
  const type=text=>{edit().value=text;edit().dispatchEvent(new w.Event("input"));};
  return {api,ui,edit,type,calls,traces};
}

test("file locations keep the device and Linux ahead of SSH in every workspace",async t=>{
  const linux={id:"linux",name:"Linux 沙盒",identity:"key-linux",sandbox:true};
  const {ui,api,calls}=view(t,null,null,[linux,...hosts]);
  await api.refresh();
  const location=ui.querySelector(".ce-fx-location button");
  for(const [index,label,id] of [[1,"Linux 沙盒","linux"],[3,"Builder · two@test","two"],[0,"真机",null]]){
    location.click();await tick();
    const menu=[...ui.querySelectorAll(".ce-fx-menu button")];
    assert.deepEqual(menu.map(row=>row.firstChild.textContent),
      ["真机","Linux 沙盒","Builder","Builder","传输列表","SSH 管理"]);
    menu[index].click();await tick();
    assert.equal(location.textContent,label);
    if(id)assert.equal(calls.filter(r=>r.op==="home").at(-1).host,id);
  }
});

test("device locations expose shared storage and a read-only root with preview only",async t=>{
  const projects=async()=>({items:[
    {path:"/storage/emulated/0",kind:"shared"},
    {path:"/",kind:"root",readOnly:true},
    {path:"/data/user/0/com.ce.ide",kind:"data"}
  ]});
  const {api,ui,traces}=view(t,null,projects);
  await api.refresh();
  ui.querySelector(".ce-fx-crumb").click();await tick();
  const menu=[...ui.querySelectorAll(".ce-fx-menu button")];
  assert.deepEqual(menu.map(row=>row.firstChild.textContent),["跳转到路径…","内部存储","根目录","应用内部数据"]);
  assert.match(menu[2].textContent,/只读/);
  menu[2].click();await tick();
  assert.equal(ui.querySelector(".ce-fx-crumb bdi").textContent,"根目录");
  ui.querySelector(".ce-fx-location button:last-child").click();
  assert.match(ui.querySelector("dialog").textContent,/排列方式/);
  assert.doesNotMatch(ui.querySelector("dialog").textContent,/新建|删除|导入/);
  ui.querySelector("dialog").close();
  const file=ui.querySelector('.ce-fx-item[data-path="system.txt"] .ce-fx-row');
  assert.ok(file);
  file.dispatchEvent(new ui.defaultView.MouseEvent("contextmenu",{bubbles:true}));
  const actions=ui.querySelector("dialog");
  assert.ok(actions);
  assert.doesNotMatch(actions.textContent,/保存|删除|导入|导出/);
  actions.close();
  file.click();await tick();
  assert.match(ui.querySelector(".ce-fx-preview").textContent,/root preview/);
  assert.equal(ui.querySelector(".ce-fx-edit").hidden,true);
  assert.ok(traces.some(([url])=>url.includes("workspace=%2F")));
});

test("device folder picker supports absolute and relative path jumps",async t=>{
  const projects=async()=>({items:[{path:"/local",name:"local"}]});
  const {api,ui,traces}=view(t,null,projects);
  await api.refresh();
  ui.querySelector(".ce-fx-crumb").click();await tick();
  const menu=[...ui.querySelectorAll(".ce-fx-menu button")];
  assert.equal(menu[0].textContent,"跳转到路径…");
  menu[0].click();await tick();
  const dialog=ui.querySelector(".ce-fx-menu");
  const input=dialog.querySelector("input[type=text]");
  const relative=dialog.querySelector("input[type=checkbox]");
  assert.ok(input&&relative);
  input.value="child";relative.checked=true;
  [...dialog.querySelectorAll("button")].find(b=>b.textContent==="跳转").click();
  await tick();await tick();
  assert.ok(traces.some(([url])=>url.includes("path=child")&&url.includes("workspace=%2Flocal")));
  ui.querySelector(".ce-fx-crumb").click();await tick();
  const reopen=[...ui.querySelectorAll(".ce-fx-menu button")].find(b=>b.textContent==="跳转到路径…");
  reopen.click();await tick();
  const jump=ui.querySelector(".ce-fx-menu input[type=text]");
  jump.value="/local/srv/app.js";
  [...ui.querySelectorAll(".ce-fx-menu button")].find(b=>b.textContent==="跳转").click();
  await tick();await tick();await tick();
  assert.equal(ui.querySelector(".ce-fx-preview").hidden,true);
  assert.equal(ui.querySelector(".ce-fx-current").textContent,"srv");
  await frame(ui);
  const target=ui.querySelector('.ce-fx-item[data-path="srv/app.js"] .ce-fx-target');
  assert.equal(target.closest(".ce-fx-item").dataset.path,"srv/app.js");
  assert.ok(target);
  const css=fs.readFileSync(path.join(__dirname,"..","web","__ce_file_explorer.css"),"utf8");
  assert.match(css,/\.ce-fx-relative input\s*\{[^}]*appearance:auto !important/s);
  assert.match(css,/\.ce-fx-menu \.ce-fx-actions button\s*\{[^}]*width:auto/s);
});
const frame=ui=>new Promise(done=>ui.defaultView.requestAnimationFrame(done));
async function choose(ui,label){
  const row=[...ui.querySelectorAll("dialog button")].find(b=>b.textContent.includes(label));
  assert.ok(row,label);
  row.click();await tick();
}
async function locate(ui,path,relative=false){
  ui.querySelector(".ce-fx-location button:last-child").click();
  await choose(ui,"跳转到路径");
  ui.querySelector("dialog input[type=text]").value=path;
  ui.querySelector("dialog input[type=checkbox]").checked=relative;
  await choose(ui,"跳转");
  await frame(ui);
}
test("file menu keeps folders first in all four orders and remembers each host independently",async t=>{
  const {api,ui}=view(t,r=>r.op==="files"?{entries:[
    {name:"zeta",type:"file",path:"srv/zeta",mtimeMs:200},
    {name:"notes",type:"directory",path:"srv/notes",mtimeMs:150},
    {name:"alpha",type:"file",path:"srv/alpha",mtimeMs:100},
    {name:"middle",type:"file",path:"srv/middle",mtimeMs:300}
  ]}:null);
  const rows=()=>[...ui.querySelectorAll(".ce-fx-row")].map(row=>row.title);
  const byName=["notes","alpha","middle","zeta"];
  await api.remote(hosts[0]);
  assert.deepEqual(rows(),byName);
  for(const [name,expected] of [
    ["最新优先",["notes","middle","zeta","alpha"]],
    ["最早优先",["notes","alpha","zeta","middle"]],
    ["A–Z",byName],["Z–A",["notes","zeta","middle","alpha"]]
  ]){
    ui.querySelector(".ce-fx-location button:last-child").click();
    await choose(ui,"排列方式");await choose(ui,name);
    assert.deepEqual(rows(),expected);
    await api.refresh();assert.deepEqual(rows(),expected);
  }
  await api.remote(hosts[1]);assert.deepEqual(rows(),byName);
  await api.remote(hosts[0]);assert.equal(rows()[1],"zeta");
  assert.equal(ui.defaultView.localStorage.getItem("ce.fileExplorer.sort.ssh://one/key-one"),"name-desc");
});

test("SSH and Linux jump from a preview using its parent and do not reopen the file",async t=>{
  const linux={id:"linux",name:"Linux 沙盒",identity:"key-linux",sandbox:true};
  const {ui,api,calls}=view(t,null,null,[linux,...hosts]);
  for(const h of [linux,hosts[0]]){
    await api.remote(h);ui.querySelector(".ce-fx-row").click();await tick();
    await locate(ui,"./app.js",true);
    assert.equal(calls.at(-2).op,"stat");
    assert.equal(calls.at(-2).path,"/srv/app.js");
    assert.equal(calls.at(-1).path,"/srv");
    assert.equal(ui.querySelector(".ce-fx-target").title,"app.js");
    assert.equal(ui.querySelector(".ce-fx-preview").hidden,true);
  }
});
test("delayed path lookup never switches back to the previous host",async t=>{
  let release;
  const {api,ui,calls}=view(t,r=>r.op==="stat"?new Promise(done=>{release=done;}):null);
  await api.remote(hosts[0]);
  await locate(ui,"/srv/app.js");
  await api.remote(hosts[1]);release({type:"file",path:"srv/app.js"});await frame(ui);
  assert.equal(calls.at(-1).host,"two");
  assert.equal(ui.querySelector(".ce-fx-target"),null);
});
test("a cross-workspace jump targets an extensionless file, failures preserve the listing",async t=>{
  const {api,ui,traces}=view(t,null,async()=>({items:[]}));
  await api.refresh();
  await locate(ui,"/other/README");
  const row=ui.querySelector(".ce-fx-target");
  assert.equal(row.title,"README");
  assert.equal(ui.querySelector(".ce-fx-crumb").title,"/other");
  await locate(ui,"/denied");assert.match(traces.at(-1),/权限/);
  await locate(ui,"/local/missing");assert.match(traces.at(-1),/找不到/);
  assert.equal(ui.querySelector(".ce-fx-target"),row);
});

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

test("local and SSH menus use the selected directory or the file parent, without switching the conversation",async t=>{
  const {api,ui,traces,calls}=view(t,r=>{
    if(r.op==="upload")return {};
    if(r.op==="files")return {entries:[{name:"notes",type:"directory",path:"srv/notes"},{name:"draft",type:"file",path:"srv/draft"}]};
  },async()=>({items:[{path:"/local",name:"local"},{path:"/Documents",internal:true}]}));
  const press=async label=>{
    const b=[...ui.querySelectorAll("dialog button")].find(b=>b.textContent.startsWith(label));
    assert.ok(b,label);b.click();await tick();
  };
  await api.refresh();
  ui.querySelector(".ce-fx-crumb").click();await tick();
  await press("应用存储");
  assert.ok(traces.some(([url])=>url.includes("workspace=%2FDocuments")));
  async function start(index,folder){
    ui.querySelectorAll(".ce-fx-row")[index].dispatchEvent(new ui.defaultView.MouseEvent("contextmenu",{bubbles:true}));
    const dialog=ui.querySelector("dialog");
    for(const label of ["复制绝对路径","添加到输入框","新建","导入","删除",folder?"导出文件夹为 ZIP":"导出文件"])
      assert.ok(dialog.textContent.includes(label),label);
    await press("导入");await press("导入文件夹");
    return calls.filter(r=>r.op==="upload").at(-1);
  }
  const local=await start([...ui.querySelectorAll(".ce-fx-row")].findIndex(row=>row.title==="srv"),true);
  assert.equal(local.workspace,"/Documents");assert.equal(local.path,"/srv");assert.equal(local.folder,true);
  await api.remote(hosts[0]);
  const dir=await start(0,true);
  assert.equal(dir.path,"/srv/notes");assert.equal(dir.identity,hosts[0].identity);
  assert.equal((await start(1,false)).path,"/srv");
});

test("read links open a different project at the requested line without enumerating parents",async t=>{
  const {api,ui,edit,traces,calls}=view(t,null,async()=>({items:[]}));
  await api.revealDevice("/other/README",2,"/local");
  await frame(ui);
  assert.equal(ui.querySelector(".ce-fx-crumb").title,"/other");
  assert.equal(edit().value.slice(edit().selectionStart,edit().selectionEnd),"second");
  assert.ok(traces[1][0].includes("workspace=%2Fother"));
  assert.equal(traces.length,2);
  assert.deepEqual(calls,[]);
  api.back();await tick();
  assert.ok(ui.querySelector('.ce-fx-row[title="README"]'));
});
test("device links wait for unsaved edits and respect a later navigation",async t=>{
  const {api,ui,edit,type}=view(t,null,async()=>({items:[]}));
  await api.reveal("srv/app.js",1,"/local");
  type("pending");
  await api.revealDevice("/other/README",1,"/local");
  assert.equal(edit().value,"pending");
  assert.equal(ui.querySelector(".ce-fx-crumb").title,"/local");
  assert.ok(ui.querySelector("dialog").open);
  ui.querySelector(".ce-fx-discard").click();await tick();
  assert.equal(edit().value,"first\nsecond\nthird");
  await api.revealDevice("/local/replaced",1,"/local",()=>false);
  assert.equal(ui.querySelector(".ce-fx-crumb").title,"/other");
});
test("only denied device reads use the read-only native bridge, including Back",async t=>{
  const {api,ui,calls,edit}=view(t,r=>{
    if(r.op!=="deviceRead")return;
    assert.equal(r.host,undefined);
    if(r.action==="stat")return {path:"protected/report",type:"file"};
    if(r.action==="file")return {text:"visible"};
    if(r.action==="files")return {entries:[{path:"protected/report",name:"report",type:"file"}]};
    throw Error(r.action);
  },async()=>({items:[]}));
  await api.revealDevice("/protected/report",1,"/local");
  assert.equal(edit(),null);
  assert.equal(ui.querySelector(".ce-fx-crumb").title,"/");
  assert.match(ui.querySelector(".ce-fx-code").textContent,/visible/);
  api.back();await tick();
  assert.deepEqual(calls.map(r=>[r.action,r.path]),[
    ["stat","/protected/report"],["file","/protected/report"],["files","/protected"]]);
});

test("root directory lookup and reopening an entry keep the native reader",async t=>{
  const path="data/opbatt_RMX5200.conf";
  const {ui,api,calls,traces}=view(t,r=>{
    if(r.op!=="deviceRead")return;
    if(r.action==="files")return {entries:[{name:"opbatt_RMX5200.conf",path,type:"file"}]};
    if(r.action==="file")return {text:"read via root"};
    throw Error("unexpected request");
  },async()=>({items:[{path:"/",kind:"root",readOnly:true}]}));
  await api.refresh();
  ui.querySelector(".ce-fx-crumb").click();await tick();
  ui.querySelectorAll(".ce-fx-menu button")[1].click();await tick();
  ui.querySelector('[data-path="data"] .ce-fx-row').click();await tick();
  for(let i=0;i<2;i++){
    ui.querySelector('[data-path="'+path+'"] .ce-fx-row').click();await tick();
    assert.match(ui.querySelector(".ce-fx-preview").textContent,/read via root/);
    api.back();await tick();
  }
  assert.equal(calls.filter(r=>r.action==="file"&&r.path==="/"+path).length,2);
  assert.equal(traces.some(([url])=>url.startsWith("file?")),false);
});

test("independent device, Debian and SSH tabs, draft-aware close and disposable preview",async t=>{
  const linux={id:"linux",name:"Linux 沙盒",identity:"key-linux",sandbox:true};
  const {ui,api,calls}=view(t,null,async()=>({items:[]}),[linux,...hosts],true);
  const w=ui.defaultView;
  await api.refresh();
  const host=api.open();
  await host.remote({...linux,path:"srv/app.js"});await tick();
  const active=()=>ui.querySelector(".ce-fx-pane:not([hidden])");
  const code=active().querySelector("textarea");
  code.value="unfinished";
  code.dispatchEvent(new w.Event("input"));
  await api.open().remote({...hosts[0],path:"srv/app.js"});await tick();
  assert.equal(active().querySelector("textarea").value,"one\nremote");
  assert.equal(api.busyHosts(),"linux");
  const popup=api.popup("README");
  await popup.revealDevice("/other/README",2,"/local");
  const temp=ui.querySelector(".ce-file-dialog textarea");
  assert.equal(temp.value,"first\nsecond\nthird");
  temp.value="temporary";
  temp.dispatchEvent(new w.Event("input"));
  api.dismiss();
  assert.ok(ui.querySelector(".ce-fx-confirm[open]"));
  ui.querySelector(".ce-fx-discard").click();
  assert.equal(ui.querySelector(".ce-file-dialog"),null);
  assert.equal(ui.querySelectorAll(".ce-fx-pane").length,3);
  const chips=ui.querySelectorAll(".ce-fx-chip");
  chips[1].querySelector(".ce-fx-pick").click();
  assert.equal(active().querySelector("textarea"),code);
  assert.equal(code.value,"unfinished");
  chips[1].querySelector(".ce-fx-drop").click();
  ui.querySelector(".ce-fx-commit").click();
  await tick();
  assert.equal(calls.find(x=>x.op==="save").host,"linux");
  assert.equal(ui.querySelectorAll(".ce-fx-pane").length,2);
  assert.equal(active().querySelector("textarea").value,"one\nremote");
  chips[0].querySelector(".ce-fx-pick").click();
  assert.ok(active().querySelector(".ce-fx-row"));
});

test("device branches refresh on re-entry, collapse, Back and tab return",async t=>{
  const {api,ui,traces}=view(t,null,null,hosts,true);
  const row=()=>ui.querySelector('[data-path="srv"] .ce-fx-row');
  const reads=()=>traces.map(([url])=>url).filter(url=>url.startsWith("files?"));
  await api.refresh();
  row().click();await tick();
  row().click();await tick();
  assert.deepEqual(reads(),["files?path=","files?path=srv","files?path="]);
  row().click();await tick();
  assert.equal(reads().at(-1),"files?path=srv");
  api.back();await tick();
  assert.equal(reads().at(-1),"files?path=");
  const same=row();
  await api.open().refresh();
  const before=reads().length;
  ui.querySelector(".ce-fx-pick").click();await tick();
  assert.equal(reads().length,before+1);
  assert.equal(row(),same);
});

test("SSH and Debian navigation refreshes listings without reopening files or polling",async t=>{
  const linux={id:"linux",name:"Linux 沙盒",identity:"key-linux",sandbox:true};
  const targets=[linux,...hosts];
  let version=0;
  const {api,ui,calls,type,edit}=view(t,r=>{
    if(r.op!=="files")return;
    const dir=r.path.slice(1);
    return {entries:[{name:"sub",path:dir+"/sub",type:"directory"},
      {name:"list-"+version,path:dir+"/list-"+version,type:"file"}]};
  },null,targets,true);
  const row=name=>ui.querySelector('.ce-fx-pane:not([hidden]) .ce-fx-row[title="'+name+'"]');
  const pick=i=>ui.querySelectorAll(".ce-fx-pick")[i].click();
  for(const h of [linux,hosts[0]]){
    await api.remote(h);
    for(let i=0;i<2;i++){
      ++version;
      row("sub").click();await tick();
      assert.ok(row("list-"+version));
      ++version;
      api.back();await tick();
      assert.ok(row("list-"+version));
    }
    const before=calls.length;
    row("list-"+version).click();await tick();
    assert.ok(calls.slice(before).some(c=>c.op==="files"&&c.path==="/srv"));
    ++version;
    api.back();await tick();
    assert.ok(row("list-"+version));
    assert.equal(calls.slice(before).filter(c=>c.op==="file").length,1);
  }
  row("list-"+version).click();await tick();
  type("draft");
  const draft=edit();
  await api.open().refresh();
  const start=calls.length;
  pick(0);await tick();
  assert.equal(edit(),draft);
  assert.equal(edit().value,"draft");
  assert.deepEqual(calls.slice(start).map(c=>c.op),["files"]);
  type("one\nremote");
  api.back();await tick();
  pick(1);await tick();
  ++version;
  pick(0);await tick();
  assert.ok(row("list-"+version));
  const idle=calls.length;
  await new Promise(resolve=>setTimeout(resolve,3250));
  assert.equal(calls.length,idle);
});

test("slow SSH responses cannot overwrite a return or a different folder",async t=>{
  let release,block=false,version=0;
  const {api,ui,calls}=view(t,r=>{
    if(r.op!=="files")return;
    const dir=r.path.slice(1);
    const entries=[{name:"sub",path:dir+"/sub",type:"directory"},
      {name:"v"+version,path:dir+"/v"+version,type:"file"}];
    if(block)return new Promise(resolve=>{release=()=>resolve({entries})});
    return {entries};
  },null,hosts,true);
  await api.remote(hosts[0]);
  const row=name=>ui.querySelector('.ce-fx-pane:not([hidden]) .ce-fx-row[title="'+name+'"]');
  block=true;
  row("v0").click();await tick();
  assert.equal(typeof release,"function");
  ++version;
  api.back();await tick();
  assert.equal(calls.filter(r=>r.op==="files").length,2);
  block=false;
  release();await tick();
  assert.ok(row("v1"));
  assert.equal(calls.filter(r=>r.op==="files").length,3);
  block=true;
  row("sub").click();await tick();
  ++version;
  block=false;
  api.back();await tick();
  const current=row("v2");
  assert.ok(current);
  release();await tick();
  assert.equal(row("v2"),current);
});

test("a directory response received with the panel hidden is applied when it reopens",async t=>{
  let version=1;
  const {api,ui,calls}=view(t,r=>r.op==="files"?{
    entries:[{name:"report"+version,path:"srv/report"+version,type:"file"}]
  }:null);
  const panel=ui.querySelector("main");
  await api.remote(hosts[0]);
  const previous=ui.querySelector(".ce-fx-row");
  version=2;
  const pending=api.refresh();
  panel.hidden=true;
  await pending;
  assert.equal(ui.querySelector(".ce-fx-row"),previous);
  const count=calls.length;
  ui.defaultView.dispatchEvent(new ui.defaultView.Event("ce:transfer-complete"));
  await tick();
  assert.equal(calls.length,count);
  panel.hidden=false;
  await api.refresh();
  assert.equal(ui.querySelector(".ce-fx-row").title,"report2");
});
