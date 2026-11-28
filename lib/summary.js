'use strict';

const { WINDOW_DAYS } = require('./sync');

const short = (sha) => sha.slice(0, 7);
const line = (t) => `  ${t.id}  ${t.title}`;

// A short picture of the board for the agent's context at session start.
function summary(board) {
  const tasks = board.tasks.filter((t) => t.status !== 'removed');
  const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0);
  const since = Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const out = [`ProjBoard: ${board.project || 'this project'}`];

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
  section(
    'Next up',
    tasks.filter((t) => t.status === 'next' || t.status === 'backlog').sort(byOrder).slice(0, 3).map(line)
  );
  section(
    'Other work (not on the board, add with `projboard add --from <sha>`)',
    board.otherWork.map((c) => `  ${short(c.sha)}  ${c.message}`)
  );
  if (out.length === 1) out.push('The board is empty.');
  return `${out.join('\n')}\n`;
}

module.exports = { summary };
