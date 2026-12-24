"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const source=fs.readFileSync(process.argv[2],"utf8");
const picker=source.match(/async function g2\(e,t\).*?(?=var g3=)/)[0];
const start=source.indexOf('let t=[{disabled:!1,icon:"image",id:"pick-photos"');
const end=source.indexOf("}(u);n=()=>void g2",start);
assert(start>0&&end>start);
const factory=new Function("window","e",picker+"\n"+source.slice(start,end));
const options=[],added=[];
let generation=1;
const model={labels:{addPhotos:"Add photos",filesAndFolders:"文件和文件夹"},
  supportsFileAttachments:true,executionTargetHostId:"local",
  getAttachmentGeneration:()=>generation,
  async pickFiles(request){options.push(request);return {files:["b.png","a.png"]}},
  async addPickedFiles(files,opts){added.push([files,opts.imagesOnly])},
  onFilePickerError(err){throw err}};
const actions=()=>factory({__CE_HOST_LOCALE__:"zh-CN"},model);
(async()=>{
  const [photo,file]=actions();
  assert.deepEqual(actions().map(x=>[x.label,x.icon]),[["照片","image"],["文件和文件夹","paperclip"]]);
  await photo.run();
  await file.run();
  assert.deepEqual(options,[{imagesOnly:true},{imagesOnly:false}]);
  assert.deepEqual(added,[[["b.png","a.png"],true],[["b.png","a.png"],false]]);
  const late=photo.run();
  generation++;
  await late;
  model.pickFiles=async()=>null;
  await photo.run();
  assert.equal(added.length,2);
  model.supportsFileAttachments=false;
  assert.deepEqual(actions().map(x=>x.id),["pick-photos"]);
  console.log("PASS composer photo/file actions, cancellation, generation change, image-only menu");
})().catch(e=>{console.error(e);process.exitCode=1});
