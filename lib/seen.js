'use strict';

// "Since you last looked": the founder's snapshot of the board from the last
// "Got it", kept in seen.json next to the live board (shared by every worktree).

const fs = require('node:fs');
const path = require('node:path');
const { withLock } = require('./lock');
const { nowIso } = require('./board');

const seenFile = (dir) => path.join(dir, 'seen.json');

function readSeen(dir) {
  try {
    const s = JSON.parse(fs.readFileSync(seenFile(dir), 'utf8'));
    return s && typeof s.tasks === 'object' && s.tasks ? s : null;
  } catch {
    return null;
  }
}

function snapshotOf(board) {
  const tasks = {};
  for (const t of board.tasks || []) {
    const s = { status: t.status, title: t.title, owner: t.owner };
    if (t.due) s.due = t.due;
    if (t.dateGuessed) s.dateGuessed = true;
    if (t.question) s.question = t.question;
    if (t.answer) s.answered = true;
    tasks[t.id] = s;
  }
  const out = { at: nowIso(), tasks };
  if (board.launch && board.launch.date) {
    out.launch = { date: board.launch.date };
    if (board.launch.guessed) out.launch.guessed = true;
  }
  return out;
}

// Move the snapshot forward to `board`, under the board's lock.
function writeSeen(dir, board) {
  return withLock(path.join(dir, '.lock'), () => {
    const snap = snapshotOf(board);
    const tmp = `${seenFile(dir)}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(snap, null, 2)}\n`);
    fs.renameSync(tmp, seenFile(dir));
    return snap;
  });
}

module.exports = { readSeen, writeSeen, snapshotOf, seenFile };
