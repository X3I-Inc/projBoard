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
  assert.match(html, /9b2d4f1<\/span> “tweak README badges”/);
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
  assert.match(PB.vMapped(S(b)), /Your board is ready/);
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
