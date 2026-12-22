"use strict";
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");

function parse(argv) {
  const [direction, first, second] = argv;
  if (direction === "status" && first && argv.length === 2) return {id:first};
  if (!["import","export"].includes(direction) || !first || !second || argv.length !== 3)
    throw Error("ce-sandbox import DEVICE LINUX | export LINUX DEVICE | status ID");
  const [device,linux] = direction === "import" ? [first,second] : [second,first];
  if (!linux.startsWith("/")) throw Error("请使用 Linux 绝对路径");
  const file = path.resolve(device);
  return {direction,device:path.join(fs.realpathSync(path.dirname(file)),path.basename(file)),linux};
}
function send(request) {
  const uid=fs.statSync(path.resolve(__dirname,"../..")).uid;
  const body=Buffer.from(JSON.stringify(request));
  const prefix=Buffer.alloc(4);
  prefix.writeUInt32BE(body.length);
  const socket=net.connect("\0ce-transfers-"+uid,()=>socket.write(Buffer.concat([prefix,body])));
  socket.setTimeout(12000,()=>socket.destroy(Error("传输服务超时，请先查看传输列表")));
  const chunks=[];
  socket.on("data",chunk=>chunks.push(chunk));
  socket.on("error",error=>{process.exitCode=1;console.error(error.message);});
  socket.on("end",()=>{
    try {
      const result=JSON.parse(Buffer.concat(chunks).toString());
      if(result.error)process.exitCode=1;
      console.log(JSON.stringify(result));
    }catch{process.exitCode=1;console.error("无法查询传输队列");}
  });
}
if(require.main===module){
  try{send(parse(process.argv.slice(2)));}
  catch(error){process.exitCode=1;console.error(error.message);}
}
module.exports={parse};
