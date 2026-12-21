"use strict";
// Android ContentShell exposes DevTools on an abstract Unix socket. Only the
// path from /json/version is used. Never connect to an address supplied by a page.
const http=require("node:http"),net=require("node:net");
const WebSocket=require("./vendor/ws/lib/websocket.js");
function discover(socketPath) {
  return new Promise((resolve,reject)=>{
    const req=http.get({socketPath,path:"/json/version",headers:{Host:"localhost"},agent:false},res=>{
      let text="";
      res.setEncoding("utf8").on("data",part=>text+=part).on("error",reject).on("end",()=>{
        try {
          const {pathname}=new URL(JSON.parse(text).webSocketDebuggerUrl);
          if(!pathname.startsWith("/devtools/browser"))throw Error("Unexpected browser endpoint");
          resolve(pathname);
        }catch(e){reject(e);}
      });
    });
    req.setTimeout(3500,()=>req.destroy(Error("Engine unavailable"))).on("error",reject);
  });
}
function launch({socket,event,exit,connectPath}){
  if(!connectPath&&!/^ce_chromium_[a-f0-9]{32}$/.test(socket))throw Error("No browser surface");
  const path=connectPath||"\0"+socket;
  const pending=new Map();
  let ws,serial=0,closed=false;
  function end(){
    if(closed)return;
    closed=true;
    for(const {timer,reject} of pending.values()){clearTimeout(timer);reject(Error("Browser disconnected"));}
    pending.clear();
    exit();
  }
  const ready=discover(path).then(endpoint=>new Promise((resolve,reject)=>{
    if(closed)return reject(Error("Browser closed"));
    ws=new WebSocket("ws://localhost"+endpoint,{createConnection:()=>net.connect({path}),perMessageDeflate:false,handshakeTimeout:4000});
    ws.once("open",resolve);
    ws.on("error",reject);
    ws.on("close",()=>{reject(Error("Browser disconnected"));end();});
    ws.on("message",data=>{
      let msg;
      try{msg=JSON.parse(data);}catch{ws.terminate();return;}
      if(!msg.id)return event(msg);
      const job=pending.get(msg.id);
      if(!job)return;
      pending.delete(msg.id);clearTimeout(job.timer);
      if(msg.error)job.reject(Error(msg.error.message));
      else job.resolve(msg.result||{});
    });
  }));
  return {
    async send(method,params={},sessionId){
      await ready;
      if(closed)throw Error("Browser disconnected");
      return new Promise((resolve,reject)=>{
        const id=++serial;
        const timer=setTimeout(()=>{pending.delete(id);reject(Error(method+" timed out"));},8000);
        pending.set(id,{resolve,reject,timer});
        ws.send(JSON.stringify({method,params,sessionId,id}));
      });
    },
    async close(){ws?.terminate();end();}
  };
}
module.exports={launch};
