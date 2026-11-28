'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { BoardError } = require('./errors');

const VERSION = 1;
const STATUSES = ['backlog', 'next', 'progress', 'waiting', 'done', 'removed'];
const OWNERS = ['ai', 'me'];

const TOP_KEYS = [
  'version', 'project', 'mappedAt', 'mappedFrom', 'launch', 'phases', 'tasks', 'structure',
  'otherWork', 'dismissedCommits', 'checkedCommits',
];
const TASK_KEYS = [
  'id', 'title', 'phase', 'part', 'status', 'owner', 'order', 'due', 'dateGuessed', 'dueWhy',
  'note', 'question', 'options', 'askedAt', 'answer', 'answeredAt', 'pickedUpAt', 'decisions',
  'fromCommit', 'createdAt', 'updatedAt', 'removedAt',
];
const PHASE_KEYS = ['id', 'name', 'start', 'end', 'guessed', 'why'];
const PART_KEYS = ['id', 'kind', 'name', 'what', 'x', 'y'];
const CONNECTION_KEYS = ['id', 'from', 'verb', 'to', 'text', 'guessed', 'why', 'confirmedAt'];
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
  if (listName === 'phases') return PHASE_KEYS;
  if (listName === 'parts') return PART_KEYS;
  if (listName === 'connections') return CONNECTION_KEYS;
  return COMMIT_KEYS;
}

// A list as one item per line, indented by `pad`.
function listLines(name, items, pad, comma) {
  const lines = [`${pad}${JSON.stringify(name)}: [`];
  items.forEach((item, j) => {
    const sep = j < items.length - 1 ? ',' : '';
    lines.push(`${pad}  ${JSON.stringify(ordered(item, itemKeys(name)))}${sep}`);
  });
  lines.push(`${pad}]${comma}`);
  return lines;
}

function serialize(board) {
  const top = ordered(board, TOP_KEYS);
  const entries = Object.entries(top);
  const lines = ['{'];
  entries.forEach(([key, value], i) => {
    const comma = i < entries.length - 1 ? ',' : '';
    const name = JSON.stringify(key);
    if (LIST_KEYS.has(key) && Array.isArray(value) && value.length) {
      lines.push(...listLines(key, value, '  ', comma));
    } else if (key === 'structure' && value && typeof value === 'object') {
      // The structure map: its parts and connections one per line too.
      const inner = Object.entries(ordered(value, ['parts', 'connections']));
      lines.push(`  ${name}: {`);
      inner.forEach(([k, v], j) => {
        const c = j < inner.length - 1 ? ',' : '';
        if (Array.isArray(v) && v.length) lines.push(...listLines(k, v, '    ', c));
        else lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)}${c}`);
      });
      lines.push(`  }${comma}`);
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

// A calendar date, YYYY-MM-DD, that really exists.
function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function needDate(s, what = 'date') {
  if (!isDate(s)) throw new BoardError(`The ${what} must look like 2027-01-29 (got "${s == null ? '' : s}").`);
  return s;
}

module.exports = {
  VERSION, STATUSES, OWNERS,
  nowIso, emptyBoard, serialize, readBoard, writeBoard, newTaskId, findTask, orderFor,
  isDate, needDate,
};
