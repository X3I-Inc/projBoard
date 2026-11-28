'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { makeRepo, cli, readBoardJson, addedId, boardFile, tmpDir } = require('./helpers');
const { startServer } = require('../lib/viewer');
const { registerProject } = require('../lib/projects');
const { readViewer } = require('../lib/viewer');

const servers = [];
const spawned = [];
test.after(() => {
  for (const s of servers) s.stop();
  for (const pid of spawned) {
    try { process.kill(pid); } catch { /* gone */ }
  }
});

function request(port, method, pathname, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers, timeout: 10000 }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(text); } catch { /* html */ }
        resolve({ status: res.statusCode, body: text, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function viewer(repo) {
  const dir = path.join(repo, '.git', 'projboard');
  const s = await startServer({ dir, idle: 60000 });
  servers.push(s);
  const origin = `http://127.0.0.1:${s.port}`;
  const post = (pathname, body, extra = {}) => request(s.port, 'POST', pathname, {
    headers: { 'Content-Type': 'application/json', 'X-ProjBoard-Token': s.token, Origin: origin, ...extra },
    body,
  });
  const state = async () => (await request(s.port, 'GET', `/api/state?t=${s.token}`)).json;
  return { ...s, dir, post, state, origin };
}

const ok = (r) => {
  assert.equal(r.code, 0, r.stderr);
  return r;
};

function fixture() {
  const repo = makeRepo();
  ok(cli(repo, ['init']));
  const a = addedId(ok(cli(repo, ['add', 'Push mac-first', '--owner', 'me'])).stdout);
  const b = addedId(ok(cli(repo, ['add', 'Port settings'])).stdout);
  ok(cli(repo, ['ask', a, 'OK to push mac-first?', '--option', 'Yes', '--option', 'Not yet']));
  ok(cli(repo, ['edit', b, '--due', '2026-12-05', '--guessed', '--why', 'Issue #41']));
  ok(cli(repo, ['launch', '2027-01-29', '--guessed']));
  ok(cli(repo, ['phase', 'Mac', '--start', '2026-11-10', '--end', '2026-12-05', '--guessed']));
  return { repo, a, b };
}
const task = (repo, id) => readBoardJson(repo).tasks.find((t) => t.id === id);

test('the page and /api/state serve the board, seen, projects and no Demo box', async () => {
  const { repo, a } = fixture();
  const v = await viewer(repo);
  const html = await request(v.port, 'GET', `/?t=${v.token}`);
  assert.equal(html.status, 200);
  assert.match(html.body, /<title>ProjBoard<\/title>/);
  assert.ok(html.body.includes(JSON.stringify(v.token)));
  assert.ok(!/class="demo"/.test(html.body), 'no Demo box');
  assert.ok(!/Mark not done|notdone/.test(html.body), 'no Mark not done');
  assert.match(html.body, /Content-Security-Policy|Dark mode/);
  const s = await v.state();
  assert.deepEqual(s.board, readBoardJson(repo));
  assert.equal(s.seen, null);
  assert.equal(s.board.tasks.find((t) => t.id === a).question, 'OK to push mac-first?');
  assert.ok(s.projects.some((p) => p.root === repo && p.hasBoard && p.waiting === 1));
  assert.equal(s.project.root, repo);
  assert.ok(s.rev);
});

test('writes need the token, the page Origin and JSON', async () => {
  const { repo, a } = fixture();
  const v = await viewer(repo);
  const body = { id: a, question: 'OK to push mac-first?', answer: 'Yes' };
  const cases = [
    [{ 'X-ProjBoard-Token': 'wrong' }, 403],
    [{ 'X-ProjBoard-Token': '' }, 403],
    [{ Origin: 'http://evil.example' }, 403],
    [{ Origin: `http://127.0.0.1:${v.port + 1}` }, 403],
    [{ Origin: '' }, 403],
    [{ 'Content-Type': 'text/plain' }, 415],
    [{ Host: `evil.example:${v.port}` }, 403],
  ];
  for (const [headers, status] of cases) {
    const r = await v.post('/api/answer', body, headers);
    assert.equal(r.status, status, JSON.stringify(headers));
  }
  // The token in the URL is not enough for a write.
  const r = await request(v.port, 'POST', `/api/answer?t=${v.token}`, {
    headers: { 'Content-Type': 'application/json', Origin: v.origin }, body,
  });
  assert.equal(r.status, 403);
  assert.equal(task(repo, a).answer, undefined, 'nothing saved');
  assert.equal((await v.post('/api/answer', 'not json')).status, 400);
  assert.equal((await v.post('/api/answer', { x: 'y'.repeat(70 * 1024) })).status, 413);
});

test('answer: saved through the helper; a changed question is refused', async () => {
  const { repo, a } = fixture();
  const v = await viewer(repo);
  const r = await v.post('/api/answer', { id: a, question: 'OK to push mac-first?', answer: 'Yes' });
  assert.equal(r.status, 200, r.body);
  assert.equal(task(repo, a).answer, 'Yes');
  assert.equal(task(repo, a).status, 'next');

  ok(cli(repo, ['ask', a, 'Which branch?']));
  const stale = await v.post('/api/answer', { id: a, question: 'OK to push mac-first?', answer: 'Yes again' });
  assert.equal(stale.status, 409);
  assert.match(stale.json.error, /This question changed, reload/);
  assert.equal(task(repo, a).answer, undefined);
  assert.equal(task(repo, a).question, 'Which branch?');
  assert.equal((await v.post('/api/answer', { id: a, question: 'Which branch?', answer: '  ' })).status, 400);
});

test('undo takes the answer back until Claude picks it up', async () => {
  const { repo, a } = fixture();
  const v = await viewer(repo);
  await v.post('/api/answer', { id: a, question: 'OK to push mac-first?', answer: 'Yes' });
  assert.equal((await v.post('/api/unanswer', { id: a, answer: 'Yes' })).status, 200);
  assert.equal(task(repo, a).answer, undefined);
  assert.equal(task(repo, a).status, 'waiting');
  await v.post('/api/answer', { id: a, question: 'OK to push mac-first?', answer: 'Not yet' });
  assert.equal((await v.post('/api/unanswer', { id: a, answer: 'Yes' })).status, 409, 'different answer');
  ok(cli(repo, ['sync']));
  const late = await v.post('/api/unanswer', { id: a, answer: 'Not yet' });
  assert.equal(late.status, 400);
  assert.match(late.json.error, /already picked up/);
  assert.equal(task(repo, a).answer, 'Not yet');
});

test('Got it writes seen.json; a refresh does not; a stale page is refused', async () => {
  const { repo, a } = fixture();
  const v = await viewer(repo);
  const seen = path.join(v.dir, 'seen.json');
  let s = await v.state();
  await v.state();
  assert.equal(fs.existsSync(seen), false, 'refresh writes nothing');
  assert.equal((await v.post('/api/seen', { rev: s.rev })).status, 200);
  const snap = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.equal(snap.tasks[a].status, 'waiting');
  assert.equal(snap.tasks[a].question, 'OK to push mac-first?');
  assert.deepEqual(snap.launch, { date: '2027-01-29', guessed: true });
  s = await v.state();
  assert.deepEqual(s.seen, snap);

  ok(cli(repo, ['start', a]));
  const stale = await v.post('/api/seen', { rev: s.rev });
  assert.equal(stale.status, 409);
  assert.equal(JSON.parse(fs.readFileSync(seen, 'utf8')).tasks[a].status, 'waiting', 'unchanged');
});

test('confirm dates: one, all, and a changed date is refused', async () => {
  const { repo, b } = fixture();
  const v = await viewer(repo);
  const stale = await v.post('/api/confirm', { items: [{ kind: 'task', id: b, date: '2026-12-06' }] });
  assert.equal(stale.status, 409);
  assert.equal(task(repo, b).dateGuessed, true);
  assert.equal((await v.post('/api/confirm', { items: [{ kind: 'task', id: b, date: '2026-12-05' }] })).status, 200);
  assert.equal(task(repo, b).dateGuessed, undefined);
  assert.equal(task(repo, b).dueWhy, undefined);
  // Confirm all: if one changed, nothing is saved.
  const mixed = await v.post('/api/confirm', { items: [
    { kind: 'launch', id: 'launch', date: '2027-01-29' },
    { kind: 'phase', id: 'Mac', date: '2026-12-01' },
  ] });
  assert.equal(mixed.status, 409);
  assert.equal(readBoardJson(repo).launch.guessed, true);
  const all = await v.post('/api/confirm', { items: [
    { kind: 'launch', id: 'launch', date: '2027-01-29' },
    { kind: 'phase', id: 'Mac', date: '2026-12-05' },
  ] });
  assert.equal(all.status, 200, all.body);
  assert.deepEqual(readBoardJson(repo).launch, { date: '2027-01-29' });
  assert.equal(readBoardJson(repo).phases[0].guessed, undefined);
  assert.equal((await v.post('/api/confirm', { items: [] })).status, 400);
});

test('confirm a guessed connection', async () => {
  const { repo } = fixture();
  const map = path.join(repo, 'map.json');
  fs.writeFileSync(map, JSON.stringify({
    parts: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    connections: [{ from: 'a', to: 'b', verb: 'talks to', guessed: true, why: 'Saw calls' }],
  }));
  ok(cli(repo, ['map', '--file', map]));
  const v = await viewer(repo);
  assert.equal((await v.post('/api/confirm-connection', { id: 'c1', from: 'a', to: 'b', verb: 'uses' })).status, 409);
  assert.equal((await v.post('/api/confirm-connection', { id: 'c1', from: 'a', to: 'b', verb: 'talks to' })).status, 200);
  const c = readBoardJson(repo).structure.connections[0];
  assert.equal(c.guessed, undefined);
  assert.ok(c.confirmedAt);
});

test('switch opens the viewer of another listed project only', async () => {
  const { repo } = fixture();
  const other = makeRepo();
  ok(cli(other, ['add', 'Other task']));
  const v = await viewer(repo);
  const no = await v.post('/api/switch', { gitDir: path.join(other, '.git') });
  assert.equal(no.status, 400, 'not listed yet');
  registerProject(other);
  const yes = await v.post('/api/switch', { gitDir: path.join(other, '.git') });
  assert.equal(yes.status, 200, yes.body);
  const info = readViewer(path.join(other, '.git', 'projboard'));
  spawned.push(info.pid);
  assert.equal(yes.json.url, `http://127.0.0.1:${info.port}/?t=${info.token}`);
  assert.equal((await v.post('/api/switch', { gitDir: tmpDir() })).status, 400);
});

test('a write while the board is locked says try again and saves nothing', async () => {
  const { repo, a } = fixture();
  const v = await viewer(repo);
  const lock = path.join(v.dir, '.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, time: Date.now(), token: 'held' }));
  try {
    const r = await v.post('/api/answer', { id: a, question: 'OK to push mac-first?', answer: 'Yes' });
    assert.equal(r.status, 503);
    assert.match(r.json.error, /busy/);
  } finally {
    fs.rmSync(lock, { force: true });
  }
  assert.equal(task(repo, a).answer, undefined);
  assert.ok(fs.existsSync(boardFile(repo)));
});

test('view: map positions, folded phases and dark mode are saved apart from the board', async () => {
  const { repo } = fixture();
  const v = await viewer(repo);
  const before = fs.readFileSync(boardFile(repo), 'utf8');
  assert.deepEqual((await v.state()).view, { pos: {}, fold: {} });

  let r = await v.post('/api/view', {
    pos: { app: { x: 140, y: -5 }, bad: { x: 'no' }, ok: { x: 33.33, y: 210.6 } },
    fold: { 'Mac foundation': true, junk: 'yes' },
    dark: true,
  });
  assert.equal(r.status, 200, r.body);
  const view = (await v.state()).view;
  assert.deepEqual(view, { pos: { app: { x: 100, y: 0 }, ok: { x: 33.3, y: 211 } }, fold: { 'Mac foundation': true }, dark: true });
  assert.equal(fs.readFileSync(boardFile(repo), 'utf8'), before, 'the board is untouched');

  r = await v.post('/api/view', { pos: {} }, { 'X-ProjBoard-Token': 'wrong' });
  assert.equal(r.status, 403);
  r = await v.post('/api/view', [1, 2]);
  assert.equal(r.status, 400);
});

test('tour: seen once per install, saved in the ProjBoard home, not per project', async () => {
  const before = process.env.PROJBOARD_HOME;
  process.env.PROJBOARD_HOME = tmpDir('projboard-tourhome-');
  try {
    const one = fixture();
    const two = fixture();
    const v1 = await viewer(one.repo);
    const v2 = await viewer(two.repo);
    assert.deepEqual((await v1.state()).tour, { seen: false });
    assert.deepEqual((await v2.state()).tour, { seen: false });

    // Refused without the token, from another page, or without JSON: still not seen.
    for (const [headers, status] of [
      [{ 'X-ProjBoard-Token': 'wrong' }, 403],
      [{ Origin: 'http://evil.example' }, 403],
      [{ Host: `evil.example:${v1.port}` }, 403],
      [{ 'Content-Type': 'text/plain' }, 415],
    ]) {
      assert.equal((await v1.post('/api/tour', { seen: true }, headers)).status, status, JSON.stringify(headers));
    }
    assert.equal((await request(v1.port, 'GET', `/api/tour?t=${v1.token}`)).status, 404, 'no write by GET');
    assert.equal(fs.existsSync(path.join(process.env.PROJBOARD_HOME, 'tour.json')), false);

    const r = await v1.post('/api/tour', { seen: true });
    assert.equal(r.status, 200, r.body);
    assert.ok(fs.existsSync(path.join(process.env.PROJBOARD_HOME, 'tour.json')));
    assert.deepEqual((await v1.state()).tour, { seen: true });
    // Another project's board doesn't show it again.
    assert.deepEqual((await v2.state()).tour, { seen: true });
    assert.equal(fs.existsSync(path.join(one.repo, '.git', 'projboard', 'tour.json')), false, 'not in the project');

    // A broken file reads as not seen rather than failing the page.
    fs.writeFileSync(path.join(process.env.PROJBOARD_HOME, 'tour.json'), '{nope');
    assert.deepEqual((await v1.state()).tour, { seen: false });
  } finally {
    process.env.PROJBOARD_HOME = before;
  }
});

test('the page has the tour box and the "Show the tour again" link', async () => {
  const { repo } = fixture();
  const v = await viewer(repo);
  const html = (await request(v.port, 'GET', `/?t=${v.token}`)).body;
  assert.match(html, /id="tour" hidden/);
  assert.match(html, /data-act="tourstart"[^>]*>.*Show the tour again/);
});

test('CSP: only the page\'s own scripts run, with a fresh nonce each load', async () => {
  const { repo } = fixture();
  const v = await viewer(repo);
  const get = () => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: v.port, path: `/?t=${v.token}` }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ csp: res.headers['content-security-policy'], body }));
    }).on('error', reject);
  });
  const a = await get();
  const b = await get();
  const nonce = /script-src 'nonce-([^']+)'/.exec(a.csp)[1];
  assert.doesNotMatch(/script-src [^;]*/.exec(a.csp)[0], /unsafe-inline/);
  const tags = a.body.match(/<script[^>]*>/g);
  assert.equal(tags.length, 3);
  for (const t of tags) assert.equal(t, `<script nonce="${nonce}">`);
  assert.notEqual(/nonce-([^']+)/.exec(b.csp)[1], nonce);
  // JSON answers allow no scripts at all.
  const api = await new Promise((resolve) => http.get({ host: '127.0.0.1', port: v.port, path: `/api/state?t=${v.token}` }, (res) => { res.resume(); resolve(res.headers['content-security-policy']); }));
  assert.match(api, /script-src 'none'/);
});
