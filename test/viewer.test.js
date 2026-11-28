'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const { makeRepo, cli, readBoardJson, addedId } = require('./helpers');
const { pidAlive } = require('../lib/lock');
const PB = require('../lib/viewer-render');

const NO_BROWSER = { PROJBOARD_NO_BROWSER: '1' };
const started = new Set();
test.after(() => {
  for (const pid of started) {
    try { process.kill(pid); } catch { /* gone */ }
  }
});

const viewerJson = (repo) => path.join(repo, '.git', 'projboard', 'viewer.json');
const readViewer = (repo) => JSON.parse(fs.readFileSync(viewerJson(repo), 'utf8'));

function open(repo, env = {}) {
  const r = cli(repo, ['open'], { env: { ...NO_BROWSER, ...env } });
  assert.equal(r.code, 0, r.stderr);
  const info = readViewer(repo);
  started.add(info.pid);
  return { ...r, info };
}

function get(host, port, pathname, { hostHeader, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host, port, path: pathname, method, headers: hostHeader ? { Host: hostHeader } : {}, timeout: 2000 },
      (res) => {
        let body = '';
        res.on('data', (d) => { body += d; });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A board with phases, a question, an answer, a removed task and an old task.
function fixture() {
  const repo = makeRepo();
  cli(repo, ['init']);
  const a = addedId(cli(repo, ['add', 'Set up the Mac target', '--phase', 'Mac foundation']).stdout);
  const b = addedId(cli(repo, ['add', 'Pick the signing team', '--phase', 'Mac foundation', '--owner', 'me']).stdout);
  const c = addedId(cli(repo, ['add', 'Port the settings store', '--phase', 'Mac foundation']).stdout);
  const d = addedId(cli(repo, ['add', 'Keychain sync tokens', '--phase', 'Mac platform']).stdout);
  const e = addedId(cli(repo, ['add', 'Ship the beta', '--phase', 'Mac platform', '--status', 'next']).stdout);
  const f = addedId(cli(repo, ['add', 'Loose end']).stdout);
  cli(repo, ['done', a]);
  cli(repo, ['ask', b, 'Personal or company team?']);
  cli(repo, ['ask', c, 'Must 1.x settings files still open?']);
  cli(repo, ['answer', c, 'Yes, keep them working.']);
  return { repo, ids: { a, b, c, d, e, f } };
}

test('open starts a viewer on 127.0.0.1 only, guarded by token and Host', async () => {
  const { repo } = fixture();
  const { stdout, info } = open(repo);
  assert.match(stdout, /Started the viewer/);
  assert.match(stdout, new RegExp(`http://127\\.0\\.0\\.1:${info.port}/\\?t=${info.token}`));
  assert.ok(pidAlive(info.pid));

  const ok = await get('127.0.0.1', info.port, `/api/ping?t=${info.token}`);
  assert.equal(ok.status, 200);

  // Not reachable on IPv6 loopback or on this machine's network addresses.
  const others = ['::1'];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (!a.internal && a.family === 'IPv4') others.push(a.address);
  }
  for (const addr of others) {
    await assert.rejects(get(addr, info.port, `/api/ping?t=${info.token}`), `reachable on ${addr}`);
  }

  assert.equal((await get('127.0.0.1', info.port, '/api/board?t=wrong')).status, 403);
  assert.equal((await get('127.0.0.1', info.port, '/api/board')).status, 403);
  const rebinding = await get('127.0.0.1', info.port, `/api/board?t=${info.token}`, { hostHeader: `evil.example:${info.port}` });
  assert.equal(rebinding.status, 403);
  const post = await get('127.0.0.1', info.port, `/api/board?t=${info.token}`, { method: 'POST' });
  assert.equal(post.status, 405);
});

test('a second open reuses the running viewer', async () => {
  const { repo } = fixture();
  const first = open(repo).info;
  const again = open(repo);
  assert.match(again.stdout, /already running/);
  assert.deepEqual(
    { pid: again.info.pid, port: again.info.port, token: again.info.token },
    { pid: first.pid, port: first.port, token: first.token }
  );
});

test('a dead viewer in viewer.json is replaced', async () => {
  const { repo } = fixture();
  const first = open(repo).info;
  process.kill(first.pid, 'SIGKILL');
  while (pidAlive(first.pid)) await sleep(20);
  const next = open(repo);
  assert.match(next.stdout, /Started the viewer/);
  assert.notEqual(next.info.pid, first.pid);
});

test('the viewer stops after the idle timeout and removes viewer.json', async () => {
  const { repo } = fixture();
  const { info } = open(repo, { PROJBOARD_VIEWER_IDLE_MS: '400' });
  // A request resets the timer.
  await sleep(250);
  assert.equal((await get('127.0.0.1', info.port, `/api/ping?t=${info.token}`)).status, 200);
  await sleep(250);
  assert.ok(pidAlive(info.pid), 'still running right after a request');
  const deadline = Date.now() + 5000;
  while (pidAlive(info.pid) && Date.now() < deadline) await sleep(50);
  assert.ok(!pidAlive(info.pid), 'stopped');
  assert.ok(!fs.existsSync(viewerJson(repo)));
});

test('open without a board says so', () => {
  const r = cli(makeRepo(), ['open'], { env: NO_BROWSER });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no board/);
});

test('the page and /api/board serve the real board', async () => {
  const { repo, ids } = fixture();
  const { info } = open(repo);
  const html = await get('127.0.0.1', info.port, `/?t=${info.token}`);
  assert.equal(html.status, 200);
  assert.match(html.body, /<title>ProjBoard<\/title>/);
  assert.match(html.body, /renderOverview/);
  assert.ok(html.body.includes(JSON.stringify(info.token)));
  assert.ok(!/<button/.test(html.body), 'no write buttons');

  const api = JSON.parse((await get('127.0.0.1', info.port, `/api/board?t=${info.token}`)).body);
  assert.deepEqual(api.board, readBoardJson(repo));
  assert.equal(api.board.tasks.find((t) => t.id === ids.b).question, 'Personal or company team?');
});

test('the overview shows the 5 sections in order, from a real board', () => {
  const { repo, ids } = fixture();
  cli(repo, ['add', 'Dropped idea']);
  const board = readBoardJson(repo);
  // Make one task old, so it isn't "since you last looked".
  const old = board.tasks.find((t) => t.id === ids.d);
  old.createdAt = old.updatedAt = '2026-01-01T00:00:00Z';
  // A removed task stays out of the board view.
  const dropped = board.tasks.find((t) => t.title === 'Dropped idea');
  dropped.status = 'removed';

  const html = PB.renderOverview(board, Date.now());
  const order = ['Where we are', 'Since you last looked', 'Needs you', 'Decided so far', 'Next up']
    .map((name) => html.indexOf(`aria-label="${name}"`));
  assert.ok(order.every((i) => i >= 0), JSON.stringify(order));
  assert.deepEqual(order, [...order].sort((x, y) => x - y));

  assert.match(html, /Mac foundation/); // current phase: the first one with open work
  assert.match(html, /1 of 3 tasks done/);
  assert.match(html, /No launch date yet/);
  assert.match(html, /First look/);
  assert.match(html, /Finished: <b>Set up the Mac target/);
  assert.ok(!/Keychain sync tokens<\/b>/.test(html), 'old task not in since');
  assert.match(html, /“Personal or company team\?”/);
  assert.match(html, /<b>Yes, keep them working\.<\/b>/);
  const next = html.slice(html.indexOf('aria-label="Next up"'));
  assert.deepEqual(
    [...next.matchAll(/class="trow" data-id="(T-\w+)"/g)].map((m) => m[1]),
    [ids.c, ids.d, ids.e]
  );

  const boardHtml = PB.renderBoard(board);
  assert.ok(boardHtml.indexOf('Mac foundation') < boardHtml.indexOf('Mac platform'));
  assert.ok(boardHtml.indexOf('Mac platform') < boardHtml.indexOf(PB.NO_PHASE));
  for (const id of Object.values(ids)) assert.ok(boardHtml.includes(id), id);
  assert.ok(!boardHtml.includes(dropped.id), 'removed task hidden');
});

test('titles are escaped', () => {
  const board = { project: '<b>x</b>', tasks: [{ id: 'T-aaaa', title: '<img src=x onerror=alert(1)>', status: 'next', order: 1 }] };
  for (const html of [PB.renderOverview(board, Date.now()), PB.renderBoard(board)]) {
    assert.ok(!html.includes('<img'), 'no raw html');
    assert.ok(!html.includes('<b>x</b>'));
  }
});

test('status --all lists every task, grouped by phase', () => {
  const { repo, ids } = fixture();
  const short = cli(repo, ['status']).stdout;
  assert.ok(!short.includes('All tasks'));
  const out = cli(repo, ['status', '--all']).stdout;
  assert.match(out, /All tasks \(6\):/);
  for (const id of Object.values(ids)) assert.ok(out.includes(id), id);
  assert.match(out, /Mac foundation:\n {4}T-\w+ {2}\[done\] Set up the Mac target/);
  assert.match(out, /No phase:\n {4}T-\w+ {2}\[backlog\] Loose end/);
});
