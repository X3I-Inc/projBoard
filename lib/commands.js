'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { BoardError } = require('./errors');
const { commitInfo, repoName, repoRoot } = require('./git');
const { withRulesBlock, writeRulesBlock, ensureIgnoreLine } = require('./rules');
const { update } = require('./store');
const {
  STATUSES, OWNERS, nowIso, emptyBoard, newTaskId, findTask, orderFor,
} = require('./board');

const NO_BOARD = 'There is no board in this project yet. Run `projboard add "title"` to start one.';

function needBoard(board) {
  if (!board) throw new BoardError(NO_BOARD);
  return board;
}

function needText(value, what) {
  if (typeof value !== 'string' || !value.trim()) throw new BoardError(`Missing ${what}.`);
  return value.trim();
}

// Change one task's named fields and stamp updatedAt.
function changeTask(cwd, id, fn) {
  return update(cwd, (current) => {
    const board = needBoard(current);
    const task = findTask(board, id);
    const result = fn(task, board);
    task.updatedAt = nowIso();
    return { board, result };
  });
}

function setStatus(cwd, id, status) {
  return changeTask(cwd, id, (task) => {
    if (task.status === 'removed') throw new BoardError(`${task.id} was removed from the board.`);
    task.status = status;
    return task;
  });
}

function start(cwd, id) {
  const t = setStatus(cwd, id, 'progress');
  return `Started ${t.id}: ${t.title}`;
}

function done(cwd, id) {
  const t = setStatus(cwd, id, 'done');
  return `Done ${t.id}: ${t.title}`;
}

function ask(cwd, id, question) {
  const text = needText(question, 'question');
  const t = changeTask(cwd, id, (task) => {
    if (task.status === 'removed') throw new BoardError(`${task.id} was removed from the board.`);
    // An answered question stays on the card as a decision.
    if (task.question && task.answer) {
      task.decisions = [
        ...(task.decisions || []),
        { question: task.question, askedAt: task.askedAt, answer: task.answer, answeredAt: task.answeredAt },
      ];
    }
    task.question = text;
    task.askedAt = nowIso();
    delete task.answer;
    delete task.answeredAt;
    task.status = 'waiting';
    return task;
  });
  return `Asked on ${t.id}: ${t.question}\nWork on something else until it's answered.`;
}

// `expectedQuestion` is the question the founder saw. If it changed, the answer is refused.
function answer(cwd, id, text, expectedQuestion) {
  const reply = needText(text, 'answer');
  const t = changeTask(cwd, id, (task) => {
    const open = task.question && !task.answer;
    if (!open || (expectedQuestion !== undefined && expectedQuestion !== task.question)) {
      throw new BoardError('This question changed, reload.');
    }
    task.answer = reply;
    task.answeredAt = nowIso();
    if (task.status === 'waiting') task.status = 'next';
    return task;
  });
  return `Answered ${t.id}: ${t.answer}`;
}

function add(cwd, title, opts = {}) {
  if (opts.owner && !OWNERS.includes(opts.owner)) {
    throw new BoardError(`Owner must be one of: ${OWNERS.join(', ')}.`);
  }
  if (opts.status && !STATUSES.includes(opts.status)) {
    throw new BoardError(`Status must be one of: ${STATUSES.join(', ')}.`);
  }
  const t = update(cwd, (current) => {
    const board = current || emptyBoard(repoName(cwd));
    let commit = null;
    if (opts.from) {
      const want = String(opts.from).toLowerCase();
      const listed = board.otherWork.find((c) => c.sha.toLowerCase().startsWith(want));
      commit = listed ? { sha: listed.sha, date: listed.date, subject: listed.message } : commitInfo(cwd, opts.from);
      if (!commit) throw new BoardError(`Can't find commit ${opts.from}.`);
    }
    const name = title && title.trim() ? title.trim() : commit && commit.subject;
    if (!name) throw new BoardError('Missing title.');
    const after = opts.after ? findTask(board, opts.after) : null;
    const stamp = nowIso();
    const task = {
      id: newTaskId(board),
      title: name,
      status: opts.status || 'backlog',
      owner: opts.owner || 'ai',
      order: orderFor(board, after),
      createdAt: stamp,
      updatedAt: stamp,
    };
    if (opts.phase) task.phase = opts.phase;
    if (after && !opts.phase && after.phase) task.phase = after.phase;
    if (commit) {
      task.fromCommit = commit.sha;
      board.otherWork = board.otherWork.filter((c) => c.sha !== commit.sha);
      if (!board.checkedCommits.some((c) => c.sha === commit.sha)) {
        board.checkedCommits.push({ sha: commit.sha, date: commit.date });
      }
    }
    board.tasks.push(task);
    return { board, result: task };
  });
  return `Added ${t.id}: ${t.title}`;
}

const IGNORE_LINE = '.board/*.lock';

// Set up this project: the shared board, the CLAUDE.md rules block and the
// .gitignore line. Safe to run again; it only changes what's missing or old.
function init(cwd) {
  const root = repoRoot(cwd);
  const claudeMd = path.join(root, 'CLAUDE.md');
  // Check CLAUDE.md first, so a broken block stops everything before any write.
  withRulesBlock(readText(claudeMd));

  const created = update(cwd, (board) =>
    board ? { result: false } : { board: emptyBoard(repoName(cwd)), result: true }
  );
  const rulesChanged = writeRulesBlock(claudeMd);
  const ignoreChanged = ensureIgnoreLine(path.join(root, '.gitignore'), IGNORE_LINE);

  return [
    created ? 'Created the board.' : 'The board already exists; left it as is.',
    rulesChanged ? 'Wrote the rules block in CLAUDE.md.' : 'The CLAUDE.md rules block is up to date.',
    ignoreChanged ? `Added ${IGNORE_LINE} to .gitignore.` : '.gitignore already has the line.',
    `Using Node ${process.version} (${process.execPath}).`,
  ].join('\n');
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

module.exports = { start, done, ask, answer, add, init, NO_BOARD, IGNORE_LINE };
