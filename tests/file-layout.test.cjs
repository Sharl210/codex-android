"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const web = path.resolve(__dirname, "../web");
const read = name => fs.readFileSync(path.join(web, name), "utf8");
const pause = ms => new Promise(done => setTimeout(done, ms));

test("path dialog, sort menu and centered target work at phone and desktop widths", {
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
      if(await run(expression)) return;
      await pause(40);
    }
    assert.fail(expression);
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
  await run(`
    const q=selector=>document.querySelector(selector);
    const entries=Array.from({length:45},(_,i)=>({name:"report-"+i+".txt",path:"report-"+i+".txt",type:"file",mtimeMs:i}));
    const api=window.__ceCreateFileExplorer({container:q("main"),workspace:"/work",locale:"zh",
      request:async url=>url.startsWith("file-location")?
        {type:"file",path:new URLSearchParams(url.split("?")[1]).get("path").slice(6),workspace:"/work"}:{entries},
      projects:async()=>({items:[]}),remoteFiles:async()=>({hosts:[]}),notify:message=>{throw Error(message);}});
    const openChoice=async text=>{
      q(".ce-fx-location button:last-child").click();
      [...document.querySelectorAll("dialog[open] button")].find(b=>b.textContent.includes(text)).click();
      await Promise.resolve();
    };
    api.refresh();
  `);
  async function snapshot(name){
    if(!process.env.CE_LAYOUT_SHOTS)return;
    const image=await call("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.CE_LAYOUT_SHOTS,name+".png"),Buffer.from(image.data,"base64"));
  }
  for(const width of [320,375,768,1280]){
    await resize(width);
    for(const theme of ["light","dark"]){
      await run("document.documentElement.className='"+theme+"'");
      for(const index of [0,22,44]){
        await run('openChoice("跳转到路径")');
        const sizes=await run(`(()=>{
          const box=q("dialog[open]"),check=box.querySelector("input[type=checkbox]");
          const [a,b]=[...box.querySelectorAll("button")].map(el=>el.getBoundingClientRect());
          box.querySelector("input[type=text]").value="report-"+${index}+".txt";
          box.querySelector("label").click();
          return [box.scrollWidth-box.clientWidth,check.checked,getComputedStyle(check).appearance,
            check.getBoundingClientRect().width,Math.abs(a.width-b.width),Math.abs((a.left+b.right)/2-innerWidth/2)];
        })()`);
        assert.ok(sizes[0]<=1 && sizes[1] && sizes[2]!=="none" && sizes[3]>=16 && sizes[4]<1 && sizes[5]<1,JSON.stringify(sizes));
        if(index===22)await snapshot("path-"+width+"-"+theme);
        await run('q("dialog[open] button:last-child").click()');
        await waitFor('q(".ce-fx-target")?.title==="report-'+index+'.txt"');
        const delta=await run(`(()=>{
          const r=q(".ce-fx-target").getBoundingClientRect(),t=q(".ce-fx-tree").getBoundingClientRect();
          return (r.top+r.bottom-t.top-t.bottom)/2;
        })()`);
        assert.ok(Math.abs(delta)<1.1,JSON.stringify({width,theme,index,delta}));
        if(index===22 && width===375){await pause(350);await snapshot("center-"+theme);}
      }
      await run('openChoice("排列方式")');
      assert.equal(await run('document.querySelectorAll("dialog[open] button").length'),4);
      if(width===375)await snapshot("sort-"+theme);
      await run('q("dialog[open]").close()');
    }
  }
});
