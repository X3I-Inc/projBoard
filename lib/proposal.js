'use strict';

// Claude's first map of a project, waiting for the founder's review.
// `projboard propose --file map.json` saves it as proposal.json next to the live
// board. Nothing reaches the board until the founder saves it on the
// "What Claude mapped" screen, after ticking, editing or dropping each guess.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { BoardError } = require('./errors');
const { isDate, nowIso, newTaskId, emptyBoard, readBoard, writeBoard } = require('./board');
const { cleanStructure } = require('./structure');
const { boardPaths } = require('./store');
const { withLock } = require('./lock');
const { repoName } = require('./git');

const proposalFile = (dir) => path.join(dir, 'proposal.json');
const MAP_STATUSES = ['backlog', 'next', 'progress', 'done'];
const MAX_TASKS = 200;

const str = (v) => (typeof v === 'string' ? v.trim() : '');
function bad(msg) {
  throw new BoardError(`The map isn't right: ${msg}`);
}
function date(v, what) {
  if (v === undefined || v === null || v === '') return undefined;
  if (!isDate(v)) bad(`${what} must look like 2027-01-29 (got "${v}").`);
  return v;
}

// Check a proposal (Claude's, or the founder's edited copy) and return a clean one.
function cleanProposal(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad('it must be a JSON object.');
  const out = { tasks: [] };

  const readFrom = Array.isArray(input.readFrom) ? input.readFrom.map(str).filter(Boolean).slice(0, 20) : [];
  if (readFrom.length) out.readFrom = readFrom;

  if (input.launch !== undefined && input.launch !== null) {
    const l = input.launch;
    if (typeof l !== 'object') bad('"launch" must be an object with a "date".');
    const d = date(l.date, 'The launch date');
    if (d) {
      out.launch = { date: d };
      if (l.guessed) {
        out.launch.guessed = true;
        if (str(l.why)) out.launch.why = str(l.why);
      }
    }
  }

  const phaseNames = new Set();
  out.phases = (Array.isArray(input.phases) ? input.phases : []).map((p, i) => {
    if (!p || typeof p !== 'object') bad(`phase ${i + 1} isn't an object.`);
    const name = str(p.name);
    if (!name) bad(`phase ${i + 1} needs a "name".`);
    if (phaseNames.has(name)) bad(`two phases are called "${name}".`);
    phaseNames.add(name);
    const ph = { name };
    const start = date(p.start, `The start of "${name}"`);
    const end = date(p.end, `The end of "${name}"`);
    if (start) ph.start = start;
    if (end) ph.end = end;
    if (start && end && start > end) bad(`"${name}" ends before it starts.`);
    if (p.guessed && (start || end)) {
      ph.guessed = true;
      if (str(p.why)) ph.why = str(p.why);
    }
    return ph;
  });

  if (input.structure !== undefined && input.structure !== null) {
    out.structure = cleanStructure(input.structure);
  }
  const partIds = new Set(((out.structure && out.structure.parts) || []).map((p) => p.id));

  const tasks = Array.isArray(input.tasks) ? input.tasks : [];
  if (!tasks.length) bad('"tasks" must list at least one task.');
  if (tasks.length > MAX_TASKS) bad(`keep it to ${MAX_TASKS} tasks or fewer.`);
  out.tasks = tasks.map((t, i) => {
    if (!t || typeof t !== 'object') bad(`task ${i + 1} isn't an object.`);
    const title = str(t.title);
    if (!title) bad(`task ${i + 1} needs a "title".`);
    const task = { title };
    const phase = str(t.phase);
    if (phase) task.phase = phase;
    const owner = str(t.owner) || 'ai';
    if (!['ai', 'me'].includes(owner)) bad(`"${title}": owner must be "ai" or "me".`);
    task.owner = owner;
    const status = str(t.status) || 'backlog';
    if (!MAP_STATUSES.includes(status)) bad(`"${title}": status must be one of ${MAP_STATUSES.join(', ')}.`);
    task.status = status;
    const due = date(t.due, `The due date of "${title}"`);
    if (due) {
      task.due = due;
      if (t.dateGuessed || t.guessed) {
        task.dateGuessed = true;
        if (str(t.why)) task.why = str(t.why);
      }
    }
    if (str(t.note)) task.note = str(t.note);
    const part = str(t.part).toLowerCase();
    if (part && partIds.has(part)) task.part = part;
    return task;
  });
  return out;
}

function readProposalText(dir) {
  try {
    return fs.readFileSync(proposalFile(dir), 'utf8');
  } catch {
    return null;
  }
}

function readProposal(dir) {
  const text = readProposalText(dir);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const revOf = (text) => (text === null ? '' : crypto.createHash('sha1').update(text).digest('hex'));
const proposalRev = (dir) => revOf(readProposalText(dir));

// Save Claude's proposal (from a file, or - for stdin) for the founder's review.
function propose(cwd, file) {
  if (!file) throw new BoardError('Give the map file: `projboard propose --file map.json`.');
  let raw;
  try {
    raw = fs.readFileSync(file === '-' ? 0 : path.resolve(cwd, file), 'utf8');
  } catch (err) {
    throw new BoardError(`Can't read ${file} (${err.code || err.message}).`);
  }
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    throw new BoardError(`${file} isn't valid JSON.`);
  }
  const clean = { ...cleanProposal(input), proposedAt: nowIso() };
  const { dir, lock } = boardPaths(cwd);
  fs.mkdirSync(dir, { recursive: true });
  withLock(lock, () => {
    const tmp = `${proposalFile(dir)}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(clean, null, 2)}\n`);
    fs.renameSync(tmp, proposalFile(dir));
  });
  const guesses = countGuesses(clean);
  return [
    `Saved Claude's map for review: ${clean.phases.length} phase(s), ${clean.tasks.length} task(s)` +
      `${clean.structure ? `, ${clean.structure.parts.length} part(s)` : ''}, ${guesses} guess(es).`,
    'Nothing is on the board yet. Run `projboard open` so the founder can review it on "What Claude mapped".',
  ].join('\n');
}

function dropProposal(cwd) {
  const { dir, lock } = boardPaths(cwd);
  const had = withLock(lock, () => {
    const there = fs.existsSync(proposalFile(dir));
    fs.rmSync(proposalFile(dir), { force: true });
    return there;
  });
  return had ? 'Dropped the map that was waiting for review.' : 'There was no map waiting for review.';
}

function countGuesses(p) {
  return (p.launch && p.launch.guessed ? 1 : 0) +
    p.phases.filter((x) => x.guessed).length +
    p.tasks.filter((t) => t.dateGuessed).length +
    ((p.structure && p.structure.connections) || []).filter((c) => c.guessed).length;
}

// The founder's reviewed copy goes on the board, through the board's lock.
// `rev` is the version of proposal.json the founder reviewed: if Claude replaced
// it meanwhile, nothing is saved.
function applyProposal(cwd, edited, rev) {
  const { dir, lock, board: boardFile } = boardPaths(cwd);
  const clean = cleanProposal(edited);
  // One lock for the check, the board write and removing proposal.json.
  return withLock(lock, () => {
    if (!rev || rev !== proposalRev(dir)) throw new BoardError('Claude changed the map meanwhile, reload.');
    const board = readBoard(boardFile) || emptyBoard(repoName(cwd));
    const stamp = nowIso();
    if (clean.launch) board.launch = clean.launch;
    if (!Array.isArray(board.phases)) board.phases = [];
    for (const p of clean.phases) {
      const at = board.phases.findIndex((x) => (x.name || x.id) === p.name);
      if (at >= 0) board.phases[at] = { ...board.phases[at], ...p };
      else board.phases.push(p);
    }
    if (clean.structure) board.structure = cleanStructure(clean.structure, board.structure);
    const orders = board.tasks.map((t) => Number(t.order)).filter(Number.isFinite);
    let order = orders.length ? Math.max(...orders) : 0;
    for (const t of clean.tasks) {
      const task = {
        id: newTaskId(board),
        title: t.title,
        status: t.status,
        owner: t.owner,
        order: ++order,
        createdAt: stamp,
        updatedAt: stamp,
      };
      if (t.phase) task.phase = t.phase;
      if (t.part) task.part = t.part;
      if (t.due) {
        task.due = t.due;
        if (t.dateGuessed) {
          task.dateGuessed = true;
          if (t.why) task.dueWhy = t.why;
        }
      }
      if (t.note) task.note = t.note;
      board.tasks.push(task);
    }
    board.mappedAt = stamp;
    if (clean.readFrom) board.mappedFrom = clean.readFrom;
    writeBoard(boardFile, board);
    fs.rmSync(proposalFile(dir), { force: true });
    return `Saved the map: ${clean.tasks.length} task(s), ${clean.phases.length} phase(s).`;
  });
}

module.exports = {
  proposalFile, readProposal, proposalRev, cleanProposal, propose, dropProposal, applyProposal, countGuesses,
};
