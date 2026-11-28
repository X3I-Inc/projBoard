'use strict';

const { hasHead, logCommits } = require('./git');
const { load, update } = require('./store');
const { serialize, nowIso } = require('./board');
const { keepsSavedCopy, readSavedCopy, writeSavedCopy } = require('./saved');

const WINDOW_DAYS = 14;

function windowStart() {
  return new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Matches any task ID on the board as a whole word, so "T-k3f9: fix" counts but "T-k3f99" doesn't.
function taskIdPattern(board) {
  const ids = board.tasks.map((t) => String(t.id)).filter(Boolean);
  if (!ids.length) return null;
  return new RegExp(`(?<![A-Za-z0-9-])(?:${ids.map(escapeRe).join('|')})(?![A-Za-z0-9])`, 'i');
}

// Why a commit is or isn't "other work". Only 'other' lands in otherWork.
function classify(commit, idPattern) {
  if (commit.parents.length > 1) return 'merge';
  if (commit.files.length && commit.files.every((f) => f.startsWith('.board/'))) return 'board-only';
  if (idPattern && idPattern.test(commit.message)) return 'named';
  return 'other';
}

function knownShas(board) {
  return new Set([
    ...board.checkedCommits.map((c) => c.sha),
    ...board.otherWork.map((c) => c.sha),
    ...board.dismissedCommits.map((c) => c.sha),
  ]);
}

// Commits from the last 14 days, on every local branch, that aren't on the board yet
// go into otherWork. Every commit looked at is remembered by SHA, so rebases, squash
// merges, branch switches and fresh clones need no special case.
// With no live board but a saved copy (a fresh clone or a new machine), the saved
// copy becomes the live board. In the main checkout on the default branch, sync
// then rewrites the saved copy from the live board.
function sync(cwd) {
  const result = update(cwd, (live) => {
    let board = live;
    let imported = false;
    if (!board) {
      board = readSavedCopy(cwd);
      if (!board) return { result: { noBoard: true } };
      imported = true;
    }
    const before = imported ? '' : serialize(board);
    // Answers the founder gave are picked up by this session now.
    const stamp = nowIso();
    for (const t of board.tasks) {
      if (t.answer && !t.pickedUpAt) t.pickedUpAt = stamp;
    }
    const since = windowStart();
    const commits = hasHead(cwd) ? logCommits(cwd, ['--branches', 'HEAD'], since) : [];
    const reachable = new Set(commits.map((c) => c.sha));
    const fresh = (c) => new Date(c.date) >= since;

    board.checkedCommits = board.checkedCommits.filter(fresh);
    board.dismissedCommits = board.dismissedCommits.filter(fresh);
    // A rebased or deleted branch's old commits drop out instead of piling up.
    board.otherWork = board.otherWork.filter((c) => fresh(c) && reachable.has(c.sha));

    const known = knownShas(board);
    const idPattern = taskIdPattern(board);
    const added = [];
    for (const c of [...commits].reverse()) {
      if (known.has(c.sha)) continue;
      known.add(c.sha);
      if (classify(c, idPattern) === 'other') {
        const entry = { sha: c.sha, date: c.date, message: c.subject };
        board.otherWork.push(entry);
        added.push(entry);
      } else {
        board.checkedCommits.push({ sha: c.sha, date: c.date });
      }
    }
    const changed = serialize(board) !== before;
    return { board: changed ? board : null, result: { board, added, imported } };
  });
  if (!result.noBoard && keepsSavedCopy(cwd)) {
    writeSavedCopy(cwd, result.board);
    result.savedCopy = true;
  }
  return result;
}

// Read-only and quick, for the Stop hook: commits on HEAD from the last 14 days that
// sync would put in otherWork but hasn't seen yet.
function check(cwd) {
  const board = load(cwd);
  if (!board || !hasHead(cwd)) return { noBoard: !board, pending: [] };
  const known = knownShas(board);
  const idPattern = taskIdPattern(board);
  const pending = logCommits(cwd, ['HEAD'], windowStart())
    .filter((c) => !known.has(c.sha) && classify(c, idPattern) === 'other');
  return { noBoard: false, pending };
}

module.exports = { sync, check, classify, taskIdPattern, WINDOW_DAYS };
