"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const {createHash} = require("node:crypto");

function pseudonym(value) {
  return value ? createHash("sha256").update(value).digest("hex").slice(0,10) : null;
}
function value(text,key) {
  const match = new RegExp("^"+key+":\\s*(\\d+)","m").exec(text);
  return match ? Number(match[1]) : null;
}
function identify(stat) {
  // /proc/pid/stat comm may contain spaces and parentheses. Android exports USER_HZ=100.
  const fields=stat.slice(stat.lastIndexOf(")")+2).split(" ");
  const start=Number(fields[19]), ppid=Number(fields[1]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(ppid)) throw Error("Invalid proc entry");
  return {ppid,start};
}
function service(argv,known) {
  const tokens = argv.split("\0");
  const executable = path.basename(tokens[0]);
  const text = tokens.slice(0,3).join(" ");
  const plugin = text.match(/\/(?:plugins-hub|config\/plugins)\/([a-zA-Z0-9_-]+)\//)?.[1];
  const name = plugin && known.has(plugin) ? plugin : null;
  const script = ["terminal.cjs","codex-serve.cjs","automation-mcp.cjs","live-browser-mcp.mjs","mcp.mjs",
    "mcp_bridge.py","chrome-devtools-mcp"].find(n=>tokens.slice(0,3).some(t=>path.basename(t)===n));
  if (name) return {service:name+(script?" · "+script:""),version:known.get(name)};
  if (script) return {service:script};
  if (/^(chrome|chromium|chromium-browser)$/.test(executable)) {
    const subtype = tokens.find(x=>/^--type=(renderer|zygote|gpu-process|utility)$/.test(x));
    return {service:subtype?"Chromium · "+subtype.slice(7):"Chromium"};
  }
  const common=/^(?:com\.ce\.ide(?::[a-z]+)?|node|python3?|codex(?:\.elf)?|codex-code-mode-host|sh|bash|zsh|script|github-mcp-server|chrome_crashpad_handler)$/;
  if (common.test(executable) || known.has(executable)) return {service:executable,version:known.get(executable)};
  return {service:"other"};
}

function monitor({directory="/proc",uid=process.getuid(),installed=()=>new Map(),clock=Date.now}={}) {
  const calls = new Map();
  const owners = new Map();
  let prior, flight;
  function start(service,thread,workspace) {
    const key = pseudonym(thread);
    const id = service+"."+key;
    const entry = calls.get(id) || {service,thread:key,project:pseudonym(workspace),active:0,total:0};
    entry.total++;
    entry.active++;
    entry.last=clock();
    calls.set(id,entry);
    return () => { entry.last=clock();entry.active--; };
  }
  function own(child,service,thread,workspace) {
    if (!child?.pid) return;
    const info={service,thread:pseudonym(thread),project:pseudonym(workspace),last:clock()};
    owners.set(child.pid,info);
    child.once("exit",()=>{if (owners.get(child.pid)===info) owners.delete(child.pid);});
    return info;
  }
  async function sample() {
    const known = installed();
    const ids=(await fs.readdir(directory)).filter(x=>/^\d+$/.test(x));
    const now=clock();
    const uptime=Number((await fs.readFile(path.join(directory,"uptime"),"utf8").catch(()=>"unknown")).split(" ")[0]);
    const rows=[];
    const read=(pid,key)=>fs.readFile(path.join(directory,pid,key),"utf8");
    async function scan(pid) {
      try {
        const status=await read(pid,"status");
        if (value(status,"Uid")!==uid) return;
        const {ppid,start}=identify(await read(pid,"stat"));
        const [memory,argv]=await Promise.all([read(pid,"smaps_rollup").catch(()=>""),read(pid,"cmdline").catch(()=>"")]);
        if (start!==identify(await read(pid,"stat")).start || value(await read(pid,"status"),"Uid")!==uid) return;
        const age=Number.isFinite(uptime)?Math.max(0,Math.round(uptime*1000-start*10)):null;
        rows.push({pid:+pid,ppid,start,age,at:age==null?null:now-age,...service(argv,known),...owners.get(+pid),
          pss:value(memory,"Pss"),swap:value(memory,"SwapPss"),dirty:value(memory,"Private_Dirty"),
          rss:value(memory,"Rss")??value(status,"VmRSS")});
      } catch { /* Process exited or procfs denied access. */ }
    }
    while (ids.length) await Promise.all(ids.splice(0,6).map(scan));
    const current=new Set(rows.map(p=>p.pid+"-"+p.start));
    const added=prior?[...current].filter(id=>!prior.has(id)):null;
    const gone=prior?[...prior].filter(id=>!current.has(id)):null;
    prior=current;
    for (const [id,entry] of calls) if(!entry.active && now-entry.last>3600000) calls.delete(id);
    return {now,rows,added,gone,services:[...calls.values()]};
  }
  return {sample:()=>flight??=sample().finally(()=>{flight=null;}),start,own};
}
module.exports={monitor,identify,service};
