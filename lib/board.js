'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { BoardError } = require('./errors');

const VERSION = 1;
const STATUSES = ['backlog', 'next', 'progress', 'waiting', 'done', 'removed'];
const OWNERS = ['ai', 'me'];

const TOP_KEYS = [
  'version', 'project', 'launch', 'phases', 'tasks',
  'otherWork', 'dismissedCommits', 'checkedCommits',
];
const TASK_KEYS = [
  'id', 'title', 'phase', 'status', 'owner', 'order', 'due', 'dateGuessed',
  'question', 'askedAt', 'answer', 'answeredAt', 'decisions', 'fromCommit',
  'createdAt', 'updatedAt',
];
const COMMIT_KEYS = ['sha', 'date', 'message'];
// Lists written one item per line, so git diffs of the saved copy stay small.
const LIST_KEYS = new Set(['phases', 'tasks', 'otherWork', 'dismissedCommits', 'checkedCommits']);

function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function emptyBoard(project) {
  return {
    version: VERSION,
    project,
    phases: [],
    tasks: [],
    otherWork: [],
    dismissedCommits: [],
    checkedCommits: [],
  };
}

// Known keys first in a fixed order, then the rest alphabetically. Nested values too.
function ordered(value, known = []) {
  if (Array.isArray(value)) return value.map((v) => ordered(v));
  if (!value || typeof value !== 'object') return value;
  const keys = Object.keys(value);
  const first = known.filter((k) => keys.includes(k));
  const rest = keys.filter((k) => !known.includes(k)).sort();
  const out = {};
  for (const k of [...first, ...rest]) {
    if (value[k] !== undefined) out[k] = ordered(value[k]);
  }
  return out;
}

function itemKeys(listName) {
  if (listName === 'tasks') return TASK_KEYS;
  if (listName === 'phases') return ['id', 'name'];
  return COMMIT_KEYS;
}

function serialize(board) {
  const top = ordered(board, TOP_KEYS);
  const entries = Object.entries(top);
  const lines = ['{'];
  entries.forEach(([key, value], i) => {
    const comma = i < entries.length - 1 ? ',' : '';
    const name = JSON.stringify(key);
    if (LIST_KEYS.has(key) && Array.isArray(value) && value.length) {
      lines.push(`  ${name}: [`);
      value.forEach((item, j) => {
        const sep = j < value.length - 1 ? ',' : '';
        lines.push(`    ${JSON.stringify(ordered(item, itemKeys(key)))}${sep}`);
      });
      lines.push(`  ]${comma}`);
    } else {
      lines.push(`  ${name}: ${JSON.stringify(value)}${comma}`);
    }
  });
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

// Fill in lists an older or hand-edited board may lack.
function normalize(board) {
  for (const key of LIST_KEYS) if (!Array.isArray(board[key])) board[key] = [];
  return board;
}

function readBoard(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  try {
    return normalize(JSON.parse(raw));
  } catch {
    throw new BoardError(
      `The board file isn't valid JSON: ${file}\nFix it by hand, or restore it from .board/board.json.`
    );
  }
}

// Write a temp file next to the board, then rename it over. A crash leaves the old file.
function writeBoard(file, board) {
  const tmp = path.join(
    path.dirname(file),
    `.board.json.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  );
  try {
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, serialize(board));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw new BoardError(`Couldn't save the board (${err.code || err.message}). Nothing was changed.`);
  }
}

const ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
function newTaskId(board) {
  const taken = new Set(board.tasks.map((t) => String(t.id).toLowerCase()));
  for (;;) {
    let id = 'T-';
    for (let i = 0; i < 4; i++) id += ID_CHARS[crypto.randomInt(ID_CHARS.length)];
    if (!taken.has(id.toLowerCase())) return id;
  }
}

function findTask(board, id) {
  const want = String(id || '').toLowerCase();
  const task = board.tasks.find((t) => String(t.id).toLowerCase() === want);
  if (!task) throw new BoardError(`There's no task ${id} on the board.`);
  return task;
}

// Order for a new task: at the end, or right after `afterTask`.
function orderFor(board, afterTask) {
  const orders = board.tasks.map((t) => Number(t.order)).filter(Number.isFinite);
  const max = orders.length ? Math.max(...orders) : 0;
  if (!afterTask) return max + 1;
  const after = Number(afterTask.order) || 0;
  const higher = orders.filter((o) => o > after);
  return higher.length ? (after + Math.min(...higher)) / 2 : after + 1;
}

module.exports = {
  VERSION, STATUSES, OWNERS,
  nowIso, emptyBoard, serialize, readBoard, writeBoard, newTaskId, findTask, orderFor,
};
