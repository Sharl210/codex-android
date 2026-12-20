"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {pathToFileURL} = require("node:url");

const web = path.resolve(__dirname, "../web");
const read = name => fs.readFileSync(path.join(web, name), "utf8");
const pause = ms => new Promise(done => setTimeout(done, ms));

test("phone tool tabs stay reachable across relayout and background updates", {
  skip: !process.env.CHROME || !process.env.CE_PLUGIN_TEST, timeout: 45000
}, async t => {
  const {launch} = require(path.resolve(process.env.CE_PLUGIN_TEST, "pipe.cjs"));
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
  await resize(288);
  await call("Page.navigate", {url:pathToFileURL(path.join(web, "terminal/index.html")).href});
  await waitFor("document.readyState==='complete' && !!document.querySelector('.xterm')");
  await run(`
    const channel = new MessageChannel();
    const emit = (type,data)=>channel.port1.postMessage(JSON.stringify({type,data}));
    window.postMessage("ce-terminal","*",[channel.port2]);
    const rows = [[1,false,false,"本机"],[2,true,true,"构建服务器 · 长名称的远程工作站",true,false,false,"正在执行测试工作流"]];
    emit("config",{locale:"zh",theme:"light",workspace:"/demo",status:""});
    emit("reset",2);
    emit("tabs",rows);
    emit("active",true);
    const fits = (target,box) => {
      const a=target.getBoundingClientRect(), b=box.getBoundingClientRect();
      return a.width>0 && a.left>=b.left-1 && a.right<=b.right+1;
    };
    const strip = document.querySelector("#tabs");
    true;
  `);
  await waitFor('strip.querySelector("[aria-pressed=true]")?.textContent.startsWith("#2")');
  for (const width of [240,256,288,313,344,252]) {
    await resize(width);
    assert.equal(await run(`
      fits(strip.querySelector("[aria-pressed=true]"),strip) &&
      fits(document.querySelector("#end"),document.body) &&
      fits(document.querySelector("#take"),document.body) &&
      document.querySelector("h1").offsetHeight < 26 &&
      document.documentElement.scrollWidth === innerWidth
    `), true, "terminal "+width);
  }
  await run('strip.scrollLeft=0;rows[1][2]=false;emit("tabs",rows)');
  await waitFor('!strip.querySelector(".busy")');
  assert.equal(await run("strip.scrollLeft"),0);
  await run('emit("reset",1);emit("tabs",rows)');
  await waitFor('strip.querySelector("[aria-pressed=true]")?.textContent.startsWith("#1")');
  await run('emit("reset",2);emit("tabs",rows)');
  await waitFor('strip.querySelector("[aria-pressed=true]")?.textContent.startsWith("#2") && strip.scrollLeft>0');

  const html = '<!doctype html><html lang="zh"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<style>body{margin:0} [data-ce-header]{display:flex;height:44px} :root{--ce-bg-primary:white;--ce-border:#dedede}'+
    ["automations","workbench","file_explorer"].map(name=>read("__ce_"+name+".css")).join("\n")+
    '</style><body><main id="root"><div data-ce-header><div>Codex</div></div></main></body></html>';
  await call("Page.navigate",{url:"about:blank"});
  await waitFor("location.href==='about:blank' && document.readyState==='complete'");
  await run("document.open();document.write("+JSON.stringify(html)+");document.close();true");
  await resize(320);
  for(const name of ["file_explorer","thread_menu","recover_fork","automations","browser","workbench"]) {
    await run(read("__ce_"+name+".js")+"\n;true");
  }
  await run(`
    const tabs = [];
    window.fetch = async (url,req={})=>{
      const input=JSON.parse(req.body||"{}");
      if(input.action==="open") {
        const id="B"+(tabs.length+1);
        tabs.push({tab:id,version:id,url:"about:blank",grants:[],title:"很长的网页标题，测试横向标签定位 "+id});
      }
      return Response.json({state:"ready",tab:tabs.at(-1)?.tab,tabs,active:[],entries:[],projects:[],sessions:[]});
    };
    let engineState="missing", confirmations=0;
    const workbench = __ceMountWorkbench({locale:"zh",workspace:"/demo",pushBack(){},popBack(){},
      engineStatus:()=>engineState,prepareEngine(){confirmations++;engineState="updating";return true;},
      remoteFiles:async()=>({hosts:[]}),positionTerminal:()=>true});
    workbench.sync();
    document.querySelector('[aria-label="工具"]').click();
    const panel = document.querySelector(".ce-wb-right");
    const buttons = panel.querySelectorAll(".ce-wb-tool");
    const host = panel.querySelector(".ce-browser");
    const rail = host.querySelector(".ce-b-tabs");
    const selected = ()=>rail.querySelector("[aria-pressed=true]");
    const press = label=>host.querySelector('[aria-label="'+label+'"]').click();
    buttons[3].click();
    true;
  `);
  await waitFor('host.querySelector("[data-engine=missing] button") && panel.getBoundingClientRect().right<=innerWidth+1');
  assert.equal(await run("confirmations===0 && rail.parentNode.hidden && tabs.length===0"),true);
  assert.equal(await run('let setup=host.querySelector("[data-engine] button"); setup.offsetHeight>=44 && setup.getBoundingClientRect().right<=innerWidth'), true);
  await run('press("安装 Chromium")');
  await waitFor('host.querySelector("[data-engine=updating] progress")');
  await run('buttons[1].click(); engineState="installing"; buttons[3].click()');
  await waitFor('host.querySelector("[data-engine=installing] progress")');
  await run('engineState="install-error"');
  await waitFor('host.querySelector("[data-engine=install-error] button")');
  assert.equal(await run('confirmations'),1);
  await run('press("重试");engineState="ready"');
  await waitFor('!host.hidden && !rail.parentNode.hidden && !host.querySelector("[data-engine]")');
  assert.equal(await run('confirmations'),2);
  assert.deepEqual(await run('Array.from(buttons,b=>b.textContent)'),["终端","文件","侧边聊天","浏览器"]);
  for(let i=1; i<=4; ++i) {
    await run('press("新建标签")');
    await waitFor('selected()?.dataset.tab==="B'+i+'"');
  }
  for(const width of [320,360,393,430,320]) {
    await resize(width);
    assert.equal(await run(`(()=>{
      const tab=selected().getBoundingClientRect(), box=rail.getBoundingClientRect();
      return tab.width>0 && tab.left>=box.left-1 && tab.right<=box.right+1 &&
        host.scrollWidth<=host.clientWidth && [...buttons].every(b=>b.offsetWidth>=44 && b.offsetHeight>=44) &&
        [...host.querySelectorAll(".ce-b-row>button")].every(b=>b.getBoundingClientRect().right<=innerWidth+1);
    })()`),true,"browser "+width);
  }
  await run('rail.scrollLeft=0;tabs[1].title="刷新后的标题"');
  await waitFor('rail.children[1].textContent.includes("刷新后")');
  assert.equal(await run('rail.scrollLeft'),0);
  await run('rail.children[0].click()');
  await waitFor('selected().dataset.tab==="B1"');
  await run('rail.children[3].click()');
  await waitFor('selected().dataset.tab==="B4" && rail.scrollLeft>0');
  await run('press("共享")');
  assert.equal(await run('let sheet=host.querySelector(".ce-b-sheet");!sheet.hidden && sheet.scrollWidth<=sheet.clientWidth'),true);
  await run('workbench.onBack();buttons[1].click()');
  await waitFor('host.hidden && !panel.querySelector(".ce-wb-file-body").hidden');
  await run('buttons[0].click()');
  await waitFor('!panel.querySelector(".ce-terminal-slot").hidden');
  await run('buttons[3].click()');
  await waitFor('!host.hidden && selected()?.dataset.tab==="B4" && rail.scrollLeft>0');
});
