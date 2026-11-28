'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeRepo, cli, boardFile, PB_HOME } = require('./helpers');
const { START, RULES_BLOCK } = require('../lib/rules');

const ok = (r) => {
  assert.equal(r.code, 0, r.stderr);
  return r;
};
const read = (f) => fs.readFileSync(f, 'utf8');
const listed = (repo) => {
  try {
    return JSON.parse(read(path.join(PB_HOME, 'projects.json'))).projects.some((p) => p.root === repo);
  } catch {
    return false;
  }
};

test('uninstall puts CLAUDE.md and .gitignore back and keeps the board', () => {
  const repo = makeRepo();
  const mine = '# My rules\n\nBe kind.\n';
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), mine);
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules\n');
  ok(cli(repo, ['init']));
  ok(cli(repo, ['add', 'A task']));
  ok(cli(repo, ['sync']));
  assert.ok(read(path.join(repo, 'CLAUDE.md')).includes(START));
  assert.ok(listed(repo));

  const r = ok(cli(repo, ['uninstall']));
  assert.match(r.stdout, /Removed the rules block from CLAUDE\.md/);
  assert.match(r.stdout, /Removed \.board\/\*\.lock from \.gitignore/);
  assert.match(r.stdout, /Left the board in place/);
  assert.equal(read(path.join(repo, 'CLAUDE.md')), mine, 'byte for byte');
  assert.equal(read(path.join(repo, '.gitignore')), 'node_modules\n');
  assert.ok(fs.existsSync(boardFile(repo)));
  assert.ok(fs.existsSync(path.join(repo, '.board', 'board.json')));
  assert.ok(!listed(repo));
  // Again: nothing to do, still fine.
  assert.match(ok(cli(repo, ['uninstall'])).stdout, /has no rules block/);
});

test('files init created are removed when they hold only ProjBoard lines', () => {
  const repo = makeRepo();
  ok(cli(repo, ['init']));
  assert.equal(read(path.join(repo, 'CLAUDE.md')), `${RULES_BLOCK}\n`);
  const r = ok(cli(repo, ['uninstall']));
  assert.match(r.stdout, /Removed CLAUDE\.md/);
  assert.equal(fs.existsSync(path.join(repo, 'CLAUDE.md')), false);
  assert.equal(fs.existsSync(path.join(repo, '.gitignore')), false);
});

test('a block in the middle of CLAUDE.md comes out cleanly', () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), `# Top\n\n${RULES_BLOCK}\n\n## After\nKeep me.\n`);
  ok(cli(repo, ['init']));
  ok(cli(repo, ['uninstall']));
  assert.equal(read(path.join(repo, 'CLAUDE.md')), '# Top\n\n## After\nKeep me.\n');
});

test('a broken block stops uninstall before any change', () => {
  const repo = makeRepo();
  ok(cli(repo, ['init']));
  const file = path.join(repo, 'CLAUDE.md');
  fs.writeFileSync(file, `${read(file)}\n${START}\n`);
  const before = read(file);
  const r = cli(repo, ['uninstall']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /broken projboard block/);
  assert.equal(read(file), before);
  assert.ok(fs.existsSync(path.join(repo, '.gitignore')));
});

test('--delete-board deletes the live board and the saved copy', () => {
  const repo = makeRepo();
  ok(cli(repo, ['init']));
  ok(cli(repo, ['add', 'A']));
  ok(cli(repo, ['sync']));
  const r = ok(cli(repo, ['uninstall', '--delete-board']));
  assert.match(r.stdout, /Deleted the board/);
  assert.equal(fs.existsSync(path.join(repo, '.git', 'projboard')), false);
  assert.equal(fs.existsSync(path.join(repo, '.board')), false);
});
