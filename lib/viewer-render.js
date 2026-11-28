// Builds the viewer's HTML from a board. Runs in Node (for tests) and in the
// browser (the page inlines this file), so it uses no Node APIs.
(function (root) {
  'use strict';

  const ST = {
    backlog: { label: 'Backlog', color: 'var(--gray)' },
    next: { label: 'Next', color: 'var(--accent)' },
    progress: { label: 'In progress', color: 'var(--ai)' },
    waiting: { label: 'Waiting on you', color: 'var(--you)' },
    done: { label: 'Done', color: 'var(--done)' },
    removed: { label: 'Removed', color: 'var(--gray)' },
  };
  const COLS = ['backlog', 'next', 'progress', 'waiting', 'done'];
  const NO_PHASE = 'No phase';
  const DAY = 24 * 60 * 60 * 1000;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0);
  const time = (s) => {
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : 0;
  };
  const tasksOf = (board) => (Array.isArray(board.tasks) ? board.tasks : []);
  const live = (board) => tasksOf(board).filter((t) => t.status !== 'removed');

  function ago(iso, now) {
    const t = time(iso);
    if (!t) return '';
    const min = Math.round((now - t) / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }

  // Phases in board order. Pilot boards have no phases list, so fall back to the
  // tasks' phase names, in the order of each phase's first task.
  function phasesOf(board) {
    const listed = (Array.isArray(board.phases) ? board.phases : [])
      .filter((p) => p && (p.id || p.name))
      .map((p) => ({ key: p.id || p.name, name: p.name || p.id, alt: p.name || p.id, guessed: !!p.guessed }));
    const keyOf = (t) => {
      if (!t.phase) return NO_PHASE;
      const hit = listed.find((p) => p.key === t.phase || p.alt === t.phase);
      return hit ? hit.key : t.phase;
    };
    const out = listed.map((p) => ({ ...p, tasks: [] }));
    for (const t of live(board).slice().sort(byOrder)) {
      const key = keyOf(t);
      let p = out.find((x) => x.key === key);
      if (!p) {
        p = { key, name: key, tasks: [] };
        out.push(p);
      }
      p.tasks.push(t);
    }
    // Keep "No phase" last.
    const i = out.findIndex((p) => p.key === NO_PHASE);
    if (i >= 0 && i !== out.length - 1) out.push(out.splice(i, 1)[0]);
    return out;
  }

  function whereWeAre(board) {
    const phases = phasesOf(board).filter((p) => p.tasks.length);
    const tasks = live(board);
    const done = tasks.filter((t) => t.status === 'done').length;
    const current = phases.find((p) => p.tasks.some((t) => t.status !== 'done')) || phases[phases.length - 1] || null;
    return {
      total: tasks.length,
      done,
      phaseCount: phases.length,
      current: current && {
        name: current.name,
        total: current.tasks.length,
        done: current.tasks.filter((t) => t.status === 'done').length,
        index: phases.indexOf(current) + 1,
      },
      launch: board.launch && board.launch.date ? board.launch : null,
    };
  }

  // Read-only "Since you last looked": no Got-it snapshot yet, so show what
  // changed in the last 24 hours by updatedAt.
  function sinceItems(board, now) {
    const from = now - DAY;
    return tasksOf(board)
      .filter((t) => time(t.updatedAt) >= from)
      .map((t) => {
        let kind = 'changed';
        if (time(t.createdAt) >= from) kind = 'new';
        if (t.status === 'done') kind = 'done';
        else if (t.status === 'removed') kind = 'removed';
        else if (t.status === 'progress') kind = 'started';
        else if (t.status === 'waiting') kind = 'asked';
        return { kind, task: t };
      })
      .sort((a, b) => time(b.task.updatedAt) - time(a.task.updatedAt) || byOrder(a.task, b.task));
  }
  const SINCE_MAX = 6;
  const OTHER_MAX = 3;

  const openQuestions = (board) =>
    live(board).filter((t) => t.question && !t.answer).sort((a, b) => time(a.askedAt) - time(b.askedAt));

  function decisions(board) {
    const out = [];
    for (const t of tasksOf(board)) {
      for (const d of Array.isArray(t.decisions) ? t.decisions : []) {
        if (d && d.answer) out.push({ ...d, task: t });
      }
      if (t.question && t.answer) {
        out.push({ question: t.question, answer: t.answer, answeredAt: t.answeredAt, task: t });
      }
    }
    return out.sort((a, b) => time(b.answeredAt) - time(a.answeredAt));
  }

  const nextUp = (board) =>
    live(board).filter((t) => t.status === 'next' || t.status === 'backlog').sort(byOrder).slice(0, 3);

  function lastUpdate(board) {
    let best = '';
    for (const t of tasksOf(board)) if (time(t.updatedAt) > time(best)) best = t.updatedAt;
    return best;
  }

  // ---------- HTML pieces ----------

  const owner = (t) => (t.owner === 'me'
    ? { name: 'You', i: 'Y', bg: 'var(--youSoft)', fg: 'var(--you)' }
    : { name: 'Claude', i: 'C', bg: 'var(--aiSoft)', fg: 'var(--ai)' });
  const ownerTag = (t) => {
    const o = owner(t);
    return `<span class="muted owner"><span class="av" style="background:${o.bg};color:${o.fg}">${o.i}</span>${o.name}</span>`;
  };
  const dueTag = (t) => {
    if (!t.due) return '';
    return t.dateGuessed
      ? `<span class="guess" title="Claude's guess">${esc(t.due)} · guess</span>`
      : `<span class="muted small">${esc(t.due)}</span>`;
  };
  const statusTag = (t) => {
    const s = ST[t.status] || ST.backlog;
    return `<span class="muted small status"><span class="dot" style="background:${s.color}"></span>${s.label}</span>`;
  };
  const taskRow = (t, extra = '') => `<div class="trow" data-id="${esc(t.id)}">
      <span class="mono">${esc(t.id)}</span><span class="grow">${esc(t.title)}</span>${extra}</div>`;

  const ICON = {
    new: ['+', 'var(--accent)', 'var(--accentSoft)', 'New task'],
    done: ['✓', 'var(--done)', 'var(--doneSoft)', 'Finished'],
    started: ['▶', 'var(--ai)', 'var(--aiSoft)', 'Started'],
    asked: ['?', 'var(--you)', 'var(--youSoft)', 'Claude asked you'],
    removed: ['–', 'var(--gray)', 'var(--graySoft)', 'Removed'],
    changed: ['•', 'var(--text2)', 'var(--graySoft)', 'Changed'],
  };

  function leadText(w, board) {
    const cur = w.current;
    if (!w.total) return 'The board is empty. Ask Claude to add the first tasks.';
    const working = live(board).filter((t) => t.status === 'progress').sort(byOrder)[0];
    const next = nextUp(board)[0];
    const q = openQuestions(board).length;
    const phase = cur ? `We're in ${esc(cur.name)}, ${cur.done} of ${cur.total} done. ` : '';
    const doing = working
      ? `Claude is working on ${esc(working.title)}`
      : next ? `Next is ${esc(next.title)}` : 'Nothing is lined up next';
    const waiting = q ? `, and ${q} question${q > 1 ? 's are' : ' is'} waiting on you.` : ', and nothing is waiting on you.';
    return phase + doing + waiting;
  }

  function sectionWhere(board) {
    const w = whereWeAre(board);
    const cur = w.current;
    const pct = cur && cur.total ? Math.round((cur.done / cur.total) * 100) : 0;
    const launch = w.launch
      ? `Launch ${esc(w.launch.date)} ${w.launch.guessed ? '<span class="guess">guessed</span>' : '<span class="ok small">confirmed</span>'}`
      : 'No launch date yet';
    return `<section class="panel sec" id="where" aria-label="Where we are">
      <div class="row-between"><h3>Where we are</h3><span class="muted small">${launch}</span></div>
      ${cur ? `<div class="where">
        <div><span class="eyebrow">Current phase${w.phaseCount > 1 ? ` · ${cur.index} of ${w.phaseCount}` : ''}</span>
          <div class="phase-name">${esc(cur.name)}</div>
          <span class="muted">${cur.done} of ${cur.total} tasks done</span></div>
        <div class="grow bar"><div style="width:${pct}%"></div></div>
        <span class="muted small">${w.done} of ${w.total} tasks done overall</span>
      </div>` : '<p class="muted">No tasks yet.</p>'}
    </section>`;
  }

  function sectionSince(board, now) {
    const items = sinceItems(board, now);
    const other = Array.isArray(board.otherWork) ? board.otherWork : [];
    const rows = items.slice(0, SINCE_MAX).map(({ kind, task }) => {
      const [ic, fg, bg, lab] = ICON[kind];
      return `<div class="since-row"><span class="ico" style="color:${fg};background:${bg}">${ic}</span>
        <span class="grow">${lab}: <b>${esc(task.title)}</b> <span class="mono">${esc(task.id)}</span></span>
        <span class="muted small">${ago(task.updatedAt, now)}</span></div>`;
    }).join('') + (items.length > SINCE_MAX
      ? `<div class="since-row"><span class="ico" style="background:var(--graySoft);color:var(--text2)">…</span>
        <span class="muted small grow">And ${items.length - SINCE_MAX} more. <a href="#board">See the full board →</a></span></div>`
      : '');
    const otherRow = other.length
      ? `<div class="since-row"><span class="ico" style="background:var(--graySoft);color:var(--text2)">•</span>
        <span class="muted small grow">${other.length} commit${other.length > 1 ? 's' : ''} not on the board: ${other.slice(0, OTHER_MAX).map((c) =>
          `<span class="mono">${esc(String(c.sha || '').slice(0, 7))}</span> “${esc(String(c.message || '').split('\n')[0])}”`).join(', ')}${other.length > OTHER_MAX ? ', …' : ''}</span></div>`
      : '';
    return `<section class="panel sec" id="since" aria-label="Since you last looked">
      <div class="row-between"><h3>Since you last looked <span class="muted light">· First look</span></h3>
        <span class="muted small">Changes in the last 24 hours</span></div>
      ${rows || '<p class="muted">Nothing changed in the last 24 hours.</p>'}${otherRow}
    </section>`;
  }

  function sectionNeeds(board, now) {
    const qs = openQuestions(board);
    return `<section class="panel sec${qs.length ? ' needs' : ''}" id="needs" aria-label="Needs you">
      <div class="row-between"><h3>Needs you</h3><span class="muted small">${qs.length ? `${qs.length} open question${qs.length > 1 ? 's' : ''}` : ''}</span></div>
      ${qs.length ? qs.map((t) => `<article class="q">
          <div class="muted small"><span class="av" style="background:var(--aiSoft);color:var(--ai)">C</span> Claude asks · ${ago(t.askedAt, now)}</div>
          <p class="qtext">“${esc(t.question)}”</p>
          <div class="small"><span class="muted">Blocks</span> <span class="mono">${esc(t.id)}</span> ${esc(t.title)}</div>
        </article>`).join('') + '<p class="muted small">To answer, tell Claude in your session for now.</p>'
        : '<p class="muted">Nothing is waiting on you.</p>'}
    </section>`;
  }

  function sectionDecided(board) {
    const ds = decisions(board);
    return `<section class="panel sec" id="decided" aria-label="Decided so far">
      <div class="row-between"><h3>Decided so far</h3><span class="muted small">${ds.length ? `${ds.length} answered` : ''}</span></div>
      ${ds.length ? ds.map((d) => `<div class="dec">
          <span class="muted small">${esc(String(d.answeredAt || '').slice(0, 10))}</span>
          <div><b>${esc(d.answer)}</b><div class="muted small">“${esc(d.question)}” · <span class="mono">${esc(d.task.id)}</span> ${esc(d.task.title)}</div></div>
        </div>`).join('') : '<p class="muted">No decisions yet.</p>'}
    </section>`;
  }

  function sectionNext(board) {
    const ts = nextUp(board);
    return `<section class="panel sec" id="next" aria-label="Next up">
      <div class="row-between"><h3>Next up</h3><a href="#board" data-go="board" class="small">See the full board →</a></div>
      ${ts.length ? ts.map((t) => taskRow(t, `${ownerTag(t)}${statusTag(t)}`)).join('') : '<p class="muted">Nothing is lined up.</p>'}
    </section>`;
  }

  function renderOverview(board, now) {
    const w = whereWeAre(board);
    return `<div class="inner">
      <header class="head"><span class="eyebrow">Overview</span><h1>${esc(board.project || 'This project')}</h1>
        <p class="lead">${leadText(w, board)}</p></header>
      ${sectionWhere(board)}${sectionSince(board, now)}${sectionNeeds(board, now)}${sectionDecided(board)}${sectionNext(board)}
    </div>`;
  }

  function renderBoard(board) {
    const phases = phasesOf(board).filter((p) => p.tasks.length);
    const body = phases.map((p) => {
      const done = p.tasks.filter((t) => t.status === 'done').length;
      const cols = COLS.map((k) => ({ k, tasks: p.tasks.filter((t) => t.status === k) })).filter((c) => c.tasks.length);
      return `<section class="phase" aria-label="${esc(p.name)}">
        <div class="row-between"><h2>${esc(p.name)}</h2><span class="muted small">${done} of ${p.tasks.length} done</span></div>
        <div class="cols">${cols.map((c) => `<div class="col">
          <div class="colhead"><span class="dot" style="background:${ST[c.k].color}"></span><span class="grow">${ST[c.k].label}</span><span class="muted">${c.tasks.length}</span></div>
          ${c.tasks.map((t) => `<div class="tcard" data-id="${esc(t.id)}">
            <span class="row-between"><span class="mono">${esc(t.id)}</span>${t.question && !t.answer ? '<span class="you small">Needs you</span>' : ''}</span>
            <span class="ttitle">${esc(t.title)}</span>
            <span class="row-between">${ownerTag(t)}${dueTag(t)}</span>
          </div>`).join('')}
        </div>`).join('')}</div>
      </section>`;
    }).join('');
    return `<div class="inner">
      <header class="head"><span class="eyebrow">${esc(board.project || 'This project')}</span><h1>Board</h1>
        <p class="lead">Every task, grouped by phase.</p></header>
      ${body || '<p class="muted">The board is empty.</p>'}
    </div>`;
  }

  function footerText(board, now) {
    const at = lastUpdate(board);
    return at ? `Board updated ${ago(at, now)}` : 'Board not updated yet';
  }

  const api = {
    esc, ago, phasesOf, whereWeAre, sinceItems, openQuestions, decisions, nextUp,
    renderOverview, renderBoard, footerText, NO_PHASE,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PB = api;
})(this);
