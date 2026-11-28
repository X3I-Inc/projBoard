'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { serialize } = require('../lib/board');
const { makeRepo, commit, git, cli, boardFile, readBoardJson, addedId } = require('./helpers');

const otherShas = (repo) => readBoardJson(repo).otherWork.map((c) => c.sha);
const checkedShas = (repo) => readBoardJson(repo).checkedCommits.map((c) => c.sha);

// A repo with a board whose first commit is already looked at.
function repoWithBoard() {
  const repo = makeRepo();
  const id = addedId(cli(repo, ['add', 'Existing task']).stdout);
  cli(repo, ['sync']);
  return { repo, id };
}

test('a commit that names no task goes to Other work', () => {
  const { repo } = repoWithBoard();
  const sha = commit(repo, 'a.txt', 'a', 'tweak README badges');
  const r = cli(repo, ['sync']);
  assert.match(r.stdout, /1 new commit\(s\) under Other work/);
  assert.match(r.stdout, new RegExp(`${sha.slice(0, 7)} {2}tweak README badges`));
  const entry = readBoardJson(repo).otherWork.find((c) => c.sha === sha);
  assert.equal(entry.message, 'tweak README badges');
  assert.ok(entry.date);
});

test('skipped: commits naming a task, .board-only commits and merges', () => {
  const { repo, id } = repoWithBoard();
  const baseline = otherShas(repo);
  const named = commit(repo, 'a.txt', 'a', `${id}: add the thing`);
  const namedInBody = commit(repo, 'b.txt', 'b', `small fix\n\nPart of ${id.toUpperCase()}.`);
  const boardOnly = commit(repo, '.board/board.json', '{}', 'update board');
  git(repo, ['checkout', '-q', '-b', 'side']);
  const side = commit(repo, 'side.txt', 's', `${id}: side work`);
  git(repo, ['checkout', '-q', 'main']);
  commit(repo, 'c.txt', 'c', `${id}: main work`);
  git(repo, ['merge', '-q', '--no-ff', '-m', 'Merge branch side', 'side']);
  const merge = git(repo, ['rev-parse', 'HEAD']);

  cli(repo, ['sync']);
  assert.deepEqual(otherShas(repo), baseline);
  for (const sha of [named, namedInBody, boardOnly, side, merge]) {
    assert.ok(checkedShas(repo).includes(sha), `${sha} is remembered as checked`);
  }
});

test('an ID that is not on the board does not count', () => {
  const { repo } = repoWithBoard();
  const sha = commit(repo, 'a.txt', 'a', 'T-zzzz: typo in the ID');
  cli(repo, ['sync']);
  assert.ok(otherShas(repo).includes(sha));
});

test('sync reads all local branches, and only the last 14 days', () => {
  const { repo } = repoWithBoard();
  git(repo, ['checkout', '-q', '-b', 'archive']);
  const old = commit(repo, 'o.txt', 'o', 'old work', { daysAgo: 20 });
  git(repo, ['checkout', '-q', 'main']);
  git(repo, ['checkout', '-q', '-b', 'feature']);
  const onFeature = commit(repo, 'f.txt', 'f', 'feature work');
  git(repo, ['checkout', '-q', 'main']);
  cli(repo, ['sync']);
  assert.ok(otherShas(repo).includes(onFeature));
  assert.ok(!otherShas(repo).includes(old));
  assert.ok(!checkedShas(repo).includes(old));
});

test('sync twice adds nothing twice and does not rewrite the file', () => {
  const { repo } = repoWithBoard();
  commit(repo, 'a.txt', 'a', 'untracked work');
  cli(repo, ['sync']);
  const before = fs.readFileSync(boardFile(repo), 'utf8');
  const mtime = fs.statSync(boardFile(repo)).mtimeMs;
  const r = cli(repo, ['sync']);
  assert.match(r.stdout, /^Synced\.\n/);
  assert.equal(fs.readFileSync(boardFile(repo), 'utf8'), before);
  assert.equal(fs.statSync(boardFile(repo)).mtimeMs, mtime);
});

test('rebase: the old SHAs drop out, the new ones come in once', () => {
  const { repo } = repoWithBoard();
  git(repo, ['checkout', '-q', '-b', 'feature']);
  const f1 = commit(repo, 'f1.txt', '1', 'feature one');
  const f2 = commit(repo, 'f2.txt', '2', 'feature two');
  cli(repo, ['sync']);
  git(repo, ['checkout', '-q', 'main']);
  commit(repo, 'm.txt', 'm', 'main moves on');
  git(repo, ['checkout', '-q', 'feature']);
  git(repo, ['rebase', '-q', 'main']);
  cli(repo, ['sync']);
  const shas = otherShas(repo);
  assert.ok(!shas.includes(f1) && !shas.includes(f2), 'pre-rebase SHAs are gone');
  const messages = readBoardJson(repo).otherWork.map((c) => c.message);
  assert.equal(messages.filter((m) => m === 'feature one').length, 1);
  assert.equal(messages.filter((m) => m === 'feature two').length, 1);
});

test('squash merge: listed once, and branch commits leave once the branch is gone', () => {
  const { repo } = repoWithBoard();
  git(repo, ['checkout', '-q', '-b', 'feature']);
  const f1 = commit(repo, 'f1.txt', '1', 'feature one');
  commit(repo, 'f2.txt', '2', 'feature two');
  cli(repo, ['sync']);
  git(repo, ['checkout', '-q', 'main']);
  git(repo, ['merge', '-q', '--squash', 'feature']);
  git(repo, ['commit', '-q', '-m', 'Feature, squashed']);
  const squash = git(repo, ['rev-parse', 'HEAD']);
  git(repo, ['branch', '-q', '-D', 'feature']);
  cli(repo, ['sync']);
  const shas = otherShas(repo);
  assert.equal(shas.filter((s) => s === squash).length, 1);
  assert.ok(!shas.includes(f1));
  cli(repo, ['sync']);
  assert.equal(otherShas(repo).filter((s) => s === squash).length, 1);
});

test('dismissed commits stay out', () => {
  const { repo } = repoWithBoard();
  const sha = commit(repo, 'a.txt', 'a', 'not worth a task');
  const board = readBoardJson(repo);
  board.dismissedCommits.push({ sha, date: new Date().toISOString() });
  fs.writeFileSync(boardFile(repo), serialize(board));
  cli(repo, ['sync']);
  assert.ok(!otherShas(repo).includes(sha));
});

test('entries older than 14 days are pruned from every list', () => {
  const { repo } = repoWithBoard();
  const old = new Date(Date.now() - 15 * 86400000).toISOString();
  const board = readBoardJson(repo);
  board.checkedCommits.push({ sha: 'a'.repeat(40), date: old });
  board.dismissedCommits.push({ sha: 'b'.repeat(40), date: old });
  board.otherWork.push({ sha: 'c'.repeat(40), date: old, message: 'old' });
  fs.writeFileSync(boardFile(repo), serialize(board));
  cli(repo, ['sync']);
  const after = readBoardJson(repo);
  assert.ok(!after.checkedCommits.some((c) => c.sha === 'a'.repeat(40)));
  assert.equal(after.dismissedCommits.length, 0);
  assert.ok(!after.otherWork.some((c) => c.sha === 'c'.repeat(40)));
});

test('sync from a worktree updates the one shared board', () => {
  const { repo } = repoWithBoard();
  const wt = path.join(path.dirname(repo), `${path.basename(repo)}-wt`);
  git(repo, ['worktree', 'add', '-q', '-b', 'wt-branch', wt]);
  try {
    const sha = commit(wt, 'w.txt', 'w', 'work in the worktree');
    cli(wt, ['sync']);
    assert.ok(otherShas(repo).includes(sha));
  } finally {
    fs.rmSync(wt, { recursive: true, force: true });
  }
});

test('no board: sync says so and creates nothing', () => {
  const repo = makeRepo();
  const r = cli(repo, ['sync']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /no board in this project yet/);
  assert.equal(fs.existsSync(boardFile(repo)), false);
});

test('check: never writes, and flags only commits sync would list', () => {
  const { repo, id } = repoWithBoard();
  assert.match(cli(repo, ['check']).stdout, /up to date/);

  commit(repo, 'a.txt', 'a', `${id}: on the board`);
  commit(repo, '.board/board.json', '{}', 'board only');
  assert.match(cli(repo, ['check']).stdout, /up to date/);

  commit(repo, 'b.txt', 'b', 'not on the board');
  const before = fs.readFileSync(boardFile(repo), 'utf8');
  assert.match(cli(repo, ['check']).stdout, /1 commit\(s\) aren't on the board yet/);
  assert.equal(fs.readFileSync(boardFile(repo), 'utf8'), before);

  cli(repo, ['sync']);
  assert.match(cli(repo, ['check']).stdout, /up to date/);
});

test('check looks at HEAD only', () => {
  const { repo } = repoWithBoard();
  git(repo, ['checkout', '-q', '-b', 'other']);
  commit(repo, 'o.txt', 'o', 'elsewhere');
  git(repo, ['checkout', '-q', 'main']);
  assert.match(cli(repo, ['check']).stdout, /up to date/);
});
