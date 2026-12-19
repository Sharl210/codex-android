'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');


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

// exec resume forwards model and effort, but a saved tier can override its
// launch flags. The pinned app-server exposes a real per-turn speed override.
function resumeChat(task, ticket, busy) {
  const {child} = ticket;
  const {threadId, cwd} = task;
  const send = message => child.stdin.write(JSON.stringify(message) + '\n');
  const request = (id,method,params) => send({id, method, params});
  let phase = 1;
  let turnId;
  let answer = '';
  const guard = setTimeout(() => stop('连接本地会话超时，请确认会话可用'), 90000);
  function stop(error) {
    if (!phase) return;
    phase = 0;
    clearTimeout(guard);
    ticket.error = error;
    if (!error) ticket.answer = answer;
    child.stdin.end();
    // Allow the server to flush the rollout before releasing the scheduler.
    const kill = setTimeout(() => child.kill('SIGKILL'), 10000);
    child.once('close', () => clearTimeout(kill));
  }
  ticket.conflict = () => {
    if (phase === 4) request(4,'turn/interrupt',{threadId,turnId});
    stop('对话有新的交互，请稍后重试');
  };
  child.once('close', () => clearTimeout(guard));
  const lines = require('node:readline').createInterface({input:child.stdout, crlfDelay:Infinity});
  lines.on('error', () => stop('无法读取本地会话回复'));
  lines.on('line', line => {
    if (!phase || ticket.stopped) return;
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.method && message.id != null) {
      // Unattended tasks may not approve tool calls, supply secrets or answer questions.
      send({id:message.id,error:{code:-32601,message:'Interactive request unavailable'}});
      return;
    }
    if (message.id === phase && phase < 4) {
      const result = message.result;
      if (message.error || !result) {
        stop(['','无法连接本地服务','无法续接主对话，请确认会话仍存在','请求被拒绝，请检查模型和权限'][phase]);
        return;
      }
      if (busy()) return ticket.conflict();
      if (phase === 1) {
        send({method:'initialized',params:{}});
        phase = 2;
        request(2,'thread/resume',{threadId,cwd,excludeTurns:true,sandbox:'read-only',
          approvalPolicy:'never',model:task.model || undefined,
          config:task.effort ? {model_reasoning_effort:task.effort} : undefined});
      } else if (phase === 2) {
        if (result.thread?.id !== threadId || result.thread.ephemeral ||
            result.thread.status?.type === 'active') return stop('请确认对话已保存且空闲');
        if (result.sandbox?.type !== 'readOnly' || result.sandbox.networkAccess ||
            result.approvalPolicy !== 'never') return stop('无法以只读模式续接对话');
        phase = 3;
        request(3,'turn/start',{threadId,input:[{type:'text',text:task.prompt}],
          model:task.model || undefined,effort:task.effort || undefined,
          serviceTierForTurn:task.serviceTier || undefined,approvalPolicy:'never',
          sandboxPolicy:{type:'readOnly',networkAccess:false}});
      } else {
        turnId = result.turn?.id;
        if (!turnId) return stop('未获得本轮回复标识');
        phase = 4;
        clearTimeout(guard);
      }
      return;
    }
    const p = message.params;
    if (phase !== 4 || p?.threadId !== threadId) return;
    if (message.method === 'item/completed' && p.turnId === turnId &&
        p.item?.type === 'agentMessage' && p.item.text) answer = p.item.text;
    if (message.method === 'turn/completed' && p.turn?.id === turnId) {
      if (p.turn.status !== 'completed') return stop('本轮未完成，请查看主对话');
      if (!answer) answer = p.turn.items?.filter(i => i.type === 'agentMessage').at(-1)?.text;
      stop(answer ? '' : '未获取到回复，请查看主对话');
    }
  });
  request(1,'initialize',{clientInfo:{name:'codex_android_scheduler',version:'1.0.0'}});
}

module.exports = function automations({ storage, binary, workspace, allowed, projects, session, allSessions }) {
  const activeChats = new Set();
  const busy = task => task.threadId && activeChats.has(task.threadId);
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

  // A stale marker expires independently of the core and never contains chat text.
  const marker = path.join(storage,'active-task');
  const previous = (()=>{ try { return fs.statSync(marker).mtimeMs; } catch { return 0; } })();
  let heartbeat;
  function activity() {
    const active = !!running || activeChats.size>0;
    try {
      if (active) fs.writeFileSync(marker,'1',{mode:0o600});
      else fs.rmSync(marker,{force:true});
    } catch (e) { console.warn('[schedule] activity marker',e.code); }
    if (active && !heartbeat) heartbeat=setInterval(activity,30000).unref();
    if (!active && heartbeat) { clearInterval(heartbeat); heartbeat=null; }
  }
  activity();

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
    const threadId = typeof t.threadId === 'string' ? t.threadId.toLowerCase() : t.threadId || null;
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
    const serviceTier = t.serviceTier || '';
    check(['','default','fast'].includes(serviceTier), '请重新选择速度');
    const days = t.days || [];
    const minutes = t.minutes ?? 0;
    const time = t.time || '';
    const enabled = t.enabled ?? true;
    let next = t.next;
    const now = Date.now();
    check(name && prompt, '请填写名称和任务指令');
    check(!model.startsWith('-') && !/\s|\0/.test(model) && typeof effort === 'string' && /^[a-z0-9_-]*$/i.test(effort), '请检查模型及推理强度');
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
    return {name, prompt, cwd, threadId, model, effort, serviceTier, enabled, next,
      minutes, days, time, timeZone:process.env.TZ};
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
    check(!busy(task), '目标对话正在回复，请稍后再试');
    const now = Date.now();
    const due = task.enabled && task.next && task.next <= now;
    const next = manual && !due ? task.next : nextAfter(task, now);
    change(task.id, {last:now, state:'running', next, result:'', enabled:task.enabled && !!next});
    const ticket = {id:task.id,threadId:task.threadId};
    running = ticket;
    activity();
    let diagnostic = '';
    function finish(ok, reason) {
      if (running !== ticket) return;
      running = null;
      activity();
      const state = ticket.stopped ? 'interrupted' : ok ? 'done' : 'failed';
      let result = ticket.stopped ? '已手动停止' : ticket.answer || ticket.error || diagnostic || reason;
      if (ok && !ticket.stopped && ticket.output) {
        try { result = fs.readFileSync(ticket.output,'utf8').trim(); }
        catch { result = '无法读取本次输出'; }
      }
      if (ticket.output) try { fs.unlinkSync(ticket.output); } catch {}
      const record = {last:now, finished:Date.now(), state, result};
      const patch = {state};
      const current = tasks.find(t => t.id === task.id);
      // Coalesce elapsed slots during a long run. Do not launch an immediate
      // second copy just because the clock or alarm advanced while busy.
      if (current?.enabled && current.next && current.next <= record.finished) {
        patch.next = nextAfter(current,record.finished);
        patch.enabled = !!patch.next;
      }
      try {
        fs.appendFileSync(logPath(task.id), JSON.stringify(record) + '\n', {mode:0o600});
      } catch {
        patch.runs = [record,...task.runs];
      }
      try { change(task.id, patch); } catch { unavailable = true; }
      setImmediate(tick);
    }
    try {
      fs.mkdirSync(history,{recursive:true,mode:0o700});
      const cwd = project(task.cwd);
      check(cwd === task.cwd, '项目路径已变化');
      const options = ['-c','mcp_servers.android_automations.enabled=false','-c','mcp_servers.android_terminal.enabled=false',
        '-c','approval_policy="never"'];
      let args;
      if (task.threadId) {
        args = [...options,'-c','sandbox_mode="read-only"','app-server','--listen','stdio://'];
      } else {
        ticket.output = path.join(history,randomUUID()+'.out');
        args = ['exec','--skip-git-repo-check','--sandbox','read-only','--ephemeral',
          '--output-last-message',ticket.output,...options];
        if (task.model) args.push('--model',task.model);
        if (task.effort) args.push('-c','model_reasoning_effort=' + JSON.stringify(task.effort));
        if (task.serviceTier) args.push('-c','service_tier=' + JSON.stringify(task.serviceTier));
        args.push('-');
      }
      const child = ticket.child = spawn(binary, args, {cwd, env:{...process.env, CE_READ_ONLY_TASK:'1'}, stdio:['pipe',task.threadId ? 'pipe' : 'ignore','pipe']});
      child.stderr.setEncoding('utf8').on('data', text => {
        if (/bwrap|sandbox denied|operation not permitted/i.test(text)) diagnostic = '设备不支持这次只读操作';
        else if (/unauthorized|not logged in|invalid api key/i.test(text)) diagnostic = '请检查登录状态';
        else if (/rate limit|quota exceeded/i.test(text)) diagnostic = '请求受限，请检查账号额度';
      });
      child.on('error', () => finish(false, '无法启动 Codex'));
      child.on('close', code => finish(task.threadId ? !!ticket.answer : code === 0, '执行失败，请检查账号、模型和项目权限（' + code + '）'));
      child.stdin.on('error', () => child.kill());
      if (task.threadId) resumeChat(task,ticket,() => busy(task));
      else child.stdin.end(task.prompt);
    } catch { finish(false, '无法运行，请检查项目路径'); }
  }

  function tick() {
    if (unavailable) return;
    const marker = path.join(storage, 'android-timezone');
    try {
      if (fs.existsSync(marker)) {
        const zone = fs.readFileSync(marker,'utf8').trim();
        if (zone && zone !== process.env.TZ) {
          new Intl.DateTimeFormat('en',{timeZone:zone});
          process.env.TZ = zone;
        }
      }
      const now = Date.now();
      const update = t => t.days.length && t.timeZone !== process.env.TZ && t.next > now;
      if (tasks.some(update)) {
        commit(tasks.map(t => update(t) ? {...t, timeZone:process.env.TZ, next:nextDay(t,now)} : t));
      }
    } catch (e) { console.warn('[schedule] time zone update failed',e.message); }
    if (running) return;
    const due = tasks.filter(t => t.enabled && t.next && t.next <= Date.now() && !busy(t))
      .sort((a,b) => a.next - b.next)[0];
    if (due) {
      try { run(due, false); } catch { unavailable = true; }
    }
  }
  try {
    fs.watch(storage,{persistent:false}, (_event,name) => {
      if (name === 'wake-automation' || name === 'android-timezone') tick();
    });
  } catch (error) { console.warn('[schedule] using polling',error.code); }
  setImmediate(tick);
  setInterval(tick,15000).unref();

  async function handle(body, agent = false) {
    try {
      check(!unavailable, '任务存储不可用');
      const action = body?.action || 'list';
      if (action === 'sessions' && agent) {
        const query = (body.query || '').trim().toLowerCase();
        const offset = body.offset ?? 0;
        check(Number.isSafeInteger(offset) && offset >= 0,'分页参数无效');
        const {sessions} = await allSessions();
        const rows = sessions.filter(s => s.workspace &&
          (!query || (s.title + '\n' + s.workspace).toLowerCase().includes(query)));
        const page = rows.slice(offset,offset + 40);
        return {sessions:page.map(({id,title,workspace,updatedAt}) => ({threadId:id,title,workspace,updatedAt})),
          nextOffset:offset+page.length < rows.length ? offset+page.length : null};
      }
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
  handle.observePanelMessage = message => {
    if (message?.type !== 'mcp-notification' || (message.hostId && message.hostId !== 'local')) return;
    const {method,params} = message;
    const id = params?.threadId ?? params?.thread?.id;
    if (!idPattern.test(id)) return;
    const status = method === 'thread/started' ? params.thread?.status?.type :
      method === 'thread/status/changed' ? params.status?.type : null;
    if (method === 'turn/started' || status === 'active') {
      if (!activeChats.has(id)) { activeChats.add(id); activity(); }
      if (running?.threadId === id) running.conflict?.();
    } else if (method === 'turn/completed' || method === 'thread/closed' ||
        ['idle','notLoaded','systemError'].includes(status)) {
      if (activeChats.delete(id)) { activity(); setImmediate(tick); }
    }
  };
  handle.runningThreads = () => ({
    previous, active: [...activeChats],
    scheduled: running?.threadId ? [running.threadId] : []
  });
  return handle;
};
