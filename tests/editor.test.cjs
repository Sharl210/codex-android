"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const web = path.resolve(__dirname, "../web");
const read = name => fs.readFileSync(path.join(web, name), "utf8");
const pause = ms => new Promise(done => setTimeout(done, ms));

test("Markdown edits share source, phone layout, syntax and 50 MiB viewport", {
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
  const html = '<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>'+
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
    let saved, picture, override, sample=${JSON.stringify(md)};
    const api=window.__ceCreateFileExplorer({container:q("main"),workspace:"/work",locale:"zh",
      request:async(url,body)=>override??(picture?{image:"image/bmp",size:100*1024*1024,imageData:picture}:body?(saved=body,{revision:"new"}):{text:sample,workspace:"/work",revision:"old"}),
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
  await resize(304);
  await run('document.documentElement.classList.remove("dark");sample="int main(){ return 0; }"+" ".repeat(120)+"// end";api.reveal("notes.txt",null,"/work")');
  await run('const settings=()=>q(".ce-fx-settings").click(),pick=()=>q("dialog[open] .ce-fx-grammar"),choose=id=>{if(q("dialog[open] .ce-fx-languages").hidden)pick().click();q("dialog[open] [data-language="+id+"]").click()},done=()=>q("dialog[open] .ce-fx-done").click(),font=()=>parseFloat(getComputedStyle(q(".cm-scroller")).fontSize);settings()');
  assert.equal(await run('pick().querySelector("span").textContent'),"自动 · 纯文本");
  await run('pick().click()');
  assert.deepEqual(await run('[getComputedStyle(q("dialog[open]")).backgroundColor,document.querySelectorAll("dialog[open] [data-language=text]").length,!!q("dialog[open] select")]'),["rgb(255, 255, 255)",1,false]);
  await shot("languages-light");
  assert.equal(await run('!!q(".tok-keyword")'),false);
  await run('choose("c");q(".ce-fx-wrap").click();q(".ce-fx-scale button:last-child").click()');
  await waitFor('q(".tok-keyword,.tok-typeName")&&q(".cm-lineWrapping")&&font()>14');
  await shot("settings-light");
  assert.equal(await run('q(".ce-fx-save").disabled'),true);
  await run('q(".ce-fx-wrap").click();q(".ce-fx-scale button:nth-child(2)").click();done()');
  await waitFor('!q(".cm-lineWrapping")&&font()===13&&q(".cm-scroller").scrollWidth>304');
  await call("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:5});
  async function pinch(){
    for(const [type,radius] of [["touchStart",40],["touchMove",60],["touchMove",80],["touchEnd",0]]){
      const touchPoints=radius?[{id:1,x:152-radius,y:215},{id:2,x:152+radius,y:215}]:[];
      await call("Input.dispatchTouchEvent",{type,touchPoints});
      await pause(40);
    }
  }
  await pinch();
  assert.deepEqual(await run('[font(),visualViewport.scale]'),[26,1]);
  await run('settings();choose("auto");done()');
  await waitFor('!q(".tok-keyword,.tok-typeName")');
  await run('document.documentElement.classList.add("dark");sample="# 标题\\r\\n\\r\\n**正文**";api.reveal("notes2.txt",null,"/work")');
  await run('settings();choose("md")');
  await waitFor('q(".ce-rich .ce-bold")');
  await shot("settings-dark");
  await run("pick().click()");
  assert.equal(await run('getComputedStyle(q("dialog[open]")).backgroundColor'),"rgb(34, 34, 34)");
  await shot("languages-dark");
  await run('choose("md")');
  assert.equal(await run('q("dialog[open]").getBoundingClientRect().width<=innerWidth&&getComputedStyle(q("dialog[open]")).outlineStyle==="none"'),true);
  await run('q(".ce-fx-scale button:last-child").click()');
  await waitFor('font()>17&&font()<18');
  await run('q(".ce-fx-scale button:nth-child(2)").click()');
  await run('done();q(".cm-content").focus();getSelection().collapse(q(".ce-bold").firstChild,2)');
  await pause(80);
  await call("Input.insertText",{text:"内容"});
  await waitFor('q(".ce-bold")?.textContent==="正文内容"');
  await run('mode()');
  await waitFor('q(".tok-heading")&&q(".cm-content").textContent.includes("**正文内容**")');
  await run('settings();choose("text");choose("md");done()');
  await waitFor('q(".ce-bold")?.textContent==="正文内容"');
  await shot("txt-visual");
  await run('q(".ce-fx-save").click()');
  await waitFor('saved.path==="notes2.txt"');
  assert.equal(await run("saved.text"),"# 标题\r\n\r\n**正文内容**");
  await resize(360);
  for(const [file,metadata,reason] of [
    ["large.txt",{tooLarge:"text",size:50*1024*1024+1},"文本文件超过 50 MB"],
    ["large.bmp",{tooLarge:"image",size:100*1024*1024+1},"图片超过 100 MB"],
    ["file.bin",{binary:true,size:200},"二进制文件"]
  ]){
    await run("override="+JSON.stringify(metadata)+";api.reveal("+JSON.stringify(file)+",null,'/work')");
    const visible=await run('q(".ce-fx-preview").innerText');
    assert.ok(visible.includes(reason),file+" "+visible);
    assert.ok(await run('!q(".cm-editor,img.ce-fx-image")&&!q(".ce-fx-settings").hidden'));
  }
  await run('document.documentElement.classList.remove("dark");const rawBytes=new Uint8Array([0,1,255,10,...new TextEncoder().encode("int main() {return 0;}")]);window.fetch=async()=>new Response(rawBytes);override={stream:"/__ce_preview/abc",bytes:rawBytes.length,revision:"old"};api.reveal(".ocp-tail.md",null,"/work")');
  await waitFor('q(".ce-fx-preview").innerText.includes("二进制")');
  assert.equal(await run('q(".ce-fx-settings").textContent'),".md");
  await shot("binary-preview");
  await run('settings();choose("c")');
  await waitFor('q(".tok-keyword,.tok-typeName")');
  assert.ok(await run('q(".cm-content").textContent.includes("main")&&q(".ce-fx-save").hidden'));
  await run('settings();choose("text");done()');
  await waitFor('!q(".tok-keyword,.tok-typeName")');
  await run('settings();choose("auto")');
  await waitFor('q(".ce-fx-preview").innerText.includes("二进制")');
  await run('override=null');
  const size=50*1024*1024;
  const stats=await run(`(async()=>{
    sample=("X".repeat(79)+"\\n").repeat(${size}/80-1)+"X".repeat(77)+"END";
    const start=performance.now();
    await api.reveal("report.txt",sample.length/80|0,"/work");
    return {ms:performance.now()-start,lines:document.querySelectorAll(".cm-line").length};
  })()`);
  t.diagnostic(JSON.stringify(stats));
  assert.ok(stats.lines<300);
  await waitFor('q(".cm-content").innerText.includes("END")');
  const image=await run(`(async()=>{
    const bytes=100*1024*1024,header=new DataView(new ArrayBuffer(54));
    header.setUint16(0,0x4d42,true);
    for(const [off,val] of [[2,bytes],[10,54],[14,40],[18,6000],[22,5825]])header.setUint32(off,val,true);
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
  assert.deepEqual(image.slice(0,2),[6000,5825]);
  assert.match(image[2],/scale\(1.5\)/);
  await pinch();
  assert.equal(await run('visualViewport.scale'),1);
  assert.ok(await run('new DOMMatrix(getComputedStyle(q("img.ce-fx-image")).transform).a>2.5'));
  t.diagnostic("BMP decode "+image[4]+" bytes in "+image[3]+" ms");
});
