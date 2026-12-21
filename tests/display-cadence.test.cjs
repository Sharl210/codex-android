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

test("240 Hz simulated presentation: distinct browser pixels and terminal positions", {
  skip: !process.env.CHROME || !process.env.CE_PLUGIN_TEST, timeout: 65000
}, async t => {
  const {launch} = require(path.resolve(process.env.CE_PLUGIN_TEST, "pipe.cjs"));
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "ce-cadence-"));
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
  // Use a real clock and never replay missed deadlines. MessageChannel lets
  // compositor and decoder tasks run between deadlines without timer clamping.
  function at240(sample){
    return new Promise((resolve,reject)=>{
      const ch=new MessageChannel(),begin=performance.now(),step=1000/240;
      let last=0,sampled=0;
      function finish(){ch.port1.close();ch.port2.close();}
      ch.port1.onmessage=()=>{
        try{
          const due=Math.min(240,Math.floor((performance.now()-begin)/step));
          if(due>last){sample(due,last);last=due;sampled++;}
          if(last===240){
            finish();resolve({sampled,ms:Math.round(performance.now()-begin)});
          }else ch.port2.postMessage(1);
        }catch(error){finish();reject(error);}
      };
      ch.port2.postMessage(1);
    });
  }
  // Only the vsync clock and content source are synthetic. The browser still
  // decodes bytes and presents through the production canvas and history view.
  await call("Page.navigate",{url:pathToFileURL(path.join(web,"terminal/index.html")).href});
  await waitFor("document.readyState==='complete' && !!document.querySelector('.xterm')");
  await run(`
    const channel=new MessageChannel(), packets=[];
    channel.port1.onmessage=e=>packets.push(JSON.parse(e.data));
    const emit=(type,data)=>channel.port1.postMessage(JSON.stringify({type,data}));
    window.postMessage("ce-terminal","*",[channel.port2]);
    emit("config",{locale:"zh",theme:"light",workspace:"/demo",status:""});
    emit("reset",1);emit("tabs",[[1,true,false,"local",true,false,false,"",false,0,false,true,0,"ai",1]]);
    emit("active",true);
  `);
  await waitFor("packets.some(p=>p.type==='resize')");
  await run('emit("output",btoa(Array.from({length:700},(_,i)=>"row "+i+"\\r\\n").join("")))');
  await waitFor("packets.some(p=>p.type==='rendered')");
  const history=await run(`(async()=>{
    const clock=${at240};
    const scroll=document.querySelector("#history-scroll"),paper=document.querySelector("#paper");
    const offset=scroll.scrollTop,seen=new Set();
    function position(frame){
      scroll.scrollTop=offset-frame*20;
      scroll.dispatchEvent(new Event("scroll"));
      const y=scroll.getBoundingClientRect().top+10;
      const row=Array.from(paper.children).find(e=>{
        const r=e.getBoundingClientRect();return r.top<=y&&r.bottom>y;
      });
      if(!row||paper.hidden)throw Error("blank terminal at tick "+frame);
      return row.textContent.trim()+"/"+row.getBoundingClientRect().top.toFixed(1);
    }
    for(let frame=1;frame<=240;frame++)seen.add(position(frame));
    const timed=new Set();
    const fixed=await clock(frame=>timed.add(position(frame)));
    return {fixed,distinct:timed.size,positions:seen.size,input:packets.filter(p=>p.type==="input").length};
  })()`);
  assert.equal(history.positions,240);
  assert.equal(history.input,0);
  assert.ok(history.distinct>0&&history.distinct===history.fixed.sampled);

  for(const delay of [300,0,1000,3000]){
    await run(`packets.length=0;emit("reset",${delay+2});
      emit("active",true);emit("tabs",[[${delay+2},true,false,"SSH",true,false,false,"",true,0,true,true,0,"manual",1]]);
      emit("output",btoa(Array.from({length:80},(_,i)=>"\\x1b[31mline "+i+"\\x1b[0m\\r\\n").join("")))`);
    await waitFor("packets.some(p=>p.type==='rendered')");
    const result=await run(`(async()=>{
      const sc=document.querySelector("#history-scroll"),paper=document.querySelector("#paper");
      const go=y=>{sc.scrollTop=y;sc.dispatchEvent(new Event("scroll"));};
      const visible=()=>{
        const v=sc.getBoundingClientRect();
        const rows=Array.from(paper.children).filter(row=>{
          const r=row.getBoundingClientRect();return r.bottom>v.top&&r.top<v.bottom&&row.textContent.trim();
        });
        return {count:rows.length,first:rows[0]?.textContent,top:rows[0]?.getBoundingClientRect().top};
      };
      const pause=n=>new Promise(r=>setTimeout(r,n));
      go(sc.scrollTop-90);go(0);
      await pause(${delay});
      const waiting=visible(),request=packets.find(p=>p.type==="scrollback")?.request;
      if(${delay}===1000)go(47);
      const before=visible();
      emit("scrollback",{request,offset:0,size:30,pane:"sample",rows:${delay}===3000?[]:Array.from({length:30},(_,i)=>"old "+i)});
      await pause(70);
      const after=visible();
      emit("scrollback",{request:request-1,offset:0,size:50,pane:"stale",rows:["stale"]});
      await pause(25);
      if(visible().first!==after.first||paper.textContent.includes("stale"))throw Error("stale history");
      return {waiting,before,after,request,input:packets.some(p=>p.type==="input"||p.type==="keyboard")};
    })()`);
    console.log("SSH",delay,result.waiting.count,result.before.top,result.after.top);
    assert.ok(result.waiting.count>0&&result.after.count>0&&result.request!=null);
    assert.equal(result.after.first,result.before.first);
    assert.ok(Math.abs(result.after.top-result.before.top)<=1);
    assert.equal(result.input,false);
  }

  const server=require("node:http").createServer((req,res)=>{
    res.setHeader("Content-Type","text/html");
    res.end('<meta name="viewport" content="width=device-width"><style>.ce-b-screen{position:absolute;inset:0;width:375px;height:812px}</style><main><section></section></main>');
  });
  server.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  await call("Page.navigate",{url:"http://127.0.0.1:"+server.address().port});
  await waitFor("!!document.querySelector('section')");
  await run(read("__ce_browser.js"));
  const result=await run(`(async()=>{
    const clock=${at240};
    const host=document.querySelector("section"),queue=new Map(),errors=[];
    let now=0,token=0,transport,requested=0,drawn=0;
    window.__ceDisplayHz=240;
    window.requestAnimationFrame=fn=>{queue.set(++token,fn);return token;};
    window.cancelAnimationFrame=id=>queue.delete(id);
    function tick(){
      now+=1000/240;
      const jobs=[...queue.values()];queue.clear();
      for(const job of jobs)job(now);
    }
    const wait=()=>new Promise(resolve=>setTimeout(resolve,10));
    window.WebSocket=class{
      readyState=1;
      send(payload){
        const m=JSON.parse(payload);
        if(m.action==="frame"){transport=this;requested=m.refreshHz;}
      }
      close(){this.readyState=3;}
    };
    const source=document.createElement("canvas");
    source.width=375;source.height=812;
    const ink=source.getContext("2d");
    function encode(id){
      // A grayscale 8-bit barcode remains unambiguous after JPEG compression.
      ink.fillStyle="#eee";ink.fillRect(0,0,375,812);
      for(let i=0;i<8;i++){
        ink.fillStyle=(id>>i)&1?"white":"black";ink.fillRect(i*16,0,16,32);
      }
      ink.fillStyle="#070";ink.fillRect(id,320,64,64);
      return new Promise(resolve=>source.toBlob(resolve,"image/jpeg",0.91));
    }
    const first=await encode(0);
    let still=first;
    const tab={tab:"B1",layout:1,version:"doc",width:375,height:812,dpr:1,url:location.href,grants:[],title:"demo"};
    const app=__ceBrowser({host,panel:host.parentElement,locale:"zh",sessions:()=>[],thread:()=>null,
      notify:s=>errors.push(s),api:async(_,q)=>({state:"ready",tabs:[tab],image:q.action==="frame"?still:undefined})});
    app.visible(true);
    const display=host.querySelector("canvas");
    for(let i=0;i<100&&!transport;i++){for(let j=0;j<10;j++)tick();await wait();}
    if(!transport)throw Error("animation stream never started");
    const ctx=display.getContext("2d"),seen=new Set(),start=now,real=performance.now();
    const read=(data=ctx.getImageData(0,8,128,1).data)=>{
      let id=0;
      for(let i=0;i<8;i++)if(data[(i*16+8)*4]>128)id|=1<<i;
      return id;
    };
    const deliver=async bytes=>{
      transport.onmessage({data:bytes});
      // Advance virtual time only after the decoder is ready. Wall time is
      // reported separately and is not a claim about physical display FPS.
      const deadline=performance.now()+1200;
      while(!queue.size){
        if(performance.now()>deadline)throw Error("decode stalled "+drawn);
        await new Promise(resolve=>{const ch=new MessageChannel();
          ch.port1.onmessage=()=>{ch.port1.close();ch.port2.close();resolve();};ch.port2.postMessage(1);});
      }
    };
    const frames=[];
    for(let i=1;i<=240;i++){
      const bytes=await (await encode(i)).arrayBuffer();
      frames.push(bytes);
      await deliver(bytes);
      tick();
      const value=read();
      if(value!==i)throw Error("wrong canvas pixel "+value+" at tick "+i);
      seen.add(value);drawn++;
    }
    const elapsed=now-start,wallMs=performance.now()-real;
    // A separate real-time run uses a fresh source image every 4.17 ms.
    // Do not wait for decodes or replay missed display opportunities.
    await deliver(await first.arrayBuffer());tick();
    // Capture only the barcode at each deadline. Synchronous GPU readback
    // at 240 Hz would stall the very presentation path we are measuring.
    const trace=document.createElement("canvas"),samples=[];
    trace.width=128;trace.height=240;
    const inkTrace=trace.getContext("2d");
    transport.onmessage({data:frames[0]});
    const fixed=await clock((due,sent)=>{
      now+=(due-sent-1)*1000/240;tick();
      if(due<240)transport.onmessage({data:frames[due]});
      inkTrace.drawImage(display,0,8,128,1,0,due-1,128,1);
      samples.push([due,sent]);
    });
    const pixels=inkTrace.getImageData(0,0,128,240).data;
    let last=0,distinct=0,onTime=0;
    for(const [due,sent] of samples){
      const pixel=read(pixels.subarray((due-1)*512,due*512));
      if(pixel<last||pixel>sent+1)throw Error("frame order "+last+" -> "+pixel);
      if(pixel!==last)distinct++;
      if(pixel===due)onTime++;
      last=pixel;
    }
    Object.assign(fixed,{distinct,onTime,missed:240-onTime});
    // When motion stops, release the live stream. A new still of the same
    // size, but different pixels, should wake it even without a gesture.
    const old=transport,updated=await encode(7);
    const length=Math.max(first.size,updated.size);
    const pad=image=>new Blob([image,new Uint8Array(length-image.size)],{type:image.type});
    still=pad(first);
    async function until(check){
      const end=performance.now()+3500;
      while(!check()){
        if(performance.now()>end)throw Error("timeout: "+check);
        await wait();tick();
      }
    }
    await until(()=>old.readyState===3&&read()===0);
    window.ImageDecoder=undefined;
    still=pad(updated);
    await until(()=>transport!==old&&read()===7);
    await deliver(frames[1]);tick();
    const beforeHide=read();
    if(beforeHide!==2)throw Error("compatibility decode failed");
    await deliver(await first.arrayBuffer());
    app.visible(false);tick();
    return {requested,elapsed:Math.round(elapsed),wallMs:Math.round(wallMs),drawn,unique:seen.size,
      fixed,stale:read()!==beforeHide,closed:transport.readyState===3,errors};
  })()`);
  const {wallMs,fixed,...counts}=result;
  console.log("240 fixed deadlines",fixed);
  assert.ok(fixed.distinct>0&&fixed.distinct<=fixed.sampled&&fixed.sampled<=240);
  assert.ok(fixed.onTime<=fixed.distinct&&fixed.onTime+fixed.missed===240);
  console.log("240 simulated ticks",counts,history,"browser fixture wall ms",wallMs);
  assert.deepEqual(counts,{requested:240,elapsed:1000,drawn:240,unique:240,stale:false,closed:true,errors:[]});
});
