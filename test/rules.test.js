'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { START, END, RULES_BLOCK, withRulesBlock } = require('../lib/rules');
const { COMMANDS, run } = require('../lib/cli');
const { makeRepo, git, cli, boardFile, readBoardJson, addedId } = require('./helpers');

const OLD_BLOCK = `${START}\n## Project board\nold rules\n${END}`;

test('the rules block names only commands that exist now', () => {
  const named = [...RULES_BLOCK.matchAll(/projboard ([a-z-]+)/g)].map((m) => m[1]);
  assert.ok(named.length > 5);
  for (const cmd of named) assert.ok(COMMANDS.includes(cmd), `rules name "${cmd}"`);
  // Example IDs use the real format the helper makes.
  const ids = RULES_BLOCK.match(/\bT-\w+/g);
  assert.ok(ids.length > 0);
  for (const id of ids) assert.match(id, /^T-[abcdefghijkmnpqrstuvwxyz23456789]{4}$/);
  // Every flag it names exists.
  for (const flag of ['--option', '--guessed', '--why', '--from', '--file', '--start', '--end']) {
    assert.ok(RULES_BLOCK.includes(flag));
    assert.match(run(['--help']), new RegExp(flag));
  }
  const help = cli(makeRepo(), ['--help']).stdout;
  for (const cmd of COMMANDS) assert.match(help, new RegExp(`projboard ${cmd}\\b`));
});

test('insert into an empty or missing file', () => {
  assert.equal(withRulesBlock(''), `${RULES_BLOCK}\n`);
});

test('insert at the end, keeping everything before it', () => {
  for (const before of ['# My project\n\nSome rules.\n', '# No newline at end', '# Ends with a gap\n\n']) {
    const out = withRulesBlock(before);
    assert.ok(out.startsWith(before), JSON.stringify(before));
    assert.ok(out.endsWith(`${RULES_BLOCK}\n`));
    assert.ok(!out.includes('\n\n\n'), 'no triple blank lines');
  }
});

test('replace an old block, leaving the rest byte for byte', () => {
  const head = '# Project\r\n\r\nKeep  this   spacing.\r\n\r\n';
  const tail = '\r\n\r\n## After\r\n- also kept\r\n';
  const out = withRulesBlock(`${head}${OLD_BLOCK}${tail}`);
  assert.equal(out, `${head}${RULES_BLOCK}${tail}`);
});

test('running twice changes nothing', () => {
  const once = withRulesBlock('# P\n');
  assert.equal(withRulesBlock(once), once);
});

test('a broken block is refused', () => {
  for (const bad of [
    `# P\n${START}\nno end`,
    `# P\nno start\n${END}\n`,
    `${END}\n${START}\n`,
    `${OLD_BLOCK}\n${OLD_BLOCK}\n`,
  ]) {
    assert.throws(() => withRulesBlock(bad), /broken projboard block/, JSON.stringify(bad));
  }
});

test('init: creates the board, the rules block and the .gitignore line', () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), '# Mine\n\nDo not touch.\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules');
  const r = cli(repo, ['init']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Created the board/);
  assert.equal(readBoardJson(repo).tasks.length, 0);
  assert.equal(
    fs.readFileSync(path.join(repo, 'CLAUDE.md'), 'utf8'),
    `# Mine\n\nDo not touch.\n\n${RULES_BLOCK}\n`
  );
  assert.equal(fs.readFileSync(path.join(repo, '.gitignore'), 'utf8'), 'node_modules\n.board/*.lock\n');
});

test('init twice: keeps the board and changes no file', () => {
  const repo = makeRepo();
  cli(repo, ['init']);
  const id = addedId(cli(repo, ['add', 'Keep me']).stdout);
  const files = ['CLAUDE.md', '.gitignore'].map((f) => fs.readFileSync(path.join(repo, f), 'utf8'));
  const r = cli(repo, ['init']);
  assert.match(r.stdout, /already exists/);
  assert.match(r.stdout, /up to date/);
  assert.equal(readBoardJson(repo).tasks[0].id, id);
  assert.deepEqual(['CLAUDE.md', '.gitignore'].map((f) => fs.readFileSync(path.join(repo, f), 'utf8')), files);
});

test('init: a broken CLAUDE.md block stops before any write', () => {
  const repo = makeRepo();
  const broken = `# P\n${START}\nhalf a block\n`;
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), broken);
  const r = cli(repo, ['init']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /broken projboard block/);
  assert.equal(fs.readFileSync(path.join(repo, 'CLAUDE.md'), 'utf8'), broken);
  assert.equal(fs.existsSync(boardFile(repo)), false);
  assert.equal(fs.existsSync(path.join(repo, '.gitignore')), false);
});

test('init from a subfolder writes at the repo root', () => {
  const repo = makeRepo();
  fs.mkdirSync(path.join(repo, 'src'));
  cli(path.join(repo, 'src'), ['init']);
  assert.ok(fs.existsSync(path.join(repo, 'CLAUDE.md')));
  assert.ok(!fs.existsSync(path.join(repo, 'src', 'CLAUDE.md')));
});

test('init in a worktree names the project after the main checkout', () => {
  const repo = makeRepo();
  const wt = path.join(path.dirname(repo), `${path.basename(repo)}-wt`);
  git(repo, ['worktree', 'add', '-q', '-b', 'wt', wt]);
  try {
    cli(wt, ['init']);
    assert.equal(readBoardJson(repo).project, path.basename(repo));
  } finally {
    fs.rmSync(wt, { recursive: true, force: true });
  }
});

test('a command that needs a task ID says so, and --version prints the version', () => {
  for (const cmd of ['start', 'done', 'ask', 'answer', 'edit', 'remove']) {
    assert.throws(() => run([cmd]), /Give a task ID, like `projboard \w+ T-k3f9`/, cmd);
  }
  const v = require('../package.json').version;
  assert.equal(run(['--version']), `projboard ${v}\n`);
  assert.equal(run(['version']), `projboard ${v}\n`);
});
