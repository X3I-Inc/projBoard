'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { withLock, readLock } = require('../lib/lock');
const { tmpDir, makeRepo, cliAsync, readBoardJson, ROOT } = require('./helpers');

function lockIn(dir) {
  return path.join(dir, '.lock');
}

function deadPid() {
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
  return Number(r.stdout);
}

test('free lock: taken, written with pid and time, released', () => {
  const file = lockIn(tmpDir());
  const seen = withLock(file, () => readLock(file));
  assert.equal(seen.pid, process.pid);
  assert.ok(Math.abs(Date.now() - seen.time) < 5000);
  assert.ok(seen.token);
  assert.equal(fs.existsSync(file), false);
});

test('lock is released when the work throws', () => {
  const file = lockIn(tmpDir());
  assert.throws(() => withLock(file, () => { throw new Error('boom'); }), /boom/);
  assert.equal(fs.existsSync(file), false);
});

test('held lock: waits, then fails with a plain message', () => {
  const file = lockIn(tmpDir());
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, time: Date.now(), token: 'other' }));
  const t0 = Date.now();
  assert.throws(() => withLock(file, () => 'ran', { waitMs: 300 }), /board is busy/);
  assert.ok(Date.now() - t0 >= 300);
  assert.equal(readLock(file).token, 'other', 'someone else\'s lock is left alone');
});

test('stale lock (older than 30 s) is replaced', () => {
  const file = lockIn(tmpDir());
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, time: Date.now() - 31000, token: 'old' }));
  assert.equal(withLock(file, () => 'ran', { waitMs: 0 }), 'ran');
  assert.equal(fs.existsSync(file), false);
});

test('stale lock (process gone) is replaced', () => {
  const file = lockIn(tmpDir());
  fs.writeFileSync(file, JSON.stringify({ pid: deadPid(), time: Date.now(), token: 'dead' }));
  assert.equal(withLock(file, () => 'ran', { waitMs: 0 }), 'ran');
});

test('half-written lock is judged by file age', () => {
  const file = lockIn(tmpDir());
  fs.writeFileSync(file, '');
  assert.throws(() => withLock(file, () => 'ran', { waitMs: 100 }), /board is busy/);
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(file, old, old);
  assert.equal(withLock(file, () => 'ran', { waitMs: 0 }), 'ran');
});

test('waits for a lock held by another process, then gets it', async () => {
  const repo = makeRepo();
  const dir = path.join(repo, '.git', 'projboard');
  fs.mkdirSync(dir, { recursive: true });
  const holder = spawn(process.execPath, ['-e', `
    const { withLock } = require(${JSON.stringify(path.join(ROOT, 'lib/lock'))});
    withLock(${JSON.stringify(lockIn(dir))}, () => {
      process.stdout.write('held\\n');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700);
    });
  `]);
  await new Promise((resolve) => holder.stdout.once('data', resolve));
  const t0 = Date.now();
  const r = await cliAsync(repo, ['add', 'After the wait']);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(Date.now() - t0 >= 300, 'it waited for the holder');
  assert.equal(readBoardJson(repo).tasks.length, 1);
});

test('parallel writers never lose a task', async () => {
  const repo = makeRepo();
  const n = 12;
  const results = await Promise.all(
    Array.from({ length: n }, (_, i) => cliAsync(repo, ['add', `Task ${i}`]))
  );
  for (const r of results) assert.equal(r.code, 0, r.stderr);
  const board = readBoardJson(repo);
  assert.equal(board.tasks.length, n);
  assert.equal(new Set(board.tasks.map((t) => t.id)).size, n);
  assert.equal(fs.existsSync(path.join(repo, '.git', 'projboard', '.lock')), false);
});
