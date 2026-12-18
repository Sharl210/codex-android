'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const efforts = ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function check(ok, message) {
  if (!ok) throw new Error(message);
}

function nextDay(task, now) {
  const [hours, minutes] = task.time.split(':').map(Number);
  const date = new Date(now);
  date.setHours(hours, minutes, 0, 0);
  while (date.getTime() <= now || !task.days.includes(date.getDay())) {
    date.setDate(date.getDate() + 1);
    date.setHours(hours, minutes, 0, 0);
  }
  return date.getTime();
}

function nextAfter(t, now) {
  if (t.days.length) return nextDay(t, now);
  if (!t.minutes) return null;
  const step = t.minutes * 60000;
  return t.next + (1 + Math.floor((now - t.next) / step)) * step;
}

function normalize(t) {
  const {last, result = ''} = t;
  const state = t.state === 'running' ? 'interrupted' : t.state;
  const runs = t.runs || (last ? [{last, state, result}] : []);
  if (t.runs && t.state === 'running') runs.unshift({last, state, result:'服务中断'});
  return {name:t.prompt.split('\n')[0], threadId:null, model:'', effort:'', days:[], time:'',
    ...t, state, runs};
}

module.exports = function automations({ storage, binary, workspace, allowed, projects, session }) {
  const file = path.join(storage, 'automations.json');
  let tasks = [];
  let running = null;
  let unavailable = false;
  try {
    if (fs.existsSync(file)) tasks = JSON.parse(fs.readFileSync(file, 'utf8')).map(normalize);
  } catch (e) {
    console.error('[schedule] Cannot load task store', e.code);
    unavailable = true;
  }

  function commit(next) {
    const tmp = file + '.' + randomUUID();
    try {
      fs.writeFileSync(tmp, JSON.stringify(next), {flag:'wx', mode:0o600});
      fs.renameSync(tmp, file);
      tasks = next;
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch {}
      throw Error('保存失败，请检查存储空间');
    }
  }

  function change(id, patch) {
    commit(tasks.map(t => t.id === id ? {...t, ...patch} : t));
  }

  function project(p) {
    check(typeof p === 'string' && path.isAbsolute(p), '请选择项目路径');
    let cwd;
    try { cwd = fs.realpathSync(p); } catch {}
    check(cwd && allowed(cwd) && fs.statSync(cwd).isDirectory(), '项目不可用，请重新选择');
    return cwd;
  }

  async function configure(body, old) {
    const t = {...old, ...body};
    const threadId = t.threadId || null;
    let cwd = t.cwd || workspace();
    if (threadId) {
      check(typeof threadId === 'string' && idPattern.test(threadId), '请打开需要跟进的对话');
      const chat = await session(threadId);
      check(chat?.workspace && !chat.isSubagent, '无法关联这条对话，请使用已保存的主对话');
      cwd = chat.workspace;
    }
    cwd = project(cwd);
    const name = t.name?.trim();
    const prompt = t.prompt?.trim();
    const model = t.model?.trim() || '';
    const effort = t.effort || '';
    const days = t.days || [];
    const minutes = t.minutes ?? 0;
    const time = t.time || '';
    const enabled = t.enabled ?? true;
    let next = t.next;
    const now = Date.now();
    check(name && prompt, '请填写名称和任务指令');
    check(!model.startsWith('-') && !/\s|\0/.test(model) && efforts.includes(effort), '请检查模型及推理强度');
    check(Array.isArray(days) && days.every(d => Number.isInteger(d) && d >= 0 && d <= 6), '请选择重复日期');
    check(typeof enabled === 'boolean' && Number.isSafeInteger(minutes) && minutes >= 0, '请检查执行间隔和启用状态');
    if (days.length) {
      check(!minutes && /^([01]\d|2[0-3]):[0-5]\d$/.test(time), '请使用当地时间 HH:mm，不要同时指定间隔');
      next = nextDay({days, time}, now);
    } else {
      if (minutes && !Object.hasOwn(body, 'next') && (!old?.next || old.minutes !== minutes || old.days.length)) {
        next = now + minutes * 60000;
      }
      check(Number.isSafeInteger(next) && next > now && Number.isFinite(+new Date(next + 60000 * minutes)),
        '首次运行时间必须在未来');
    }
    return {name, prompt, cwd, threadId, model, effort, enabled, next, minutes, days, time};
  }

  const history = path.join(storage, 'run-history');
  const logPath = id => {
    check(idPattern.test(id), '任务 ID 无效');
    return path.join(history, id + '.jsonl');
  };
  async function readRuns(task) {
    const runs = [];
    try {
      if (!fs.existsSync(logPath(task.id))) return task.runs;
      const lines = require('node:readline').createInterface({
        input:fs.createReadStream(logPath(task.id)), crlfDelay:Infinity
      });
      for await (const line of lines) {
        try { runs.push(JSON.parse(line)); } catch {}
      }
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    return [...runs.reverse(), ...task.runs];
  }

  function run(task, manual) {
    check(!running, '已有任务正在运行，请稍后再试');
    const now = Date.now();
    const next = manual ? task.next : nextAfter(task, now);
    change(task.id, {last:now, state:'running', next, result:'', enabled:task.enabled && !!next});
    const ticket = {id:task.id};
    running = ticket;
    let diagnostic = '';
    function finish(ok, reason) {
      if (running !== ticket) return;
      running = null;
      const state = ticket.stopped ? 'interrupted' : ok ? 'done' : 'failed';
      let result = ticket.stopped ? '已手动停止' : diagnostic || reason;
      if (ok && !ticket.stopped) {
        try { result = fs.readFileSync(ticket.output,'utf8').trim(); }
        catch { result = '无法读取本次输出'; }
      }
      if (ticket.output) try { fs.unlinkSync(ticket.output); } catch {}
      const record = {last:now, finished:Date.now(), state, result};
      try {
        fs.appendFileSync(logPath(task.id), JSON.stringify(record) + '\n', {mode:0o600});
      } catch {
        try { change(task.id, {state,runs:[record,...task.runs]}); }
        catch { unavailable = true; }
        return;
      }
      try { change(task.id, {state}); } catch { unavailable = true; }
    }
    try {
      fs.mkdirSync(history,{recursive:true,mode:0o700});
      const cwd = project(task.cwd);
      check(cwd === task.cwd, '项目路径已变化');
      ticket.output = path.join(history,randomUUID()+'.out');
      const args = ['exec','--skip-git-repo-check','--sandbox','read-only',
        '--output-last-message',ticket.output,
        '-c','mcp_servers.android_automations.enabled=false','-c','mcp_servers.android_terminal.enabled=false'];
      if (task.model) args.push('--model',task.model);
      if (task.effort) args.push('-c','model_reasoning_effort=' + JSON.stringify(task.effort));
      if (task.threadId) args.push('resume', task.threadId);
      else args.push('--ephemeral');
      args.push('-');
      const child = ticket.child = spawn(binary, args, {cwd, stdio:['pipe','ignore','pipe']});
      child.stderr.setEncoding('utf8').on('data', text => {
        if (/bwrap|sandbox denied|operation not permitted/i.test(text)) diagnostic = '设备不支持这次只读操作';
        else if (/unauthorized|not logged in|invalid api key/i.test(text)) diagnostic = '请检查登录状态';
        else if (/rate limit|quota exceeded/i.test(text)) diagnostic = '请求受限，请检查账号额度';
      });
      child.on('error', () => finish(false, '无法启动 Codex'));
      child.on('close', code => finish(code === 0, '执行失败，请检查账号、模型和项目权限（' + code + '）'));
      child.stdin.on('error', () => child.kill());
      child.stdin.end(task.prompt);
    } catch { finish(false, '无法运行，请检查项目路径'); }
  }

  setInterval(() => {
    if (unavailable || running) return;
    const due = tasks.filter(t => t.enabled && t.next && t.next <= Date.now())
      .sort((a,b) => a.next - b.next)[0];
    if (due) {
      try { run(due, false); } catch { unavailable = true; }
    }
  }, 15000).unref();

  async function handle(body, agent = false) {
    try {
      check(!unavailable, '任务存储不可用');
      const action = body?.action || 'list';
      const task = tasks.find(t => t.id === body?.id);
      let id = task?.id;
      if (action === 'create' || action === 'update') {
        const editing = action === 'update';
        check(!editing || task, '任务已不存在');
        const fields = await configure(body, editing ? task : null);
        if (editing) {
          check(tasks.includes(task) && task.state !== 'running', '任务运行中或已变化，请刷新');
          change(id, {...fields, state:task.next ? task.state : 'ready'});
        } else {
          id = randomUUID();
          commit([...tasks,{id, ...fields, state:'ready',runs:[]}]);
        }
      } else if (action !== 'list') {
        check(task, '找不到任务，请先获取任务列表');
        if (action === 'run') run(task,true);
        else if (action === 'cancel') {
          check(running?.id === id && running.child, '任务未运行');
          running.stopped = true;
          running.child.kill('SIGKILL');
        }
        else if (action === 'pause') change(id,{enabled:false});
        else if (action === 'resume') {
          check(task.next, '单次任务已结束，请重新选择执行时间');
          const now = Date.now();
          const next = task.next > now ? task.next : nextAfter(task,now);
          check(next, '单次任务已过期，请编辑运行时间');
          change(id,{enabled:true,next});
        } else if (action === 'remove') {
          check(task.state !== 'running', '请等待当前运行结束再删除');
          commit(tasks.filter(t => t !== task));
          try { fs.unlinkSync(logPath(id)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        } else check(action === 'view','不支持的操作');
      }
      const info = {cwd:workspace(), projects:[...new Set([workspace(), ...projects()])],
        localTime:new Date().toString(), timeZone:process.env.TZ};
      if (action === 'view') return {...task, runs:await readRuns(task)};
      if (!agent) return {...info, tasks:tasks.map(({runs,result,...summary}) => summary)};
      if (action === 'remove') return {removed:id};
      if (action === 'list') return {...info, tasks:tasks.map(({runs,result,...summary}) => summary)};
      const updated = tasks.find(t => t.id === id);
      const {runs, result, ...summary} = updated;
      return summary;
    } catch (e) { return {error:e.message}; }
  }

  // On-device MCP processes use the app-private directory, not a network listener.
  const socketPath = path.join(storage,'tasks.sock');
  if (fs.existsSync(socketPath) && fs.lstatSync(socketPath).isSocket()) fs.unlinkSync(socketPath);
  const server = net.createServer({allowHalfOpen:true}, socket => {
    let request = '';
    socket.setEncoding('utf8');
    socket.on('error', () => socket.destroy());
    socket.on('data', chunk => { request += chunk; });
    socket.on('end', async () => {
      try { socket.end(JSON.stringify(await handle(JSON.parse(request),true))); }
      catch { socket.end(JSON.stringify({error:'无效的自动化请求'})); }
    });
  });
  server.on('error', e => console.error('[schedule] MCP unavailable',e.code));
  server.listen(socketPath);
  return handle;
};
