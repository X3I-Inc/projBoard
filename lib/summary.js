'use strict';

const { WINDOW_DAYS } = require('./sync');

const short = (sha) => sha.slice(0, 7);
const line = (t) => `  ${t.id}  ${t.title}`;

const STATUS_LABEL = {
  backlog: 'backlog', next: 'next', progress: 'in progress', waiting: 'waiting', done: 'done',
};

// Every task (except removed ones), grouped by phase in the order of each phase's first task.
function allTasks(tasks, byOrder) {
  const groups = new Map();
  for (const t of tasks.slice().sort(byOrder)) {
    const key = t.phase || 'No phase';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  if (groups.has('No phase')) {
    const rest = groups.get('No phase');
    groups.delete('No phase');
    groups.set('No phase', rest);
  }
  const out = [];
  for (const [phase, list] of groups) {
    out.push(`  ${phase}:`);
    for (const t of list) out.push(`    ${t.id}  [${STATUS_LABEL[t.status] || t.status}] ${t.title}`);
  }
  return out;
}

// A short picture of the board for the agent's context at session start.
// With { all: true }, "Next up" is replaced by every task, grouped by phase.
function summary(board, { all = false } = {}) {
  const tasks = board.tasks.filter((t) => t.status !== 'removed');
  const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0);
  const since = Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const out = [`ProjBoard: ${board.project || 'this project'}`];
  if (board.launch && board.launch.date) {
    out.push(`Launch: ${board.launch.date}${board.launch.guessed ? ' (guessed)' : ''}`);
  }

  const section = (title, items) => {
    if (items.length) out.push(`${title}:`, ...items);
  };

  section('In progress', tasks.filter((t) => t.status === 'progress').sort(byOrder).map(line));
  section(
    'Waiting on the founder',
    tasks.filter((t) => t.question && !t.answer).sort(byOrder).map((t) => `  ${t.id}  ${t.question}`)
  );
  section(
    'Answered (act on these)',
    tasks
      .filter((t) => t.answer && Date.parse(t.answeredAt) >= since)
      .sort((a, b) => Date.parse(b.answeredAt) - Date.parse(a.answeredAt))
      .slice(0, 5)
      .map((t) => `  ${t.id}  ${t.question} -> ${t.answer}`)
  );
  if (all) {
    section(`All tasks (${tasks.length})`, allTasks(tasks, byOrder));
  } else {
    section(
      'Next up',
      tasks.filter((t) => t.status === 'next' || t.status === 'backlog').sort(byOrder).slice(0, 3).map(line)
    );
  }
  section(
    'Other work (not on the board, add with `projboard add --from <sha>`)',
    board.otherWork.map((c) => `  ${short(c.sha)}  ${c.message}`)
  );
  if (!tasks.length && !board.otherWork.length) out.push('The board is empty.');
  return `${out.join('\n')}\n`;
}

module.exports = { summary };
