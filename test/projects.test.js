'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeRepo, git, tmpDir, cli, PB_HOME } = require('./helpers');

const list = () => JSON.parse(fs.readFileSync(path.join(PB_HOME, 'projects.json'), 'utf8')).projects;

test('init adds the project to the project list once', () => {
  const repo = makeRepo();
  const r = cli(repo, ['init']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added this project to the project list/);
  const hits = () => list().filter((p) => p.root === repo);
  assert.equal(hits().length, 1);
  assert.equal(hits()[0].gitDir, path.join(repo, '.git'));
  assert.equal(hits()[0].name, path.basename(repo));
  assert.doesNotMatch(cli(repo, ['init']).stdout, /project list/, 'second run is quiet');
  assert.equal(hits().length, 1);
});

test('init from a worktree lists the main checkout', () => {
  const repo = makeRepo();
  const wt = path.join(tmpDir('projboard-wt-'), 'wt');
  git(repo, ['worktree', 'add', '-q', '-b', 'side', wt]);
  assert.equal(cli(wt, ['init']).code, 0);
  assert.equal(list().filter((p) => p.root === repo).length, 1);
  assert.equal(list().filter((p) => p.root === wt).length, 0);
});

test('the project list is never the real home in tests', () => {
  assert.ok(PB_HOME.includes('projboard-home-'));
});
