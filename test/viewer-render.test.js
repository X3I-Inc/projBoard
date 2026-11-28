'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const PB = require('../lib/viewer-render');

const NOW = Date.parse('2026-11-28T12:00:00');
const T = (id, title, extra = {}) => ({ id, title, status: 'backlog', owner: 'ai', order: Number(id.slice(-1)) || 1, ...extra });

function board() {
  return {
    project: 'Wrentide',
    launch: { date: '2027-01-29', guessed: true, why: 'From ROADMAP.md' },
    phases: [
      { name: 'Mac foundation', start: '2026-11-10', end: '2026-12-05' },
      { name: 'Mac platform', start: '2026-12-01', end: '2027-01-22', guessed: true },
    ],
    tasks: [
      T('T-aaa1', 'Set up Xcode', { phase: 'Mac foundation', status: 'done', due: '2026-11-14', question: 'Min macOS?', answer: '14 Sonoma.', answeredAt: '2026-11-12T10:00:00Z', pickedUpAt: '2026-11-12T11:00:00Z' }),
      T('T-aaa2', 'Menu bar', { phase: 'Mac foundation', status: 'progress' }),
      T('T-aaa3', 'Push mac-first', { phase: 'Mac foundation', status: 'waiting', owner: 'me', question: 'OK to push?', options: ['Yes', 'Not yet'], askedAt: '2026-11-28T09:12:00Z' }),
      T('T-aaa4', 'Part 1', { phase: 'Mac platform', status: 'next', due: '2026-12-05', dateGuessed: true, dueWhy: 'Issue #41' }),
      T('T-aaa5', 'Old idea', { phase: 'Mac platform', status: 'removed' }),
      T('T-aaa6', 'Loose end'),
    ],
    otherWork: [{ sha: '9b2d4f1aaaa', message: 'tweak README badges', date: '2026-11-27T00:00:00Z' }],
  };
}
const S = (b, extra = {}) => ({ board: b, seen: null, proposal: null, projects: [], project: { name: b.project, root: '/x', gitDir: '/x/.git' }, now: NOW, ui: { view: 'overview', drafts: {}, errors: {}, ...extra } });

test('overview: summary, first look, progress, cards, columns and phases', () => {
  const html = PB.vOverview(S(board()));
  assert.match(html, /<h1>Wrentide<\/h1>/);
  assert.match(html, /Mac foundation is under way\. Claude starts Part 1 next, and 1 question is waiting on you\./);
  assert.match(html, /First look\. This is the current picture/);
  assert.match(html, /data-act="gotit"/);
  assert.match(html, /1 of 5 tasks done/, 'removed task not counted');
  assert.match(html, /2 phases · launch in 62 days/);
  assert.match(html, /<span class="big">62<\/span>/);
  assert.match(html, /<span class="guess">Guess<\/span>/);
  assert.match(html, /1 commit not on the board yet[\s\S]*9b2d4f1<\/span><span class="msg muted">tweak README badges/);
  assert.match(html, /Needs you/);
  assert.match(html, /Dec 5 · guess/);
  assert.match(html, /End is a guess/);
  assert.match(html, /No phase/);
  assert.ok(!html.includes('Old idea'), 'removed hidden');
  assert.ok(!/Mark not done|From git/.test(html));
});

test('since you last looked: finished, started, asked, new, removed and guesses', () => {
  const b = board();
  const seen = { at: '2026-11-27T21:40:00Z', tasks: {
    'T-aaa1': { status: 'progress' },
    'T-aaa2': { status: 'next' },
    'T-aaa3': { status: 'backlog' },
    'T-aaa4': { status: 'next', due: '2026-12-05' },
    'T-aaa5': { status: 'backlog' },
  }, launch: { date: '2027-01-29', guessed: true } };
  const items = PB.sinceItems(b, seen).map((i) => `${i.k}:${i.t ? i.t.id : ''}`);
  assert.deepEqual(items, ['done:T-aaa1', 'started:T-aaa2', 'asked:T-aaa3', 'new:T-aaa6', 'removed:T-aaa5', 'guess:T-aaa4']);
  const html = PB.vOverview(S(b, {}), {});
  assert.ok(html);
  const html2 = PB.vOverview({ ...S(b), seen });
  assert.match(html2, /Finished: <a data-task="T-aaa1"/);
  assert.match(html2, /Removed: <a data-task="T-aaa5"/);
  assert.match(html2, /New date guess/);
  // Nothing changed: caught up, no Got it.
  const same = { at: seen.at, tasks: {}, launch: seen.launch };
  for (const t of b.tasks) same.tasks[t.id] = { status: t.status, due: t.due, dateGuessed: t.dateGuessed, question: t.question, answered: !!t.answer };
  const caught = PB.vOverview({ ...S(b), seen: same });
  assert.match(caught, /You're all caught up/);
  assert.ok(!caught.includes('data-act="gotit"'));
  // A new launch guess shows up.
  assert.deepEqual(PB.sinceItems(b, { ...same, launch: { date: '2027-01-15', guessed: true } }).map((i) => i.k), ['launch']);
});

test('decisions: questions with quick replies, saved banner, log with pickup state', () => {
  const b = board();
  b.tasks[3].question = 'Which file watcher?';
  b.tasks[3].answer = 'FSEvents';
  b.tasks[3].answeredAt = '2026-11-28T10:00:00Z';
  b.tasks[0].decisions = [{ question: 'Older?', answer: 'Older answer', answeredAt: '2026-11-01T00:00:00Z' }];
  const html = PB.vDecisions(S(b, { view: 'decisions', lastSaved: 'T-aaa4', drafts: { 'T-aaa3': 'Not yet' } }));
  assert.match(html, /1 question from Claude is waiting on you/);
  assert.match(html, /“OK to push\?”/);
  assert.match(html, /data-act="quick" data-id="T-aaa3" data-v="Yes"/);
  assert.match(html, /<textarea id="ans-T-aaa3"[^>]*>Not yet<\/textarea>/, 'draft kept');
  assert.match(html, /data-act="save" data-id="T-aaa3" >/, 'save enabled with a draft');
  assert.match(html, /Answer saved to the board/);
  assert.match(html, /data-act="undo"/);
  assert.match(html, /3 answered/);
  const log = html.slice(html.indexOf('Decision log'));
  assert.ok(log.indexOf('FSEvents') < log.indexOf('14 Sonoma') && log.indexOf('14 Sonoma') < log.indexOf('Older answer'), 'newest first');
  assert.match(log, /Saved · Claude picks it up next run/);
  assert.match(log, /Picked up by Claude/);
  // Picked up: no Undo.
  b.tasks[3].pickedUpAt = '2026-11-28T11:00:00Z';
  assert.ok(!PB.vDecisions(S(b, { lastSaved: 'T-aaa4' })).includes('data-act="undo"'));
  // An error from the server is shown and the draft stays.
  const e = PB.vDecisions(S(b, { drafts: { 'T-aaa3': 'Yes' }, errors: { 'ans-T-aaa3': 'This question changed, reload.' } }));
  assert.match(e, /This question changed, reload\./);
  assert.match(e, />Yes<\/textarea>/);
});

test('timeline: guesses, confirm buttons with the date shown, launch', () => {
  const html = PB.vTimeline(S(board()));
  assert.match(html, /3 dates are Claude’s guesses/);
  assert.match(html, /Confirm all 3 guesses/);
  assert.match(html, /data-act="confirm" data-kind="task" data-id="T-aaa4" data-date="2026-12-05"/);
  assert.match(html, /data-kind="phase" data-id="Mac platform" data-date="2027-01-22"/);
  assert.match(html, /data-kind="launch" data-id="launch" data-date="2027-01-29"/);
  assert.match(html, /Fri, Jan 29, 2027/);
  assert.match(html, />November<\/span>/);
  assert.match(html, /No date yet/);
  assert.deepEqual(PB.guesses(board()).map((g) => g.kind), ['launch', 'phase', 'task']);
  const none = board();
  delete none.launch;
  none.phases = [];
  none.tasks = none.tasks.map((t) => ({ ...t, dateGuessed: undefined }));
  const h2 = PB.vTimeline(S(none));
  assert.match(h2, /Every date on the board is confirmed by you/);
  assert.match(h2, /No launch date yet/);
});

test('structure: not mapped yet, then the map with guesses', () => {
  assert.match(PB.vStructure(S(board())), /Not mapped yet/);
  const b = board();
  b.structure = {
    parts: [{ id: 'mac', kind: 'App', name: 'Mac app', what: 'The app.' }, { id: 'sync', name: 'Sync' }, { id: 'api', name: 'API' }],
    connections: [{ id: 'c1', from: 'mac', verb: 'talks to', to: 'sync', guessed: true, why: 'Saw calls' }, { id: 'c2', from: 'mac', verb: 'uses', to: 'api' }],
  };
  b.tasks[1].part = 'mac';
  const html = PB.vStructure(S(b, { part: 'mac' }));
  assert.match(html, /1 connection is Claude’s guess/);
  assert.match(html, /data-act="confirmconn" data-id="c1"/);
  assert.match(html, /<h2 style="margin:2px 0 6px">Mac app<\/h2>/);
  assert.match(html, /Menu bar/);
  assert.match(html, /Saw calls/);
  assert.equal((html.match(/class="part"/g) || []).length, 3);
});

test('task detail, mapped, empty, board.json views', () => {
  const b = board();
  const t = PB.vTask(S(b, { view: 'task', task: 'T-aaa4' }));
  assert.match(t, /<h1>Part 1<\/h1>/);
  assert.match(t, /Claude’s guess<\/span><button class="ghost btn" data-act="confirm"/);
  assert.match(t, /Issue #41/);
  assert.match(PB.vTask(S(b, { task: 'T-aaa3' })), /Not answered yet/);
  assert.match(PB.vTask(S(b, { task: 'T-aaa1' })), /14 Sonoma\./);
  assert.match(PB.vTask(S(b, { task: 'T-zzzz' })), /no task T-zzzz/);
  assert.match(PB.vMapped(S(b)), /hasn’t mapped Wrentide/);
  b.mappedAt = '2026-11-28T10:00:00Z';
  assert.match(PB.vMapped(S(b)), /3 guesses still need you/);
  const empty = { project: 'Side API', tasks: [], otherWork: [] };
  assert.match(PB.render(S(empty)), /No board yet/);
  assert.equal(PB.title(S(empty)), 'No board yet');
  assert.match(PB.vEmpty(S(b), { name: 'Side API', root: '/code/side-api' }), /\/code\/side-api/);
  assert.match(PB.vEmpty({ ...S(b), home: '/Users/me' }, { name: 'Side API', root: '/Users/me/Code/side-api' }), /~\/Code\/side-api/);
  assert.match(PB.vFile(S(b)), /&quot;project&quot;: &quot;Wrentide&quot;/);
});

test('project switcher lists projects with their state', () => {
  const b = board();
  const s = S(b);
  s.projects = [
    { name: 'Wrentide', gitDir: '/x/.git', hasBoard: true, tasks: 5, waiting: 1 },
    { name: 'Lumen', gitDir: '/l/.git', hasBoard: true, tasks: 3, waiting: 0 },
    { name: 'Side API', gitDir: '/s/.git', hasBoard: false },
    { name: 'Gone', gitDir: '/g/.git', missing: true },
  ];
  const html = PB.projectMenu(s);
  assert.match(html, /class="nav on" data-act="project" data-gitdir="\/x\/.git"/);
  assert.match(html, /1 waiting/);
  assert.match(html, /Up to date/);
  assert.match(html, /Not mapped yet/);
  assert.match(html, /Folder missing/);
});

test('everything from the board is escaped', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const b = board();
  b.project = evil;
  b.tasks[2].title = evil;
  b.tasks[2].question = evil;
  b.tasks[2].options = [evil];
  b.structure = { parts: [{ id: 'a', name: evil, what: evil, kind: evil }], connections: [] };
  for (const v of ['overview', 'decisions', 'timeline', 'structure', 'mapped', 'file']) {
    const html = PB.render(S(b, { view: v }));
    assert.ok(!html.includes('<img'), v);
  }
  assert.ok(!PB.vTask(S(b, { task: 'T-aaa3' })).includes('<img'));
});

test('structure map: parts in rows along the connections, drags move them, picked lines stand out', () => {
  const b = board();
  b.structure = {
    parts: ['launcher', 'app', 'assistant', 'search', 'model', 'data'].map((id) => ({ id, name: id })),
    connections: [
      { id: 'c1', from: 'launcher', verb: 'starts', to: 'app' },
      { id: 'c2', from: 'app', verb: 'talks to', to: 'assistant' },
      { id: 'c3', from: 'app', verb: 'talks to', to: 'search' },
      { id: 'c4', from: 'assistant', verb: 'talks to', to: 'model' },
      { id: 'c5', from: 'search', verb: 'reads', to: 'data', guessed: true },
    ],
  };
  const g = PB.mapGeo(S(b, { view: 'structure' }));
  const y = (id) => g.pos[id].y;
  assert.ok(y('launcher') < y('app') && y('app') < y('assistant') && y('assistant') === y('search') && y('search') < y('model'));
  assert.equal(y('model'), y('data'));
  for (const id of Object.keys(g.pos)) assert.ok(g.pos[id].x - g.W / 2 >= 0 && g.pos[id].x + g.W / 2 <= 100, id);
  assert.ok(g.pos.assistant.x < g.pos.search.x && g.pos.model.x < g.pos.data.x, 'children sit under their parents');

  const E = PB.mapEdges(g);
  assert.equal((E.svg.match(/<path/g) || []).length, 5);
  assert.equal((E.labels.match(/map-arrow/g) || []).length, 5);
  assert.match(E.labels, /map-label on[^>]*>starts</, 'launcher is picked first, so its line stands out');
  assert.match(E.labels, /reads · guess/);

  const moved = PB.mapGeo(S(b, { view: 'structure', pos: { model: { x: 80, y: 900 } } }));
  assert.deepEqual(moved.pos.model, { x: 80, y: 900 });
  assert.ok(moved.H >= 900 + 104 && moved.moved);
  const html = PB.vStructure(S(b, { view: 'structure', pos: { model: { x: 80, y: 900 } } }));
  assert.match(html, /data-act="mapreset"/);
  assert.doesNotMatch(PB.vStructure(S(b, { view: 'structure' })), /data-act="mapreset"/);
});

test('timeline: phases fold, finished phases start folded, short bars put dates beside them', () => {
  const b = board();
  b.phases.push({ name: 'Old', start: '2026-11-01', end: '2026-11-03' });
  b.tasks.push(T('T-aaa7', 'Old thing', { phase: 'Old', status: 'done' }));
  let html = PB.vTimeline(S(b, { view: 'timeline' }));
  assert.match(html, /data-act="fold" data-id="Old" aria-expanded="false"/);
  assert.doesNotMatch(html, /Old thing/, 'a finished phase starts folded');
  assert.match(html, /Set up Xcode/);
  assert.match(html, /Collapse all/);
  assert.match(html, /1 of 3 done/);
  assert.match(html, /white-space:nowrap">Nov 1 – Nov 3<\/span>/, 'the short bar has its dates beside it');

  html = PB.vTimeline(S(b, { view: 'timeline', fold: { 'Mac foundation': true, Old: false } }));
  assert.doesNotMatch(html, /Set up Xcode/);
  assert.match(html, /Old thing/);
  html = PB.vTimeline(S(b, { view: 'timeline', fold: { 'Mac foundation': true, 'Mac platform': true, Old: true, 'No phase': true } }));
  assert.match(html, /Expand all/);
});

test('since you last looked: commits not on the board show 3, then all on request', () => {
  const b = board();
  b.otherWork = Array.from({ length: 5 }, (_, i) => ({ sha: `abc${i}def0000`, message: `commit ${i}` }));
  let html = PB.vOverview(S(b));
  assert.match(html, /5 commits not on the board yet/);
  assert.equal((html.match(/class="commit-row"/g) || []).length, 3);
  assert.match(html, /Show all 5/);
  html = PB.vOverview(S(b, { allCommits: true }));
  assert.equal((html.match(/class="commit-row"/g) || []).length, 5);
  assert.match(html, /Show fewer/);
});

test('animated elements carry a stable key (data-ak) so a redraw can ease them', () => {
  const b = board();
  b.structure = {
    parts: [{ id: 'mac', name: 'Mac app' }, { id: 'sync', name: 'Sync' }],
    connections: [{ id: 'c1', from: 'mac', verb: 'talks to', to: 'sync' }],
  };
  b.otherWork = [{ sha: 'abc1def0000', message: 'one' }];
  const map = PB.vStructure(S(b, { part: 'mac' }));
  for (const k of ['s:mac', 's:sync', 'l:c1', 'a:c1', 'n:c1']) assert.match(map, new RegExp(`data-ak="${k}"`));
  const tl = PB.vTimeline(S(b, { view: 'timeline' }));
  assert.match(tl, /data-ak="ph:Mac platform"/);
  assert.match(tl, /data-ak="chev:Mac platform"/);
  assert.match(tl, /data-ak="t:T-aaa2"/);
  assert.match(PB.vOverview(S(b)), /data-ak="c:abc1def0000"/);
  // Keys never repeat within a view.
  for (const html of [map, tl]) {
    const keys = html.match(/data-ak="[^"]*"/g) || [];
    assert.equal(new Set(keys).size, keys.length);
  }
});

test('tour: six steps with plain words; a waiting map goes first', () => {
  const s = S(board());
  const steps = PB.tourSteps(s);
  assert.deepEqual(steps.map((x) => x.key), ['since', 'decisions', 'timeline', 'structure', 'mapped', 'side']);
  for (const st of steps) {
    assert.ok(st.title && st.body && st.at.length, st.key);
    assert.ok(!st.view || PB.VIEWS[st.view], `${st.key} opens a real view`);
  }
  assert.match(steps.find((x) => x.key === 'mapped').body, /Dashed orange means a guess.*tick what’s right, edit or drop what’s wrong.*disagree/);

  const waiting = PB.tourSteps({ ...s, proposal: { tasks: [], phases: [] } });
  assert.equal(waiting[0].key, 'mapped');
  assert.equal(waiting.length, 6);
  assert.match(waiting[0].title, /first map/);
  assert.match(waiting[0].body, /It’s a guess/);
});

test('tour card: step count, Back only after the first, Done on the last, escaped', () => {
  const s = S(board());
  const first = PB.tourCard(s, 0);
  assert.match(first, /role="dialog"/);
  assert.match(first, /aria-modal="true"/);
  assert.match(first, /1 of 6/);
  assert.match(first, /Since you last looked/);
  assert.match(first, /data-act="tournext"[^>]*>Next</);
  assert.match(first, /data-act="tourskip"[^>]*>Skip tour</);
  assert.ok(!/tourback/.test(first), 'no Back on the first step');

  const mid = PB.tourCard(s, 2);
  assert.match(mid, /3 of 6/);
  assert.match(mid, /data-act="tourback"/);

  const last = PB.tourCard(s, 5);
  assert.match(last, /6 of 6/);
  assert.match(last, /data-act="tournext"[^>]*>Done</);
  assert.match(last, />Close</);
  // Out of range clamps to a real step.
  assert.match(PB.tourCard(s, 99), /6 of 6/);
  assert.match(PB.tourCard(s, -3), /1 of 6/);
  assert.ok(!/<script/i.test(PB.tourCard(s, 1)));
});

test('what Claude mapped: a badge and a list while guesses are open, ready only when none are left', () => {
  const b = board();
  b.mappedAt = '2026-11-28T10:00:00Z';
  b.structure = {
    parts: [{ id: 'mac', name: 'Mac app' }, { id: 'sync', name: 'Sync' }],
    connections: [{ id: 'c1', from: 'mac', verb: 'talks to', to: 'sync', guessed: true, why: 'Saw sync calls' }],
  };
  // launch + 1 phase + 1 task date + 1 connection
  assert.equal(PB.mappedBadge(S(b)), 4);
  const html = PB.vMapped(S(b));
  assert.match(html, /4 guesses still need you/);
  assert.match(html, /data-act="confirmeverything"/);
  assert.match(html, /data-act="confirm" data-kind="launch"/);
  assert.match(html, /data-act="confirm" data-kind="phase" data-id="Mac platform"/);
  assert.match(html, /data-act="confirm" data-kind="task" data-id="T-aaa4"/);
  assert.match(html, /Mac app talks to Sync[\s\S]*Saw sync calls[\s\S]*data-act="confirmconn" data-id="c1"/);
  assert.match(html, /Issue #41/, "Claude's reason is shown");
  assert.doesNotMatch(html, /Your board is ready/);
  assert.match(html, /4<\/b>|>4</);

  // Everything confirmed: no badge, and the board is ready.
  delete b.launch.guessed;
  b.phases[1].guessed = false;
  b.tasks.find((t) => t.id === 'T-aaa4').dateGuessed = false;
  b.structure.connections[0].guessed = false;
  assert.equal(PB.mappedBadge(S(b)), 0);
  assert.match(PB.vMapped(S(b)), /Your board is ready/);

  // A first map waiting for review counts its own guesses, at least 1.
  const p = { tasks: [{ title: 'x', due: '2026-12-01', dateGuessed: true }], phases: [], launch: { date: '2027-01-01', guessed: true } };
  assert.equal(PB.mappedBadge({ ...S(b), proposal: p }), 2);
  assert.equal(PB.mappedBadge({ ...S(b), proposal: { tasks: [{ title: 'x' }], phases: [] } }), 1);
});

test('overview tasks: the board folds, and long columns show 4 cards until opened', () => {
  const b = board();
  for (let i = 0; i < 6; i++) b.tasks.push(T(`T-bbb${i}`, `Extra ${i}`));
  // Only the task board, not the phase list further down.
  const board_ = (h) => h.slice(h.indexOf('class="cols"'), h.indexOf('</section>', h.indexOf('class="cols"')));
  let html = PB.vOverview(S(b));
  assert.match(html, /data-act="fold" data-id="@tasks" aria-expanded="true"/);
  assert.match(board_(html), /Extra 2/);
  assert.doesNotMatch(board_(html), /Extra 4/, 'backlog shows its first 4 cards');
  assert.match(html, /data-act="colmore" data-id="backlog"[^>]*>Show 3 more</);

  html = PB.vOverview(S(b, { fold: { '@more-backlog': true } }));
  assert.match(board_(html), /Extra 5/);
  assert.match(html, />Show fewer</);

  html = PB.vOverview(S(b, { fold: { '@tasks': true } }));
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /class="cols"/);
});

test('overview tasks: each column folds to a slim strip with its name and count', () => {
  const b = board();
  let html = PB.vOverview(S(b));
  assert.match(html, /data-act="colfold" data-id="backlog" aria-expanded="true"/);
  assert.match(html, /data-act="colfold" data-id="done" aria-expanded="true"/);
  html = PB.vOverview(S(b, { fold: { '@col-done': true } }));
  const done = html.slice(html.indexOf('data-flip="col:done"') - 40, html.indexOf('data-flip="col:done"') + 600);
  assert.match(done, /class="col shut"/);
  assert.match(done, /aria-expanded="false"/);
  assert.match(done, /class="col-name">Done</);
  assert.doesNotMatch(done, /class="tcard"/, 'a folded column shows no cards');
  assert.match(html, /data-flip="col:backlog"[\s\S]*class="tcard"/, 'other columns keep their cards');
});
