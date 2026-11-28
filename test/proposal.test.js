'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { makeRepo, cli, readBoardJson, boardFile } = require('./helpers');
const { startServer } = require('../lib/viewer');
const PB = require('../lib/viewer-render');

const servers = [];
test.after(() => { for (const s of servers) s.stop(); });
const ok = (r) => {
  assert.equal(r.code, 0, r.stderr);
  return r;
};

const MAP = {
  readFrom: ['README.md', 'docs/ROADMAP.md', 'git log (30 days)'],
  launch: { date: '2027-01-29', guessed: true, why: 'From ROADMAP.md' },
  phases: [
    { name: 'Mac foundation', start: '2026-11-10', end: '2026-12-05' },
    { name: 'Mac platform', start: '2026-12-01', end: '2027-01-22', guessed: true, why: 'M2 mid-January' },
  ],
  tasks: [
    { title: 'Set up Xcode', phase: 'Mac foundation', status: 'done', part: 'mac' },
    { title: 'Menu bar', phase: 'Mac foundation', status: 'progress', note: 'Branch window-chrome' },
    { title: 'Part 1', phase: 'Mac platform', status: 'next', due: '2026-12-05', dateGuessed: true, why: 'Issue #41' },
    { title: 'App icon', phase: 'Mac platform', owner: 'me' },
    { title: 'Junk idea', phase: 'Mac platform' },
  ],
  structure: {
    parts: [{ id: 'mac', kind: 'App', name: 'Mac app' }, { id: 'sync', kind: 'Service', name: 'Sync' }],
    connections: [{ from: 'mac', verb: 'talks to', to: 'sync', guessed: true, why: 'Saw calls' }],
  },
};

function setup(map = MAP) {
  const repo = makeRepo();
  ok(cli(repo, ['init']));
  fs.writeFileSync(path.join(repo, 'map.json'), JSON.stringify(map));
  return repo;
}
const proposalPath = (repo) => path.join(repo, '.git', 'projboard', 'proposal.json');

test('propose saves the map for review and leaves the board alone', () => {
  const repo = setup();
  const before = fs.readFileSync(boardFile(repo), 'utf8');
  const r = ok(cli(repo, ['propose', '--file', 'map.json']));
  assert.match(r.stdout, /2 phase\(s\), 5 task\(s\), 2 part\(s\), 4 guess\(es\)/);
  assert.match(r.stdout, /Nothing is on the board yet/);
  assert.equal(fs.readFileSync(boardFile(repo), 'utf8'), before);
  const saved = JSON.parse(fs.readFileSync(proposalPath(repo), 'utf8'));
  assert.equal(saved.tasks.length, 5);
  assert.equal(saved.tasks[0].owner, 'ai');
  assert.equal(saved.tasks[0].part, 'mac');
  assert.match(ok(cli(repo, ['status'])).stdout, /waiting for the founder's review/);
  assert.match(ok(cli(repo, ['propose', '--drop'])).stdout, /Dropped/);
  assert.equal(fs.existsSync(proposalPath(repo)), false);
});

test('propose refuses a broken map', () => {
  for (const bad of [
    {},
    { tasks: [] },
    { tasks: [{ title: '' }] },
    { tasks: [{ title: 'x', status: 'waiting' }] },
    { tasks: [{ title: 'x', owner: 'bob' }] },
    { tasks: [{ title: 'x', due: 'soon' }] },
    { tasks: [{ title: 'x' }], phases: [{ name: 'a', start: '2027-02-01', end: '2027-01-01' }] },
    { tasks: [{ title: 'x' }], phases: [{ name: 'a' }, { name: 'a' }] },
    { tasks: [{ title: 'x' }], launch: { date: 'next month' } },
    { tasks: [{ title: 'x' }], structure: { parts: [] } },
  ]) {
    const repo = setup(bad);
    assert.equal(cli(repo, ['propose', '--file', 'map.json']).code, 1, JSON.stringify(bad));
    assert.equal(fs.existsSync(proposalPath(repo)), false);
  }
});

function post(s, pathname, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port: s.port, path: pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ProjBoard-Token': s.token, Origin: `http://127.0.0.1:${s.port}` },
    }, (res) => {
      let t = '';
      res.on('data', (d) => { t += d; });
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(t) }));
    });
    req.on('error', reject);
    req.end(data);
  });
}
function getState(s) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: s.port, path: `/api/state?t=${s.token}` }, (res) => {
      let t = '';
      res.on('data', (d) => { t += d; });
      res.on('end', () => resolve(JSON.parse(t)));
    }).on('error', reject);
  });
}

test('the founder ticks, edits and drops, then saves the board from the viewer', async () => {
  const repo = setup();
  ok(cli(repo, ['propose', '--file', 'map.json']));
  const s = await startServer({ dir: path.join(repo, '.git', 'projboard'), idle: 60000 });
  servers.push(s);
  const state = await getState(s);
  assert.equal(state.proposal.tasks.length, 5);
  assert.ok(state.proposalRev);

  // The review screen, as the founder works through it.
  const M = PB.mapState(state.proposal, state.proposalRev);
  M.f.launch.ok = true; // tick: launch date looks right
  M.f.p1.ok = false; // leave the phase end as a guess
  M.f.t2.ok = true; // tick Part 1's date
  M.f.t4.drop = true; // drop Junk idea
  M.p.tasks[3].title = 'App icon and screenshots'; // edit
  M.f['c:c1'].drop = true; // drop the guessed connection
  const payload = PB.mapPayload(M);
  assert.equal(payload.tasks.length, 4);

  const stale = await post(s, '/api/apply-map', { proposal: payload, proposalRev: 'old' });
  assert.equal(stale.status, 409);
  assert.equal(readBoardJson(repo).tasks.length, 0, 'nothing saved');

  const r = await post(s, '/api/apply-map', { proposal: payload, proposalRev: state.proposalRev });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const b = readBoardJson(repo);
  assert.deepEqual(b.tasks.map((t) => t.title), ['Set up Xcode', 'Menu bar', 'Part 1', 'App icon and screenshots']);
  assert.ok(b.tasks.every((t) => /^T-[a-z2-9]{4}$/.test(t.id)));
  assert.deepEqual(b.tasks.map((t) => t.status), ['done', 'progress', 'next', 'backlog']);
  assert.equal(b.tasks[3].owner, 'me');
  assert.equal(b.tasks[2].due, '2026-12-05');
  assert.equal(b.tasks[2].dateGuessed, undefined, 'ticked: confirmed');
  assert.equal(b.tasks[1].note, 'Branch window-chrome');
  assert.equal(b.tasks[0].part, 'mac');
  assert.deepEqual(b.launch, { date: '2027-01-29' });
  assert.equal(b.phases[1].guessed, true, 'unticked: still a guess');
  assert.equal(b.structure.connections.length, 0);
  assert.ok(b.mappedAt);
  assert.deepEqual(b.mappedFrom, MAP.readFrom);
  assert.equal(fs.existsSync(proposalPath(repo)), false, 'the proposal is gone');
  // A second save has nothing to save.
  assert.equal((await post(s, '/api/apply-map', { proposal: payload, proposalRev: state.proposalRev })).status, 409);
});

test('keep all as guesses saves every guess as a guess', () => {
  const M = PB.mapState(MAP, 'r');
  const p = PB.mapPayload(M, { keepGuesses: true });
  assert.equal(p.launch.guessed, true);
  assert.equal(p.tasks[2].dateGuessed, true);
  assert.equal(p.structure.connections[0].guessed, true);
  // Dropping a phase keeps its tasks, without the phase; dropping a part unlinks tasks.
  M.f.p0.drop = true;
  M.f['s:mac'].drop = true;
  const q = PB.mapPayload(M);
  assert.equal(q.phases.length, 1);
  assert.equal(q.tasks[0].phase, undefined);
  assert.equal(q.tasks[0].part, undefined);
  assert.equal(q.structure.connections.length, 0, 'connection to a dropped part goes');
});

test('the review screen shows every item with tick, edit and drop', () => {
  const S = {
    board: { project: 'Wrentide', tasks: [] }, proposal: MAP, proposalRev: 'r', project: {}, projects: [], now: Date.now(),
    ui: { view: 'mapped', drafts: {}, errors: {}, map: null },
  };
  const html = PB.vMapped(S);
  assert.match(html, /Claude mapped Wrentide/);
  assert.match(html, /Nothing is on the board until you save/);
  assert.match(html, /README\.md/);
  assert.equal((html.match(/data-act="mapdrop"/g) || []).length, 1 + 2 + 5 + 2 + 1);
  assert.equal((html.match(/type="checkbox"/g) || []).length, 4, 'one per guess');
  assert.match(html, /Save board · confirm 4/);
  assert.match(html, /Keep all as guesses/);
  // Editing shows the inputs; dropping strikes the row and offers Undo.
  const M = PB.mapState(MAP, 'r');
  M.f.t3.editing = true;
  M.f.t4.drop = true;
  const h2 = PB.vMapped({ ...S, ui: { ...S.ui, map: M } });
  assert.match(h2, /data-mapf="t3" data-field="title" value="App icon"/);
  assert.match(h2, /class="pick drop"/);
  assert.match(h2, /data-act="mapundrop" data-k="t4"/);
  assert.match(h2, /4 tasks/);
  // An empty board with a waiting map points to the review.
  assert.match(PB.render({ ...S, ui: { ...S.ui, view: 'overview' } }), /Review what Claude mapped/);
});

test('open goes straight to the review when a map is waiting', () => {
  const repo = setup();
  ok(cli(repo, ['propose', '--file', 'map.json']));
  const r = ok(cli(repo, ['open'], { env: { PROJBOARD_NO_BROWSER: '1' } }));
  assert.match(r.stdout, /\/\?t=[0-9a-f]+#mapped/);
  const info = JSON.parse(fs.readFileSync(path.join(repo, '.git', 'projboard', 'viewer.json'), 'utf8'));
  process.kill(info.pid);
});
