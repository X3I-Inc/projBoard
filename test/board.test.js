'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { serialize, writeBoard, readBoard, emptyBoard, newTaskId } = require('../lib/board');
const { boardPaths } = require('../lib/store');
const { tmpDir, makeRepo, git, cli, boardFile, readBoardJson, addedId } = require('./helpers');

test('serialize: stable key order and one task per line', () => {
  const board = {
    tasks: [
      { updatedAt: 'u', zeta: 1, title: 'B', id: 'T-bbbb', status: 'next' },
      { status: 'done', id: 'T-aaaa', title: 'A' },
    ],
    project: 'P',
    version: 1,
    otherWork: [],
  };
  const text = serialize(board);
  assert.equal(text, [
    '{',
    '  "version": 1,',
    '  "project": "P",',
    '  "tasks": [',
    '    {"id":"T-bbbb","title":"B","status":"next","updatedAt":"u","zeta":1},',
    '    {"id":"T-aaaa","title":"A","status":"done"}',
    '  ],',
    '  "otherWork": []',
    '}',
    '',
  ].join('\n'));
  assert.equal(serialize(JSON.parse(text)), text, 'round trip is byte for byte');
});

test('task IDs are short, random and never repeat', () => {
  const board = emptyBoard('P');
  for (let i = 0; i < 300; i++) {
    const id = newTaskId(board);
    assert.match(id, /^T-[a-z0-9]{4}$/);
    board.tasks.push({ id });
  }
  assert.equal(new Set(board.tasks.map((t) => t.id)).size, 300);
});

test('a failed write leaves the old board and no temp file', (t) => {
  const dir = tmpDir();
  const file = path.join(dir, 'board.json');
  writeBoard(file, emptyBoard('Old'));
  const before = fs.readFileSync(file, 'utf8');
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); });
  assert.throws(() => writeBoard(file, emptyBoard('New')), /Couldn't save the board/);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.deepEqual(fs.readdirSync(dir), ['board.json']);
});

test('a broken board file is reported, not overwritten', () => {
  const repo = makeRepo();
  cli(repo, ['add', 'One']);
  fs.writeFileSync(boardFile(repo), '{ not json');
  const r = cli(repo, ['add', 'Two']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /isn't valid JSON/);
  assert.equal(fs.readFileSync(boardFile(repo), 'utf8'), '{ not json');
});

test('board path: one live board in the git common dir, shared by worktrees', () => {
  const repo = makeRepo();
  const wt = path.join(path.dirname(repo), `${path.basename(repo)}-wt`);
  git(repo, ['worktree', 'add', '-q', '-b', 'feature', wt]);
  try {
    const sub = path.join(repo, 'src');
    fs.mkdirSync(sub);
    assert.equal(boardPaths(repo).board, boardFile(repo));
    assert.equal(boardPaths(sub).board, boardFile(repo));
    assert.equal(boardPaths(wt).board, boardFile(repo));

    const id = addedId(cli(wt, ['add', 'Made in the worktree']).stdout);
    cli(repo, ['start', id]);
    assert.equal(readBoard(boardPaths(wt).board).tasks[0].status, 'progress');
  } finally {
    fs.rmSync(wt, { recursive: true, force: true });
  }
});

test('boards of different projects never mix', () => {
  const a = makeRepo();
  const b = makeRepo();
  cli(a, ['add', 'Only in A']);
  assert.equal(fs.existsSync(boardFile(b)), false);
  assert.match(cli(b, ['status']).stdout, /no board/);
});

test('outside a git repo: plain error', () => {
  const r = cli(tmpDir(), ['status']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /needs a git repo/);
});

test('a change touches only the named fields of the named task', () => {
  const repo = makeRepo();
  const a = addedId(cli(repo, ['add', 'A']).stdout);
  const b = addedId(cli(repo, ['add', 'B']).stdout);
  // A hand-added field on another task must survive.
  const board = readBoardJson(repo);
  board.tasks.find((t) => t.id === b).note = 'keep me';
  fs.writeFileSync(boardFile(repo), serialize(board));
  const before = readBoardJson(repo);

  cli(repo, ['start', a]);
  const after = readBoardJson(repo);
  const ta0 = before.tasks.find((t) => t.id === a);
  const ta1 = after.tasks.find((t) => t.id === a);
  assert.deepEqual(after.tasks.find((t) => t.id === b), before.tasks.find((t) => t.id === b));
  assert.deepEqual({ ...ta1, status: ta0.status, updatedAt: ta0.updatedAt }, ta0);
  assert.equal(ta1.status, 'progress');
});
