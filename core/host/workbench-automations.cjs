'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

module.exports = function automations({ storage, binary, workspace, allowed }) {
  const file = path.join(storage, 'automations.json');
  let tasks = [];
  let running = null;
  let unavailable = false;
  try {
    if (fs.existsSync(file)) {
      tasks = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(tasks)) throw Error('Invalid schedule');
      for (const task of tasks) {
        if (task.state === 'running') task.state = 'interrupted';
      }
    }
  } catch {
    unavailable = true;
  }

  function commit(next) {
    fs.mkdirSync(storage, {recursive:true, mode:0o700});
    const tmp = file + '.' + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(next), {flag:'wx', mode:0o600});
    fs.renameSync(tmp, file);
    tasks = next;
  }

  function change(id, patch) {
    commit(tasks.map(t => t.id === id ? {...t, ...patch} : t));
  }

  function run(task) {
    if (running) throw Error('busy');
    const now = Date.now();
    const next = task.minutes ? now + task.minutes * 60000 : null;
    change(task.id, {last:now, state:'running', next, result:'',
      enabled:task.enabled && !!next});
    running = task.id;
    let output = '';
    function finish(ok, reason) {
      if (running !== task.id) return;
      running = null;
      try {
        change(task.id, {state:ok ? 'done' : 'failed', result:output.trim() || reason});
      } catch { unavailable = true; }
    }
    try {
      const cwd = fs.realpathSync(task.cwd);
      if (!allowed(cwd) || cwd !== task.cwd) throw Error('Workspace unavailable');
      const child = spawn(binary, ['exec', '--ephemeral', '--skip-git-repo-check',
        '--sandbox', 'read-only', '-'], {cwd, stdio:['pipe','pipe','ignore']});
      child.stdout.setEncoding('utf8').on('data', data => { output += data; });
      child.on('error', () => finish(false, '无法启动 Codex'));
      child.on('close', code => finish(code === 0, code === 0 ? '' : '执行失败，请检查登录状态与项目权限'));
      child.stdin.on('error', () => child.kill());
      child.stdin.end(task.prompt);
    } catch { finish(false, '项目不可用'); }
  }

  setInterval(() => {
    if (unavailable || running) return;
    const due = tasks.filter(t => t.enabled && t.next && t.next <= Date.now())
      .sort((a,b) => a.next - b.next)[0];
    if (due) {
      try { run(due); } catch { unavailable = true; }
    }
  }, 15000).unref();

  return function handle(body) {
    if (unavailable) return {error:'任务存储不可用'};
    if (body) {
      const task = tasks.find(t => t.id === body.id);
      if (body.action === 'create') {
        const cwd = fs.realpathSync(workspace());
        const {minutes, prompt, next} = body;
        if (!allowed(cwd) || cwd !== body.cwd || typeof prompt !== 'string' || !prompt.trim()
            || !Number.isSafeInteger(next) || next <= Date.now()
            || !Number.isSafeInteger(minutes) || minutes < 0
            || !Number.isSafeInteger(next + minutes * 60000)) return {error:'请核对项目、时间和任务内容'};
        commit([...tasks, {id:randomUUID(), cwd, prompt:prompt.trim(), minutes,
          next, enabled:true, state:'ready'}]);
      } else if (!task) return {error:'任务已不存在'};
      else if (body.action === 'run') {
        if (running) return {error:'已有任务正在运行'};
        run(task);
      } else if (body.action === 'toggle' && task.next) {
        change(task.id, {enabled:!task.enabled});
      } else if (body.action === 'remove' && task.id !== running) {
        commit(tasks.filter(t => t !== task));
      } else return {error:'当前无法操作'};
    }
    return {tasks, cwd:fs.realpathSync(workspace())};
  };
};
