'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const script = path.join(__dirname, '..', 'scripts', 'bp-state.js');

function withTask(check) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-state-'));
  function run(...args) {
    const result = spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8', env: { ...process.env, BROWSER_PILOT_HOME: home },
    });
    if (result.error) throw result.error;
    return result;
  }
  function ok(...args) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  try {
    ok('init', '--title', '测试写前确认', '--risk', 'write-needs-confirm');
    const { id } = JSON.parse(ok('get'));
    ok('start', id);
    check({
      id, run, ok,
      get: () => JSON.parse(ok('get', id)),
      open: () => JSON.parse(ok('list', '--open', '--json')),
      bytes: () => fs.readFileSync(path.join(home, 'tasks', id + '.json')),
    });
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

function request(action) {
  return ['--state', 'waiting_confirm', '--reason', '等待授权',
    '--confirm-action', action, '--confirm-summary', '测试单据一份'];
}

for (const [command, ...args] of [
  ['pause', '--state', 'waiting_user', '--reason', '需要登录'],
  ['pause', '--state', 'blocked', '--reason', '页面异常'],
  ['pause', ...request('动作 B')],
  ['resume', '--note', '继续'],
  ['finish', '--state', 'done', '--summary', '已提交', '--artifact', '回执.txt'],
]) {
  test('waiting_confirm 拒绝 ' + [command, ...args].join(' '), () => {
    withTask(({ id, run, ok, get, open, bytes }) => {
      ok('pause', id, ...request('动作 A'));
      const original = get();
      assert.equal(original.state, 'waiting_confirm');
      assert.equal(original.pending_confirmation.action, '动作 A');
      const before = bytes();
      const result = run(command, id, ...args);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /waiting_confirm/);
      assert.match(result.stderr, /\bconfirm\b/);
      assert.match(result.stderr, /\brevise\b/);
      assert.deepEqual(bytes(), before);
      assert.deepEqual(get(), original);
      assert.deepEqual(open(), [original]);
    });
  });
}

for (const state of ['failed', 'cancelled']) {
  test('waiting_confirm 允许结束为 ' + state, () => {
    withTask(({ id, ok, get, open }) => {
      ok('pause', id, ...request('动作 A'));
      ok('finish', id, '--state', state, '--summary', '未提交');
      const task = get();
      assert.equal(task.state, state);
      assert.equal(task.pending_confirmation, null);
      assert.equal(task.last_confirmed, null);
      assert.deepEqual(open(), []);
    });
  });
}

test('修改后必须重新登记，确认只记录新动作', () => {
  withTask(({ id, run, ok, get }) => {
    ok('pause', id, ...request('动作 A'));
    ok('revise', id, '--note', '改成动作 B');
    const revised = get();
    assert.equal(revised.state, 'running');
    assert.equal(revised.pending_confirmation, null);
    assert.equal(revised.last_confirmed, null);
    assert.equal(run('confirm', id).status, 1);
    ok('pause', id, ...request('动作 B'));
    ok('confirm', id);
    const confirmed = get();
    assert.equal(confirmed.state, 'running');
    assert.equal(confirmed.last_confirmed.action, '动作 B');
    assert.equal(confirmed.pending_confirmation, null);
    ok('finish', id, '--state', 'done', '--summary', '已核验');
    assert.equal(get().state, 'done');
    assert.equal(run('resume', id).status, 1);
  });
});

test('普通受阻后仍可再次暂停、登录恢复和结束', () => {
  withTask(({ id, run, ok, get }) => {
    assert.match(run('pause', id, '--state', 'blocked').stderr, /--reason/);
    ok('pause', id, '--state', 'blocked', '--reason', '页面异常');
    ok('pause', id, '--state', 'waiting_user', '--reason', '需要登录');
    ok('resume', id, '--note', '登录完成');
    assert.equal(get().resume_count, 1);
    ok('finish', id, '--state', 'done', '--summary', '查询完成');
    assert.equal(get().state, 'done');
  });
});
