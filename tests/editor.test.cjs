"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const web = path.resolve(__dirname, "../web");
const read = name => fs.readFileSync(path.join(web, name), "utf8");
const pause = ms => new Promise(done => setTimeout(done, ms));

test("Markdown edits share source, phone layout, syntax and 10 MiB viewport", {
  skip: !process.env.CHROME, timeout: 45000
}, async t => {
  const {launch} = require("./fixtures/pipe.cjs");
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "ce-layout-"));
  const chrome = launch({chrome:process.env.CHROME, temporary, event() {}, exit() {}});
  t.after(async () => {
    await chrome.close();
    fs.rmSync(temporary, {recursive:true, force:true, maxRetries:8});
  });
  const target = await chrome.send("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await chrome.send("Target.attachToTarget", {...target, flatten:true});
  const call = (method,params) => chrome.send(method, params, sessionId);
  const run = async expression => {
    const result = await call("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  async function waitFor(expression) {
    for(let i=0; i<100; ++i) {
      if(await run("!!("+expression+")")) return;
      await pause(40);
    }
    assert.fail(expression+" "+await run('q("main").innerHTML.slice(0,2500)'));
  }
  async function resize(width) {
    await call("Emulation.setDeviceMetricsOverride", {width, height:684, deviceScaleFactor:1, mobile:true});
    await run("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
  }
  const html = '<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+
    'body{margin:0}main{height:100dvh}input{appearance:none}button{box-sizing:border-box}'+
    ':root{--ce-bg-primary:#fff;--ce-bg-secondary:#f5f6f7;--ce-fg-primary:#202124;--ce-fg-secondary:#555;--ce-bg-active:#ddd}'+
    ':root.dark{color-scheme:dark;--ce-bg-primary:#222;--ce-bg-secondary:#191919;--ce-fg-primary:#eee;--ce-fg-secondary:#ccc;--ce-bg-active:#444}'+
    read("__ce_workbench.css")+read("__ce_file_explorer.css")+'</style><main class="ce-wb"></main>';
  await run("document.open();document.write("+JSON.stringify(html)+");document.close();true");
  await run(read("__ce_file_explorer.js")+"\n;true");

  await run(read("__ce_editor.js")+"\n;true");
  await resize(360);
  const md="# 春日行程\r\n\r\n去 **公园** 散步，查看 [地图](https://example.org)。\r\n\r\n## 随身物品\r\n- 水壶\r\n- 相机\r\n\r\n> 注意天气变化\r\n\r\n"+("记录这一段旅程。\r\n").repeat(120);
  await run(`
    const q=s=>document.querySelector(s), mode=()=>q(".ce-fx-mode").click();
    let saved, picture, sample=${JSON.stringify(md)};
    const api=window.__ceCreateFileExplorer({container:q("main"),workspace:"/work",locale:"zh",
      request:async(url,body)=>picture?{image:"image/bmp",imageData:picture}:body?(saved=body,{revision:"new"}):{text:sample,workspace:"/work",revision:"old"},
      chooseViewer:()=>{},projects:async()=>({items:[]}),remoteFiles:async()=>({hosts:[]})});
    api.reveal("行程.md",null,"/work");
  `);
  await waitFor('q(".ce-rich .ce-bold")');
  const shot=async name=>{
    if(!process.env.CE_LAYOUT_SHOTS)return;
    const image=await call("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.CE_LAYOUT_SHOTS,name+".png"),Buffer.from(image.data,"base64"));
  };
  await pause(280);
  await shot("visual");
  assert.equal(await run('q(".ce-bold").innerText'),"公园");
  await run('q(".cm-content").focus();getSelection().collapse(q(".ce-bold").firstChild,1)');
  await pause(60);
  await call("Input.insertText",{text:"共花"});
  await waitFor('q(".ce-bold")?.textContent==="公共花园"');
  await run('mode();document.documentElement.classList.add("dark")');
  await waitFor('q(".tok-heading") && q(".cm-content").textContent.includes("**公共花园**")');
  await shot("source");
  await run('q(".cm-content").focus();getSelection().selectAllChildren(q(".cm-line:nth-child(5)"));getSelection().collapseToEnd()');
  await pause(60);
  await call("Input.insertText",{text:"清单"});
  await run('mode()');
  await waitFor('q(".ce-h2")?.textContent.includes("清单")');
  await resize(360);
  await call("Input.dispatchMouseEvent",{type:"mouseWheel",x:140,y:410,deltaX:0,deltaY:760});
  await waitFor('q(".cm-scroller").scrollTop>700');
  await pause(80);
  const offset=await run('q(".cm-scroller").scrollTop');
  assert.ok(offset>700);
  assert.equal(await run('api.suspend();q(".cm-scroller").scrollTop=0;api.resume();q(".cm-scroller").scrollTop'),offset);
  await run('q(".ce-fx-save").click()');
  await waitFor('!!saved');
  assert.equal(await run('saved.text'),md.replace("公园","公共花园").replace("物品","物品清单"));
  for(const [ext,txt] of Object.entries({c:"int main(){return 1;}",cpp:"class X {};",java:"public class Test {}",cs:"public class Example {}",rs:"fn main() { let n=1; }",py:"def test(): return 42"})){
    await run("sample="+JSON.stringify(txt)+";api.reveal('test."+ext+"',null,'/work')");
    assert.ok(await run('q(".tok-keyword,.tok-typeName")!==null'),ext);
  }
  const size=10*1024*1024;
  const stats=await run(`(async()=>{
    sample=("X".repeat(79)+"\\n").repeat(${size}/80)+"END";
    const start=performance.now();
    await api.reveal("report.txt",1+(sample.length/80|0),"/work");
    return {ms:performance.now()-start,lines:document.querySelectorAll(".cm-line").length};
  })()`);
  t.diagnostic(JSON.stringify(stats));
  assert.ok(stats.lines<300);
  await waitFor('q(".cm-content").innerText.includes("END")');
  const image=await run(`(async()=>{
    const bytes=6000*5826*3+54,header=new DataView(new ArrayBuffer(54));
    header.setUint16(0,0x4d42,true);
    for(const [off,val] of [[2,bytes],[10,54],[14,40],[18,6000],[22,5826]])header.setUint32(off,val,true);
    header.setUint16(26,1,true);header.setUint16(28,24,true);
    const blob=new Blob([header.buffer,new ArrayBuffer(bytes-54)],{type:"image/bmp"});
    const url=URL.createObjectURL(blob);
    const start=performance.now();
    picture=url;
    await api.reveal("sample.bmp",null,"/work");
    const node=q("img.ce-fx-image");
    await node.decode();
    q(".ce-fx-zoom button:last-child").click();
    api.suspend();api.resume();
    URL.revokeObjectURL(url);
    return [node.naturalWidth,node.naturalHeight,node.style.transform,performance.now()-start,blob.size];
  })()`);
  assert.deepEqual(image.slice(0,2),[6000,5826]);
  assert.match(image[2],/scale\(1.5\)/);
  t.diagnostic("BMP decode "+image[4]+" bytes in "+image[3]+" ms");
});
