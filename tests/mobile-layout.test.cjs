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

test("phone header, reversing swipes and tool tabs stay usable across relayouts", {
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
  await resize(288);
  await call("Page.navigate", {url:pathToFileURL(path.join(web, "terminal/index.html")).href});
  await waitFor("document.readyState==='complete' && !!document.querySelector('.xterm')");
  await run(`
    const channel = new MessageChannel();
    const emit = (type,data)=>channel.port1.postMessage(JSON.stringify({type,data}));
    window.postMessage("ce-terminal","*",[channel.port2]);
    const rows = [[1,false,false,"真机终端"],[2,true,true,"构建服务器 · 长名称的远程工作站",true,false,false,"正在执行测试工作流"]];
    rows[0][17]="device";rows[1][17]="ssh";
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
  assert.equal(await run('document.querySelector("#take").textContent==="接手"&&!document.body.textContent.includes("锁定")'),true);
  for (const width of [240,256,288,313,344,252]) {
    await resize(width);
    assert.equal(await run(`
      fits(strip.querySelector("[aria-pressed=true]"),strip) &&
      fits(strip.querySelector("[aria-pressed=true]").nextElementSibling,strip) &&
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
  for(const width of [288,375,420,768]){
    await resize(width);
    assert.equal(await run('(()=>{const btn=strip.querySelector("[aria-pressed=true]"),label=btn.firstElementChild;'+
      'return btn.title==="#1 · 真机终端" && label.textContent==="#1 真机" && label.scrollWidth<=label.clientWidth+1 && '+
      'btn.parentNode.offsetWidth<strip.clientWidth && btn.parentNode.offsetWidth<=120 && '+
      'btn.nextElementSibling.offsetWidth===44 && fits(btn.parentNode,strip) && strip.lastElementChild.offsetWidth<=192;})()'),
      true,"compact tab "+width);
  }
  await resize(288);
  await run('rows[0][17]="root";emit("tabs",rows)');
  await waitFor('strip.querySelector("span").textContent==="#1 ROOT"');
  await run('rows[0][17]="linux";emit("tabs",rows)');
  await waitFor('strip.querySelector("span").textContent==="#1 Linux"');
  await run('rows[0][17]="device";emit("tabs",rows)');
  await run('emit("reset",2);emit("tabs",rows)');
  await waitFor('strip.querySelector("[aria-pressed=true]")?.textContent.startsWith("#2") && strip.scrollLeft>0');

  await run(`
    const packets=[];
    channel.port1.onmessage=e=>packets.push(JSON.parse(e.data));
    const touch=(type,y)=>{
      const target=document.querySelector("#terminal");
      const touches=type==="touchend"?[]:[new Touch({identifier:1,target,clientX:100,clientY:y})];
      target.dispatchEvent(new TouchEvent(type,{touches,bubbles:true,cancelable:true}));
    };
    emit("active",true);
    let keyboardFocus=0;
    document.querySelector(".xterm-helper-textarea").addEventListener("focus",()=>keyboardFocus++);
    emit("output",btoa("\\x1b[34mtest line\\x1b[0m\\r\\n".repeat(120)+"partial"));
  `);
  await waitFor('packets.some(p=>p.type==="rendered")');
  await run('rows[1][13]="ai";rows[1][14]=1;emit("tabs",rows)');
  await waitFor('document.querySelector("#workspace").textContent.includes("AI 控制")');
  assert.equal(await run('document.querySelector(".xterm-helper-textarea").readOnly'),true);
  await run('rows[1][2]=true;emit("tabs",rows)');
  await waitFor('document.querySelector("#workspace").textContent.includes("AI 操作中")');
  await run(`
    const surface=document.querySelector("#terminal"),initialWidth=surface.clientWidth;
    const packetsBeforeZoom=packets.length;
    const pinch=(type,d)=>surface.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,
      touches:d?[100-d,100+d].map((clientX,identifier)=>new Touch({target:surface,identifier,clientX,clientY:230})):[]}));
    touch("touchstart",230);
    pinch("touchstart",30);pinch("touchmove",60);pinch("touchend",0);
  `);
  await pause(180);
  assert.equal(await run('surface.clientWidth===initialWidth&&Math.abs(surface.getBoundingClientRect().width-2*initialWidth)<1'),true);
  assert.deepEqual(await run('packets.slice(packetsBeforeZoom).filter(p=>["input","resize","keyboard","take"].includes(p.type))'),[]);
  assert.equal(await run('keyboardFocus'),0);
  await run('pinch("touchstart",65);pinch("touchmove",25);pinch("touchend",0)');
  assert.equal(await run('surface.style.transform'),"");
  await run('touch("touchstart",200);touch("touchend");document.querySelector("[data-key=up]").click()');
  assert.equal(await run('keyboardFocus===0&&document.querySelector(".xterm-helper-textarea").readOnly'),true);
  await run('touch("touchstart",200);touch("touchmove",207)');
  await waitFor('!paper.hidden&&paper.childElementCount>0');
  assert.equal(await run('!paper.hidden && Math.abs(new DOMMatrix(getComputedStyle(paper).transform).m42 % 1)<0.1 && paper.style.transform.includes("px")'),true);
  assert.equal(await run('keyboardFocus'),0);
  assert.equal(await run('getComputedStyle(paper.querySelector("span")).color'),"rgb(39, 90, 161)");
  assert.equal(await run('getComputedStyle(paper.querySelector("span")).userSelect==="none"'),true);
  assert.equal(await run('paper.dispatchEvent(new Event("selectstart",{bubbles:true,cancelable:true}))'),false);
  const spacing=await run('[paper,document.querySelector(".xterm-rows")].map(e=>getComputedStyle(e).letterSpacing)');
  assert.equal(spacing[0],spacing[1]);
  const pos=await run('paper.style.transform');
  await run('touch("touchmove",209);new Promise(r=>requestAnimationFrame(()=>r(true)))');
  assert.notEqual(await run('paper.style.transform'),pos);
  await run('const kept=paper.children[10];touch("touchmove",369);new Promise(r=>requestAnimationFrame(()=>r(true)))');
  assert.equal(await run('kept.isConnected&&paper.childElementCount<80'),true);
  const parked=await run('paper.style.transform');
  await run('emit("output",btoa("fresh output"))');
  await waitFor('packets.filter(p=>p.type==="rendered").length===2');
  assert.equal(await run('paper.style.transform'),parked);
  assert.equal(await run('kept.isConnected&&!paper.textContent.includes("fresh output")'),true);
  await run('touch("touchend");latest.click();emit("output",btoa("\\x1b[?1049h\\x1b[?1000h\\x1b[Hlive rows"))');
  await waitFor('packets.filter(p=>p.type==="rendered").length===3');
  await run('touch("touchstart",200);touch("touchmove",290);touch("touchend");rows[1][8]=true;emit("tabs",rows)');
  await pause(150);
  assert.equal(await run('packets.filter(p=>p.type==="scrollback").length'),0);
  await run(`(async()=>{
    touch("touchstart",110);
    await new Promise(r=>setTimeout(r,30));
    if(!packets.some(p=>p.type==="scrollback"))throw Error("missing prefetch");
    for(let i=1;i<=15;i++){
      touch("touchmove",110+i*15);
      await new Promise(requestAnimationFrame);
    }
    touch("touchmove",305);
    await new Promise(requestAnimationFrame);
    touch("touchmove",335);
    await new Promise(requestAnimationFrame);
  })()`);
  await waitFor('packets.some(p=>p.type==="scrollback")');
  assert.equal(await run('paper.hidden'),true,"live rendering remains until SSH history arrives");
  await run('touch("touchend")');
  await pause(70);
  await run('emit("scrollback",{request:packets.findLast(p=>p.type==="scrollback").request,rows:Array(100).fill("\\x1b[31mretained output\\x1b[0m"),pane:"%1",offset:0,size:100})');
  await waitFor('!paper.hidden&&paper.textContent.includes("retained output")');
  const displacement=await run(`[...paper.children].find(e=>e.textContent.includes("live rows")).getBoundingClientRect().top-document.querySelector(".xterm-screen").getBoundingClientRect().top`);
  assert.ok(Math.abs(displacement-225)<2,"drag distance "+displacement);
  await run('touch("touchcancel");emit("replay",btoa("\\x1b[>c\\x1b[6n"))');
  await waitFor('packets.filter(p=>p.type==="rendered").length===4');
  assert.equal(await run('packets.filter(p=>p.type==="input").length'),0);
  assert.equal(await run('keyboardFocus'),0);
  assert.equal(await run('getComputedStyle(paper.querySelector("span")).color'),"rgb(168, 40, 50)");

  await run('pinch("touchstart",30);pinch("touchmove",60);pinch("touchend",0)');
  await run('document.querySelector("#take").click();rows[1][6]=true;rows[1][13]="user";rows[1][14]=2;emit("tabs",rows)');
  await waitFor('document.querySelector("#take").textContent==="交还 AI"');
  assert.equal(await run('surface.style.transform'),"");
  assert.equal(await run('!document.querySelector(".xterm-helper-textarea").readOnly&&packets.some(p=>p.type==="take")'),true);
  await run('touch("touchstart",230);touch("touchend")');
  await waitFor('keyboardFocus===1&&packets.some(p=>p.type==="keyboard"&&p.handoff===2)&&paper.hidden');
  await run('touch("touchstart",150);touch("touchmove",260);touch("touchend")');
  await waitFor('!paper.hidden');
  await run('rows[1][5]=true;rows[1][10]=true;rows[1][11]=false;rows[1][12]=-1;emit("tabs",rows);emit("active",false);emit("status","断线")');
  await waitFor('document.querySelector("#workspace").textContent==="已断开"');
  assert.equal(await run('document.querySelector("#detailLabel").textContent==="接回" && document.querySelector("#take").hidden && strip.querySelector("[aria-pressed=true]").nextElementSibling.title==="关闭标签 #2"'),true);
  assert.equal(await run('paper.textContent.includes("live rows")&&document.querySelector("#status").getBoundingClientRect().top>=document.querySelector("#terminal").getBoundingClientRect().bottom'),true);
  for(const width of [240,288,320,375,768]){
    await resize(width);
    assert.equal(await run('["left","down","up","right"].every(k=>fits(document.querySelector("[data-key="+k+"]"),document.querySelector("#keys")))'),true,"arrows "+width);
  }
  await run('emit("reset",3);emit("tabs",[[3,false,false,"SSH",false,false,false,"",false,0,true,false,0,"manual",0,4000]])');
  await waitFor('strip.querySelector(".tab-close").title==="取消连接 #3"');
  assert.equal(await run('!document.querySelector("#close")&&document.querySelector("#workspace").textContent.includes("4s")'),true);
  await run('strip.querySelector(".tab-close").click()');
  await waitFor('packets.some(p=>p.type==="cancelConnect"&&p.id===3)');
  await run(`
    emit("reset",1);
    emit("tabs",[[1,true,false,"真机终端",true,false,false,"",false,0,false,true,-1,"manual",0,0,false],
                 [2,false,false,"Linux 沙盒"]]);
  `);
  await waitFor('strip.querySelector("[aria-pressed=true]")?.title.includes("真机终端")');
  await run('strip.lastChild.querySelector(".tab-close").click()');
  await waitFor('packets.some(p=>p.type==="closeTab"&&p.id===2)');
  assert.equal(await run('strip.dataset.active'),"1");
  await run('strip.querySelector("button").dispatchEvent(new PointerEvent("pointerdown",{isPrimary:true}))');
  await waitFor('document.querySelector(".tab-menu[open] button")?.innerText==="休眠标签页"');
  await run('document.querySelector(".tab-menu button").click()');
  await waitFor('packets.some(p=>p.type==="sleep"&&p.id===1)');
  await run('const sleepingRow=[1,true,false,"真机终端",true,false,false,"",false,0,false,true,-1,"manual",0,0,true];emit("tabs",[sleepingRow])');
  await waitFor('strip.querySelector(".sleeping") && !document.querySelector(".tab-menu")');
  await run('document.querySelector("#terminal").dispatchEvent(new PointerEvent("pointerdown"));strip.querySelector("button").dispatchEvent(new Event("contextmenu"))');
  await waitFor('packets.some(p=>p.type==="wake"&&p.id===1)&&document.querySelector(".tab-menu button")?.innerText==="唤醒标签页"');
  await run('document.querySelector(".tab-menu button").click()');
  await waitFor('packets.filter(p=>p.type==="wake").length===2');
  const html = '<!doctype html><html lang="zh"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<style>body{margin:0} [data-ce-header]{display:flex;height:44px} :root{--ce-bg-primary:white;--ce-bg-secondary:#fafafa;--ce-bg-active:#ededed;--ce-bg-hover:#ddd;--ce-border:#dedede}'+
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
      if(input.action==="close")tabs.splice(tabs.findIndex(t=>t.tab===input.tab),1);
      if(input.action==="open") {
        const id="B"+(tabs.length+1);
        tabs.push({tab:id,version:id,url:"about:blank",grants:[],title:"很长的网页标题，测试横向标签定位 "+id});
      }
      return Response.json({state:"ready",tab:tabs.at(-1)?.tab,tabs,active:[],entries:[],projects:[],sessions:[]});
    };
    let engineState="starting";
    const workbench = __ceMountWorkbench({locale:"zh",workspace:"/demo",pushBack(){},popBack(){},
      engineStatus:()=>engineState,
      remoteFiles:async()=>({hosts:[]}),positionTerminal:()=>true});
    workbench.sync();
    const touch=(type,x,y)=>{
      const event=new Event("touch"+type,{bubbles:true,cancelable:true});
      Object.defineProperty(event,"touches",{value:type==="cancel"?[]:[{clientX:x,clientY:y}]});
      if(type==="end"&&Number.isFinite(x))Object.defineProperty(event,"changedTouches",{value:[{clientX:x,clientY:y}]});
      document.querySelector("#root").dispatchEvent(event);
      return event.defaultPrevented;
    };
    const header=document.querySelector("[data-ce-header]");
    const headerLayout=()=>Array.from(header.querySelectorAll("button")).filter(b=>b.offsetWidth).map(b=>
      [b.getAttribute("aria-label")||b.textContent.slice(0,4),b.offsetWidth,b.offsetHeight,
       b.getBoundingClientRect().right,b.querySelector("rect")?.getAttribute("x")]);
    true;
  `);
  const home=await run("headerLayout()");
  assert.deepEqual(home.map(b=>b[0]),["会话","最近会话","更多","子代理","工具"]);
  assert.ok(home.every(b=>b[1]>=44&&b[2]>=44));
  assert.equal(home[0][4],"3");
  assert.equal(home.at(-1)[4],"15");
  await run(`
    window.settingsCalls=[];
    window.__CE_VSCODE_API__={postMessage:m=>settingsCalls.push(m)};
    window.__ceShowChats();
    true;
  `);
  await waitFor('document.querySelector(".ce-wb-left .ce-wb-action")');
  const settingsRow=await run(`(()=>{
    const list=[...document.querySelectorAll(".ce-wb-left .ce-wb-action")];
    const row=list.find(b=>b.textContent==="设置");
    const result=[list.filter(b=>b.textContent==="设置").length,!!row.querySelector("svg path"),
      row.offsetHeight===list[0].offsetHeight, row.previousElementSibling.textContent];
    row.click();
    return result;
  })()`);
  assert.deepEqual(settingsRow,[1,true,true,"自动化"]);
  assert.deepEqual(await run("settingsCalls"),[{type:"show-settings",section:"general"}]);
  await waitFor('!document.querySelector(".ce-wb-left.ce-wb-visible")');
  await run(`
    const originalFetch=window.fetch;
    const tasks=[
      {id:"ac29581c-1870",environment:"linux-sandbox",command:"npm run build -- --target=android --output=./dist/mobile/production/release",state:"running",tab:3,commandSequence:12,target:"Linux 沙盒"},
      {id:"bd77dfa0-3110",environment:"ssh",command:["set -e","cd /work/project","export LANG=C.UTF-8","echo 构建开始","node -v","npm -v","npm ci","npm run lint","npm test","npm run build","du -sh dist","echo 构建完成"].join("\\n"),state:"exited",exitCode:0,target:"构建主机"},
      {id:"4260ffff-951a",environment:"device",command:"ls -l /storage/emulated/0/Download",state:"exited",exitCode:1}
    ];
    let demoOutput="测试通过\\n构建完成";
    const cancellations=[];
    let n=0;
    const findTask=selector=>document.querySelector(selector);
    const taskList=()=>findTask("#ce-pane-jobs");
    const jobDetail=()=>findTask(".ce-wb-background-detail[open]");
    const showOutput=()=>findTask(".ce-wb-task-open").click();
    window.fetch=async(url,req={})=>{
      if(!url.endsWith("/background-tasks"))return originalFetch(url,req);
      const {action,id,cursor}=JSON.parse(req.body||"{}");
      if(!action)return Response.json({tasks});
      const job=tasks.find(t=>t.id===id);
      if(action==="cancel"){cancellations.push(id);job.state="cancelled";return Response.json(job);}
      if(action!=="output")return new Response(null,{status:400});
      const line=Number(cursor||0);
      n++;
      if(job===tasks[1])return Response.json({...job,snapshot:true,cursor:"v1",stdout:demoOutput,stderr:"",
        outRange:demoOutput.includes("省略中间")?{omittedFrom:40960}:{}});
      if(job===tasks[2])return Response.json({...job,snapshot:true,cursor:"v1",stdout:"",stderr:""});
      if(line===2)return Response.json({...job,unchanged:true,cursor:"3"});
      return Response.json({...job,snapshot:true,cursor:String(line+1),stdout:"构建开始\\n"+(line?"已编译 1 个模块\\n"+"test\\n".repeat(80+line):""),
        stderr:line?"构建警告\\n":""});
    };
    findTask('[aria-label="子代理"]').click();
    findTask("#ce-tab-jobs").click();
  `);
  await waitFor('taskList().childElementCount===3 && document.querySelector(".ce-wb-right").getBoundingClientRect().right<=innerWidth+1');
  assert.equal(await run('!taskList().hidden && taskList().scrollWidth<=taskList().clientWidth && findTask("#ce-pane-agents").hidden'),true);
  await run(`
    const reset=document.createElement("style");
    reset.textContent="*,:after,:before,::backdrop{box-sizing:border-box;border:0 solid;margin:0;padding:0}";
    document.head.prepend(reset);
    const centered=el=>{
      const r=el.getBoundingClientRect();
      return Math.abs(r.x+r.width/2-innerWidth/2)<1 && Math.abs(r.y+r.height/2-innerHeight/2)<1;
    };
    const stopDialog=()=>findTask(".ce-wb-stop-confirm[open]");
    const stopTask=()=>findTask(".ce-wb-task-stop").click();
    const aligned=()=>{
      const rect=s=>findTask(s).getBoundingClientRect();
      const center=r=>r.top+r.height/2;
      const left=rect(".ce-task-meta"),stop=rect(".ce-wb-task-stop"),view=rect(".ce-wb-task-open");
      return Math.abs(center(left)-center(view))<1 && Math.abs(center(stop)-center(view))<1 &&
        left.right<=stop.left && stop.right<=view.left && stop.width>=44 && view.height>=44 &&
        rect(".ce-task-state").bottom<center(stop) && Math.abs(rect(".ce-wb-background-task").right-view.right)<2;
    };
    true;
  `);
  await waitFor("aligned()");
  assert.equal(await run('findTask(".ce-wb-panel-tabs").offsetHeight<=35 && findTask(".ce-wb-background-task").offsetHeight<=110'),true);
  assert.equal(await run('!!findTask(".ce-wb-task-open svg") && !findTask(".ce-wb-task-stop").textContent && getComputedStyle(findTask(".ce-wb-task-stop"),"::before").width==="12px"'),true);
  assert.equal(await run('getComputedStyle(findTask(".ce-wb-background-task .ce-wb-background-command")).textOverflow'),"ellipsis");
  const captureFile=async name=>{
    if(process.env.CE_LAYOUT_SHOTS)fs.writeFileSync(path.join(process.env.CE_LAYOUT_SHOTS,name+".png"),
      Buffer.from((await call("Page.captureScreenshot",{format:"png"})).data,"base64"));
  };
  for(const close of ["icon","outside","systemBack","onBack","escape"]){
    await run("showOutput()");
    await waitFor('jobDetail()?.querySelector(".ce-wb-background-output")?.textContent.includes("构建开始")');
    assert.equal(await run("centered(jobDetail())"),true);
    if(close==="icon"){
      for(const [width,height,deviceScaleFactor] of [[375,812,1],[812,375,2.625],[360,740,3],[320,684,1]]){
        await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor,mobile:true});
        await waitFor("centered(jobDetail())");
      }
      await waitFor('jobDetail().textContent.includes("已编译 1 个模块") && jobDetail().querySelector(".ce-task-error")');
      assert.equal(await run('jobDetail().querySelector("pre").textContent.split("构建开始").length'),2);
      await run('jobDetail().querySelector(".ce-task-transcript").scrollTop=42');
      await waitFor('jobDetail().querySelector("pre").textContent.split("test").length>=84');
      assert.equal(await run('jobDetail().querySelector(".ce-task-transcript").scrollTop'),42);
      assert.equal(await run('jobDetail().querySelector("code").textContent==="$ "+tasks[0].command'),true);
      await run('jobDetail().querySelector(".ce-wb-icon").click()');
    }else if(close==="outside"){
      for(const type of ["mousePressed","mouseReleased"])
        await call("Input.dispatchMouseEvent",{type,x:2,y:8,button:"left",clickCount:1});
    }else if(close==="escape"){
      await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    }else await run("workbench."+close+"()");
    await waitFor('!document.querySelector(".ce-wb-background-detail")');
    assert.equal(await run('!taskList().hidden && !!taskList().closest(".ce-wb-visible") && findTask("#ce-tab-jobs").ariaSelected==="true"'),true,close);
  }
  await resize(390);
  await run('const openJob=i=>document.querySelectorAll(".ce-wb-task-open")[i].click();const bodyLog=()=>jobDetail().querySelector(".ce-task-transcript");openJob(1)');
  await waitFor('jobDetail()?.textContent.includes("构建完成")');
  assert.equal(await run('jobDetail().querySelector("code").textContent==="$ "+tasks[1].command && bodyLog().scrollTop===0 && jobDetail().querySelector("code").scrollHeight<=jobDetail().querySelector("code").clientHeight+1'),true);
  await captureFile("job-output");
  await run("workbench.systemBack()");
  await waitFor("!jobDetail()");
  await run('demoOutput="HEAD"+"a".repeat(81912)+"TAIL";openJob(1)');
  await waitFor('jobDetail()?.querySelector("pre").textContent.length===81920');
  assert.equal(await run('bodyLog().scrollTop===0&&bodyLog().scrollHeight>bodyLog().clientHeight&&bodyLog().scrollWidth<=bodyLog().clientWidth'),true);
  await run("workbench.systemBack()");
  await waitFor("!jobDetail()");
  await run('demoOutput="H".repeat(40960)+"\\n…【超出 81920 字节，省略中间，首尾各 40960 字节】…\\n"+"T".repeat(40960);openJob(1)');
  await waitFor('jobDetail()?.textContent.includes("首尾各 40 KB")');
  assert.equal(await run('jobDetail().querySelector("pre").textContent===demoOutput'),true);
  await run("workbench.systemBack()");
  await waitFor("!jobDetail()");
  await run("openJob(2)");
  await waitFor('jobDetail()?.innerText.includes("命令未产生输出")');
  await run("workbench.systemBack()");
  await waitFor("!jobDetail()");
  await resize(320);
  for(const dismiss of ["cancel","systemBack","onBack","outside","escape"]){
    await run("stopTask()");
    await waitFor("stopDialog()&&centered(stopDialog())");
    assert.equal(await run('stopDialog().querySelector("code").textContent===tasks[0].command&&cancellations.length===0'),true);
    if(dismiss==="cancel")await run('findTask(".ce-wb-stop-cancel").click()');
    else if(dismiss==="outside"){
      for(const type of ["mousePressed","mouseReleased"])
        await call("Input.dispatchMouseEvent",{type,x:3,y:6,button:"left",clickCount:1});
    }else if(dismiss==="escape")await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    else await run("workbench."+dismiss+"()");
    await waitFor('!findTask(".ce-wb-stop-confirm")');
    assert.equal(await run('cancellations.length===0&&!!taskList().closest(".ce-wb-visible")&&!taskList().hidden'),true);
  }
  await run('stopTask();const applyStop=findTask(".ce-wb-stop-apply");applyStop.click();applyStop.click()');
  await waitFor("cancellations.length===1");
  assert.deepEqual(await run("cancellations"),["ac29581c-1870"]);
  await waitFor('findTask(".ce-wb-task-stop").hidden&&findTask(".ce-task-state").innerText.includes("已停止")');
  await run('findTask("#ce-tab-agents").click()');
  assert.equal(await run('taskList().hidden&&!findTask("#ce-pane-agents").hidden'),true);
  await run('window.fetch=originalFetch;workbench.systemBack()');
  await waitFor('!document.querySelector(".ce-wb-right.ce-wb-visible")');
  // Force layout while the opposite panel is still in its closing transition.
  for(const width of [320,360,393,430]) {
    await resize(width);
    const drags=await run(`
      ["left","right","left"].map(edge=>{
        touch("start",innerWidth/2,300);
        const claimed=touch("move",innerWidth/2+(edge==="left"?80:-80),342);
        const drawer=document.querySelector(".ce-wb-"+edge);
        const follows=drawer.classList.contains("ce-tracking")&&drawer.style.transform.includes("translate3d");
        const width=drawer.offsetWidth;
        touch("cancel");
        return [claimed,follows,width,!!document.querySelector(".ce-tracking,.ce-wb-panel.ce-wb-visible")];
      })
    `);
    for(const result of drags)assert.deepEqual(result,[true,true,Math.round(width*.8),false],"drawer "+width);
  }
  // Observe the actual compositor handoff before any list refresh or layout change.
  await run(`
    const panelFor=edge=>document.querySelector(".ce-wb-"+edge);
    const slide=(edge,open,reverse=false)=>{
      const direction=(edge==="left"?1:-1)*(open?1:-1);
      const panel=panelFor(edge),start=innerWidth/2;
      touch("start",start,270);
      touch("move",start+direction*panel.offsetWidth*.43,268);
      touch("end",start+direction*panel.offsetWidth*.5,268);
      const slide=panel.getAnimations().find(a=>a.id==="ce-drawer-settle");
      if(!slide)return [];
      const distance=()=>Math.abs(panel.getBoundingClientRect().left-(edge==="left"?0:innerWidth-panel.getBoundingClientRect().width));
      const initial=distance();
      slide.currentTime=slide.effect.getTiming().duration*.4;
      const middle=distance(),before=panel.classList.contains("ce-wb-visible");
      if(reverse){
        touch("start",start,270);
        touch("move",start-direction*32,269);
        const delta=Math.abs(distance()-middle);
        touch("move",start-direction*185,269);
        touch("end",start-direction*185,269);
        return [initial,middle,before,delta];
      }
      return [initial,middle,before];
    };
    true
  `);
  for(const edge of ["left","right"]){
    const [a,b,before,delta]=await run('slide("'+edge+'",true,true)');
    assert.ok(a>b&&before===false&&Math.abs(delta-32)<2,JSON.stringify({edge,a,b,before,delta}));
    await waitFor('!document.querySelector(".ce-tracking")');
    assert.equal(await run('!!document.querySelector(".ce-wb-panel.ce-wb-visible")'),false);
    for(const open of [true,false]){
      const [initial,middle,visible]=await run('slide("'+edge+'",'+open+')');
      assert.equal(visible,!open);
      assert.ok(Math.abs(initial-172)<2&&(open?initial>middle:initial<middle),JSON.stringify({edge,open,initial,middle}));
      await waitFor('!document.querySelector(".ce-tracking")&&panelFor("'+edge+'").classList.contains("ce-wb-visible")==='+open);
      assert.equal(await run('panelFor("'+edge+'").getAnimations().some(a=>a.transitionProperty==="transform")'),false);
    }
  }
  // Deliver an older list request halfway through a second gesture, then cancel.
  await run(`
    const fetchBeforeDelay=window.fetch;
    let deliverList;
    const delayList=edge=>{
      deliverList=null;
      window.fetch=(url,req)=>{
        const match=edge==="left"?"sessions?all=1":"files?";
        if(!String(url).includes("/api/workbench/"+match))return fetchBeforeDelay(url,req);
        return new Promise(resolve=>{
          deliverList=()=>resolve(Response.json({
            sessions:[{id:"11111111-1111-4111-8111-111111111111",title:"delayed-thread",updatedAt:1000,pinned:true}],
            entries:[{type:"file",name:"delayed.txt",path:"delayed.txt"}]
          }));
        });
      };
      slide(edge,true);
    };
    true
  `);
  const replaced=[];
  for(const edge of ["left","right"]){
    const target=edge==="left"?"[title=delayed-thread]":"[title='delayed.txt']";
    await run('delayList("'+edge+'")');
    await waitFor('!!deliverList&&!document.querySelector(".ce-tracking")');
    await run('touch("start",215,255);touch("move",'+(edge==="left"?43:387)+',254);deliverList();true');
    await pause(100);
    replaced.push(await run('!!panelFor("'+edge+'").querySelector("'+target+'")'));
    assert.equal(await run('panelFor("'+edge+'").classList.contains("ce-tracking")'),true);
    await run('touch("cancel");window.fetch=fetchBeforeDelay;true');
    await waitFor('!!panelFor("'+edge+'").querySelector("'+target+'")');
    await run('slide("'+edge+'",false)');
    await waitFor('!document.querySelector(".ce-tracking,.ce-wb-panel.ce-wb-visible")');
  }
  assert.deepEqual(replaced,[false,false],"lists changed while held halfway");
  assert.equal(await run('touch("start",160,200);touch("move",170,350)'),false);
  await run(read("__ce_selection.js")+"\n;true");
  const claimed=await run(`
    (()=>{
      const clip=document.createElement("div");
      clip.style.cssText="position:fixed;left:32px;top:100px;width:130px;height:40px;overflow:auto";
      clip.innerHTML="<p style='margin:0'>Selected words</p><div style='height:220px'></div>";
      document.getElementById("root").append(clip);
      const sel=getSelection(),range=document.createRange();
      range.selectNodeContents(clip.firstChild);
      sel.removeAllRanges();sel.addRange(range);
      const test=delta=>{
        touch("start",165,300);
        const claimed=touch("move",165+delta,302);
        touch("cancel");
        return claimed;
      };
      const visible=test(86);
      clip.scrollTop=95;
      const clipped=[test(86),test(-86)];
      clip.scrollTop=0;
      const visibleAgain=test(-86);
      clip.style.top="-400px";
      const outside=test(80);
      clip.style.top="100px";
      clip.setAttribute("inert","");
      const inactive=test(-80);
      clip.removeAttribute("inert");
      sel.removeAllRanges();clip.remove();
      touch("start",160,300);touch("move",250,300);
      window.dispatchEvent(new Event("blur"));
      const stuck=!!document.querySelector(".ce-tracking");
      return [visible,...clipped,visibleAgain,outside,inactive,stuck,test(85)];
    })()
  `);
  assert.deepEqual(claimed,[false,true,true,false,true,true,false,true]);
  await resize(320);
  await run(read("__ce_editor.js")+"\n;true");
  await run(`
    const beforePreview=window.fetch;
    let reads=0;
    window.fetch=async(url,options)=>{
      if(String(url).includes("file-location?"))return Response.json({type:"file",path:"plan.md",workspace:"/demo"});
      if(String(url).includes("/file?")){
        reads++;
        return Response.json({text:"# Workbench\\n\\n"+"Document line\\n".repeat(120),revision:"test",workspace:"/demo"});
      }
      return beforePreview(url,options);
    };
    window.__ceOpenReadFile({path:"/demo/plan.md"});
  `);
  await waitFor('!!document.querySelector(".ce-file-dialog[open] .ce-rich .ce-title")');

  await captureFile("preview");
  assert.deepEqual(await run('(()=>{const b=document.querySelector(".ce-file-dialog").getBoundingClientRect();return [Math.round(b.x+b.width/2),!!document.querySelector(".ce-wb-right.ce-wb-visible"),document.querySelectorAll(".ce-fx-pane").length]})()'),[160,false,1]);
  await run("workbench.systemBack()");
  await waitFor('!document.querySelector(".ce-file-dialog")');
  await run(`
    const link=document.createElement("button");
    link.dataset.agentActivityFileLink="true";
    document.body.append(link);
    link.onpointerdown=e=>window.__ceReadPress(e,{path:"/demo/plan.md"});
    link.onclick=()=>window.__ceOpenReadFile({path:"/demo/plan.md"});
    link.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,isPrimary:true}));
  `);
  await pause(540);
  await run("link.click();link.remove();");
  await waitFor('!!document.querySelector(".ce-wb-right.ce-wb-visible .ce-rich .ce-title")');
  assert.deepEqual(await run('[reads,!!document.querySelector(".ce-file-dialog"),document.querySelectorAll(".ce-fx-pane").length]'),[2,false,2]);
  await pause(360);
  await captureFile("tabs");
  await run('const previewNode=document.querySelector(".cm-editor");document.querySelector(".ce-fx-pane:not([hidden]) .ce-fx-mode").click()');
  await pause(330);
  await run('const scroll=previewNode.querySelector(".cm-scroller");scroll.scrollTop=850;true');
  await pause(100);
  for(const action of ['touch("start",40,220);touch("move",300,220);touch("end")',
      'document.querySelector(\'[aria-label="收起右侧栏"]\').click()']){
    const before=await run("scroll.scrollTop");
    assert.ok(before>790);
    await run(action);
    await waitFor('!document.querySelector(".ce-wb-right.ce-wb-visible")');
    await pause(300);
    await run('document.querySelector(\'[aria-label="工具"]\').click()');
    await waitFor('!!document.querySelector(".ce-wb-right.ce-wb-visible .cm-editor")');
    await pause(300);
    assert.deepEqual(await run('[reads,previewNode===document.querySelector(".cm-editor"),previewNode.classList.contains("ce-rich"),scroll.scrollTop]'),[2,true,false,before]);
  }
  await run('document.querySelector(".ce-fx-add").click()');
  assert.equal(await run('document.querySelectorAll(".ce-fx-pane").length'),3);
  await run('document.querySelectorAll(".ce-fx-pick")[1].click()');
  await pause(120);
  assert.equal(await run('document.querySelector(".ce-fx-pane:not([hidden]) .cm-editor")===previewNode'),true);
  await run('document.querySelector(".ce-fx-pane:not([hidden]) .ce-fx-close").click()');
  await waitFor('!!document.querySelector(".ce-wb-right.ce-wb-visible .ce-fx-tree:not([hidden])")');
  await run('window.fetch=beforePreview;workbench.systemBack()');
  await waitFor('!document.querySelector(".ce-wb-right.ce-wb-visible")');
  await call("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:2});
  await pause(310);
  const finger=(type,x,y)=>call("Input.dispatchTouchEvent",{type:"touch"+type,touchPoints:type==="End"?[]:[{x,y}]});
  await run(`
    const toolKey=header.querySelector('[aria-label="工具"]');
    const toolBox=toolKey.getBoundingClientRect();
    const mkScroll=parent=>{
      const view=document.createElement("pre");
      view.style.cssText="overflow-x:auto;width:260px;height:80px;margin:0";
      view.innerHTML="<code>"+"abcdefghijklmnopqrstuvwxyz".repeat(12)+"</code>";
      parent.append(view);
      return view;
    };
    const codeBox=mkScroll(document.querySelector("#root"));
    const diff=document.createElement("diffs-container");
    const frame=document.createElement("div");
    frame.className="overflow-auto grid [--diffs-overflow-override:visible]";
    frame.style.cssText="--diffs-overflow-override:visible;overflow:auto;width:260px";
    document.querySelector("#root").append(frame);
    frame.append(diff);
    const shadow=diff.attachShadow({mode:"open"});
    const nested=document.createElement("code");
    nested.style.cssText="display:block;height:80px;white-space:pre;overflow:var(--diffs-overflow-override,scroll) clip";
    nested.innerHTML='print("A long line with more characters than can fit on the screen. <span>END</span>")';
    shadow.append(nested);
    const custom=document.createElement("test-viewport");
    document.querySelector("#root").append(custom);
    const embedded=mkScroll(custom.attachShadow({mode:"open"}));
    const drawerChanged=()=>!!document.querySelector(".ce-tracking,.ce-wb-panel.ce-wb-visible");
    true
  `);
  async function swipeRow(name,forward){
    const y=await run(name+".getBoundingClientRect().top+25");
    const x=forward?222:54,sign=forward?-1:1;
    await finger("Start",x,y);
    for(const dx of [26,62,103,154])await finger("Move",x+sign*dx,y);
    assert.equal(await run("drawerChanged()"),false,name);
    await finger("End");
    await pause(110);
    assert.equal(await run("typeof drawerChanged==='function'?drawerChanged():location.href"),false,name);
  }
  for(const name of ["codeBox","nested","embedded"]){
    await swipeRow(name,false);
    await swipeRow(name,true);
    assert.ok(await run(name+".scrollLeft")>30,name);
    if(name==="nested"){
      for(let i=0;i<6&&await run("nested.scrollLeft<nested.scrollWidth-nested.clientWidth-1");i++)
        await swipeRow(name,true);
      assert.ok(await run("nested.querySelector('span').getBoundingClientRect().right<=frame.getBoundingClientRect().right+1&&frame.scrollLeft===0"));
    }else await run(name+".scrollLeft=1e6");
    await swipeRow(name,true);
    await swipeRow(name,false);
    assert.ok(await run(name+".scrollLeft<"+name+".scrollWidth-"+name+".clientWidth-30"),name);
  }
  // Let the final native fling settle before testing an independent tap.
  await run("codeBox.remove();frame.remove();custom.remove()");
  await pause(700);
  await run('const tapTrace=[];for(const kind of ["pointerdown","pointercancel","touchend","click"])document.addEventListener(kind,e=>tapTrace.push([kind,e.target.closest("button")?.title]),true)');
  const [tx,ty]=await run("[toolBox.left+12,toolBox.top+16]");
  await finger("Start",tx,ty);
  const ink=await run('const inkStyle=()=>getComputedStyle(toolKey,"::before");[inkStyle().animationName,inkStyle().left,inkStyle().top]');
  assert.deepEqual(ink,["ce-wb-tap","12px","16px"]);
  if(process.env.CE_LAYOUT_SHOTS){
    const shot=await call("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.CE_LAYOUT_SHOTS,"ink.png"),Buffer.from(shot.data,"base64"));
  }
  await finger("End");
  await pause(380);
  assert.equal(await run('toolKey.getAttribute("aria-expanded")'),"true",JSON.stringify(await run('tapTrace')));
  await pause(330);
  await run("touch('start',130,340);touch('move',305,340);touch('end')");
  await waitFor('!drawerChanged()&&!toolKey.classList.contains("ce-wb-ink")');
  await pause(300);
  assert.deepEqual(await run('[document.activeElement===toolKey,getComputedStyle(toolKey).backgroundColor,getComputedStyle(toolKey).outlineStyle]'),
    [false,"rgba(0, 0, 0, 0)","none"]);
  await call("Emulation.setTouchEmulationEnabled",{enabled:false});
  const longTitle=await run(`
    const holder=header.querySelector(".ce-native-title");
    holder.innerHTML='<button data-ce-outline-title>测试标题'+"超长文本".repeat(48)+"</button>";
    const more=document.createElement("aside");
    more.innerHTML='<button aria-label="原生更多" data-ce-thread-more>⋯</button>';
    header.insertBefore(more,header.lastElementChild);
    workbench.sync();
    headerLayout()
  `);
  assert.deepEqual(longTitle.map(b=>b[0]),["会话","测试标题","原生更多","子代理","工具"]);
  assert.ok(longTitle.slice(2).every(b=>b[1]>=44&&b[3]<=321));
  await run(`
    const savedRouteFetch=window.fetch, savedToggle=window.__ceToggleOutline;
    let toggleCount=0, releaseChild;
    window.__ceToggleOutline=()=>{toggleCount++};
    const [mainId,workerId,leafId,slowId,otherId,sideId]=[1,2,3,4,5,6].map(i=>"77777777-0000-0000-0000-00000000000"+i);
    const records=new Map([
      [mainId,{title:"解析别名",isSubagent:false}],
      [workerId,{parentThreadId:mainId,agentNickname:"Read txt aliases"}],
      [leafId,{parentThreadId:workerId,agentNickname:"Read csv aliases"}],
      [slowId,{parentThreadId:workerId,agentNickname:"读取历史"}],
      [otherId,{title:"独立对话"}],
    ]);
    const routed=[];
    const enterThread=id=>{
      const app=document.querySelector("#root");
      app.dataset.ceActiveThread=id;
      app.dataset.ceRoute=id?"/local/"+id:"/";
      window.dispatchEvent(new Event("ce:route-ready"));
      workbench.sync();
    };
    window.__ceNavigate=url=>{routed.push(url);enterThread(url.split("/")[2]||"")};
    const pathNames=()=>Array.from(header.querySelectorAll(".ce-agent-path button"),b=>b.textContent);
    window.fetch=async (url,req)=>{
      if(url.includes("/session?id=")){
        const id=url.split("=")[1];
        if(id===slowId) await new Promise(resolve=>{releaseChild=resolve});
        if(id===sideId)return new Response(null,{status:404});
        return Response.json({id,workspace:"/demo",...records.get(id)});
      }
      if(url.includes("/agents?"))return Response.json({agents:[{id:sideId,title:"侧栏代理",status:"running"}]});
      if(url.endsWith("/open")){
        enterThread(JSON.parse(req.body).id);
        return Response.json({workspace:"/demo"});
      }
      if(url.endsWith("/select"))return Response.json({activeWorkspace:"/demo"});
      return savedRouteFetch(url,req);
    };
    enterThread(leafId); // Open a deep link with no prior navigation.
  `);
  await waitFor('pathNames()[0]==="解析别名"');
  assert.deepEqual(await run("pathNames()"),["解析别名","Read txt aliases","Read csv aliases"]);
  assert.equal(await run('holder.offsetWidth===0 && header.querySelector(".ce-agent-path").offsetWidth>100 && header.scrollWidth<=innerWidth'),true);
  await run('header.querySelector("[aria-current=page]").click()');
  assert.equal(await run('toggleCount'),1);
  if(process.env.CE_LAYOUT_SHOTS){
    const shot=await call("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.CE_LAYOUT_SHOTS,"agent-path.png"),Buffer.from(shot.data,"base64"));
  }
  await run('workbench.systemBack();workbench.systemBack()');
  assert.equal(await run('routed.join()===["/local/"+workerId,"/local/"+mainId].join() && !pathNames().length'),true);
  await run('enterThread(workerId);enterThread(leafId);header.querySelector(".ce-wb-ancestor").click()');
  assert.equal(await run('routed.at(-1)==="/local/"+mainId && holder.offsetWidth>0'),true);
  await run(`
    const originalBridge=window.__ceCodexMenu;
    window.__ceCodexMenu={ancestry:id=>id===sideId?{hostId:"local",parentThreadId:workerId,agentNickname:"侧栏代理"}:null};
    enterThread(sideId);
    workbench.systemBack();
    window.__ceCodexMenu=originalBridge;
    true;
  `);
  assert.equal(await run('routed.at(-1)==="/local/"+workerId'),true);
  await run('enterThread(workerId);enterThread(slowId);workbench.systemBack();releaseChild()');
  await waitFor('routed.at(-1)==="/local/"+workerId && pathNames().length===2');
  await run('enterThread(slowId);enterThread(otherId);releaseChild()');
  await waitFor('!pathNames().length');
  await run('workbench.systemBack()');
  await waitFor('routed.at(-1)==="/"');
  await run('enterThread(mainId);findTask(\'[aria-label="子代理"]\').click();findTask("#ce-tab-agents").click()');
  await waitFor('findTask("#ce-pane-agents .ce-wb-row")?.textContent.includes("侧栏代理")');
  await run('findTask("#ce-pane-agents .ce-wb-row").click()');
  await waitFor('!drawerChanged()');
  assert.deepEqual(await run("pathNames()"),["解析别名","侧栏代理"]);
  await pause(300);
  await run("workbench.systemBack()");
  await waitFor('routed.at(-1)==="/local/"+mainId && !pathNames().length');
  await run(`
    holder.querySelector("button").textContent="解析别名";
    window.__ceCodexMenu={ancestry:id=>id===mainId?{hostId:"local",parentThreadId:workerId,agentNickname:"/root"}:null};
    enterThread(workerId);
    enterThread(mainId);
    true
  `);
  await pause(150);
  assert.equal(await run('!pathNames().length && holder.offsetWidth>0 && holder.innerText==="解析别名"'),true);
  if(process.env.CE_LAYOUT_SHOTS){
    const shot=await call("Page.captureScreenshot",{format:"png"});
    fs.writeFileSync(path.join(process.env.CE_LAYOUT_SHOTS,"root-title.png"),Buffer.from(shot.data,"base64"));
  }
  await run(`
    const routeFetch=window.fetch;
    let releaseList, outputThread;
    const archived={id:"fb74f9-1234",environment:"linux-sandbox",state:"exited",exitCode:0,
      archived:true,notified:true,command:"echo ok",finishedAt:100};
    window.fetch=async (url,req={})=>{
      if(url.includes("/background-tasks?threadId=")){
        if(url.endsWith(mainId))await new Promise(done=>{releaseList=done;});
        return Response.json({tasks:url.endsWith(workerId)?[archived]:[tasks[0]]});
      }
      if(url.endsWith("/background-tasks")){
        outputThread=JSON.parse(req.body).threadId;
        return Response.json({...archived,stdout:"ok"});
      }
      return routeFetch(url,req);
    };
    findTask('[aria-label="子代理"]').click();
    findTask("#ce-tab-jobs").click();
  `);
  await waitFor("!!releaseList");
  await run("enterThread(workerId);releaseList()");
  await waitFor('taskList().textContent.includes("fb74f9")');
  assert.equal(await run('!taskList().textContent.includes("ac29581c") && findTask(".ce-wb-task-stop").hidden'),true);
  await run('showOutput()');
  await waitFor('jobDetail()?.querySelector("pre").textContent==="ok"');
  assert.equal(await run('outputThread===workerId && jobDetail().querySelector("code").textContent==="$ echo ok"'),true);
  await run('workbench.systemBack();findTask("#ce-tab-agents").click();workbench.systemBack();window.fetch=routeFetch;enterThread(mainId)');
  await waitFor('!drawerChanged()');
  await run('workbench.systemBack()');
  await waitFor('routed.at(-1)==="/"');
  assert.equal(await run('workbench.systemBack()'),"home");
  await run(`
    window.__ceCodexMenu=originalBridge;
    enterThread("");
    window.fetch=savedRouteFetch;
    window.__ceToggleOutline=savedToggle;
    delete window.__ceNavigate;
    true
  `);
  await run(`
    more.remove();
    holder.textContent="Codex";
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
  await waitFor('host.innerText.includes("正在启动浏览器") && panel.getBoundingClientRect().right<=innerWidth+1');
  assert.equal(await run("rail.parentNode.hidden && tabs.length===0"),true);
  await run('buttons[1].click(); engineState="failed"; buttons[3].click()');
  await waitFor('host.innerText.includes("浏览器启动失败")');
  await run('buttons[1].click(); engineState="ready"; buttons[3].click()');
  await waitFor('!host.hidden && !rail.parentNode.hidden && !host.innerText.includes("安装 Chromium")');
  assert.deepEqual(await run('Array.from(buttons,b=>b.textContent)'),["终端","文件","侧边聊天","浏览器"]);
  for(let i=1; i<=4; ++i) {
    await run('press("新建标签")');
    await waitFor('selected()?.dataset.tab==="B'+i+'"');
  }
  for(const width of [320,360,393,430,320]) {
    await resize(width);
    assert.equal(await run(`(()=>{
      const tab=selected().getBoundingClientRect(), box=rail.getBoundingClientRect();
      const forward=host.querySelector(".ce-b-forward");
      return selected().firstChild.offsetWidth>=34 && forward.offsetWidth>0 && forward.previousElementSibling.offsetWidth>0 &&
        rail.querySelectorAll(".ce-b-tab>button:last-child").length===4 &&
        host.querySelector(".ce-b-state").parentNode===rail.parentNode && tab.width>0 && tab.left>=box.left-1 && tab.right<=box.right+1 &&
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
  await run('press("更多")');
  const hit=await run(`(()=>{
    const r=host.querySelector("form input").getBoundingClientRect();
    const x=r.x+r.width/2,y=r.y+r.height/2;
    return {x,y,covered:document.elementFromPoint(x,y).classList.contains("ce-b-shield")};
  })()`);
  assert.equal(hit.covered,true);
  for(const type of ["mousePressed","mouseReleased"])
    await call("Input.dispatchMouseEvent",{type,x:hit.x,y:hit.y,button:"left",clickCount:1});
  await waitFor('host.querySelector(".ce-b-sheet").hidden');
  assert.equal(await run('document.activeElement===host.querySelector("form input")'),false);
  await run('press("共享")');
  assert.equal(await run('let sheet=host.querySelector(".ce-b-sheet");!sheet.hidden && sheet.scrollWidth<=sheet.clientWidth'),true);
  await run('press("当前账号全部 AI")');
  const permission=()=>run('sheet.querySelector(\'[aria-label="允许操作"]\').getAttribute("aria-pressed")');
  assert.equal(await permission(),"true");
  await run('press("允许操作")');
  assert.equal(await permission(),"false");
  await run('press("允许操作")');
  assert.equal(await permission(),"true");
  assert.equal(await run('sheet.querySelectorAll(".ce-b-toggle[aria-pressed=true]").length'),2);
  assert.equal(await run('sheet.scrollWidth<=sheet.clientWidth && !sheet.querySelector("select")'),true);
  await run('workbench.onBack();buttons[1].click()');
  await waitFor('host.hidden && !panel.querySelector(".ce-wb-file-body").hidden');
  await run('buttons[0].click()');
  await waitFor('!panel.querySelector(".ce-terminal-slot").hidden');
  await run('buttons[3].click()');
  await waitFor('!host.hidden && selected()?.dataset.tab==="B4" && rail.scrollLeft>0');
  await run(`
    const previousFetch=window.fetch, surface=host.querySelector(".ce-b-frame canvas");
    const thumb=document.createElement("canvas");
    thumb.width=360;thumb.height=800;
    const ink=thumb.getContext("2d");
    ink.fillStyle="#236642";ink.fillRect(0,0,360,800);
    const frameBytes=()=>{
      ink.fillStyle="rgb("+resizedPage.layout+",102,66)";
      ink.fillRect(0,0,2,2);
      return Uint8Array.from(atob(thumb.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
    };
    let blocked=false,drags=0,stallFrame,releaseFrame;const actions=[];
    surface.setPointerCapture=()=>{};
    const resizedPage=tabs[3];
    Object.assign(resizedPage,{width:360,height:800,layout:1,mode:"mobile",dpr:1});
    tabs[3].url="https://example.org/";
    tabs[3].grants=[{all:true,write:true}];tabs[3].writer="all";
    window.fetch=async(url,req={})=>{
      const q=JSON.parse(req.body||"{}");
      actions.push(q.action);
      if(q.action==="take")Object.assign(resizedPage,{control:"user",paused:"all",controlRevision:3,writer:null});
      if(q.action==="resume")Object.assign(resizedPage,{control:"ai",paused:null,controlRevision:4,writer:"all"});
      if(q.action==="frame"&&stallFrame){stallFrame=false;await new Promise(r=>releaseFrame=r);}
      if(q.action==="resize")Object.assign(resizedPage,{width:q.width,height:q.height,dpr:q.dpr,layout:resizedPage.layout+1});
      if(q.action==="scroll"&&q.layout===resizedPage.layout)drags++;
      if(q.action!=="frame")return previousFetch(url,req);
      if(blocked)await new Promise(r=>setTimeout(r,250));
      if(!q.binary)throw Error("binary required");
      const meta=new TextEncoder().encode(JSON.stringify({state:"ready",mime:"image/png",tabs}));
      return new Response(new Blob([meta,frameBytes()]),{headers:{"X-Frame-Meta":meta.length}});
    };
    true;
  `);
  await waitFor('surface.width===360&&surface.style.pointerEvents===""');
  assert.equal(await run('surface.getContext("2d").getImageData(0,0,1,1).data[1]'),102);
  assert.equal(await run('host.querySelector(".ce-b-footer").innerText.split("可操作").length'),2);
  for(const height of [420,812,420,812]){
    const before=await run("resizedPage.layout");
    await call("Emulation.setDeviceMetricsOverride",{width:375,height,deviceScaleFactor:1,mobile:true});
    const count=await run("drags");
    await waitFor('resizedPage.layout>'+before+' && surface.style.pointerEvents==="" && resizedPage.height===host.querySelector(".ce-b-screen").clientHeight && surface.getContext("2d").getImageData(0,0,1,1).data[0]===resizedPage.layout');
    await run('surface.onpointerdown({pointerId:1,clientX:100,clientY:170});surface.onpointermove({pointerId:1,clientX:100,clientY:105});surface.onpointercancel()');
    await waitFor("drags==="+(count+1));
  }
  await run('stallFrame=true');
  await waitFor('!!releaseFrame');
  await run('buttons[1].click();buttons[3].click()');
  await waitFor('surface.style.pointerEvents===""');
  await run('releaseFrame();Object.assign(resizedPage,{control:"ai",controlRevision:2})');
  await waitFor('host.querySelector(".ce-b-state").innerText.includes("AI 控制") && host.querySelector("form input").readOnly');
  await run('resizedPage.active={op:"snapshot",time:Date.now()};');
  await waitFor('host.querySelector(".ce-b-state").innerText.includes("AI 操作中") && host.querySelector("form input").readOnly');
  await run('actions.length=0;surface.onpointerdown({pointerId:1,clientX:100,clientY:170});surface.onpointermove({pointerId:1,clientX:100,clientY:105});surface.onpointerup({pointerId:1});press("刷新")');
  assert.equal(await run('actions.some(a=>["scroll","click","reload","input"].includes(a))'),false);
  await run(`
    const viewWidth=surface.getBoundingClientRect().width;
    actions.length=0;
    surface.onpointerdown({pointerId:1,clientX:110,clientY:200});
    surface.onpointerdown({pointerId:2,clientX:160,clientY:200});
    surface.onpointermove({pointerId:2,clientX:210,clientY:200});
    surface.onpointerup({pointerId:1});surface.onpointerup({pointerId:2});
  `);
  assert.equal(await run('Math.abs(surface.getBoundingClientRect().width-2*viewWidth)<1'),true);
  assert.equal(await run('actions.some(a=>["scroll","click","zoom","input","take","resize"].includes(a))'),false);
  await run('press("选取");surface.onpointerdown({pointerId:1,clientX:100,clientY:170});surface.onpointerup({pointerId:1})');
  await waitFor('actions.includes("pick")');
  await run('press("接手")');
  await waitFor('host.querySelector(".ce-b-state").innerText.includes("交还 AI")&&!host.querySelector("form input").readOnly');
  assert.equal(await run('Math.abs(surface.getBoundingClientRect().width-viewWidth)<1'),true);
  await run('press("交还 AI")');
  await waitFor('host.querySelector("form input").readOnly');
  assert.equal(await run('rail.children[3].lastChild.disabled'),true);
  await run('rail.children[1].lastChild.click()');
  await waitFor('rail.children.length===3&&selected().dataset.tab==="B4"&&!tabs.some(t=>t.tab==="B2")');
  await run('blocked=true;buttons[1].click();buttons[3].click()');
  assert.equal(await run('surface.width===360&&surface.style.pointerEvents==="none"'),true);
  await waitFor('surface.style.pointerEvents===""');
});
