'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ROOT, GIT_ENV, tmpDir, makeRepo, commit, git, cli, boardFile, readBoardJson, addedId } = require('./helpers');

// Run a hook script the way Claude Code does: JSON on stdin, from some other cwd.
function hook(name, input) {
  const stdout = execFileSync(process.execPath, [path.join(ROOT, 'hooks', name)], {
    cwd: tmpDir(), env: GIT_ENV, input: JSON.stringify(input), encoding: 'utf8',
  });
  return stdout;
}

const stopInput = (repo, extra = {}) => ({
  session_id: 's1', hook_event_name: 'Stop', cwd: repo, stop_hook_active: false, ...extra,
});

test('hooks.json wires both hooks to scripts that exist', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  const [start] = cfg.hooks.SessionStart;
  assert.deepEqual(start.matcher.split('|').sort(), ['clear', 'compact', 'resume', 'startup']);
  for (const entry of [start, cfg.hooks.Stop[0]]) {
    const cmd = entry.hooks[0].command;
    const script = /hooks\/([\w-]+\.js)/.exec(cmd)[1];
    assert.ok(cmd.includes('${CLAUDE_PLUGIN_ROOT}'));
    assert.ok(fs.existsSync(path.join(ROOT, 'hooks', script)), script);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'projboard');
});

test('SessionStart: syncs and prints the board summary', () => {
  const repo = makeRepo();
  const id = addedId(cli(repo, ['add', 'Build the lock']).stdout);
  cli(repo, ['start', id]);
  const sha = commit(repo, 'x.txt', 'x', 'stray work');
  const out = hook('session-start.js', { hook_event_name: 'SessionStart', source: 'startup', cwd: repo });
  assert.match(out, /^ProjBoard: /);
  assert.match(out, new RegExp(`In progress:\\n {2}${id} {2}Build the lock`));
  assert.match(out, new RegExp(sha.slice(0, 7)));
  assert.ok(readBoardJson(repo).otherWork.some((c) => c.sha === sha), 'sync wrote the board');
});

test('SessionStart: silent when the project has no board or is not a repo', () => {
  assert.equal(hook('session-start.js', { cwd: makeRepo() }), '');
  assert.equal(hook('session-start.js', { cwd: tmpDir() }), '');
});

test('SessionStart: a broken board gives a short note, not a crash', () => {
  const repo = makeRepo();
  cli(repo, ['add', 'A']);
  fs.writeFileSync(boardFile(repo), 'nope');
  assert.match(hook('session-start.js', { cwd: repo }), /couldn't sync the board/);
});

test('Stop: lets the turn end when the board is up to date', () => {
  const repo = makeRepo();
  cli(repo, ['add', 'A']);
  cli(repo, ['sync']);
  assert.equal(hook('stop.js', stopInput(repo)), '');
});

test('Stop: unchecked commits -> blocks once with a sync request', () => {
  const repo = makeRepo();
  cli(repo, ['add', 'A']);
  cli(repo, ['sync']);
  commit(repo, 'x.txt', 'x', 'not on the board');
  const before = fs.readFileSync(boardFile(repo), 'utf8');
  const head = git(repo, ['rev-parse', 'HEAD']);
  const out = JSON.parse(hook('stop.js', stopInput(repo)));
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /projboard sync/);
  assert.equal(fs.readFileSync(boardFile(repo), 'utf8'), before, 'the hook never writes');
  assert.equal(git(repo, ['rev-parse', 'HEAD']), head, 'the hook never commits');
});

test('Stop: stop_hook_active -> always lets the turn end', () => {
  const repo = makeRepo();
  cli(repo, ['add', 'A']);
  commit(repo, 'x.txt', 'x', 'not on the board');
  assert.equal(hook('stop.js', stopInput(repo, { stop_hook_active: true })), '');
});

test('Stop: after the sync it asked for, it lets the turn end', () => {
  const repo = makeRepo();
  cli(repo, ['add', 'A']);
  commit(repo, 'x.txt', 'x', 'not on the board');
  assert.ok(hook('stop.js', stopInput(repo)));
  cli(repo, ['sync']);
  assert.equal(hook('stop.js', stopInput(repo)), '');
});

test('Stop: commits that name a task or only touch .board/ never block', () => {
  const repo = makeRepo();
  const id = addedId(cli(repo, ['add', 'A']).stdout);
  cli(repo, ['sync']);
  commit(repo, 'x.txt', 'x', `${id}: real work`);
  commit(repo, '.board/board.json', '{}', 'save board');
  assert.equal(hook('stop.js', stopInput(repo)), '');
});

test('Stop: no board, no repo, or bad input -> lets the turn end', () => {
  assert.equal(hook('stop.js', stopInput(makeRepo())), '');
  assert.equal(hook('stop.js', stopInput(tmpDir())), '');
  const out = execFileSync(process.execPath, [path.join(ROOT, 'hooks', 'stop.js')], {
    cwd: tmpDir(), env: GIT_ENV, input: 'not json', encoding: 'utf8',
  });
  assert.equal(out, '');
});
