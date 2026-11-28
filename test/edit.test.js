'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeRepo, commit, cli, readBoardJson, addedId, boardFile } = require('./helpers');

const task = (repo, id) => readBoardJson(repo).tasks.find((t) => t.id === id);
const ok = (r) => {
  assert.equal(r.code, 0, r.stderr);
  return r;
};

function repoWithTasks(n = 3) {
  const repo = makeRepo();
  ok(cli(repo, ['init']));
  const ids = [];
  for (let i = 0; i < n; i++) ids.push(addedId(ok(cli(repo, ['add', `Task ${i + 1}`])).stdout));
  return { repo, ids };
}

test('edit changes only the named fields', () => {
  const { repo, ids: [a] } = repoWithTasks(1);
  const before = task(repo, a);
  ok(cli(repo, ['edit', a, '--title', 'New title', '--phase', 'Beta', '--owner', 'me', '--note', 'Use the old API']));
  const after = task(repo, a);
  assert.equal(after.title, 'New title');
  assert.equal(after.phase, 'Beta');
  assert.equal(after.owner, 'me');
  assert.equal(after.note, 'Use the old API');
  assert.equal(after.status, before.status);
  assert.equal(after.order, before.order);
  assert.equal(after.createdAt, before.createdAt);
  ok(cli(repo, ['edit', a, '--note', '', '--phase', 'none']));
  assert.equal(task(repo, a).note, undefined);
  assert.equal(task(repo, a).phase, undefined);
});

test('edit --due: guessed with a reason, then confirmed, then cleared', () => {
  const { repo, ids: [a] } = repoWithTasks(1);
  ok(cli(repo, ['edit', a, '--due', '2026-12-05', '--guessed', '--why', 'Issue #41 says early December']));
  assert.deepEqual(
    { due: task(repo, a).due, g: task(repo, a).dateGuessed, why: task(repo, a).dueWhy },
    { due: '2026-12-05', g: true, why: 'Issue #41 says early December' }
  );
  ok(cli(repo, ['edit', a, '--due', '2026-12-05']));
  assert.equal(task(repo, a).dateGuessed, undefined, 'no --guessed means confirmed');
  assert.equal(task(repo, a).dueWhy, undefined);
  ok(cli(repo, ['edit', a, '--due', 'none']));
  assert.equal(task(repo, a).due, undefined);
});

test('edit refuses bad input and changes nothing', () => {
  const { repo, ids: [a] } = repoWithTasks(1);
  const before = fs.readFileSync(boardFile(repo), 'utf8');
  for (const args of [
    ['edit', a],
    ['edit', a, '--due', '2026-02-30'],
    ['edit', a, '--due', 'tomorrow'],
    ['edit', a, '--guessed'],
    ['edit', a, '--owner', 'bob'],
    ['edit', a, '--title', '  '],
    ['edit', a, '--after', a],
    ['edit', a, '--part', 'mac'],
    ['edit', 'T-zzzz', '--title', 'x'],
  ]) {
    const r = cli(repo, args);
    assert.equal(r.code, 1, `should fail: ${args.join(' ')}`);
    assert.ok(r.stderr.trim(), 'says why');
  }
  assert.equal(fs.readFileSync(boardFile(repo), 'utf8'), before);
});

test('edit --after moves a task', () => {
  const { repo, ids: [a, b, c] } = repoWithTasks(3);
  ok(cli(repo, ['edit', c, '--after', a]));
  const order = (id) => task(repo, id).order;
  assert.ok(order(a) < order(c) && order(c) < order(b));
});

test('remove keeps the task as removed; start then refuses', () => {
  const { repo, ids: [a] } = repoWithTasks(1);
  assert.match(ok(cli(repo, ['remove', a])).stdout, /Removed/);
  assert.equal(task(repo, a).status, 'removed');
  assert.ok(task(repo, a).removedAt);
  assert.equal(cli(repo, ['start', a]).code, 1);
  assert.equal(cli(repo, ['remove', a]).code, 1);
  assert.doesNotMatch(ok(cli(repo, ['status', '--all'])).stdout, new RegExp(a));
});

test('dismiss clears Other work and sync does not bring it back', () => {
  const { repo } = repoWithTasks(1);
  ok(cli(repo, ['sync']));
  const sha = commit(repo, 'x.txt', 'x', 'tweak badges');
  ok(cli(repo, ['sync']));
  assert.ok(readBoardJson(repo).otherWork.some((c) => c.sha === sha));
  assert.match(ok(cli(repo, ['dismiss', sha.slice(0, 7)])).stdout, /Dismissed/);
  let b = readBoardJson(repo);
  assert.ok(!b.otherWork.some((c) => c.sha === sha));
  assert.ok(b.dismissedCommits.some((c) => c.sha === sha));
  ok(cli(repo, ['sync']));
  b = readBoardJson(repo);
  assert.ok(!b.otherWork.some((c) => c.sha === sha));
  assert.equal(cli(repo, ['dismiss', 'abc']).code, 1, 'too short');
  assert.equal(cli(repo, ['dismiss', 'deadbeef']).code, 1, 'unknown');
});

test('dismiss works for a commit sync has not listed yet', () => {
  const { repo } = repoWithTasks(1);
  ok(cli(repo, ['sync']));
  const sha = commit(repo, 'y.txt', 'y', 'unlisted');
  ok(cli(repo, ['dismiss', sha]));
  ok(cli(repo, ['sync']));
  assert.ok(!readBoardJson(repo).otherWork.some((c) => c.sha === sha));
});

test('launch: guessed, confirmed, refused, cleared', () => {
  const { repo } = repoWithTasks(1);
  ok(cli(repo, ['launch', '2027-01-29', '--guessed', '--why', 'From ROADMAP.md']));
  assert.deepEqual(readBoardJson(repo).launch, { date: '2027-01-29', guessed: true, why: 'From ROADMAP.md' });
  ok(cli(repo, ['launch', '2027-02-05']));
  assert.deepEqual(readBoardJson(repo).launch, { date: '2027-02-05' });
  assert.match(ok(cli(repo, ['status'])).stdout, /Launch: 2027-02-05\n/);
  assert.equal(cli(repo, ['launch', 'soon']).code, 1);
  assert.equal(cli(repo, ['launch']).code, 1);
  ok(cli(repo, ['launch', 'none']));
  assert.equal(readBoardJson(repo).launch, undefined);
  assert.match(ok(cli(repo, ['status'])).stdout, /ProjBoard/);
});

test('phase: add, set dates, confirm, refuse a backwards range', () => {
  const { repo } = repoWithTasks(1);
  ok(cli(repo, ['phase', 'Mac', 'foundation', '--start', '2026-11-10', '--end', '2026-12-05', '--guessed']));
  let p = readBoardJson(repo).phases;
  assert.deepEqual(p, [{ name: 'Mac foundation', start: '2026-11-10', end: '2026-12-05', guessed: true }]);
  ok(cli(repo, ['phase', 'Mac foundation', '--end', '2026-12-08']));
  p = readBoardJson(repo).phases;
  assert.deepEqual(p, [{ name: 'Mac foundation', start: '2026-11-10', end: '2026-12-08' }]);
  assert.equal(cli(repo, ['phase', 'Mac foundation', '--start', '2027-01-01']).code, 1);
  ok(cli(repo, ['phase', 'Beta']));
  assert.equal(readBoardJson(repo).phases.length, 2);
});

test('ask --option stores quick replies; a new ask replaces them', () => {
  const { repo, ids: [a] } = repoWithTasks(1);
  ok(cli(repo, ['ask', a, 'Push it?', '--option', 'Yes, push it', '--option', 'Not yet']));
  assert.deepEqual(task(repo, a).options, ['Yes, push it', 'Not yet']);
  ok(cli(repo, ['answer', a, 'Yes, push it']));
  ok(cli(repo, ['ask', a, 'Which team?']));
  assert.equal(task(repo, a).options, undefined);
  assert.equal(task(repo, a).decisions.length, 1);
  assert.equal(cli(repo, ['ask', a, 'Q', '--option', '1', '--option', '2', '--option', '3', '--option', '4', '--option', '5']).code, 1);
});

function writeMap(repo, map) {
  const file = path.join(repo, 'map.json');
  fs.writeFileSync(file, JSON.stringify(map));
  return file;
}

const MAP = {
  parts: [
    { id: 'mac', kind: 'App', name: 'Mac app', what: 'The app people use.' },
    { id: 'platform', kind: 'Building block', name: 'Platform layer' },
  ],
  connections: [
    { from: 'mac', verb: 'is built on', to: 'platform', text: 'Every window runs on it.' },
    { from: 'platform', verb: 'talks to', to: 'mac', guessed: true, why: 'Saw calls' },
  ],
};

test('map saves the structure; tasks can name a part', () => {
  const { repo, ids: [a] } = repoWithTasks(1);
  assert.match(ok(cli(repo, ['map', '--file', writeMap(repo, MAP)])).stdout, /2 part\(s\), 2 connection\(s\), 1 guessed/);
  const s = readBoardJson(repo).structure;
  assert.deepEqual(s.parts.map((p) => p.id), ['mac', 'platform']);
  assert.equal(s.connections[0].id, 'c1');
  assert.equal(s.connections[1].guessed, true);
  ok(cli(repo, ['edit', a, '--part', 'mac']));
  assert.equal(task(repo, a).part, 'mac');
  assert.equal(cli(repo, ['edit', a, '--part', 'nope']).code, 1);
  // One part and connection per line in the file.
  const text = fs.readFileSync(boardFile(repo), 'utf8');
  assert.match(text, /\n {6}\{"id":"mac",/);
});

test('map refuses a broken map and keeps the old one', () => {
  const { repo } = repoWithTasks(1);
  ok(cli(repo, ['map', '--file', writeMap(repo, MAP)]));
  const before = fs.readFileSync(boardFile(repo), 'utf8');
  for (const bad of [
    {},
    { parts: [] },
    { parts: [{ id: 'A B', name: 'x' }] },
    { parts: [{ id: 'a', name: 'x' }, { id: 'a', name: 'y' }] },
    { parts: [{ id: 'a', name: 'x' }], connections: [{ from: 'a', to: 'b', verb: 'v' }] },
    { parts: [{ id: 'a', name: 'x' }, { id: 'b', name: 'y' }], connections: [{ from: 'a', to: 'b' }] },
  ]) {
    assert.equal(cli(repo, ['map', '--file', writeMap(repo, bad)]).code, 1, JSON.stringify(bad));
  }
  fs.writeFileSync(path.join(repo, 'map.json'), 'not json');
  assert.equal(cli(repo, ['map', '--file', 'map.json']).code, 1);
  assert.equal(cli(repo, ['map']).code, 1);
  assert.equal(fs.readFileSync(boardFile(repo), 'utf8'), before);
});

test('map keeps a connection the founder confirmed', () => {
  const { repo } = repoWithTasks(1);
  ok(cli(repo, ['map', '--file', writeMap(repo, MAP)]));
  // Confirm it the way the viewer does: the board's connection loses `guessed`.
  const file = boardFile(repo);
  const b = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete b.structure.connections[1].guessed;
  fs.writeFileSync(file, JSON.stringify(b));
  ok(cli(repo, ['map', '--file', writeMap(repo, MAP)]));
  assert.equal(readBoardJson(repo).structure.connections[1].guessed, undefined);
});

test('snapshot writes .board/board.json from the live board', () => {
  const { repo } = repoWithTasks(2);
  assert.match(ok(cli(repo, ['snapshot'])).stdout, /Wrote \.board\/board\.json/);
  const saved = fs.readFileSync(path.join(repo, '.board', 'board.json'), 'utf8');
  assert.equal(saved, fs.readFileSync(boardFile(repo), 'utf8'));
  // A conflicted copy is rewritten whole.
  fs.writeFileSync(path.join(repo, '.board', 'board.json'), '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> side\n');
  ok(cli(repo, ['snapshot']));
  assert.equal(fs.readFileSync(path.join(repo, '.board', 'board.json'), 'utf8'), saved);
  assert.equal(cli(makeRepo(), ['snapshot']).code, 1, 'no board');
});
