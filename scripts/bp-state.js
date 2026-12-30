#!/usr/bin/env node
'use strict';

// browser-pilot task state manager.
// Zero dependencies; Node.js built-ins only.
// Data root: $BROWSER_PILOT_HOME or ~/.browser-pilot

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const BP_HOME = process.env.BROWSER_PILOT_HOME
  ? path.resolve(process.env.BROWSER_PILOT_HOME)
  : path.join(os.homedir(), '.browser-pilot');
const TASKS_DIR = path.join(BP_HOME, 'tasks');

const OPEN_STATES = ['created', 'running', 'waiting_user', 'waiting_confirm', 'blocked'];
const TERMINAL_STATES = ['done', 'failed', 'cancelled'];
const PAUSE_STATES = ['waiting_user', 'waiting_confirm', 'blocked'];
const TYPES = ['work', 'learn', 'memory'];
const RISKS = ['read-only', 'draft', 'write-needs-confirm'];
const STEP_STATUSES = ['pending', 'done', 'skipped', 'failed'];
const FINISH_STATES = ['done', 'failed', 'cancelled'];

function fail(msg) {
  console.error(`错误：${msg}`);
  process.exit(1);
}

function nowIso() {
  return new Date().toISOString();
}

function has(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function pushOpt(opts, key, value) {
  if (has(opts, key)) {
    opts[key] = Array.isArray(opts[key]) ? opts[key].concat(value) : [opts[key], value];
  } else {
    opts[key] = value;
  }
}

function parseArgs(argv) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > -1) {
        pushOpt(opts, arg.slice(2, eq), arg.slice(eq + 1));
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
          pushOpt(opts, key, true);
        } else {
          pushOpt(opts, key, next);
          i += 1;
        }
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, opts };
}

function str(value) {
  if (value === undefined || value === null || value === true || value === false) return '';
  if (Array.isArray(value)) return str(value[value.length - 1]);
  return String(value);
}

function asList(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function listOfStrings(value) {
  return asList(value)
    .filter((item) => item !== true && item !== false && item !== undefined && item !== null)
    .map((item) => String(item).trim())
    .filter(Boolean);
}

function uniquePush(target, values) {
  let changed = false;
  for (const value of values) {
    if (!target.includes(value)) {
      target.push(value);
      changed = true;
    }
  }
  return changed;
}

function localStamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function newTaskId() {
  let id = '';
  do {
    id = `T-${localStamp(new Date())}-${crypto.randomBytes(2).toString('hex')}`;
  } while (fs.existsSync(path.join(TASKS_DIR, `${id}.json`)));
  return id;
}

function safeTaskId(id) {
  if (!/^T-[0-9A-Za-z-]+$/.test(String(id || ''))) {
    fail(`任务 ID 不合法：${id || '(空)'}`);
  }
  return String(id);
}

function taskPath(id) {
  return path.join(TASKS_DIR, `${safeTaskId(id)}.json`);
}

function readTask(id) {
  const file = taskPath(id);
  if (!fs.existsSync(file)) {
    fail(`找不到任务 ${id}（数据目录：${BP_HOME}）`);
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    fail(`任务文件无法解析：${file}（${err.message}）`);
  }
}

function loadTasks() {
  if (!fs.existsSync(TASKS_DIR)) return [];
  const tasks = [];
  for (const name of fs.readdirSync(TASKS_DIR)) {
    if (!/^T-.*\.json$/.test(name)) continue;
    try {
      const task = JSON.parse(fs.readFileSync(path.join(TASKS_DIR, name), 'utf8'));
      if (task && task.id && task.state) tasks.push(task);
    } catch (err) {
      // A damaged file should not break listing; `get <id>` reports it explicitly.
    }
  }
  return tasks.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
}

function saveTask(task) {
  fs.mkdirSync(TASKS_DIR, { recursive: true });
  task.updated_at = nowIso();
  const file = taskPath(task.id);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(task, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

function requireOpen(task) {
  if (TERMINAL_STATES.includes(task.state)) {
    fail(`任务 ${task.id} 已结束（${task.state}），不能再修改；需要继续做请新建任务`);
  }
}

function requireNoPendingConfirmation(task, command) {
  if (task.state === 'waiting_confirm') {
    fail(`任务在 waiting_confirm，不能直接 ${command}。用户明确确认后用 confirm，要求修改用 revise，取消或失败用 finish --state cancelled 或 failed`);
  }
}

function addCheckpoint(task, kind, fields) {
  const cp = { at: nowIso(), kind };
  for (const key of ['note', 'url', 'evidence', 'next_action']) {
    if (fields[key]) cp[key] = fields[key];
  }
  if (fields.extra && typeof fields.extra === 'object') Object.assign(cp, fields.extra);
  task.checkpoints.push(cp);
  if (cp.next_action) task.next_action = cp.next_action;
  return cp;
}

function parsePlan(raw) {
  return String(raw || '')
    .split(/[\n;；]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((step) => ({ step, status: 'pending' }));
}

function cmdInit(opts) {
  const title = str(opts.title).trim();
  if (!title) fail('init 需要 --title "<短标题>"');
  const type = str(opts.type).trim() || 'work';
  if (!TYPES.includes(type)) fail(`--type 只能是：${TYPES.join(' / ')}`);
  const risk = str(opts.risk).trim() || 'read-only';
  if (!RISKS.includes(risk)) fail(`--risk 只能是：${RISKS.join(' / ')}`);
  const goal = str(opts.goal).trim() || title;
  const now = nowIso();
  const task = {
    id: newTaskId(),
    title,
    type,
    goal,
    system: str(opts.system).trim(),
    risk,
    state: 'created',
    state_reason: '',
    next_action: str(opts.next).trim(),
    resume_hint: '',
    plan: parsePlan(str(opts.plan)),
    checkpoints: [{ at: now, kind: 'created', note: '任务已创建' }],
    pending_confirmation: null,
    confirmed_at: null,
    last_confirmed: null,
    refs: [],
    artifacts: [],
    result: null,
    resume_count: 0,
    created_at: now,
    updated_at: now,
    finished_at: null,
  };
  uniquePush(task.refs, listOfStrings(opts.ref));
  uniquePush(task.artifacts, listOfStrings(opts.artifact));
  saveTask(task);
  console.log(`已创建任务 ${task.id}`);
  console.log(`状态：created ｜ 类型：${task.type} ｜ 风险：${task.risk}`);
  console.log(`下一步：执行 start ${task.id}`);
}

function cmdStart(positional, opts) {
  const id = positional[0];
  const task = readTask(id);
  if (task.state !== 'created') {
    fail(`任务 ${task.id} 当前状态是 ${task.state}，只有 created 可以 start；等待中或中断的任务请按恢复规则处理`);
  }
  task.state = 'running';
  task.state_reason = '';
  addCheckpoint(task, 'start', { note: str(opts.note).trim() || '开始执行', next_action: str(opts.next).trim() });
  saveTask(task);
  console.log(`任务 ${task.id} 已开始（running）。`);
  if (task.next_action) console.log(`下一步：${task.next_action}`);
}

function cmdUpdate(positional, opts) {
  const id = positional[0];
  const task = readTask(id);
  requireOpen(task);
  if (has(opts, 'state')) {
    fail('update 不改状态；请用 start / pause / resume / confirm / revise / finish 进行状态迁移');
  }

  let changed = false;

  if (has(opts, 'title')) {
    const title = str(opts.title).trim();
    if (!title) fail('--title 不能为空');
    task.title = title;
    changed = true;
  }
  if (has(opts, 'goal')) {
    const goal = str(opts.goal).trim();
    if (!goal) fail('--goal 不能为空');
    task.goal = goal;
    changed = true;
  }
  if (has(opts, 'system')) {
    task.system = str(opts.system).trim();
    changed = true;
  }
  if (has(opts, 'risk')) {
    const risk = str(opts.risk).trim();
    if (!RISKS.includes(risk)) fail(`--risk 只能是：${RISKS.join(' / ')}`);
    task.risk = risk;
    changed = true;
  }
  if (has(opts, 'next')) {
    task.next_action = str(opts.next).trim();
    changed = true;
  }
  if (has(opts, 'reason')) {
    task.state_reason = str(opts.reason).trim();
    changed = true;
  }
  if (has(opts, 'resume-hint')) {
    task.resume_hint = str(opts['resume-hint']).trim();
    changed = true;
  }

  for (const raw of asList(opts.step)) {
    for (const part of String(raw).split(/[,，]/)) {
      const item = part.trim();
      if (!item) continue;
      const match = item.match(/^(\d+)\s*=\s*(pending|done|skipped|failed)$/);
      if (!match) {
        fail(`--step 格式应为 "序号=状态"，例如 "2=done"；状态可用：${STEP_STATUSES.join(' / ')}`);
      }
      const index = Number(match[1]) - 1;
      if (!Array.isArray(task.plan) || index < 0 || index >= task.plan.length) {
        const total = Array.isArray(task.plan) ? task.plan.length : 0;
        fail(`计划步骤序号 ${match[1]} 不存在；当前共 ${total} 步，可先用 --add-step 添加步骤`);
      }
      task.plan[index].status = match[2];
      changed = true;
    }
  }

  for (const step of listOfStrings(opts['add-step'])) {
    if (!Array.isArray(task.plan)) task.plan = [];
    task.plan.push({ step, status: 'pending' });
    changed = true;
  }

  if (uniquePush(task.refs, listOfStrings(opts.ref))) changed = true;
  if (uniquePush(task.artifacts, listOfStrings(opts.artifact))) changed = true;

  if (!changed) {
    fail('没有可更新的内容；可用参数：--title --goal --system --risk --next --reason --resume-hint --step --add-step --ref --artifact');
  }

  saveTask(task);
  console.log(`已更新任务 ${task.id}（当前状态：${task.state}）。`);
  if (task.next_action) console.log(`下一步：${task.next_action}`);
}

function cmdCheckpoint(positional, opts) {
  const id = positional[0];
  const task = readTask(id);
  requireOpen(task);
  const note = str(opts.note).trim();
  const url = str(opts.url).trim();
  const evidence = str(opts.evidence).trim();
  const next = str(opts.next).trim();
  if (!note && !url && !evidence && !next) {
    fail('checkpoint 至少需要 --note / --url / --evidence / --next 之一');
  }
  const kind = str(opts.kind).trim() || 'progress';
  addCheckpoint(task, kind, { note, url, evidence, next_action: next });
  saveTask(task);
  console.log(`已记录检查点（${kind}），任务 ${task.id} 当前状态：${task.state}。`);
  if (task.next_action) console.log(`下一步：${task.next_action}`);
}

function cmdPause(positional, opts) {
  const id = positional[0];
  const task = readTask(id);
  requireOpen(task);
  requireNoPendingConfirmation(task, 'pause');
  const state = str(opts.state).trim();
  if (!PAUSE_STATES.includes(state)) {
    fail(`pause 的 --state 只能是：${PAUSE_STATES.join(' / ')}`);
  }
  const reason = str(opts.reason).trim();
  if (!reason) fail('pause 需要 --reason "<暂停原因>"');
  const next = str(opts.next).trim();
  const resumeHint = str(opts['resume-hint']).trim();
  const url = str(opts.url).trim();
  const evidence = str(opts.evidence).trim();

  let note = reason;
  task.state = state;
  task.state_reason = reason;
  if (next) task.next_action = next;

  if (state === 'waiting_confirm') {
    const action = str(opts['confirm-action']).trim();
    const summary = str(opts['confirm-summary']).trim();
    const impact = str(opts['confirm-impact']).trim();
    if (!action || !summary) {
      fail('waiting_confirm 需要 --confirm-action "<动作>" 和 --confirm-summary "<对象、数量或金额、影响范围>"');
    }
    task.pending_confirmation = {
      action,
      summary,
      impact,
      requested_at: nowIso(),
    };
    task.resume_hint = '';
    note = `${reason}｜待确认动作：${action}（${summary}${impact ? `；影响：${impact}` : ''}）`;
  } else {
    task.pending_confirmation = null;
    if (resumeHint) task.resume_hint = resumeHint;
  }

  addCheckpoint(task, 'pause', { note, url, evidence, next_action: next });
  saveTask(task);
  console.log(`任务 ${task.id} 已暂停为 ${state}。`);
  if (state === 'waiting_confirm') {
    console.log(`待用户确认：${task.pending_confirmation.action} —— ${task.pending_confirmation.summary}`);
  } else if (task.resume_hint) {
    console.log(`用户完成后回：${task.resume_hint}`);
  }
  if (task.next_action) console.log(`下一步：${task.next_action}`);
}

function cmdResume(positional, opts) {
  const id = positional[0];
  const task = readTask(id);
  if (TERMINAL_STATES.includes(task.state)) {
    fail(`任务 ${task.id} 已结束（${task.state}），不能 resume；需要继续做请新建任务`);
  }
  if (task.state === 'created') {
    fail(`任务 ${task.id} 还没开始，请用 start ${task.id}`);
  }
  requireNoPendingConfirmation(task, 'resume');
  const note = str(opts.note).trim() || '恢复执行';
  const next = str(opts.next).trim();
  task.state = 'running';
  task.state_reason = str(opts.reason).trim();
  task.resume_count = Number(task.resume_count || 0) + 1;
  task.pending_confirmation = null;
  addCheckpoint(task, 'resume', { note, next_action: next });
  saveTask(task);
  console.log(`已恢复任务 ${task.id}（第 ${task.resume_count} 次恢复），当前状态：running。`);
  if (task.next_action) {
    console.log(`下一步：${task.next_action}`);
  } else {
    console.log('注意：任务没有记录 next_action，请先核对现场并用 update --next 补上再执行。');
  }
}

function cmdConfirm(positional, opts) {
  const id = positional[0];
  const task = readTask(id);
  if (task.state !== 'waiting_confirm') {
    fail(`任务 ${task.id} 当前状态是 ${task.state}，只有 waiting_confirm 才能 confirm`);
  }
  const pending = task.pending_confirmation;
  if (!pending || !pending.action) {
    fail(`任务 ${task.id} 缺少 pending_confirmation，请用 revise --note "<原因>" 撤销后再用 pause --state waiting_confirm 重新登记待确认动作`);
  }
  const at = nowIso();
  task.last_confirmed = { ...pending, confirmed_at: at };
  task.pending_confirmation = null;
  task.confirmed_at = at;
  task.state = 'running';
  task.state_reason = '';
  if (has(opts, 'next')) task.next_action = str(opts.next).trim();
  const note = str(opts.note).trim() || `用户已确认：${pending.action}`;
  addCheckpoint(task, 'confirm', { note: `${note}（${pending.summary}）` });
  saveTask(task);
  console.log(`已确认待执行动作：${pending.action}。`);
  if (task.next_action) {
    console.log(`现在执行：${task.next_action}（只执行这一个动作，完成后立即核验结果）`);
  } else {
    console.log('注意：任务没有记录 next_action，请先核对页面后执行已确认的动作。');
  }
}

function cmdRevise(positional, opts) {
  const id = positional[0];
  const task = readTask(id);
  if (task.state !== 'waiting_confirm') {
    fail(`任务 ${task.id} 当前状态是 ${task.state}，只有 waiting_confirm 才能 revise`);
  }
  const note = str(opts.note).trim();
  if (!note) fail('revise 需要 --note "<用户要求改什么>"');
  const old = task.pending_confirmation;
  task.pending_confirmation = null;
  task.state = 'running';
  task.state_reason = note;
  addCheckpoint(task, 'revise', {
    note: `撤销旧的待确认动作${old ? `「${old.action}」` : ''}：${note}`,
    next_action: str(opts.next).trim(),
  });
  saveTask(task);
  console.log(`已撤销旧的待确认动作，任务 ${task.id} 回到 running。`);
  console.log('按用户的新要求调整后，如仍涉及写操作，重新 pause --state waiting_confirm 并再次确认。');
}

function cmdFinish(positional, opts) {
  const id = positional[0];
  const task = readTask(id);
  requireOpen(task);
  const state = str(opts.state).trim();
  if (!FINISH_STATES.includes(state)) {
    fail(`finish 的 --state 只能是：${FINISH_STATES.join(' / ')}`);
  }
  if (state === 'done') requireNoPendingConfirmation(task, 'finish --state done');
  const summary = str(opts.summary).trim();
  if (!summary) fail('finish 需要 --summary "<结果摘要>"');
  const at = nowIso();
  uniquePush(task.artifacts, listOfStrings(opts.artifact));
  task.state = state;
  task.state_reason = str(opts.reason).trim();
  task.pending_confirmation = null;
  task.result = { summary, at };
  task.finished_at = at;
  addCheckpoint(task, 'finish', { note: summary });
  saveTask(task);
  console.log(`任务 ${task.id} 已结束：${state}。`);
  console.log(`结果：${summary}`);
}

function cmdGet(positional) {
  const id = positional[0];
  let task;
  if (id) {
    task = readTask(id);
  } else {
    const open = loadTasks().filter((item) => OPEN_STATES.includes(item.state));
    if (open.length === 0) {
      fail('没有未完成的任务；用 list --all 查看全部任务，或提供任务 ID');
    }
    task = open[0];
  }
  console.log(JSON.stringify(task, null, 2));
}

function cmdList(opts) {
  const all = loadTasks();
  const open = all.filter((task) => OPEN_STATES.includes(task.state));
  let selected;
  if (opts.open) {
    selected = open;
  } else if (opts.all) {
    selected = all;
  } else {
    selected = [...open, ...all.filter((task) => TERMINAL_STATES.includes(task.state)).slice(0, 5)];
  }
  let limit = 20;
  if (has(opts, 'limit')) {
    limit = Number(opts.limit);
    if (!Number.isInteger(limit) || limit <= 0) fail('--limit 需要正整数');
  }
  selected = selected.slice(0, limit);

  if (opts.json) {
    console.log(JSON.stringify(selected, null, 2));
    return;
  }
  if (selected.length === 0) {
    console.log(opts.open ? '没有未完成的任务。' : '没有任务记录。');
    return;
  }
  if (opts.open || !opts.all) {
    console.log(`未完成任务：${open.length} 个${opts.open ? '' : `（另有最近结束的任务 ${Math.min(5, all.length - open.length)} 条）`}`);
  }
  for (const task of selected) {
    console.log(`${task.id} | ${task.state} | ${task.type} | ${task.risk} | ${task.updated_at} | ${task.title}`);
    if (OPEN_STATES.includes(task.state) && task.next_action) {
      console.log(`    下一步：${task.next_action}`);
    }
  }
}

function printHelp() {
  console.log(`browser-pilot 任务状态脚本

用法：node bp-state.js <命令> [参数]

命令：
  init        创建任务      --title <标题> [--type work|learn|memory] [--risk read-only|draft|write-needs-confirm]
                           [--goal <目标>] [--system <系统>] [--plan "步骤1; 步骤2"] [--next <下一步>]
  start       开始任务      <任务ID> [--note <说明>] [--next <下一步>]
  update      更新任务字段  <任务ID> [--title] [--goal] [--system] [--risk] [--next] [--reason]
                           [--resume-hint] [--step "2=done,3=pending"] [--add-step <步骤>] [--ref <引用>] [--artifact <产出>]
  checkpoint  记录检查点    <任务ID> [--kind progress] [--note] [--url] [--evidence] [--next]
  pause       暂停任务      <任务ID> --state waiting_user|waiting_confirm|blocked --reason <原因> [--next <下一步>]
                           [--url] [--evidence] [--resume-hint <用户要回的话>]
                           [--confirm-action <动作> --confirm-summary <对象、数量/金额、影响范围> [--confirm-impact <影响>]]
  resume      从断点继续    <任务ID> [--note <用户说了什么>] [--next <下一步>] [--reason <说明>]
  confirm     确认写操作    <任务ID> [--note <说明>] [--next <下一步>]      （仅 waiting_confirm）
  revise      撤销待确认    <任务ID> --note <用户要求改什么> [--next <下一步>]（仅 waiting_confirm，回到 running）
  finish      结束任务      <任务ID> --state done|failed|cancelled --summary <结果摘要> [--artifact <产出>] [--reason <原因>]
  get         查看任务      [<任务ID>]（省略时取最近更新的未完成任务，输出 JSON）
  list        列出任务      [--open] [--all] [--limit N] [--json]

waiting_confirm 下禁止再次 pause、直接 resume 或 finish --state done。
用户明确确认后用 confirm，要求修改用 revise，调整后重新登记待确认动作。
用户取消或任务失败时，仍可用 finish --state cancelled 或 finish --state failed。

数据根目录：${BP_HOME}`);
}

function main() {
  const argv = process.argv.slice(2);
  const command = argv[0];
  const { positional, opts } = parseArgs(argv.slice(1));

  if (!command || command === '--help' || command === '-h' || command === 'help') {
    printHelp();
    return;
  }

  switch (command) {
    case 'init':
      cmdInit(opts);
      break;
    case 'start':
      cmdStart(positional, opts);
      break;
    case 'update':
      cmdUpdate(positional, opts);
      break;
    case 'checkpoint':
      cmdCheckpoint(positional, opts);
      break;
    case 'pause':
      cmdPause(positional, opts);
      break;
    case 'resume':
      cmdResume(positional, opts);
      break;
    case 'confirm':
      cmdConfirm(positional, opts);
      break;
    case 'revise':
      cmdRevise(positional, opts);
      break;
    case 'finish':
      cmdFinish(positional, opts);
      break;
    case 'get':
      cmdGet(positional);
      break;
    case 'list':
      cmdList(opts);
      break;
    default:
      fail(`未知命令：${command}。运行 node bp-state.js --help 查看用法`);
  }
}

main();
