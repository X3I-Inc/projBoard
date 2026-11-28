'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { BoardError } = require('./errors');
const { commitInfo, repoName, repoRoot } = require('./git');
const {
  withRulesBlock, writeRulesBlock, ensureIgnoreLine, withoutRulesBlock, removeRulesBlock, removeIgnoreLine,
} = require('./rules');
const { update } = require('./store');
const {
  STATUSES, OWNERS, nowIso, emptyBoard, newTaskId, findTask, orderFor, needDate,
} = require('./board');
const { cleanStructure } = require('./structure');
const { registerProject, unregisterProject } = require('./projects');
const { writeSavedCopy, readSavedCopy, SAVED_COPY } = require('./saved');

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

function ask(cwd, id, question, options) {
  const text = needText(question, 'question');
  const quick = [].concat(options || []).map((o) => String(o).trim()).filter(Boolean);
  if (quick.length > 4) throw new BoardError('Give at most 4 --option quick replies.');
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
    if (quick.length) task.options = quick;
    else delete task.options;
    delete task.answer;
    delete task.answeredAt;
    delete task.pickedUpAt;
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

  const saved = readSavedCopy(cwd);
  const created = update(cwd, (board) => {
    if (board) return { result: false };
    return { board: saved || emptyBoard(repoName(cwd)), result: saved ? 'imported' : true };
  });
  const rulesChanged = writeRulesBlock(claudeMd);
  const ignoreChanged = ensureIgnoreLine(path.join(root, '.gitignore'), IGNORE_LINE);
  let listed;
  try {
    listed = registerProject(cwd) ? 'Added this project to the project list.' : null;
  } catch (err) {
    listed = `Couldn't add this project to the project list (${err.message}). The board works anyway.`;
  }

  return [
    created === 'imported' ? `Imported the board from ${SAVED_COPY}.`
      : created ? 'Created the board.' : 'The board already exists; left it as is.',
    rulesChanged ? 'Wrote the rules block in CLAUDE.md.' : 'The CLAUDE.md rules block is up to date.',
    ignoreChanged ? `Added ${IGNORE_LINE} to .gitignore.` : '.gitignore already has the line.',
    listed,
    `Using Node ${process.version} (${process.execPath}).`,
  ].filter(Boolean).join('\n');
}

// Take ProjBoard out of this project: the rules block, the .gitignore line and the
// project list entry. The board stays unless `deleteBoard` is set.
function uninstall(cwd, { deleteBoard = false } = {}) {
  const root = repoRoot(cwd);
  const claudeMd = path.join(root, 'CLAUDE.md');
  // Check CLAUDE.md first, so a broken block stops everything before any change.
  withoutRulesBlock(readText(claudeMd));
  const out = [];
  const rules = removeRulesBlock(claudeMd);
  out.push(rules === 'deleted' ? 'Removed CLAUDE.md (it held only the rules block).'
    : rules ? 'Removed the rules block from CLAUDE.md.' : 'CLAUDE.md has no rules block.');
  const ignore = removeIgnoreLine(path.join(root, '.gitignore'), IGNORE_LINE);
  out.push(ignore === 'deleted' ? `Removed .gitignore (it held only ${IGNORE_LINE}).`
    : ignore ? `Removed ${IGNORE_LINE} from .gitignore.` : '.gitignore has no ProjBoard line.');
  try {
    if (unregisterProject(cwd)) out.push('Took this project off the project list.');
  } catch (err) {
    out.push(`Couldn't update the project list (${err.message}).`);
  }
  const { dir } = require('./store').boardPaths(cwd);
  const saved = path.join(root, SAVED_COPY);
  if (deleteBoard) {
    stopViewer(dir);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(saved, { force: true });
    try {
      fs.rmdirSync(path.dirname(saved));
    } catch {
      // .board has other files, or is gone.
    }
    out.push(`Deleted the board (${path.relative(root, dir) || dir} and ${SAVED_COPY}).`);
  } else {
    stopViewer(dir);
    out.push(`Left the board in place (${path.relative(root, dir)}${fs.existsSync(saved) ? ` and ${SAVED_COPY}` : ''}).`);
  }
  return out.join('\n');
}

function stopViewer(dir) {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(dir, 'viewer.json'), 'utf8'));
    if (Number.isInteger(info.pid) && info.pid !== process.pid) process.kill(info.pid);
  } catch {
    // No viewer running.
  }
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

// Remove the founder's answer again, before any session picked it up (the viewer's Undo).
function unanswer(cwd, id, expectedAnswer) {
  const t = changeTask(cwd, id, (task) => {
    if (!task.answer || (expectedAnswer !== undefined && expectedAnswer !== task.answer)) {
      throw new BoardError('This answer changed, reload.');
    }
    if (task.pickedUpAt) throw new BoardError('Claude already picked up this answer. Tell Claude in a session instead.');
    delete task.answer;
    delete task.answeredAt;
    if (task.status === 'next') task.status = 'waiting';
    return task;
  });
  return `Took back the answer on ${t.id}.`;
}

const NONE = new Set(['none', '']);

// Change the named fields of one task. `--due` without `--guessed` is a confirmed date.
function edit(cwd, id, opts = {}) {
  const fields = ['title', 'phase', 'owner', 'due', 'after', 'note', 'part', 'why', 'guessed'];
  if (!fields.some((f) => opts[f] !== undefined)) {
    throw new BoardError('Nothing to change. Use --title, --phase, --owner, --due, --after, --note or --part.');
  }
  if (opts.guessed && opts.due === undefined) throw new BoardError('--guessed goes with --due <date>.');
  if (opts.owner !== undefined && !OWNERS.includes(opts.owner)) {
    throw new BoardError(`Owner must be one of: ${OWNERS.join(', ')}.`);
  }
  const t = changeTask(cwd, id, (task, board) => {
    if (opts.title !== undefined) task.title = needText(opts.title, 'title');
    if (opts.phase !== undefined) {
      if (NONE.has(String(opts.phase).trim().toLowerCase())) delete task.phase;
      else task.phase = String(opts.phase).trim();
    }
    if (opts.owner !== undefined) task.owner = opts.owner;
    if (opts.due !== undefined) {
      if (NONE.has(String(opts.due).trim().toLowerCase())) {
        delete task.due;
        delete task.dateGuessed;
        delete task.dueWhy;
      } else {
        task.due = needDate(String(opts.due).trim(), 'due date');
        if (opts.guessed) task.dateGuessed = true;
        else delete task.dateGuessed;
        if (opts.why !== undefined && String(opts.why).trim()) task.dueWhy = String(opts.why).trim();
        else if (!opts.guessed) delete task.dueWhy;
      }
    } else if (opts.why !== undefined) {
      throw new BoardError('--why goes with --due <date>.');
    }
    if (opts.note !== undefined) {
      const note = String(opts.note).trim();
      if (note) task.note = note;
      else delete task.note;
    }
    if (opts.part !== undefined) {
      const part = String(opts.part).trim().toLowerCase();
      if (NONE.has(part)) delete task.part;
      else {
        const parts = (board.structure && board.structure.parts) || [];
        if (!parts.length) throw new BoardError('There is no structure map yet. Save one with `projboard map --file <file>` first.');
        if (!parts.some((p) => p.id === part)) {
          throw new BoardError(`There's no part "${part}". Parts: ${parts.map((p) => p.id).join(', ')}.`);
        }
        task.part = part;
      }
    }
    if (opts.after !== undefined) {
      const after = findTask(board, opts.after);
      if (after === task) throw new BoardError("A task can't go after itself.");
      task.order = orderFor({ tasks: board.tasks.filter((x) => x !== task) }, after);
    }
    return task;
  });
  return `Changed ${t.id}: ${t.title}`;
}

// Drop a task. It stays in the file as removed, so the brief can still show it.
function remove(cwd, id) {
  const t = changeTask(cwd, id, (task) => {
    if (task.status === 'removed') throw new BoardError(`${task.id} is already removed.`);
    task.status = 'removed';
    task.removedAt = nowIso();
    return task;
  });
  return `Removed ${t.id}: ${t.title}`;
}

// Clear a commit from Other work without adding a task for it.
function dismiss(cwd, sha) {
  const want = needText(sha, 'commit SHA').toLowerCase();
  if (want.length < 4) throw new BoardError('Give at least 4 characters of the commit SHA.');
  const entry = update(cwd, (current) => {
    const board = needBoard(current);
    const hits = board.otherWork.filter((c) => c.sha.toLowerCase().startsWith(want));
    if (hits.length > 1) throw new BoardError(`${sha} matches more than one commit. Give more of the SHA.`);
    let found = hits[0];
    if (!found) {
      const info = commitInfo(cwd, sha);
      if (!info) throw new BoardError(`Can't find commit ${sha}.`);
      found = { sha: info.sha, date: info.date, message: info.subject };
    }
    board.otherWork = board.otherWork.filter((c) => c.sha !== found.sha);
    if (!board.dismissedCommits.some((c) => c.sha === found.sha)) {
      board.dismissedCommits.push({ sha: found.sha, date: found.date });
    }
    return { board, result: found };
  });
  return `Dismissed ${entry.sha.slice(0, 7)}: ${entry.message || ''}`.trimEnd();
}

// Set the launch date. Without --guessed it counts as confirmed by the founder.
function launch(cwd, date, opts = {}) {
  const l = update(cwd, (current) => {
    const board = needBoard(current);
    if (NONE.has(String(date || '').trim().toLowerCase()) && date !== undefined) {
      delete board.launch;
      return { board, result: null };
    }
    const next = { date: needDate(String(date || '').trim(), 'launch date') };
    if (opts.guessed) {
      next.guessed = true;
      if (opts.why && String(opts.why).trim()) next.why = String(opts.why).trim();
    }
    board.launch = next;
    return { board, result: next };
  });
  if (!l) return 'Cleared the launch date.';
  return `Launch: ${l.date}${l.guessed ? ' (guessed)' : ''}`;
}

// Add a phase or change its dates. Tasks name their phase by its name.
function phase(cwd, name, opts = {}) {
  const title = needText(name, 'phase name');
  const p = update(cwd, (current) => {
    const board = needBoard(current);
    if (!Array.isArray(board.phases)) board.phases = [];
    let entry = board.phases.find((x) => (x.name || x.id) === title || x.id === title);
    if (!entry) {
      entry = { name: title };
      board.phases.push(entry);
    }
    if (opts.start !== undefined) {
      if (NONE.has(String(opts.start).trim().toLowerCase())) delete entry.start;
      else entry.start = needDate(String(opts.start).trim(), 'start date');
    }
    if (opts.end !== undefined) {
      if (NONE.has(String(opts.end).trim().toLowerCase())) delete entry.end;
      else entry.end = needDate(String(opts.end).trim(), 'end date');
    }
    if (entry.start && entry.end && entry.start > entry.end) {
      throw new BoardError('The phase ends before it starts.');
    }
    if (opts.start !== undefined || opts.end !== undefined) {
      if (opts.guessed) {
        entry.guessed = true;
        if (opts.why && String(opts.why).trim()) entry.why = String(opts.why).trim();
      } else {
        delete entry.guessed;
        delete entry.why;
      }
    }
    return { board, result: entry };
  });
  const span = [p.start, p.end].filter(Boolean).join(' to ');
  return `Phase ${p.name}${span ? `: ${span}` : ''}${p.guessed ? ' (guessed)' : ''}`;
}

// Save the structure map Claude wrote, from a JSON file (or - for stdin).
function map(cwd, file) {
  if (!file) throw new BoardError('Give the map file: `projboard map --file map.json`.');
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
  const s = update(cwd, (current) => {
    const board = needBoard(current);
    board.structure = cleanStructure(input, board.structure);
    return { board, result: board.structure };
  });
  const guesses = s.connections.filter((c) => c.guessed).length;
  return `Saved the structure map: ${s.parts.length} part(s), ${s.connections.length} connection(s)` +
    `${guesses ? `, ${guesses} guessed` : ''}.`;
}

// Rewrite the saved copy (.board/board.json) from the live board, for example
// after a merge conflict in it.
function snapshot(cwd) {
  const board = needBoard(require('./store').load(cwd));
  const file = writeSavedCopy(cwd, board);
  return `Wrote ${SAVED_COPY} from the live board (${path.relative(repoRoot(cwd), file) || file}). ` +
    'If it had a merge conflict, `git add` it now.';
}

const CHANGED_DATES = 'These dates changed, reload.';

// Confirm guessed dates, as the founder saw them: each item is
// { kind: 'task' | 'phase' | 'launch', id, date }. If any changed, nothing is saved.
function confirmDates(cwd, items) {
  if (!Array.isArray(items) || !items.length || items.length > 500) throw new BoardError('Nothing to confirm.');
  const n = update(cwd, (current) => {
    const board = needBoard(current);
    const stamp = nowIso();
    for (const it of items) {
      const kind = it && it.kind;
      if (kind === 'launch') {
        const l = board.launch;
        if (!l || !l.guessed || l.date !== it.date) throw new BoardError(CHANGED_DATES);
        delete l.guessed;
        delete l.why;
      } else if (kind === 'phase') {
        const p = (board.phases || []).find((x) => (x.name || x.id) === it.id);
        if (!p || !p.guessed || (p.end || p.start) !== it.date) throw new BoardError(CHANGED_DATES);
        delete p.guessed;
        delete p.why;
      } else if (kind === 'task') {
        const t = board.tasks.find((x) => x.id === it.id);
        if (!t || !t.dateGuessed || t.due !== it.date) throw new BoardError(CHANGED_DATES);
        delete t.dateGuessed;
        delete t.dueWhy;
        t.updatedAt = stamp;
      } else {
        throw new BoardError('Unknown kind of date.');
      }
    }
    return { board, result: items.length };
  });
  return `Confirmed ${n} date(s).`;
}

// Confirm a guessed connection on the structure map, as the founder saw it.
function confirmConnection(cwd, want) {
  const c = update(cwd, (current) => {
    const board = needBoard(current);
    const list = (board.structure && board.structure.connections) || [];
    const hit = list.find((x) => x.id === (want && want.id));
    if (!hit || !hit.guessed || hit.from !== want.from || hit.to !== want.to || hit.verb !== want.verb) {
      throw new BoardError('This connection changed, reload.');
    }
    delete hit.guessed;
    delete hit.why;
    hit.confirmedAt = nowIso();
    return { board, result: hit };
  });
  return `Confirmed: ${c.from} ${c.verb} ${c.to}.`;
}

module.exports = {
  confirmDates, confirmConnection,
  start, done, ask, answer, unanswer, add, edit, remove, dismiss, launch, phase, map, snapshot, init,
  uninstall, changeTask, needBoard, NO_BOARD, IGNORE_LINE,
};
