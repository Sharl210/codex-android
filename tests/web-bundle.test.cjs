"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const zlib = require("node:zlib");
const {promisify} = require("node:util");

// Exercise the host reader without starting Codex or binding a port.
const host = fs.readFileSync(path.join(__dirname, "../core/host/codex-serve.cjs"), "utf8");
const source = host.slice(host.indexOf("let pakFd = null;"), host.indexOf("// RFC-6455 Pure Node.js"));
const create = new Function("fs", "path", "process", "zlib", "gunzipAsync", "RUNTIME_DIR", "EXTENSION_DIR",
  source + "\nreturn {readPakBuffer, readPakSliceAsync, servePakAsset, close:()=>fs.closeSync(pakFd)};");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ce-pak-"));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const plain = Buffer.from("工作台");
  const zipped = zlib.gzipSync(plain);
  const pak = Buffer.concat([Buffer.from("test"), zipped]);
  const apk = path.join(dir,"base.apk");
  fs.writeFileSync(apk,Buffer.concat([Buffer.from("prefix"),pak,Buffer.from("suffix")]));
  const index = path.join(dir,"webview-index.json");
  fs.writeFileSync(index,JSON.stringify({
    text:[0,4,0,"text/plain"], "index.html":[4,zipped.length,1,"text/html"], invalid:[pak.length,1,0]
  }));
  const env = {CE_WEB_APK:apk,CE_WEB_START:"6",CE_WEB_SIZE:String(pak.length)};
  const open = options => {
    const state = {env:{...options}};
    const reader = create(fs,path,state,zlib,promisify(zlib.gunzip),dir,dir);
    t.after(reader.close);
    assert.deepEqual(state.env,{});
    return reader;
  };
  return {env,open,plain,pak,zipped,index,dir};
}

test("APK-relative assets match standalone assets for sync and HTTP reads", async t => {
  const {env,open,plain,pak,zipped,dir} = fixture(t);
  const embedded = open(env);
  fs.writeFileSync(path.join(dir,"webview-bundle.pak"),pak);
  for (const reader of [embedded,open({})]) {
    assert.equal(reader.readPakBuffer("/text").toString(),"test");
    assert.deepEqual(reader.readPakBuffer("index.html",true),plain);
    assert.equal(reader.readPakBuffer("toString"),null);
    for (const gzip of [true,false]) {
      let body;
      const res = {writeHead(status){assert.equal(status,200);},end(bytes){body=bytes;}};
      const req = {headers:{"accept-encoding":gzip?"gzip":"identity"}};
      assert.equal(await reader.servePakAsset(req,res,"/index.html"),true);
      assert.deepEqual(body,gzip?zipped:plain);
    }
    assert.throws(()=>reader.readPakBuffer("invalid"),/asset bounds/);
    await assert.rejects(reader.readPakSliceAsync(-1,1),/asset bounds/);
    await assert.rejects(reader.readPakSliceAsync(0,pak.length+1),/asset bounds/);
  }
});

test("APK reader rejects missing index and invalid file ranges", t => {
  const {open,env,index} = fixture(t);
  for(const CE_WEB_START of ["-1","2.5","bad","9007199254740992","10000"])
    assert.throws(()=>open({...env,CE_WEB_START}),/bundle bounds/);
  assert.throws(()=>open({...env,CE_WEB_SIZE:"0"}),/bundle bounds/);
  fs.unlinkSync(index);
  assert.throws(()=>open(env),/Missing WebView asset index/);
});
