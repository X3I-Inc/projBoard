'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeRepo, git, tmpDir, cli, boardFile, readBoardJson, addedId, commit } = require('./helpers');

const saved = (dir) => path.join(dir, '.board', 'board.json');
const ok = (r) => {
  assert.equal(r.code, 0, r.stderr);
  return r;
};

test('sync in the main checkout on the default branch writes the saved copy', () => {
  const repo = makeRepo();
  addedId(ok(cli(repo, ['add', 'A'])).stdout);
  assert.equal(fs.existsSync(saved(repo)), false, 'add alone does not write it');
  ok(cli(repo, ['sync']));
  assert.equal(fs.readFileSync(saved(repo), 'utf8'), fs.readFileSync(boardFile(repo), 'utf8'));
});

test('sync on another branch or in a worktree leaves the saved copy alone', () => {
  const repo = makeRepo();
  ok(cli(repo, ['add', 'A']));
  git(repo, ['checkout', '-q', '-b', 'feature']);
  ok(cli(repo, ['sync']));
  assert.equal(fs.existsSync(saved(repo)), false, 'feature branch');
  git(repo, ['checkout', '-q', 'main']);
  const wt = path.join(tmpDir('projboard-wt-'), 'wt');
  git(repo, ['worktree', 'add', '-q', '-b', 'other', wt]);
  ok(cli(wt, ['sync']));
  assert.equal(fs.existsSync(saved(wt)), false, 'worktree');
  assert.equal(fs.existsSync(saved(repo)), false, 'main checkout untouched by the worktree');
});

test('the default branch comes from origin/HEAD when there is one', () => {
  const repo = makeRepo();
  git(repo, ['branch', '-m', 'main', 'trunk']);
  git(repo, ['branch', 'main']);
  git(repo, ['update-ref', 'refs/remotes/origin/trunk', 'HEAD']);
  git(repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk']);
  ok(cli(repo, ['add', 'A']));
  ok(cli(repo, ['sync']));
  assert.equal(fs.existsSync(saved(repo)), true, 'trunk is the default');
  fs.rmSync(path.join(repo, '.board'), { recursive: true });
  git(repo, ['checkout', '-q', 'main']);
  ok(cli(repo, ['sync']));
  assert.equal(fs.existsSync(saved(repo)), false, 'main is not the default here');
});

test('no live board but a saved copy: sync imports it', () => {
  const repo = makeRepo();
  const id = addedId(ok(cli(repo, ['add', 'Keep me'])).stdout);
  ok(cli(repo, ['sync']));
  commit(repo, '.board/board.json', fs.readFileSync(saved(repo), 'utf8'), 'board');
  // A fresh clone has the saved copy but no live board.
  const clone = path.join(tmpDir('projboard-clone-'), 'c');
  git(repo, ['clone', '-q', repo, clone]);
  assert.equal(fs.existsSync(boardFile(clone)), false);
  assert.match(ok(cli(clone, ['status'])).stdout, /saved in \.board\/board\.json but not loaded yet\. Run `projboard sync`/);
  const r = ok(cli(clone, ['sync']));
  assert.match(r.stdout, /Imported the board from \.board\/board\.json/);
  assert.equal(readBoardJson(clone).tasks[0].id, id);
  assert.doesNotMatch(ok(cli(clone, ['sync'])).stdout, /Imported/, 'only once');
});

test('init imports the saved copy instead of making an empty board', () => {
  const repo = makeRepo();
  ok(cli(repo, ['add', 'From the copy']));
  ok(cli(repo, ['sync']));
  fs.rmSync(path.join(repo, '.git', 'projboard'), { recursive: true });
  assert.match(ok(cli(repo, ['init'])).stdout, /Imported the board/);
  assert.equal(readBoardJson(repo).tasks[0].title, 'From the copy');
});

test('a broken saved copy with no live board says so plainly', () => {
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, '.board'));
  fs.writeFileSync(saved(repo), '<<<<<<< HEAD\n');
  const r = cli(repo, ['sync']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /isn't valid JSON/);
});

test('sync marks answers as picked up', () => {
  const repo = makeRepo();
  const id = addedId(ok(cli(repo, ['add', 'A'])).stdout);
  ok(cli(repo, ['ask', id, 'Q?']));
  ok(cli(repo, ['answer', id, 'Yes']));
  assert.equal(readBoardJson(repo).tasks[0].pickedUpAt, undefined);
  ok(cli(repo, ['sync']));
  assert.ok(readBoardJson(repo).tasks[0].pickedUpAt);
});
