"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {execFileSync} = require("node:child_process");

test("runtime packaging and host seeding exclude credentials and preserve personal copies", t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ce-seed-"));
  t.after(() => fs.rmSync(home, {recursive:true, force:true}));
  const rt = path.join(home, "runtime");
  const source = path.join(home, "source");
  const fixture = path.join(home, "fixture");
  fs.mkdirSync(fixture);
  fs.writeFileSync(path.join(fixture, "sample"), "test");
  function skill(dir, name, text) {
    const dest = path.join(dir, name);
    fs.mkdirSync(dest, {recursive:true});
    fs.writeFileSync(path.join(dest, "SKILL.md"), text);
  }
  for (const name of ["credentials","Credentials","credentials-helper","pdf"]) skill(source,name,"bundled");
  execFileSync("bash", ["-ec", "log(){ :; }; source build/phases/04-runtime.sh"], {
    cwd:path.join(__dirname, ".."),
    env:{...process.env, RT:rt, SKILLS_SRC_DIR:source, HOST_SRC_DIR:fixture,
      TOOLS_SRC_DIR:fixture, CERTS_DIR:fixture, SEED_DIR:fixture, CE_RUNTIME_CANDIDATE:""}
  });
  const staged = path.join(rt,"bundled-skills");
  assert.deepEqual(fs.readdirSync(staged).sort(),["credentials-helper","pdf"]);
  // A stale runtime can exist independently of the current APK.
  skill(staged,"credentials","old");
  const codex = path.join(home,".codex");
  const personal = path.join(codex,"skills");
  skill(personal,"credentials","mine");
  const host = fs.readFileSync(path.join(__dirname,"../core/host/codex-serve.cjs"),"utf8");
  const seed = Function("fs","path","HOME_DIR","CODEX_DIR","RUNTIME_DIR",
    host.slice(host.indexOf("  const bundledSkillsRoot ="),host.indexOf("\n}\n\nfunction readWorkspacesRegistry")));
  for (let i=0;i<2;i++) seed(fs,path,home,codex,rt);
  assert.equal(fs.readFileSync(path.join(personal,"credentials/SKILL.md"),"utf8"),"mine");
  assert.deepEqual(fs.readdirSync(path.join(home,".agents/skills")).sort(),["credentials-helper","pdf"]);
  assert.equal(fs.readFileSync(path.join(personal,"pdf/SKILL.md"),"utf8"),"bundled");
});
