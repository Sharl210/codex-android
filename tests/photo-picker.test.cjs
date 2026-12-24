"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {JSDOM}=require("jsdom");

const boot=fs.readFileSync(path.join(__dirname,"../web/__ce_android_boot.js"),"utf8");
const start=boot.indexOf("function handleShowOpenDialog(pkt)");
const end=boot.indexOf("// 2b.",start);
function setup(t){
  const {window}=new JSDOM("<body></body>",{runScripts:"outside-only"});
  t.after(()=>window.close());
  const responses=[];
  let resolve;
  const done=new Promise(r=>{resolve=r});
  Object.assign(window,{MAX_ATTACHMENT_BYTES:1000,apiPost:async(url,packet)=>{
    responses.push({url,packet});
    if(url==="/api/dialog/resolve")resolve(packet);
    else return {ok:true,path:"/uploads/"+packet.name};
  }});
  window.HTMLInputElement.prototype.click=function(){};
  const handler=window.eval(boot.slice(start,end)+"\nhandleShowOpenDialog");
  const open=filters=>{
    handler({reqId:"current",canSelectMany:true,canSelectFiles:true,filters});
    return window.document.querySelector("input");
  };
  return {window,done,responses,open};
}
test("photo attachments use the image picker and return both files in selection order",async t=>{
  const {window:w,open,done,responses}=setup(t);
  const picker=open({Images:["jpg","png"]});
  assert.equal(picker.accept,"image/*");
  assert.ok(picker.multiple);
  const files=["second.png","first.png"].map(name=>new w.File([name],name,{type:"image/png"}));
  Object.defineProperty(picker,"files",{value:files});
  picker.dispatchEvent(new w.Event("change"));
  const result=await done;
  assert.equal(result.reqId,"current");
  assert.deepEqual(Array.from(result.paths),files.map(f=>"/uploads/"+f.name));
  assert.equal(responses.length,3);
  assert.equal(picker.isConnected,false);
});
test("cancel resolves once, removes the picker and leaves the normal file route unfiltered",t=>{
  const {window:w,open,responses}=setup(t);
  const picker=open({Images:["jpg"]});
  picker.dispatchEvent(new w.Event("cancel"));
  picker.dispatchEvent(new w.Event("cancel"));
  assert.equal(picker.isConnected,false);
  assert.equal(responses.length,1);
  assert.equal(responses[0].packet.paths.length,0);
  const file=open(null);
  assert.equal(file.accept,"");
  assert.equal(file.multiple,true);
  file.dispatchEvent(new w.Event("cancel"));
  assert.equal(responses.length,2);
});
