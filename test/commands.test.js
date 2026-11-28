'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeRepo, commit, cli, readBoardJson, addedId } = require('./helpers');

const task = (repo, id) => readBoardJson(repo).tasks.find((t) => t.id === id);

test('add creates the board, then start and done move the task', () => {
  const repo = makeRepo();
  const r = cli(repo, ['add', 'Write', 'the', 'README', '--phase', 'launch']);
  assert.equal(r.code, 0, r.stderr);
  const id = addedId(r.stdout);
  const board = readBoardJson(repo);
  assert.equal(board.version, 1);
  assert.equal(board.project.startsWith('projboard-repo-'), true);
  assert.deepEqual(
    { title: task(repo, id).title, status: task(repo, id).status, owner: task(repo, id).owner, phase: task(repo, id).phase },
    { title: 'Write the README', status: 'backlog', owner: 'ai', phase: 'launch' }
  );
  assert.ok(task(repo, id).updatedAt);

  assert.match(cli(repo, ['start', id]).stdout, /Started/);
  assert.equal(task(repo, id).status, 'progress');
  assert.match(cli(repo, ['done', id]).stdout, /Done/);
  assert.equal(task(repo, id).status, 'done');
});

test('commands other than add need a board', () => {
  const repo = makeRepo();
  const r = cli(repo, ['start', 'T-aaaa']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no board in this project yet/);
});

test('unknown task: plain error', () => {
  const repo = makeRepo();
  cli(repo, ['add', 'A']);
  const r = cli(repo, ['done', 'T-zzzz']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no task T-zzzz/);
});

test('--after puts a task in between, and order is stable', () => {
  const repo = makeRepo();
  const a = addedId(cli(repo, ['add', 'A']).stdout);
  const c = addedId(cli(repo, ['add', 'C']).stdout);
  const b = addedId(cli(repo, ['add', 'B', '--after', a]).stdout);
  const order = (id) => task(repo, id).order;
  assert.ok(order(a) < order(b) && order(b) < order(c));
});

test('ask, then answer: the task waits, then the answer stays on the card', () => {
  const repo = makeRepo();
  const id = addedId(cli(repo, ['add', 'Pick a team']).stdout);
  cli(repo, ['start', id]);
  cli(repo, ['ask', id, 'Personal or company team?']);
  assert.equal(task(repo, id).status, 'waiting');
  assert.equal(task(repo, id).question, 'Personal or company team?');
  assert.match(cli(repo, ['status']).stdout, /Waiting on the founder:\n {2}T-\w+ {2}Personal or company team\?/);

  const r = cli(repo, ['answer', id, 'Company team', '--question', 'Personal or company team?']);
  assert.equal(r.code, 0, r.stderr);
  const t = task(repo, id);
  assert.equal(t.answer, 'Company team');
  assert.ok(t.answeredAt);
  assert.equal(t.status, 'next');
  assert.match(cli(repo, ['status']).stdout, /Answered \(act on these\):\n.*-> Company team/);
});

test('answer is refused if the question changed or was already answered', () => {
  const repo = makeRepo();
  const id = addedId(cli(repo, ['add', 'X']).stdout);
  cli(repo, ['ask', id, 'Old wording?']);
  cli(repo, ['ask', id, 'New wording?']);
  const r = cli(repo, ['answer', id, 'yes', '--question', 'Old wording?']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /This question changed, reload/);
  assert.equal(task(repo, id).answer, undefined);

  cli(repo, ['answer', id, 'yes']);
  assert.match(cli(repo, ['answer', id, 'again']).stderr, /This question changed, reload/);
});

test('a second ask keeps the first answer as a decision', () => {
  const repo = makeRepo();
  const id = addedId(cli(repo, ['add', 'X']).stdout);
  cli(repo, ['ask', id, 'First?']);
  cli(repo, ['answer', id, 'One']);
  cli(repo, ['ask', id, 'Second?']);
  const t = task(repo, id);
  assert.equal(t.question, 'Second?');
  assert.equal(t.answer, undefined);
  assert.equal(t.decisions.length, 1);
  assert.equal(t.decisions[0].question, 'First?');
  assert.equal(t.decisions[0].answer, 'One');
});

test('add --from takes the title from the commit and clears it from Other work', () => {
  const repo = makeRepo();
  cli(repo, ['add', 'Existing']);
  const sha = commit(repo, 'a.txt', 'a', 'Tweak README badges');
  cli(repo, ['sync']);
  const listed = () => readBoardJson(repo).otherWork.some((c) => c.sha === sha);
  assert.equal(listed(), true);
  const id = addedId(cli(repo, ['add', '--from', sha.slice(0, 7)]).stdout);
  assert.equal(task(repo, id).title, 'Tweak README badges');
  assert.equal(task(repo, id).fromCommit, sha);
  assert.equal(listed(), false);
  cli(repo, ['sync']);
  assert.equal(listed(), false, 'sync does not bring it back');
});

test('commands for later steps say so plainly', () => {
  const repo = makeRepo();
  const r = cli(repo, ['edit', 'T-aaaa']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /isn't built yet/);
});

test('--help lists the commands', () => {
  const r = cli(makeRepo(), ['--help']);
  for (const c of ['sync', 'check', 'start', 'done', 'ask', 'answer', 'add']) {
    assert.match(r.stdout, new RegExp(`projboard ${c}\\b`));
  }
});
