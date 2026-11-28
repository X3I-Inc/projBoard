// Builds the viewer's HTML from the board. A port of the view code in
// docs/designs/projboard-v1-mockup.html to the real board format.
// Runs in Node (for tests) and in the browser (the page inlines this file),
// so it uses no Node APIs.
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
  const ORDER = ['backlog', 'next', 'progress', 'waiting', 'done'];
  const NO_PHASE = 'No phase';
  const DAY = 86400000;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const PJ_COLORS = ['#0071E3', '#8944AB', '#1E7B3A', '#B25000', '#5856D6', '#C9344A'];

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0);
  const time = (s) => {
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : 0;
  };
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const D = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const short = (s) => {
    const d = D(s);
    return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
  };
  const long = (s) => D(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const pad = (n) => String(n).padStart(2, '0');
  // Today in the founder's own time zone, as YYYY-MM-DD.
  const todayStr = (now) => {
    const d = new Date(now);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const daysTo = (s, now) => Math.round((D(s) - D(todayStr(now))) / DAY);
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;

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

  // "Today, 9:40 pm", "Yesterday, 9:40 pm" or "Nov 22".
  function when(iso, now) {
    const t = time(iso);
    if (!t) return '';
    const d = new Date(t);
    const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const clock = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
    const diff = Math.round((D(todayStr(now)) - D(day)) / DAY);
    if (diff === 0) return `Today, ${clock}`;
    if (diff === 1) return `Yesterday, ${clock}`;
    return `${MON[d.getMonth()]} ${d.getDate()}`;
  }
  const dayOf = (iso) => {
    const t = time(iso);
    if (!t) return '';
    const d = new Date(t);
    return `${MON[d.getMonth()]} ${d.getDate()}`;
  };

  // ---------- board helpers ----------
  const allTasks = (b) => (Array.isArray(b.tasks) ? b.tasks : []);
  const live = (b) => allTasks(b).filter((t) => t.status !== 'removed').sort(byOrder);
  const findTask = (b, id) => allTasks(b).find((t) => t.id === id);
  const openQuestions = (b) => live(b).filter((t) => t.question && !t.answer);
  const parts = (b) => (b.structure && Array.isArray(b.structure.parts) ? b.structure.parts : []);
  const connections = (b) => (b.structure && Array.isArray(b.structure.connections) ? b.structure.connections : []);
  const partOf = (b, id) => parts(b).find((p) => p.id === id);
  const statusOf = (t) => ST[t.status] || ST.backlog;

  // Phases in board order, then phases only tasks name, then tasks with no phase.
  function phasesOf(b) {
    const listed = (Array.isArray(b.phases) ? b.phases : [])
      .filter((p) => p && (p.name || p.id))
      .map((p) => ({ ...p, key: p.name || p.id, name: p.name || p.id, tasks: [] }));
    const out = listed.slice();
    for (const t of live(b)) {
      const want = t.phase || NO_PHASE;
      let p = out.find((x) => x.key === want || x.id === want);
      if (!p) {
        p = { key: want, name: want, tasks: [], none: want === NO_PHASE };
        out.push(p);
      }
      p.tasks.push(t);
    }
    const none = out.findIndex((p) => p.none);
    if (none >= 0) out.push(out.splice(none, 1)[0]);
    return out;
  }
  const phaseName = (b, t) => {
    if (!t.phase) return '';
    const p = phasesOf(b).find((x) => x.key === t.phase || x.id === t.phase);
    return p ? p.name : t.phase;
  };
  // The current phase: the first one with work left.
  function currentPhase(b) {
    const ps = phasesOf(b).filter((p) => p.tasks.length);
    return ps.find((p) => p.tasks.some((t) => t.status !== 'done')) || ps[ps.length - 1] || null;
  }
  const guessCount = (b) => live(b).filter((t) => t.dateGuessed && t.due).length +
    phasesOf(b).filter((p) => p.guessed && (p.start || p.end)).length +
    (b.launch && b.launch.guessed ? 1 : 0);
  function guesses(b) {
    const out = [];
    if (b.launch && b.launch.guessed) out.push({ kind: 'launch', id: 'launch', date: b.launch.date });
    for (const p of phasesOf(b)) if (p.guessed && (p.start || p.end)) out.push({ kind: 'phase', id: p.key, date: p.end || p.start });
    for (const t of live(b)) if (t.dateGuessed && t.due) out.push({ kind: 'task', id: t.id, date: t.due });
    return out;
  }
  const owner = (t) => (t.owner === 'me'
    ? { name: 'Me', i: 'M', bg: 'var(--graySoft)', fg: 'var(--text2)' }
    : { name: 'Claude', i: 'C', bg: 'var(--aiSoft)', fg: 'var(--ai)' });

  // Every answered question, newest first: current answers and the history on each task.
  function decisions(b) {
    const out = [];
    for (const t of allTasks(b)) {
      for (const d of t.decisions || []) {
        if (d && d.answer) out.push({ id: t.id, task: t, question: d.question, answer: d.answer, at: d.answeredAt, read: true });
      }
      if (t.question && t.answer) {
        out.push({ id: t.id, task: t, question: t.question, answer: t.answer, at: t.answeredAt, read: !!t.pickedUpAt, current: true });
      }
    }
    return out.sort((x, y) => time(y.at) - time(x.at));
  }

  function lastUpdate(b) {
    let best = 0;
    for (const t of allTasks(b)) best = Math.max(best, time(t.updatedAt), time(t.createdAt));
    return best ? new Date(best).toISOString() : '';
  }
  function footerText(b, now) {
    const at = lastUpdate(b);
    return at ? `Claude updated the board ${ago(at, now)}` : 'No changes yet';
  }
  const projectColor = (name) => {
    let h = 0;
    for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return PJ_COLORS[h % PJ_COLORS.length];
  };
  const initial = (name) => esc(String(name || 'P').trim().charAt(0).toUpperCase() || 'P');

  function dueChip(t) {
    if (!t.due) return '<span style="font-size:12px;color:var(--text2)">No date</span>';
    return t.dateGuessed
      ? `<span class="guess" title="Claude's guess">${short(t.due)} · guess</span>`
      : `<span style="font-size:12px;color:var(--text2)">${short(t.due)}</span>`;
  }
  const err = (S, key) => (S.ui.errors && S.ui.errors[key]
    ? `<span class="err-inline" role="alert">${esc(S.ui.errors[key])}</span>` : '');

  // ---------- Since you last looked ----------
  // Compares the board with the snapshot from the founder's last "Got it" (seen.json).
  function sinceItems(b, seen) {
    if (!seen || !seen.tasks) return [];
    const out = [];
    for (const t of allTasks(b)) {
      const s = seen.tasks[t.id];
      if (!s) {
        if (t.status !== 'removed') out.push({ k: 'new', t });
        continue;
      }
      if (t.status === 'removed') {
        if (s.status !== 'removed') out.push({ k: 'removed', t });
        continue;
      }
      if (t.status === 'done' && s.status !== 'done') out.push({ k: 'done', t });
      else if (t.status === 'progress' && s.status !== 'progress') out.push({ k: 'started', t });
      else if (t.question && !t.answer && (s.question !== t.question || s.answered)) out.push({ k: 'asked', t });
      if (t.dateGuessed && t.due && (!s.dateGuessed || s.due !== t.due)) out.push({ k: 'guess', t });
    }
    const l = b.launch;
    if (l && l.guessed && (!seen.launch || seen.launch.date !== l.date || !seen.launch.guessed)) out.push({ k: 'launch' });
    const o = { done: 0, started: 1, asked: 2, new: 3, removed: 4, guess: 5, launch: 6 };
    return out.sort((x, y) => o[x.k] - o[y.k]);
  }
  const ICON = {
    done: ['✓', 'var(--done)', 'var(--doneSoft)', 'Finished'],
    started: ['▶', 'var(--ai)', 'var(--aiSoft)', 'Started'],
    asked: ['?', 'var(--you)', 'var(--youSoft)', 'Claude asked you'],
    new: ['+', 'var(--accent)', 'var(--accentSoft)', 'New task'],
    removed: ['–', 'var(--text2)', 'var(--graySoft)', 'Removed'],
    guess: ['~', 'var(--you)', 'var(--youSoft)', 'New date guess'],
    launch: ['~', 'var(--you)', 'var(--youSoft)', 'New launch date guess'],
  };

  function summaryLine(b, now) {
    const ts = live(b);
    const w = openQuestions(b).length;
    const tail = w ? `, and ${w} question${w > 1 ? 's are' : ' is'} waiting on you.` : ', and nothing is waiting on you.';
    if (ts.length && ts.every((t) => t.status === 'done')) return `Everything on the board is done${w ? tail : '.'}`;
    const cur = currentPhase(b);
    let first = 'The project is under way.';
    if (cur && !cur.none) {
      const d = cur.tasks.filter((t) => t.status === 'done').length;
      first = `${esc(cur.name)} is ${d >= cur.tasks.length - 2 && d * 2 >= cur.tasks.length ? 'nearly done' : 'under way'}.`;
    }
    const prog = ts.find((t) => t.status === 'progress' && t.owner !== 'me');
    const nxt = ts.find((t) => t.status === 'next');
    // As in the mockup: what Claude starts next, else what it's working on.
    const mid = nxt ? `${nxt.owner === 'me' ? 'You have' : 'Claude starts'} ${esc(nxt.title)} next`
      : prog ? `Claude is working on ${esc(prog.title)}` : 'Nothing is lined up next';
    return `${first} ${mid}${tail}`;
  }

  // ---------- views ----------
  function vOverview(S) {
    const b = S.board;
    const now = S.now;
    const ts = live(b);
    if (!ts.length) return vEmpty(S, null);
    const total = ts.length;
    const done = ts.filter((t) => t.status === 'done').length;
    const cols = ORDER.map((k) => ({ k, ...ST[k], tasks: ts.filter((t) => t.status === k) }));
    const cur = currentPhase(b);
    const curD = cur ? cur.tasks.filter((t) => t.status === 'done').length : 0;
    const w = openQuestions(b).length;
    const items = sinceItems(b, S.seen);
    const phases = phasesOf(b).filter((p) => p.tasks.length || !p.none);
    const realPhases = phases.filter((p) => !p.none).length;
    const L = b.launch && isDate(b.launch.date) ? b.launch : null;
    // The founder can fold the task board, and long columns show the first few cards.
    const fold = (S.ui && S.ui.fold) || {};
    const tasksShut = !!fold['@tasks'];
    const COL_MAX = 4;
    const more = (k) => !!fold[`@more-${k}`];
    const colShut = (k) => !!fold[`@col-${k}`];

    const sinceBody = !S.seen
      ? '<div class="muted" style="padding:6px 0 4px">First look. This is the current picture. Click Got it, and next time this lists what changed since.</div>'
      : items.length ? items.map((it) => {
        const [ic, fg, bg, lab] = ICON[it.k];
        if (it.k === 'launch') {
          return `<div class="since-row"><span class="ico" style="color:${fg};background:${bg}">${ic}</span>
          <div style="flex:1;display:flex;flex-direction:column;gap:3px"><span>${lab}: <a data-go="timeline" style="color:var(--text)!important;font-weight:500">${long(L.date)}</a></span>
          ${L.why ? `<span style="font-size:13px" class="muted">${esc(L.why)}</span>` : ''}</div></div>`;
        }
        const t = it.t;
        return `<div class="since-row"><span class="ico" style="color:${fg};background:${bg}">${ic}</span>
        <div style="flex:1;display:flex;flex-direction:column;gap:3px">
          <span>${lab}: <a data-task="${esc(t.id)}" style="color:var(--text)!important;font-weight:500">${esc(t.title)}</a> <span class="mono">${esc(t.id)}</span></span>
          ${it.k === 'guess' ? `<span style="font-size:13px" class="muted">Due ${dueChip(t)} ${esc(t.dueWhy || '')}</span>` : ''}
        </div></div>`;
      }).join('')
        : '<div class="muted" style="padding:6px 0 4px">You\'re all caught up. New work from Claude shows up here.</div>';
    const ow = b.otherWork || [];
    const allC = S.ui && S.ui.allCommits;
    const shown = allC ? ow : ow.slice(0, 3);
    const other = ow.length
      ? `<div class="since-row"><span class="ico" style="background:var(--graySoft);color:var(--text2)"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M0 7h4.4M9.6 7H14" stroke="currentColor" stroke-width="1.6"/></svg></span>
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px"><span>${plural(ow.length, 'commit')} not on the board yet</span>
        ${shown.map((o) => `<span class="commit-row" data-ak="c:${esc(String(o.sha))}"><span class="mono">${esc(String(o.sha).slice(0, 7))}</span><span class="msg muted">${esc(o.message)}</span></span>`).join('')}
        ${ow.length > 3 ? `<span><button class="ghost btn" data-act="morecommits" style="font-size:12px;padding:2px 8px;min-height:0">${allC ? 'Show fewer' : `Show all ${ow.length}`}</button></span>` : ''}</div></div>`
      : '';
    const showGotIt = !S.seen || items.length;

    return `<div class="inner">
  <header style="display:flex;flex-direction:column;gap:6px">
    <span class="eyebrow">Overview</span><h1>${esc(b.project || 'This project')}</h1><p class="lead">${summaryLine(b, now)}</p>
  </header>

  <section class="panel" aria-label="Since you last looked" style="padding:18px 22px">
    <div class="row-between" style="margin-bottom:6px"><span style="font-size:15px;font-weight:600">Since you last looked <span class="muted" style="font-weight:400;font-size:13px">· ${S.seen ? esc(when(S.seen.at, now)) : 'First look'}</span></span>
      <span style="display:flex;align-items:center;gap:10px">${err(S, 'seen')}${showGotIt ? '<button class="btn" data-act="gotit">Got it</button>' : ''}</span></div>
    ${sinceBody}
    ${other}
  </section>

  <section class="panel" aria-label="Progress" style="padding:20px 22px;display:flex;flex-direction:column;gap:14px">
    <div class="row-between"><span style="font-size:15px;font-weight:600">${done} of ${total} tasks done</span><span class="muted" style="font-size:13px">${plural(realPhases, 'phase')} · ${L ? `launch in ${daysTo(L.date, now)} days` : 'no launch date yet'}</span></div>
    <div style="display:flex;gap:3px;height:10px">${cols.filter((c) => c.tasks.length).map((c) => `<span style="flex:${c.tasks.length} 1 0;border-radius:5px;background:${c.color}"></span>`).join('')}</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px 18px">${cols.map((c) => `<span class="muted" style="display:inline-flex;align-items:center;gap:6px;font-size:13px"><span class="dot" style="background:${c.color}"></span>${c.label} <strong style="color:var(--text)">${c.tasks.length}</strong></span>`).join('')}</div>
  </section>

  <section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:16px">
    <a class="card" data-go="decisions" style="background:${w ? 'var(--youSoft)' : 'var(--surface)'}">
      <span style="font-size:13px;font-weight:600;color:${w ? 'var(--you)' : 'var(--text2)'}">Waiting on you</span>
      <span style="display:flex;align-items:baseline;gap:8px"><span class="big">${w}</span><span class="muted" style="font-size:15px">decision${w === 1 ? '' : 's'}</span></span>
      <span style="font-size:14px;font-weight:600;color:${w ? 'var(--you)' : 'var(--text2)'}">${w ? 'Answer now →' : 'See decision log →'}</span></a>
    <a class="card" data-go="timeline">
      <span class="eyebrow">Launch</span>
      ${L ? `<span style="display:flex;align-items:baseline;gap:8px"><span class="big">${daysTo(L.date, now)}</span><span class="muted" style="font-size:15px">days away</span></span>
      <span class="muted" style="display:flex;align-items:center;gap:8px;font-size:14px">${long(L.date)} ${L.guessed ? '<span class="guess">Guess</span>' : '<span style="font-size:12px;font-weight:600;color:var(--done)">Confirmed</span>'}</span>`
    : `<span style="font-size:22px;font-weight:700;letter-spacing:-0.02em;line-height:1.3;padding:7px 0 3px">No date yet</span>
      <span class="muted" style="font-size:14px">Tell Claude your launch date</span>`}</a>
    <a class="card" data-go="timeline">
      <span class="eyebrow">Current phase</span>
      <span style="font-size:22px;font-weight:700;letter-spacing:-0.02em;line-height:1.3;padding:7px 0 3px">${cur ? esc(cur.name) : 'None'}</span>
      <span class="muted" style="font-size:14px">${cur ? `${curD} of ${cur.tasks.length} tasks done${cur.end ? ` · ends ${short(cur.end)}` : ''}` : ''}</span></a>
  </section>

  <section style="display:flex;flex-direction:column;gap:14px">
    <div class="row-between"><button class="fold" data-act="fold" data-id="@tasks" aria-expanded="${!tasksShut}"><span class="chev">▶</span><h2>Tasks</h2></button><span class="muted" style="display:flex;gap:14px;font-size:13px"><span>Claude owns ${ts.filter((t) => t.owner !== 'me').length}</span><span>You own ${ts.filter((t) => t.owner === 'me').length}</span></span></div>
    ${tasksShut ? '' : `<div class="cols" data-ak="cols">${cols.map((c) => colShut(c.k) ? `<div class="col shut" data-flip="col:${c.k}">
      <button class="col-head" data-act="colfold" data-id="${c.k}" aria-expanded="false" title="Show ${esc(c.label)}"><span class="chev" data-ak="colchev:${c.k}">▶</span><span class="dot" style="background:${c.color}"></span><span class="col-name">${c.label}</span><span class="muted" style="font-size:13px">${c.tasks.length}</span></button>
    </div>` : `<div class="col" data-flip="col:${c.k}">
      <button class="col-head" data-act="colfold" data-id="${c.k}" aria-expanded="true" title="Fold ${esc(c.label)}"><span class="chev" data-ak="colchev:${c.k}">▶</span><span class="dot" style="background:${c.color}"></span><span class="col-name">${c.label}</span><span class="muted" style="font-size:13px">${c.tasks.length}</span></button>
      ${(more(c.k) ? c.tasks : c.tasks.slice(0, COL_MAX)).map((t) => {
    const o = owner(t);
    return `<a class="tcard" data-task="${esc(t.id)}" data-ak="tc:${esc(t.id)}">
        <span style="display:flex;justify-content:space-between;align-items:center;gap:6px"><span class="mono">${esc(t.id)}</span>${t.question && !t.answer ? '<span style="font-size:11px;font-weight:600;color:var(--you)">Needs you</span>' : ''}</span>
        <span style="font-size:14px;font-weight:500;line-height:1.35">${esc(t.title)}</span>
        <span style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap"><span class="muted" style="display:inline-flex;align-items:center;gap:6px;font-size:12px"><span class="av" style="background:${o.bg};color:${o.fg}">${o.i}</span>${o.name}</span>${dueChip(t)}</span>
      </a>`;
  }).join('') || '<span class="muted" style="font-size:12px;padding:4px">Empty</span>'}
      ${c.tasks.length > COL_MAX ? `<button class="ghost btn" data-act="colmore" data-id="${c.k}" style="font-size:12px;padding:4px 8px;min-height:0;align-self:flex-start">${more(c.k) ? 'Show fewer' : `Show ${c.tasks.length - COL_MAX} more`}</button>` : ''}
    </div>`).join('')}</div>`}
  </section>

  <section style="display:flex;flex-direction:column;gap:14px">
    <div class="row-between"><h2>Phases</h2><a data-go="timeline" style="font-size:14px">See timeline</a></div>
    <div class="panel" style="overflow:hidden">${phases.map((p, i) => {
    const d = p.tasks.filter((t) => t.status === 'done').length;
    const span = p.start && p.end ? `${short(p.start)} – ${short(p.end)}` : p.end ? `Ends ${short(p.end)}` : p.start ? `Starts ${short(p.start)}` : '';
    return `<div style="padding:18px 22px;display:flex;flex-direction:column;gap:12px;border-top:${i ? '1px solid var(--line)' : '0'}">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px"><span style="font-size:16px;font-weight:600;flex:1 1 200px">${esc(p.name)}</span>
          <span class="muted" style="display:inline-flex;align-items:center;gap:8px;font-size:13px">${span}${p.guessed && span ? '<span class="guess">End is a guess</span>' : ''}</span>
          <span class="muted" style="font-size:13px;min-width:92px;text-align:right">${d} of ${p.tasks.length} done</span></div>
        <div style="height:6px;border-radius:3px;background:var(--graySoft);overflow:hidden"><div style="height:100%;width:${p.tasks.length ? Math.round(d / p.tasks.length * 100) : 0}%;background:var(--done);border-radius:3px"></div></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">${p.tasks.map((t) => `<a class="pill" data-task="${esc(t.id)}"><span class="dot" style="width:7px;height:7px;background:${statusOf(t).color}"></span><span class="mono">${esc(t.id)}</span>${esc(t.title)}</a>`).join('') || '<span class="muted" style="font-size:13px">No tasks yet</span>'}</div>
      </div>`;
  }).join('')}</div>
  </section>
  </div>`;
  }

  function vDecisions(S) {
    const b = S.board;
    const pend = openQuestions(b);
    const n = pend.length;
    const last = S.ui.lastSaved && findTask(b, S.ui.lastSaved);
    const showLast = last && last.answer;
    const log = decisions(b);
    return `<div class="inner" style="max-width:780px">
  <header style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">${esc(b.project)}</span><h1>Decisions</h1>
    <p class="lead">${n === 0 ? 'You’re all caught up.' : n === 1 ? '1 question from Claude is waiting on you.' : `${n} questions from Claude are waiting on you.`}</p></header>
  ${showLast ? `<div role="status" data-ak="saved:${esc(last.id)}" style="display:flex;align-items:center;gap:14px;padding:14px 18px;border-radius:14px;background:var(--doneSoft)">
    <span class="ico" style="background:var(--done);color:#fff">✓</span>
    <div style="flex:1;display:flex;flex-direction:column"><span style="font-weight:600">Answer saved to the board</span><span class="muted" style="font-size:13px">${last.pickedUpAt ? `Claude picked it up, and ${esc(last.id)} ${esc(last.title)} moves forward.` : `Claude will pick it up the next time it checks in, and ${esc(last.id)} ${esc(last.title)} moves forward.`}</span>${err(S, 'undo')}</div>
    ${last.pickedUpAt ? '' : '<button class="btn" data-act="undo">Undo</button>'}</div>` : ''}
  ${n ? pend.map((t) => {
    const dr = S.ui.drafts[t.id] || '';
    const ph = phaseName(b, t);
    return `<article class="panel" style="padding:22px;display:flex;flex-direction:column;gap:14px">
    <div style="display:flex;align-items:center;gap:10px"><span class="av" style="width:26px;height:26px;font-size:12px;background:var(--aiSoft);color:var(--ai)">C</span><span style="font-weight:600">Claude asks</span><span class="muted" style="font-size:13px">${esc(when(t.askedAt, S.now))}</span></div>
    <p style="margin:0;font-size:20px;line-height:1.4;font-weight:600;letter-spacing:-0.01em">“${esc(t.question)}”</p>
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13px"><span class="muted">Blocks</span><a class="pill" data-task="${esc(t.id)}"><span class="mono">${esc(t.id)}</span>${esc(t.title)}</a>${ph ? `<span class="muted">Phase · ${esc(ph)}</span>` : ''}</div>
    <div style="display:flex;flex-direction:column;gap:10px;padding-top:12px;border-top:1px solid var(--line)">
      <label for="ans-${esc(t.id)}" style="font-size:13px;font-weight:600">Your answer</label>
      ${(t.options || []).length ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${t.options.map((q) => `<button class="chip" data-act="quick" data-id="${esc(t.id)}" data-v="${esc(q)}">${esc(q)}</button>`).join('')}</div>` : ''}
      <textarea id="ans-${esc(t.id)}" rows="2" data-draft="${esc(t.id)}" placeholder="${(t.options || []).length ? 'Pick one above or write it in your own words' : 'Write your answer'}">${esc(dr)}</textarea>
      ${S.ui.draftQ && S.ui.draftQ[t.id] && S.ui.draftQ[t.id] !== t.question && !(S.ui.errors || {})[`ans-${t.id}`] ? '<span class="err-inline" role="alert">Claude changed this question since you started. Check your answer still fits.</span>' : ''}
      <div class="row-between" style="align-items:center"><span class="muted" style="font-size:12px">${err(S, `ans-${t.id}`) || 'Saved to the board. Claude reads it on its next run.'}</span>
        <button class="btn primary" data-act="save" data-id="${esc(t.id)}" ${dr.trim() ? '' : 'disabled'}>Save answer</button></div>
    </div></article>`;
  }).join('')
    : `<section class="panel" style="padding:40px 28px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center">
    <span class="ico" style="width:44px;height:44px;border-radius:22px;background:var(--doneSoft);color:var(--done);font-size:20px">✓</span>
    <h2>Nothing is waiting on you</h2><p class="muted" style="margin:0;max-width:420px">Claude has what it needs to keep going. If it gets stuck, its question will show up here.</p>
    <a data-go="overview">See where the project is</a></section>`}
  <section style="display:flex;flex-direction:column;gap:14px">
    <div class="row-between"><h2>Decision log</h2><span class="muted" style="font-size:13px">${log.length} answered</span></div>
    ${log.length ? `<div class="panel">${log.map((e, i) => {
    const ph = phaseName(b, e.task);
    return `<div style="display:grid;grid-template-columns:72px 1fr;gap:12px;padding:16px 20px;border-top:${i ? '1px solid var(--line)' : '0'}">
      <span class="muted" style="font-size:13px">${esc(dayOf(e.at))}</span>
      <div style="display:flex;flex-direction:column;gap:4px"><span class="muted" style="font-size:13px">“${esc(e.question)}”</span><span style="font-weight:600;font-size:15px">${esc(e.answer)}</span>
        <span class="muted" style="font-size:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span><span class="mono">${esc(e.id)}</span> · ${esc(e.task.title)}${ph ? ` · ${esc(ph)}` : ''}</span>
        ${e.read ? '<span style="color:var(--done);font-weight:600">Picked up by Claude</span>' : '<span style="color:var(--you);font-weight:600">Saved · Claude picks it up next run</span>'}</span></div></div>`;
  }).join('')}</div>` : '<div class="panel muted" style="padding:20px">No answered questions yet. Your answers stay here as the record of what was decided.</div>'}
  </section></div>`;
  }

  // The span the timeline shows: from the first of the month of the earliest date
  // to a little after the latest one.
  function timelineRange(b, now) {
    const dates = [todayStr(now)];
    if (b.launch && isDate(b.launch.date)) dates.push(b.launch.date);
    for (const p of phasesOf(b)) for (const d of [p.start, p.end]) if (isDate(d)) dates.push(d);
    for (const t of live(b)) if (isDate(t.due)) dates.push(t.due);
    dates.sort();
    const first = D(dates[0]);
    const start = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
    const end = new Date(D(dates[dates.length - 1]).getTime() + 10 * DAY);
    const span = Math.max(30, Math.round((end - start) / DAY));
    const months = [];
    let m = new Date(start);
    while (m <= end) {
      const left = (m - start) / DAY / span * 100;
      if (left < 97) months.push({ label: MONTH[m.getUTCMonth()], left, full: m });
      m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));
    }
    // A last month with little room gets its short name, as in the mockup.
    const lastM = months[months.length - 1];
    if (months.length > 1 && lastM.left > 88) lastM.label = MON[lastM.full.getUTCMonth()];
    return { start, span, months, pct: (s) => ((D(s) - start) / DAY) / span * 100 };
  }

  function vTimeline(S) {
    const b = S.board;
    const now = S.now;
    const R = timelineRange(b, now);
    const pct = R.pct;
    const today = todayStr(now);
    const g = guessCount(b);
    const L = b.launch && isDate(b.launch.date) ? b.launch : null;
    const rows = [];
    const fold = (S.ui && S.ui.fold) || {};
    // Folded: what the founder chose, else finished phases start folded.
    const shut = (p) => (p.key in fold ? !!fold[p.key] : p.tasks.length > 0 && p.tasks.every((t) => t.status === 'done'));
    let anyOpen = false;
    for (const p of phasesOf(b)) {
      if (p.none && !p.tasks.length) continue;
      const closed = shut(p);
      if (!closed && p.tasks.length) anyOpen = true;
      rows.push({ type: 'phase', p, closed });
      if (!closed) for (const t of p.tasks) rows.push({ type: 'task', t });
    }
    if (L) rows.push({ type: 'launch' });
    const grid = R.months.slice(1).map((m) => `<span style="position:absolute;top:0;bottom:0;left:${m.left}%;width:1px;background:var(--line)"></span>`).join('') +
      `<span style="position:absolute;top:0;bottom:0;left:${pct(today)}%;width:2px;background:var(--accent);opacity:.5"></span>`;
    const confirmBtn = (kind, id, date) => `<button class="ghost btn" data-act="confirm" data-kind="${kind}" data-id="${esc(id)}" data-date="${esc(date)}">Confirm</button>`;
    const row = (r, i) => {
      const bd = i ? '1px solid var(--line)' : '0';
      if (r.type === 'phase') {
        const p = r.p;
        const has = isDate(p.start) && isDate(p.end);
        const l = has ? pct(p.start) : 0;
        const w = has ? Math.max(1, pct(p.end) - l) : 0;
        const guessed = p.guessed && (p.start || p.end);
        const n = p.tasks.length;
        const d = p.tasks.filter((t) => t.status === 'done').length;
        const count = `<span class="muted" style="font-size:12px;font-weight:400;white-space:nowrap">${n ? (d === n ? `${n} done` : `${d} of ${n} done`) : 'No tasks'}</span>`;
        const head = n
          ? `<button class="fold" data-act="fold" data-id="${esc(p.key)}" aria-expanded="${!r.closed}"><span class="chev" data-ak="chev:${esc(p.key)}">▶</span><span style="font-weight:600;font-size:15px">${esc(p.name)}</span>${count}</button>`
          : `<span style="font-weight:600;font-size:15px;padding-left:20px">${esc(p.name)}</span>${count}`;
        const text = has ? `${short(p.start)} – ${short(p.end)}${guessed ? ' · end is a guess' : ''}` : '';
        // A bar too short for its dates gets them beside it instead.
        const roomy = w / 100 * 600 >= text.length * 6.6 + 18; // the track is at least 600px wide
        const tone = guessed ? 'var(--you)' : 'var(--accentText)';
        const bar = has ? `<span style="position:absolute;top:10px;height:24px;left:${l}%;width:${w}%;border-radius:7px;background:${guessed ? 'var(--youSoft)' : 'var(--accentSoft)'};border:${guessed ? '1.5px dashed var(--youLine)' : '0'};box-sizing:border-box;display:flex;align-items:center;padding:0 8px;font-size:12px;font-weight:600;color:${tone};white-space:nowrap;overflow:hidden">${roomy ? text : ''}</span>${roomy ? '' : `<span style="position:absolute;top:14px;${l + w > 70 ? `right:calc(${100 - l}% + 8px)` : `left:calc(${l + w}% + 8px)`};font-size:12px;font-weight:600;color:${tone};white-space:nowrap">${text}</span>`}` : `<span style="position:absolute;top:14px;left:20px;font-size:12px;color:var(--text2)">${p.none ? '' : 'No phase dates yet'}</span>`;
        return `<div class="tl-row" data-ak="ph:${esc(p.key)}" style="background:var(--surface2);border-top:${bd}"><div style="padding:0 20px;display:flex;align-items:center;gap:8px">${head}${guessed ? confirmBtn('phase', p.key, p.end || p.start) : ''}</div>
        <div class="tl-track">${grid}${bar}</div></div>`;
      }
      if (r.type === 'task') {
        const t = r.t;
        let mk = '<span style="position:absolute;top:14px;left:20px;font-size:12px;color:var(--text2)">No date yet</span>';
        if (isDate(t.due)) {
          const x = pct(t.due);
          const sz = t.dateGuessed ? 16 : 12;
          mk = `<span style="position:absolute;top:${22 - sz / 2}px;left:calc(${x}% - ${sz / 2}px);width:${sz}px;height:${sz}px;border-radius:50%;box-sizing:border-box;background:${t.dateGuessed ? 'var(--youSoft)' : t.status === 'done' ? 'var(--done)' : 'var(--text)'};border:${t.dateGuessed ? '2px dashed var(--you)' : '0'}"></span>
          <span style="position:absolute;top:13px;${x > 78 ? `right:calc(${100 - x}% + 14px)` : `left:calc(${x}% + 14px)`};font-size:12px;font-weight:${t.dateGuessed ? 600 : 500};color:${t.dateGuessed ? 'var(--you)' : 'var(--text2)'};white-space:nowrap">${short(t.due)}${t.dateGuessed ? ' · guess' : ''}</span>`;
        }
        return `<div class="tl-row" data-ak="t:${esc(t.id)}" style="border-top:${bd}"><div style="padding:0 20px 0 36px;display:flex;align-items:center;gap:8px;min-width:0"><span class="mono">${esc(t.id)}</span><a data-task="${esc(t.id)}" style="color:var(--text)!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.title)}</a>${t.dateGuessed && t.due ? confirmBtn('task', t.id, t.due) : ''}</div><div class="tl-track">${grid}${mk}</div></div>`;
      }
      const x = pct(L.date);
      const gs = L.guessed;
      return `<div class="tl-row" style="background:var(--surface2);border-top:${bd}"><div style="padding:0 20px;display:flex;align-items:center;gap:8px"><span style="font-weight:700;font-size:15px">Launch</span>${gs ? confirmBtn('launch', 'launch', L.date) : ''}</div>
      <div class="tl-track">${grid}<span style="position:absolute;top:14px;left:calc(${x}% - 8px);width:16px;height:16px;border-radius:3px;transform:rotate(45deg);box-sizing:border-box;background:${gs ? 'var(--youSoft)' : 'var(--text)'};border:${gs ? '2px dashed var(--you)' : '0'}"></span>
      <span style="position:absolute;top:13px;right:calc(${100 - x}% + 16px);font-size:12px;font-weight:600;color:${gs ? 'var(--you)' : 'var(--text)'}">${short(L.date)}${gs ? ' · guess' : ''}</span></div></div>`;
    };
    return `<div class="inner">
  <header class="row-between" style="align-items:flex-end"><div style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">${esc(b.project)}</span><h1>Timeline</h1>
    <p class="lead">${g ? `${g === 1 ? '1 date is Claude’s guess. Confirm it if it looks right.' : `${g} dates are Claude’s guesses. Confirm the ones that look right.`}` : 'Every date on the board is confirmed by you.'}</p></div>
    <span style="display:flex;align-items:center;gap:10px">${err(S, 'confirm')}${g ? `<button class="btn primary" data-act="confirmall">${g === 1 ? 'Confirm it' : `Confirm all ${g} guesses`}</button>` : ''}</span></header>
  <section class="panel" style="padding:22px;display:flex;align-items:center;gap:28px;flex-wrap:wrap">
    ${L ? `<div style="display:flex;align-items:baseline;gap:8px"><span class="big">${daysTo(L.date, now)}</span><span class="muted" style="font-size:15px">days to launch</span></div>
    <div style="display:flex;flex-direction:column;flex:1"><span style="font-weight:600;font-size:15px">${long(L.date)}, ${L.date.slice(0, 4)}</span><span class="muted" style="font-size:13px">${L.guessed ? `Claude’s guess. ${esc(L.why || '')}` : 'Your launch date'}</span></div>
    ${L.guessed ? `<button class="btn" data-act="confirm" data-kind="launch" data-id="launch" data-date="${esc(L.date)}">Confirm launch date</button>` : '<span style="color:var(--done);font-weight:600;font-size:13px">Confirmed by you</span>'}`
    : '<div style="display:flex;flex-direction:column;flex:1"><span style="font-weight:600;font-size:15px">No launch date yet</span><span class="muted" style="font-size:13px">Tell Claude your launch date and it goes on the board. Claude never sets a firm date by itself.</span></div>'}
  </section>
  <section class="panel" style="overflow-x:auto"><div style="min-width:900px">
    <div class="tl-row" style="min-height:36px;border-bottom:1px solid var(--line)"><div class="muted" style="padding:0 20px;font-size:12px;font-weight:600;display:flex;align-items:center;gap:10px">Phase and task<button class="ghost btn" data-act="foldall" data-v="${anyOpen ? 1 : 0}" style="font-size:12px;padding:2px 8px;min-height:0">${anyOpen ? 'Collapse all' : 'Expand all'}</button></div>
      <div class="tl-track" style="height:36px">${R.months.map((m) => `<span class="muted" style="position:absolute;top:10px;left:calc(${m.left}% + 6px);font-size:12px;font-weight:600">${m.label}</span>`).join('')}<span style="position:absolute;top:10px;right:calc(${100 - pct(today)}% + 6px);font-size:12px;font-weight:600;color:var(--accentText)">Today</span></div></div>
    ${rows.map(row).join('')}
  </div></section>
  <section class="muted" style="display:flex;flex-wrap:wrap;gap:8px 22px;font-size:13px;align-items:center">
    <span style="display:inline-flex;gap:6px;align-items:center"><span class="dot" style="width:10px;height:10px;background:var(--text)"></span>Confirmed date</span>
    <span style="display:inline-flex;gap:6px;align-items:center"><span class="dot" style="width:12px;height:12px;box-sizing:border-box;background:var(--youSoft);border:2px dashed var(--you)"></span>Claude’s guess, until you confirm it</span>
    <span style="display:inline-flex;gap:6px;align-items:center"><span class="dot" style="width:10px;height:10px;background:var(--done)"></span>Done</span>
    <span>Tasks without a date stay listed. Claude never fills one in just to place it.</span></section>
  </div>`;
  }

  // ---------- structure map ----------
  // Cards and lines share one space: x is a percent of the map's width (the
  // card's centre), y is pixels from the top (the card's top edge).
  const CARD_H = 104;
  const ROW_H = CARD_H + 72;
  const TOP = 28;

  // Parts in rows: each part sits one row below the lowest part pointing to it,
  // so most lines run downward. Within a row, parts sit under their neighbours.
  function layout(ps, cs) {
    cs = cs || [];
    const ids = ps.map((p) => p.id);
    const level = {};
    ids.forEach((id) => { level[id] = 0; });
    for (let i = 0; i < ids.length; i++) {
      let moved = false;
      for (const c of cs) {
        if (c.from === c.to || !(c.from in level) || !(c.to in level)) continue;
        // The cap stops a loop of connections from pushing parts down forever.
        if (level[c.to] < level[c.from] + 1 && level[c.from] + 1 < ids.length) {
          level[c.to] = level[c.from] + 1;
          moved = true;
        }
      }
      if (!moved) break;
    }
    let rows = [];
    ids.forEach((id) => { (rows[level[id]] = rows[level[id]] || []).push(id); });
    rows = rows.filter(Boolean);
    const place = {};
    const setPlaces = () => rows.forEach((r) => r.forEach((id, i) => { place[id] = (i + 0.5) / r.length; }));
    setPlaces();
    for (let pass = 0; pass < 2; pass++) {
      rows.forEach((r, ri) => {
        if (!ri) return;
        const score = (id) => {
          const n = cs.filter((c) => c.to === id && c.from in place && level[c.from] < level[id]).map((c) => place[c.from]);
          return n.length ? n.reduce((a, b) => a + b, 0) / n.length : place[id];
        };
        const sc = {};
        r.forEach((id) => { sc[id] = score(id); });
        r.sort((a, b) => sc[a] - sc[b]);
        setPlaces();
      });
    }
    // At most 4 cards side by side.
    const wrapped = [];
    rows.forEach((r) => { for (let i = 0; i < r.length; i += 4) wrapped.push(r.slice(i, i + 4)); });
    const most = Math.max(1, ...wrapped.map((r) => r.length));
    const W = Math.min(34, 96 / most - 4);
    const pos = {};
    wrapped.forEach((r, ri) => r.forEach((id, i) => {
      pos[id] = { x: 50 + (i - (r.length - 1) / 2) * (W + 4), y: TOP + ri * ROW_H };
    }));
    return { pos, W };
  }

  // Everything the map needs: auto places, moved by the founder's drags (ui.pos).
  function mapGeo(S) {
    const b = S.board;
    const ps = parts(b);
    const cs = connections(b).filter((c) => partOf(b, c.from) && partOf(b, c.to));
    const { pos: auto, W } = layout(ps, cs);
    const moved = (S.ui && S.ui.pos) || {};
    const pos = {};
    for (const p of ps) {
      const m = moved[p.id];
      pos[p.id] = m && Number.isFinite(m.x) && Number.isFinite(m.y) ? { x: m.x, y: m.y } : auto[p.id];
    }
    const H = Math.max(360, ...Object.values(pos).map((c) => c.y + CARD_H + TOP));
    const sel = partOf(b, S.ui && S.ui.part) ? S.ui.part : (ps[0] && ps[0].id);
    return { ps, cs, pos, W, H, sel, moved: ps.some((p) => moved[p.id]) };
  }

  // Lines (SVG), and their labels and arrowheads (HTML, so text isn't stretched).
  function mapEdges(g) {
    const half = g.W / 2;
    let svg = '';
    let labels = '';
    for (const cn of g.cs) {
      const a = g.pos[cn.from];
      const z = g.pos[cn.to];
      const on = cn.from === g.sel || cn.to === g.sel;
      const color = cn.guessed ? 'var(--you)' : on ? 'var(--accent)' : '#8E8E93';
      const op = on ? 1 : 0.4;
      let d;
      let lx;
      let ly;
      let arrow;
      if (a.y + CARD_H <= z.y) {
        const y1 = a.y + CARD_H;
        const y2 = z.y - 7;
        const ym = (y1 + y2) / 2;
        d = `M${a.x} ${y1} C${a.x} ${ym} ${z.x} ${ym} ${z.x} ${y2}`;
        lx = (a.x + z.x) / 2; ly = ym;
        arrow = { x: z.x, y: z.y, dir: 'down' };
      } else if (z.y + CARD_H <= a.y) {
        const y1 = a.y;
        const y2 = z.y + CARD_H + 7;
        const ym = (y1 + y2) / 2;
        d = `M${a.x} ${y1} C${a.x} ${ym} ${z.x} ${ym} ${z.x} ${y2}`;
        lx = (a.x + z.x) / 2; ly = ym;
        arrow = { x: z.x, y: z.y + CARD_H, dir: 'up' };
      } else {
        const right = z.x > a.x;
        const x1 = right ? a.x + half : a.x - half;
        const x2 = right ? z.x - half : z.x + half;
        const y1 = a.y + CARD_H / 2;
        const y2 = z.y + CARD_H / 2;
        d = `M${x1} ${y1} C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;
        lx = (x1 + x2) / 2; ly = (y1 + y2) / 2;
        arrow = { x: x2, y: y2, dir: right ? 'right' : 'left' };
      }
      svg += `<path data-ak="l:${esc(cn.id)}" d="${d}" fill="none" stroke="${color}" stroke-opacity="${op}" stroke-width="${on ? 2.5 : 1.5}" vector-effect="non-scaling-stroke"${cn.guessed ? ' stroke-dasharray="6 5"' : ''}/>`;
      const tri = {
        down: `border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${color};transform:translate(-50%,-100%)`,
        up: `border-left:6px solid transparent;border-right:6px solid transparent;border-bottom:8px solid ${color};transform:translate(-50%,0)`,
        right: `border-top:6px solid transparent;border-bottom:6px solid transparent;border-left:8px solid ${color};transform:translate(-100%,-50%)`,
        left: `border-top:6px solid transparent;border-bottom:6px solid transparent;border-right:8px solid ${color};transform:translate(0,-50%)`,
      }[arrow.dir];
      labels += `<span class="map-arrow" data-ak="a:${esc(cn.id)}" style="left:${arrow.x}%;top:${arrow.y}px;opacity:${op};${tri}"></span>`;
      labels += `<span class="map-label${on ? ' on' : ''}" data-ak="n:${esc(cn.id)}" style="left:${lx}%;top:${ly}px;opacity:${on ? 1 : 0.7};color:${cn.guessed ? 'var(--you)' : on ? 'var(--accentText)' : 'var(--text2)'}">${esc(cn.verb)}${cn.guessed ? ' · guess' : ''}</span>`;
    }
    return { svg, labels };
  }

  function vStructure(S) {
    const b = S.board;
    const ps = parts(b);
    if (!ps.length) {
      return `<div class="inner" style="max-width:780px">
  <header style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">${esc(b.project)}</span><h1>Structure</h1>
    <p class="lead">How ${esc(b.project)} fits together: its parts, what each one does, and how they connect.</p></header>
  <section class="panel" style="padding:40px 28px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center">
    <span class="ico" style="width:44px;height:44px;border-radius:22px;background:var(--graySoft);color:var(--text2);font-size:20px">?</span>
    <h2>Not mapped yet</h2><p class="muted" style="margin:0;max-width:460px">Claude hasn’t mapped this project’s parts yet. Ask Claude to “map the project structure”, or run <span class="mono" style="font-size:13px">/projboard</span> again.</p></section></div>`;
    }
    const g = mapGeo(S);
    const sel = g.sel;
    const P = partOf(b, sel);
    const cs = g.cs;
    const name = (id) => partOf(b, id).name;
    const tasksOf = (k) => live(b).filter((t) => t.part === k);
    const prog = (k) => {
      const ts = tasksOf(k);
      const d = ts.filter((t) => t.status === 'done').length;
      const w = ts.filter((t) => t.question && !t.answer).length;
      const todo = ts.length - d - w;
      return [d ? `${d} done` : '', todo ? `${todo} to do` : '', w ? `<span style="color:var(--you);font-weight:600">${w} waiting on you</span>` : ''].filter(Boolean).join(' · ');
    };
    const E = mapEdges(g);
    const nGuess = cs.filter((x) => x.guessed).length;
    const links = cs.filter((x) => x.from === sel || x.to === sel);
    const confirmConn = (l) => `<button class="ghost btn" data-act="confirmconn" data-id="${esc(l.id)}">Confirm</button>`;
    return `<div class="inner">
  <header class="row-between" style="align-items:flex-end"><div style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">${esc(b.project)}</span><h1>Structure</h1>
    <p class="lead">How ${esc(b.project)} fits together. Pick a part to see what it is, what it connects to, and its tasks.</p></div>
    <span style="display:flex;align-items:center;gap:10px">${err(S, 'conn')}${nGuess ? `<span class="guess" style="font-size:13px;padding:3px 10px">${nGuess === 1 ? '1 connection is' : `${nGuess} connections are`} Claude’s guess${nGuess === 1 ? '' : 'es'}</span>` : ''}</span></header>
  <div class="st-grid" style="display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px;align-items:start">
    <section>
      <div class="mapbg" id="map" style="height:${g.H}px"><svg id="map-lines" width="100%" height="100%" viewBox="0 0 100 ${g.H}" preserveAspectRatio="none" style="position:absolute;inset:0">${E.svg}</svg>
      <div id="map-labels">${E.labels}</div>
      ${ps.map((p) => `<button class="part" data-act="part" data-id="${esc(p.id)}" data-ak="s:${esc(p.id)}" aria-pressed="${p.id === sel}" style="left:${g.pos[p.id].x - g.W / 2}%;top:${g.pos[p.id].y}px;width:${g.W}%;height:${CARD_H}px;box-shadow:${p.id === sel ? '0 0 0 2px var(--accent),0 6px 18px rgba(0,0,0,0.08)' : '0 0 0 1px var(--line),0 2px 8px rgba(0,0,0,0.05)'}">
        <span class="muted" style="font-size:11px;font-weight:600">${esc(p.kind || 'Part')}</span><b class="part-name">${esc(p.name)}</b><span class="muted">${prog(p.id) || 'No tasks'}</span></button>`).join('')}
      </div>
      <div class="muted" style="display:flex;flex-wrap:wrap;gap:6px 18px;font-size:12px;margin-top:10px">
        <span style="display:inline-flex;gap:6px;align-items:center"><span style="width:18px;height:2px;background:#8E8E93"></span>Confirmed</span>
        <span style="display:inline-flex;gap:6px;align-items:center"><span style="width:18px;border-top:2px dashed var(--you)"></span>Claude’s guess, until you confirm it</span>
        <span style="flex:1"></span><span>Drag parts to move them.</span>${g.moved ? '<button class="ghost btn" data-act="mapreset" style="font-size:12px">Reset layout</button>' : ''}</div>
    </section>
    <aside class="panel" style="padding:20px;display:flex;flex-direction:column;gap:18px">
      <div><span class="eyebrow">${esc(P.kind || 'Part')}</span><h2 style="margin:2px 0 6px">${esc(P.name)}</h2><p class="muted" style="margin:0">${esc(P.what || '')}</p></div>
      <div style="display:flex;flex-direction:column;gap:8px"><span style="font-size:13px;font-weight:600">Connects to</span>
        ${links.map((l) => {
    const other = l.from === sel ? name(l.to) : name(l.from);
    const title = l.from === sel ? `${cap(l.verb)} ${other}` : `${other} ${l.verb} it`;
    return `<div style="padding:10px 12px;border-radius:10px;background:${l.guessed ? 'var(--youSoft)' : 'var(--graySoft)'};border:${l.guessed ? '1px dashed var(--youLine)' : '1px solid transparent'};display:flex;flex-direction:column;gap:4px">
          <span style="font-weight:600;font-size:13px">${esc(title)}</span>${l.text ? `<span class="muted" style="font-size:13px">${esc(l.text)}</span>` : ''}
          ${l.guessed ? `<span style="display:flex;align-items:center;gap:6px"><span style="font-size:12px;font-weight:600;color:var(--you)">Claude’s guess</span>${confirmConn(l)}</span>` : ''}</div>`;
  }).join('') || '<span class="muted" style="font-size:13px">Nothing yet</span>'}</div>
      <div style="display:flex;flex-direction:column;gap:4px"><span class="row-between" style="font-size:13px"><span style="font-weight:600">Tasks</span><span class="muted">${prog(sel)}</span></span>
        ${tasksOf(sel).map((t) => `<a class="trow" data-task="${esc(t.id)}"><span class="dot" style="background:${statusOf(t).color}"></span><span class="mono">${esc(t.id)}</span><span style="flex:1;font-size:13px">${esc(t.title)}</span><span style="font-size:12px;color:${t.status === 'waiting' ? 'var(--you)' : 'var(--text2)'};font-weight:${t.status === 'waiting' ? 600 : 400}">${statusOf(t).label}</span></a>`).join('') || '<span class="muted" style="font-size:13px;padding:8px 10px">No tasks linked to this part</span>'}</div>
    </aside>
  </div>
  <section style="display:flex;flex-direction:column;gap:14px"><h2>How the parts connect</h2>
    ${cs.length ? `<div class="panel">${cs.map((cn, i) => `<div style="display:flex;gap:14px;align-items:center;padding:16px 20px;border-top:${i ? '1px solid var(--line)' : '0'}">
      <div style="flex:1;display:flex;flex-direction:column;gap:3px"><span><b>${esc(name(cn.from))}</b> ${esc(cn.verb)} <b>${esc(name(cn.to))}</b></span>${cn.text ? `<span class="muted" style="font-size:13px">${esc(cn.text)}</span>` : ''}${cn.guessed && cn.why ? `<span style="font-size:12px;color:var(--you)">${esc(cn.why)}</span>` : ''}</div>
      ${cn.guessed ? `<span style="display:flex;align-items:center;gap:6px"><span class="guess">Guess</span>${confirmConn(cn)}</span>` : `<span class="muted" style="font-size:12px">${cn.confirmedAt ? 'Confirmed by you' : 'Confirmed'}</span>`}</div>`).join('')}</div>` : '<div class="panel muted" style="padding:20px">No connections mapped.</div>'}</section>
  </div>`;
  }

  function vTask(S) {
    const b = S.board;
    const t = findTask(b, S.ui.task);
    if (!t) {
      return `<div class="inner" style="max-width:760px"><a data-go="overview" style="font-size:14px">‹ Overview</a>
      <section class="panel muted" style="padding:20px">There’s no task ${esc(S.ui.task)} on the board.</section></div>`;
    }
    const o = owner(t);
    const ph = phaseName(b, t);
    const part = t.part && partOf(b, t.part);
    const row = (k, v, first) => `<div style="display:grid;grid-template-columns:120px 1fr;gap:12px;padding:14px 20px;border-top:${first ? '0' : '1px solid var(--line)'};align-items:center"><span class="muted" style="font-size:13px">${k}</span><span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${v}</span></div>`;
    const past = (t.decisions || []).filter((d) => d && d.answer).slice().reverse();
    const current = t.question && t.answer;
    return `<div class="inner" style="max-width:760px">
  <a data-go="overview" style="font-size:14px">‹ Overview</a>
  <header style="display:flex;flex-direction:column;gap:6px"><span class="mono" style="font-size:13px">${esc(t.id)}</span><h1>${esc(t.title)}</h1></header>
  <section class="panel" style="overflow:hidden">
    ${row('Phase', ph ? esc(ph) : '<span class="muted">No phase</span>', true)}
    ${row('Status', `<span class="dot" style="background:${statusOf(t).color}"></span>${statusOf(t).label}`)}
    ${row('Owner', `<span class="av" style="width:22px;height:22px;font-size:11px;background:${o.bg};color:${o.fg}">${o.i}</span>${o.name}`)}
    ${row('Due', isDate(t.due) ? `${long(t.due)} ${t.dateGuessed ? `<span class="guess">Claude’s guess</span><button class="ghost btn" data-act="confirm" data-kind="task" data-id="${esc(t.id)}" data-date="${esc(t.due)}">Confirm</button>` : '<span style="font-size:12px;color:var(--done);font-weight:600">Confirmed</span>'}${t.dateGuessed && t.dueWhy ? `<span class="muted" style="font-size:12px;flex-basis:100%">${esc(t.dueWhy)}</span>` : ''}${err(S, 'confirm')}` : '<span class="muted">No date yet</span>')}
    ${parts(b).length ? row('Part', part ? `<a data-go="structure" data-part="${esc(part.id)}">${esc(part.name)}</a>` : '<span class="muted">Not linked to a part</span>') : ''}
    ${t.note ? row('Note', `<span style="white-space:pre-wrap">${esc(t.note)}</span>`) : ''}
  </section>
  <section style="display:flex;flex-direction:column;gap:12px"><h2>Question from Claude</h2>
    ${t.question && !t.answer ? `<div class="panel" style="padding:20px;display:flex;flex-direction:column;gap:12px;box-shadow:0 0 0 1px var(--youLine)">
        <span class="muted" style="font-size:13px">Asked ${esc(when(t.askedAt, S.now))}</span><p style="margin:0;font-size:18px;font-weight:600">“${esc(t.question)}”</p>
        <div class="row-between" style="align-items:center;padding-top:12px;border-top:1px solid var(--line)"><span style="color:var(--you);font-weight:600;font-size:13px">Not answered yet. This task is waiting on you.</span><button class="btn primary" data-go="decisions">Answer</button></div></div>`
    : current ? `<div class="panel" style="padding:20px;display:flex;flex-direction:column;gap:12px"><p class="muted" style="margin:0">“${esc(t.question)}”</p>
        <div style="padding-top:12px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:4px"><span class="muted" style="font-size:12px">Your answer · ${esc(dayOf(t.answeredAt))}</span><span style="font-weight:600;font-size:16px">${esc(t.answer)}</span>
        <span style="font-size:12px;font-weight:600;color:${t.pickedUpAt ? 'var(--done)' : 'var(--you)'}">${t.pickedUpAt ? 'Picked up by Claude' : 'Saved · Claude picks it up next run'}</span></div></div>`
      : '<div class="panel muted" style="padding:20px">None. Claude isn’t waiting on you for this task.</div>'}
  </section>
  ${past.length ? `<section style="display:flex;flex-direction:column;gap:12px"><h2>Earlier decisions</h2><div class="panel">${past.map((d, i) => `<div style="padding:16px 20px;border-top:${i ? '1px solid var(--line)' : '0'};display:flex;flex-direction:column;gap:4px"><span class="muted" style="font-size:13px">“${esc(d.question)}”</span><span style="font-weight:600">${esc(d.answer)}</span><span class="muted" style="font-size:12px">${esc(dayOf(d.answeredAt))}</span></div>`).join('')}</div></section>` : ''}
  </div>`;
  }

  const stat = (n, l) => `<div style="display:flex;flex-direction:column;gap:2px;padding:16px 18px;border-radius:12px;background:var(--graySoft)"><span style="font-size:28px;font-weight:700;letter-spacing:-0.02em">${n}</span><span class="muted" style="font-size:13px">${l}</span></div>`;

  // ---------- the review of Claude's first map ----------
  // The founder's working copy: the proposal plus, per item, ok (ticked guess),
  // drop and editing flags. Keys: launch, p<i>, t<i>, s:<part id>, c:<connection id>.
  function mapState(proposal, rev) {
    const p = JSON.parse(JSON.stringify(proposal || {}));
    p.phases = p.phases || [];
    p.tasks = p.tasks || [];
    const f = {};
    const guessed = (k, g) => { f[k] = { ok: !!g }; };
    if (p.launch) guessed('launch', p.launch.guessed);
    p.phases.forEach((x, i) => guessed(`p${i}`, x.guessed));
    p.tasks.forEach((x, i) => guessed(`t${i}`, x.dateGuessed));
    const st = p.structure || { parts: [], connections: [] };
    (st.parts || []).forEach((x) => guessed(`s:${x.id}`, false));
    (st.connections || []).forEach((x) => guessed(`c:${x.id}`, x.guessed));
    return { rev, p, f };
  }
  const flag = (M, k) => M.f[k] || (M.f[k] = { ok: false });

  // What gets saved: dropped items left out, ticked guesses confirmed (or none,
  // with keepGuesses). Tasks lose a phase or part that was dropped.
  function mapPayload(M, { keepGuesses = false } = {}) {
    const p = M.p;
    const kept = (k) => !flag(M, k).drop;
    const confirm = (k) => !keepGuesses && flag(M, k).ok;
    const out = { tasks: [], phases: [] };
    if (p.readFrom) out.readFrom = p.readFrom.slice();
    if (p.launch && kept('launch')) {
      out.launch = { ...p.launch };
      if (confirm('launch')) { delete out.launch.guessed; delete out.launch.why; }
    }
    const phaseNames = new Set();
    p.phases.forEach((x, i) => {
      if (!kept(`p${i}`)) return;
      const ph = { ...x };
      if (confirm(`p${i}`)) { delete ph.guessed; delete ph.why; }
      out.phases.push(ph);
      phaseNames.add(ph.name);
    });
    const listed = new Set(p.phases.map((x) => x.name));
    const st = p.structure;
    const partIds = new Set();
    if (st && st.parts) {
      const parts = st.parts.filter((x) => kept(`s:${x.id}`)).map((x) => ({ ...x }));
      parts.forEach((x) => partIds.add(x.id));
      const conns = (st.connections || [])
        .filter((c) => kept(`c:${c.id}`) && partIds.has(c.from) && partIds.has(c.to))
        .map((c) => {
          const o = { ...c };
          if (confirm(`c:${c.id}`)) { delete o.guessed; delete o.why; }
          return o;
        });
      if (parts.length) out.structure = { parts, connections: conns };
    }
    p.tasks.forEach((x, i) => {
      if (!kept(`t${i}`)) return;
      const t = { ...x };
      if (t.phase && listed.has(t.phase) && !phaseNames.has(t.phase)) delete t.phase;
      if (t.part && !partIds.has(t.part)) delete t.part;
      if (!t.due) { delete t.dateGuessed; delete t.why; }
      if (confirm(`t${i}`)) { delete t.dateGuessed; delete t.why; }
      out.tasks.push(t);
    });
    return out;
  }

  function vReview(S) {
    const M = S.ui.map && S.ui.map.rev === S.proposalRev ? S.ui.map : mapState(S.proposal, S.proposalRev);
    const p = M.p;
    const b = S.board;
    const st = p.structure || { parts: [], connections: [] };
    const parts = st.parts || [];
    const conns = st.connections || [];
    const partName = (id) => { const x = parts.find((q) => q.id === id); return x ? x.name : id; };
    const guessKeys = [];
    if (p.launch && p.launch.guessed) guessKeys.push('launch');
    p.phases.forEach((x, i) => { if (x.guessed) guessKeys.push(`p${i}`); });
    p.tasks.forEach((x, i) => { if (x.dateGuessed && x.due) guessKeys.push(`t${i}`); });
    conns.forEach((c) => { if (c.guessed) guessKeys.push(`c:${c.id}`); });
    const live = guessKeys.filter((k) => !flag(M, k).drop);
    const ticked = live.filter((k) => flag(M, k).ok).length;
    const keptTasks = p.tasks.filter((x, i) => !flag(M, `t${i}`).drop);
    const doneN = keptTasks.filter((t) => t.status === 'done').length;
    const keptPhases = p.phases.filter((x, i) => !flag(M, `p${i}`).drop).length;
    const keptParts = parts.filter((x) => !flag(M, `s:${x.id}`).drop).length;

    const fid = (k, f) => `mf-${k.replace(/[^a-z0-9]/gi, '_')}-${f}`;
    const text = (k, f, v, ph, w = 220) => `<input type="text" id="${fid(k, f)}" data-mapf="${esc(k)}" data-field="${f}" value="${esc(v || '')}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" style="width:${w}px">`;
    const dateIn = (k, f, v, label) => `<label class="muted" style="font-size:12px;display:inline-flex;gap:6px;align-items:center">${label}<input type="date" id="${fid(k, f)}" data-mapf="${esc(k)}" data-field="${f}" value="${esc(v || '')}"></label>`;
    const select = (k, f, v, opts, label) => `<label class="muted" style="font-size:12px;display:inline-flex;gap:6px;align-items:center">${label}<select id="${fid(k, f)}" data-mapf="${esc(k)}" data-field="${f}">${opts.map(([val, lab]) => `<option value="${esc(val)}"${val === (v || '') ? ' selected' : ''}>${esc(lab)}</option>`).join('')}</select></label>`;

    const row = (k, i, guessed, body, edit) => {
      const F = flag(M, k);
      return `<div class="pick${F.drop ? ' drop' : ''}" data-ak="m:${esc(k)}" style="border-top:${i ? '1px solid var(--line)' : '0'};cursor:default">
      ${guessed && !F.drop ? `<input type="checkbox" data-mapk="${esc(k)}" ${F.ok ? 'checked' : ''} aria-label="Looks right">` : '<span style="width:18px;flex:none"></span>'}
      <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px">${body}${F.editing && !F.drop ? `<span class="edit" data-ak="e:${esc(k)}">${edit}</span>` : ''}</span>
      <span style="display:flex;gap:2px;flex:none">${F.drop
    ? `<button class="ghost btn" data-act="mapundrop" data-k="${esc(k)}">Undo</button>`
    : `<button class="ghost btn" data-act="mapedit" data-k="${esc(k)}">${F.editing ? 'Done' : 'Edit'}</button><button class="ghost btn" data-act="mapdrop" data-k="${esc(k)}">Drop</button>`}</span></div>`;
    };
    const why = (w) => (w ? `<span class="muted" style="font-size:13px">${esc(w)}</span>` : '');
    const guessTag = (g) => (g ? ' <span class="guess">guess</span>' : '');
    const phaseOpts = [['', 'No phase'], ...p.phases.map((x) => [x.name, x.name])];
    const group = (title, rows) => (rows.length ? `<div style="display:flex;flex-direction:column;gap:8px"><span class="eyebrow">${title}</span><div class="panel">${rows.join('')}</div></div>` : '');

    const dateRows = [];
    if (p.launch) {
      dateRows.push(row('launch', 0, p.launch.guessed, `<span class="ptitle">Launch on <strong>${isDate(p.launch.date) ? long(p.launch.date) : esc(p.launch.date)}</strong>${guessTag(p.launch.guessed)}</span>${why(p.launch.why)}`,
        dateIn('launch', 'date', p.launch.date, 'Date')));
    }
    p.phases.forEach((x, i) => {
      const span = x.start && x.end ? `${short(x.start)} – ${short(x.end)}` : x.end ? `ends ${short(x.end)}` : x.start ? `starts ${short(x.start)}` : 'no dates';
      dateRows.push(row(`p${i}`, dateRows.length, x.guessed, `<span class="ptitle">Phase <strong>${esc(x.name)}</strong> · ${span}${guessTag(x.guessed)}</span>${why(x.why)}`,
        text(`p${i}`, 'name', x.name, 'Phase name') + dateIn(`p${i}`, 'start', x.start, 'Start') + dateIn(`p${i}`, 'end', x.end, 'End')));
    });

    const order = [...p.phases.map((x) => x.name), ''];
    const taskGroups = order.map((name) => {
      const rows = [];
      p.tasks.forEach((t, i) => {
        if ((t.phase || '') !== name && !(name === '' && t.phase && !p.phases.some((x) => x.name === t.phase))) return;
        const o = t.owner === 'me' ? 'Me' : 'Claude';
        const stLabel = (ST[t.status] || ST.backlog).label;
        const due = t.due && isDate(t.due) ? ` · due <strong>${short(t.due)}</strong>${guessTag(t.dateGuessed)}` : '';
        rows.push(row(`t${i}`, rows.length, t.dateGuessed && t.due,
          `<span class="ptitle"><strong style="font-weight:600">${esc(t.title)}</strong></span><span class="muted" style="font-size:13px">${o} · ${stLabel}${due}${t.part ? ` · ${esc(partName(t.part))}` : ''}</span>${t.dateGuessed ? why(t.why) : ''}${t.note ? `<span class="muted" style="font-size:13px">Note: ${esc(t.note)}</span>` : ''}`,
          text(`t${i}`, 'title', t.title, 'Title', 300) +
          select(`t${i}`, 'owner', t.owner, [['ai', 'Claude'], ['me', 'Me']], 'Owner') +
          select(`t${i}`, 'status', t.status, [['backlog', 'Backlog'], ['next', 'Next'], ['progress', 'In progress'], ['done', 'Done']], 'Status') +
          select(`t${i}`, 'phase', t.phase, phaseOpts, 'Phase') +
          dateIn(`t${i}`, 'due', t.due, 'Due') +
          text(`t${i}`, 'note', t.note, 'Note', 300)));
      });
      return group(name ? `Tasks · ${esc(name)}` : (p.phases.length ? 'Tasks · No phase' : 'Tasks'), rows);
    }).join('');

    const partRows = parts.map((x, i) => row(`s:${x.id}`, i, false,
      `<span class="ptitle"><span class="muted" style="font-size:12px;font-weight:600">${esc(x.kind || 'Part')}</span> <strong>${esc(x.name)}</strong></span>${why(x.what)}`,
      text(`s:${x.id}`, 'name', x.name, 'Name') + text(`s:${x.id}`, 'what', x.what, 'What it is', 360)));
    const connRows = conns.map((c, i) => row(`c:${c.id}`, i, c.guessed,
      `<span class="ptitle"><b>${esc(partName(c.from))}</b> ${esc(c.verb)} <b>${esc(partName(c.to))}</b>${guessTag(c.guessed)}</span>${why(c.text)}${c.guessed ? `<span style="font-size:12px;color:var(--you)">${esc(c.why || '')}</span>` : ''}`,
      text(`c:${c.id}`, 'verb', c.verb, 'Verb', 160) + text(`c:${c.id}`, 'text', c.text, 'What it means', 360)));

    return `<div class="inner" style="max-width:820px">
  <header style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">First run</span><h1>Claude mapped ${esc(b.project)}</h1>
    <p class="lead">This is what it found in your repo. Tick the guesses that look right, edit what’s off, and drop what doesn’t belong. Nothing is on the board until you save.</p></header>
  <section class="panel" style="padding:20px;display:flex;flex-direction:column;gap:16px">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">${stat(keptPhases, 'phases')}${stat(keptTasks.length, `tasks, ${doneN} already done`)}${stat(keptParts, 'parts mapped')}${stat(live.length, live.length === 1 ? 'guess to check' : 'guesses to check')}</div>
    ${(p.readFrom || []).length ? `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px"><span class="muted">Read from</span>${p.readFrom.map((x) => `<span class="pill" style="cursor:default">${esc(x)}</span>`).join('')}</div>` : ''}
  </section>
  <section style="display:flex;flex-direction:column;gap:14px">
    <div class="row-between"><h2>Claude’s map</h2><span class="muted" style="font-size:13px">Ticked guesses are saved as confirmed. Unticked ones stay guesses.</span></div>
    ${group('Dates', dateRows)}
    ${taskGroups}
    ${group('Structure · parts', partRows)}
    ${group('Structure · connections', connRows)}
    <div style="display:flex;align-items:center;gap:10px;justify-content:flex-end;flex-wrap:wrap"><span class="muted" style="font-size:13px;margin-right:auto">${live.length ? `${ticked} of ${live.length} guesses ticked` : 'No guesses'} · ${plural(keptTasks.length, 'task')}</span>${err(S, 'map')}
      <button class="btn" data-act="mapsave" data-keep="1">Keep all as guesses</button><button class="btn primary" data-act="mapsave" ${keptTasks.length ? '' : 'disabled'}>${ticked ? `Save board · confirm ${ticked}` : 'Save board'}</button></div>
  </section>
  </div>`;
  }

  // "What Claude mapped": the review of a waiting map, or what was kept from it.
  const connGuesses = (b) => connections(b).filter((c) => c.guessed && partOf(b, c.from) && partOf(b, c.to));

  // The number on "What Claude mapped" in the sidebar: the guesses in a map
  // waiting for review, else the guesses on the board nobody has confirmed yet.
  function mappedBadge(S) {
    const p = S.proposal;
    if (p) {
      const n = (p.launch && p.launch.guessed ? 1 : 0) +
        (p.phases || []).filter((x) => x.guessed).length +
        (p.tasks || []).filter((t) => t.dateGuessed).length +
        ((p.structure && p.structure.connections) || []).filter((c) => c.guessed).length;
      return Math.max(1, n);
    }
    return S.board ? guessCount(S.board) + connGuesses(S.board).length : 0;
  }

  // Every open guess on the board, each with Claude's reason and a Confirm button.
  function openGuessRows(b) {
    const rows = [];
    const dateBtn = (kind, id, date) => `<button class="btn" data-act="confirm" data-kind="${kind}" data-id="${esc(id)}" data-date="${esc(date)}">Confirm</button>`;
    const span = (a, z) => [a, z].filter(isDate).map(short).join(' – ');
    if (b.launch && b.launch.guessed && isDate(b.launch.date)) {
      rows.push({ what: 'Launch date', val: long(b.launch.date), why: b.launch.why, btn: dateBtn('launch', 'launch', b.launch.date) });
    }
    for (const p of phasesOf(b)) {
      if (p.guessed && (isDate(p.start) || isDate(p.end))) {
        rows.push({ what: `Phase: ${esc(p.name)}`, val: span(p.start, p.end), why: p.why, btn: dateBtn('phase', p.key, p.end || p.start) });
      }
    }
    for (const t of live(b)) {
      if (t.dateGuessed && isDate(t.due)) {
        rows.push({ what: `<a data-task="${esc(t.id)}" style="color:var(--text)!important">${esc(t.title)}</a> <span class="mono">${esc(t.id)}</span>`, val: `Due ${long(t.due)}`, why: t.dueWhy, btn: dateBtn('task', t.id, t.due) });
      }
    }
    for (const c of connGuesses(b)) {
      rows.push({ what: `${esc(partOf(b, c.from).name)} ${esc(c.verb)} ${esc(partOf(b, c.to).name)}`, val: 'Connection', why: c.why, btn: `<button class="btn" data-act="confirmconn" data-id="${esc(c.id)}">Confirm</button>` });
    }
    return rows;
  }

  function vMapped(S) {
    if (S.proposal) return vReview(S);
    const b = S.board;
    const ts = live(b);
    const doneN = ts.filter((t) => t.status === 'done').length;
    if (!b.mappedAt) {
      return `<div class="inner" style="max-width:820px">
  <header style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">Setup</span><h1>What Claude mapped</h1>
    <p class="lead">Claude hasn’t mapped ${esc(b.project)} from the repo. ${ts.length ? 'The tasks on the board were added by hand.' : ''}</p></header>
  <section class="panel" style="padding:22px;display:flex;flex-direction:column;gap:12px">
    <h2 style="font-size:17px">To have Claude map it, run this in Claude Code inside the repo:</h2>
    <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:10px;background:var(--graySoft)"><span style="flex:1;font:600 15px ui-monospace,SFMono-Regular,Menlo,monospace">/projboard</span><button class="btn" data-act="copy">Copy</button></div>
    <p class="muted" style="margin:0">Claude reads your README, docs, plans and recent commits, and proposes phases, tasks, owners, dates and the structure map. You check everything here before it’s saved.</p>
  </section></div>`;
    }
    const open = openGuessRows(b);
    const g = open.length;
    const w = openQuestions(b).length;
    return `<div class="inner" style="max-width:820px">
  <header style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">First run</span><h1>Claude mapped ${esc(b.project)}</h1>
    <p class="lead">Saved ${esc(when(b.mappedAt, S.now))}. This is what you kept from Claude’s first map.</p></header>
  <section class="panel" style="padding:20px;display:flex;flex-direction:column;gap:16px">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">${stat(phasesOf(b).filter((p) => !p.none).length, 'phases')}${stat(ts.length, `tasks, ${doneN} done`)}${stat(parts(b).length, 'parts mapped')}${stat(g, g === 1 ? 'guess to confirm' : 'guesses to confirm')}</div>
    ${(b.mappedFrom || []).length ? `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px"><span class="muted">Read from</span>${b.mappedFrom.map((x) => `<span class="pill" style="cursor:default">${esc(x)}</span>`).join('')}</div>` : ''}
  </section>
  ${open.length ? `<section class="panel" aria-label="Guesses to confirm" style="padding:20px 22px;display:flex;flex-direction:column;gap:12px;box-shadow:0 0 0 1.5px var(--youLine),var(--shadow)">
    <div class="row-between" style="gap:12px;flex-wrap:wrap"><div style="display:flex;flex-direction:column;gap:4px"><h2 style="color:var(--you)">${open.length === 1 ? '1 guess still needs you' : `${open.length} guesses still need you`}</h2>
      <p class="muted" style="margin:0">Claude guessed these. Confirm the ones that are right. If one is wrong, tell Claude the right date or connection and it fixes the board.</p></div>
      <span style="display:flex;align-items:center;gap:10px">${err(S, 'confirm')}${err(S, 'conn')}${open.length > 1 ? '<button class="btn primary" data-act="confirmeverything">Confirm all</button>' : ''}</span></div>
    ${open.map((r) => `<div style="display:flex;gap:14px;align-items:center;padding:12px 0;border-top:1px solid var(--line)">
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px"><span style="font-weight:600">${r.what}</span>
        <span style="font-size:13px"><span class="guess">${esc(r.val)}</span> ${r.why ? `<span class="muted">${esc(r.why)}</span>` : ''}</span></div>${r.btn}</div>`).join('')}
  </section>` : `<section class="panel" role="status" style="padding:36px 28px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center">
    <span class="ico" style="width:44px;height:44px;border-radius:22px;background:var(--doneSoft);color:var(--done);font-size:20px">✓</span>
    <h2>Your board is ready</h2><p class="muted" style="margin:0">Every guess is confirmed. Claude keeps the board up to date from here.</p>
    <div style="display:flex;gap:10px;margin-top:6px"><button class="btn primary" data-go="overview">Open the board</button>${w ? `<button class="btn" data-go="decisions">Answer ${plural(w, 'question')}</button>` : ''}</div></section>`}
  </div>`;
  }

  // No tasks yet. `other` is a project from the switcher that has no board.
  // Show the home folder as ~, like the demo.
  function tilde(p, home) {
    if (!home || !p) return p || '';
    return p === home ? '~' : p.startsWith(home + '/') ? `~${p.slice(home.length)}` : p;
  }

  function vEmpty(S, other) {
    const p = other || S.project || {};
    if (!other && S.proposal) {
      return `<div class="inner" style="max-width:620px;padding-top:40px">
  <div style="display:flex;flex-direction:column;gap:8px;align-items:flex-start">
    <h1>Claude mapped ${esc(S.board.project)}</h1><p class="lead">Check its map before anything goes on the board.</p></div>
  <div><button class="btn primary" data-go="mapped">Review what Claude mapped</button></div></div>`;
    }
    const back = other ? `<a data-go="overview" style="font-size:14px">‹ Back to ${esc(S.board.project)}</a>` : '';
    return `<div class="inner" style="max-width:620px;padding-top:40px">
  <div style="display:flex;flex-direction:column;gap:8px;align-items:flex-start">
    <span class="pj" style="width:44px;height:44px;border-radius:12px;font-size:20px;background:none;border:2px dashed var(--gray);color:var(--text2);box-sizing:border-box">${initial(p.name)}</span>
    <h1>No board yet</h1><p class="lead">ProjBoard shows the board Claude keeps for your project. ${other ? 'This project doesn’t have one yet.' : 'This one has no tasks yet.'}</p>${p.root ? `<span class="mono" style="font-size:13px;white-space:normal;overflow-wrap:anywhere">${esc(tilde(p.root, S.home))}</span>` : ''}</div>
  <section class="panel" style="padding:22px;display:flex;flex-direction:column;gap:12px">
    <h2 style="font-size:17px">To start, run this in Claude Code inside the repo:</h2>
    <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:10px;background:var(--graySoft)"><span style="flex:1;font:600 15px ui-monospace,SFMono-Regular,Menlo,monospace">/projboard</span><button class="btn" data-act="copy">Copy</button></div>
    <p class="muted" style="margin:0">Claude reads your code, docs and plans, maps them into phases and tasks, adds the board rules to CLAUDE.md, and marks anything it had to guess so you can check it.</p>
  </section>
  <div class="muted" role="status" style="display:flex;align-items:center;gap:8px;font-size:13px"><span class="dot" style="background:var(--accent)"></span>${other ? 'Once it has a board, pick it again in the project list.' : 'Watching this project. Your board shows up here as soon as Claude adds tasks.'}</div>
  ${back}</div>`;
  }

  function vFile(S) {
    return `<div class="inner">
  <header style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow">.git/projboard/board.json</span><h1>The board file</h1>
    <p class="lead">Every screen reads this one file. It lives in your repo’s .git folder, so every Claude session on this project shares it, and a copy is saved as <span class="mono" style="font-size:15px">.board/board.json</span>. Claude changes it with the <span class="mono" style="font-size:15px">projboard</span> command, following the rules ProjBoard added to CLAUDE.md. Your answers here are saved into it too.</p></header>
  <pre class="json">${esc(JSON.stringify(S.board, null, 2))}</pre></div>`;
  }

  // ---------- first-run tour ----------
  // Each step opens a view and points at one thing on it. `at` lists places to
  // point at, best first; the page uses the first one it can see.
  function tourSteps(S) {
    const waiting = !!S.proposal;
    const steps = [
      {
        key: 'since', view: 'overview', at: ['[aria-label="Since you last looked"]', '#view h1'],
        title: 'Since you last looked',
        body: 'What changed since your last visit. Read it, click Got it, and next time it only shows what’s new.',
      },
      {
        key: 'decisions', view: 'decisions', at: ['nav.side [data-nav="decisions"]', '.topnav [data-nav="decisions"]'],
        title: 'Questions waiting on you',
        body: 'When Claude needs you to decide something, it lands in Decisions. The orange badge counts how many are waiting.',
      },
      {
        key: 'timeline', view: 'timeline', at: ['[data-act="confirmall"]', '.guess', '#view h1'],
        title: 'Confirm the dates',
        body: 'Dates marked Guess are Claude’s best guess. Confirm the right ones. For a wrong one, tell Claude the real date.',
      },
      {
        key: 'structure', view: 'structure', at: ['#map', '#view h1'],
        title: 'How the parts fit',
        body: 'A map of your product’s parts. Click a part to see its tasks, or drag it where it makes sense to you.',
      },
      {
        key: 'mapped', view: 'mapped', at: waiting ? ['.pick', '#view h1'] : ['nav.side [data-nav="mapped"]', '.topnav [data-nav="mapped"]'],
        title: waiting ? 'Check Claude’s first map' : 'What Claude mapped',
        body: waiting
          ? 'Claude read your repo and made a first map. It’s a guess. Dashed orange means a guess: tick what’s right, edit or drop what’s wrong. You can disagree with anything.'
          : 'Claude’s first map of your repo is here. Dashed orange means a guess: tick what’s right, edit or drop what’s wrong. You can disagree with anything.',
      },
      {
        key: 'side', view: 'overview', at: ['#sw'],
        title: 'Projects and dark mode',
        body: 'Switch projects from this menu. The moon button turns on dark mode, and you can replay this tour any time.',
      },
    ];
    // A first map waiting for review comes first: it's the thing to do now.
    if (waiting) steps.unshift(steps.splice(4, 1)[0]);
    return steps;
  }

  function tourCard(S, i) {
    const steps = tourSteps(S);
    const n = Math.max(0, Math.min(steps.length - 1, Number(i) || 0));
    const s = steps[n];
    const last = n === steps.length - 1;
    const dots = steps.map((_, k) => `<span class="dot" style="width:6px;height:6px;background:${k === n ? 'var(--accent)' : 'var(--line2)'}"></span>`).join('');
    return `<div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-h" aria-describedby="tour-b">
  <div class="row-between" style="align-items:center"><span class="eyebrow">Quick tour · ${n + 1} of ${steps.length}</span><span style="display:flex;gap:5px" aria-hidden="true">${dots}</span></div>
  <h2 id="tour-h" style="font-size:18px">${esc(s.title)}</h2>
  <p id="tour-b" style="margin:0;color:var(--text2);line-height:1.45">${esc(s.body)}</p>
  <div style="display:flex;align-items:center;gap:8px;margin-top:4px"><button class="ghost btn" data-act="tourskip">${last ? 'Close' : 'Skip tour'}</button><span style="flex:1"></span>${n ? '<button class="btn" data-act="tourback">Back</button>' : ''}<button class="btn primary" id="tour-next" data-act="tournext">${last ? 'Done' : 'Next'}</button></div>
</div>`;
  }

  const VIEWS = { overview: vOverview, decisions: vDecisions, timeline: vTimeline, structure: vStructure, task: vTask, mapped: vMapped, file: vFile };
  const TITLES = { overview: 'Overview', decisions: 'Decisions', timeline: 'Timeline', structure: 'Structure', mapped: 'What Claude mapped', file: 'board.json', empty: 'No board yet' };

  function render(S) {
    if (S.ui.view === 'empty') return vEmpty(S, S.ui.other || null);
    return (VIEWS[S.ui.view] || vOverview)(S);
  }
  function title(S) {
    if (S.ui.view === 'task') return S.ui.task;
    if (S.ui.view === 'overview' && !live(S.board).length) return TITLES.empty;
    return TITLES[S.ui.view] || TITLES.overview;
  }

  // The project switcher's list.
  function projectMenu(S) {
    const cur = S.project || {};
    const list = (S.projects || []).slice();
    if (!list.some((p) => p.gitDir === cur.gitDir)) list.unshift({ ...cur, current: true });
    return list.map((p) => {
      const isCur = p.gitDir === cur.gitDir;
      const w = isCur ? openQuestions(S.board).length : p.waiting || 0;
      const mapped = isCur ? live(S.board).length > 0 : p.hasBoard && p.tasks > 0;
      const status = p.missing ? '<span style="font-size:12px;color:var(--text2)">Folder missing</span>'
        : !mapped ? '<span style="font-size:12px;color:var(--text2)">Not mapped yet</span>'
          : w ? `<span style="font-size:12px;font-weight:600;color:var(--you)">${w} waiting</span>`
            : '<span style="font-size:12px;color:var(--text2)">Up to date</span>';
      const icon = mapped
        ? `<span class="pj" style="width:22px;height:22px;font-size:11px;background:${projectColor(p.name)}">${initial(p.name)}</span>`
        : `<span class="pj" style="width:22px;height:22px;font-size:11px;background:none;border:1.5px dashed var(--gray);color:var(--text2);box-sizing:border-box">${initial(p.name)}</span>`;
      return `<a class="nav${isCur ? ' on' : ''}" data-act="project" data-gitdir="${esc(p.gitDir)}">${icon}<span style="flex:1">${esc(p.name)}</span>${status}</a>`;
    }).join('');
  }

  const api = {
    ST, ORDER, NO_PHASE, esc, short, long, when, dayOf, ago, isDate, todayStr, daysTo, plural, stat,
    live, findTask, openQuestions, phasesOf, currentPhase, guessCount, guesses, decisions, sinceItems,
    summaryLine, footerText, lastUpdate, projectColor, initial, projectMenu, parts, connections,
    timelineRange, mappedBadge, openGuessRows, connGuesses, layout, mapGeo, mapEdges, owner, err, render, title, VIEWS, mapState, mapPayload, vReview,
    vOverview, vDecisions, vTimeline, vStructure, vTask, vMapped, vEmpty, vFile, tourSteps, tourCard,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PB = api;
}(typeof globalThis !== 'undefined' ? globalThis : this));
