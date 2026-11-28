'use strict';

// The local viewer: a tiny server for one project's board. It reads the board, and
// its few writes (answer, Got it, confirm a date) go through the locked helper.
// Run as `node lib/viewer.js <projboard dir>`; `projboard open` starts it detached.

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { readBoard } = require('./board');
const { page } = require('./viewer-page');
const { BoardError } = require('./errors');
const commands = require('./commands');
const { readSeen, writeSeen } = require('./seen');
const { readProjects } = require('./projects');
const { readView, writeView } = require('./view');
const { readProposal, proposalRev, applyProposal } = require('./proposal');
const { readTour, markTourSeen } = require('./tour');

const HOST = '127.0.0.1';
const IDLE_MS = 30 * 60 * 1000;

function idleMs() {
  const n = Number(process.env.PROJBOARD_VIEWER_IDLE_MS);
  return Number.isFinite(n) && n > 0 ? n : IDLE_MS;
}

const viewerFile = (dir) => path.join(dir, 'viewer.json');

function readViewer(dir) {
  try {
    const info = JSON.parse(fs.readFileSync(viewerFile(dir), 'utf8'));
    return info && Number.isInteger(info.port) && typeof info.token === 'string' ? info : null;
  } catch {
    return null;
  }
}

function writeViewer(dir, info) {
  const tmp = `${viewerFile(dir)}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(info, null, 2)}\n`);
  fs.renameSync(tmp, viewerFile(dir));
}

// Remove viewer.json only if it still describes this server.
function clearViewer(dir, pid, token) {
  const info = readViewer(dir);
  if (info && info.pid === pid && info.token === token) fs.rmSync(viewerFile(dir), { force: true });
}

const sameToken = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const MAX_BODY = 64 * 1024;

// What the page needs: the board, the "Got it" snapshot, a pending map to review,
// the project list for the switcher, and whether the first-run tour was seen.
function stateOf(dir) {
  const boardFile = path.join(dir, 'board.json');
  let text = null;
  try {
    text = fs.readFileSync(boardFile, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const board = text === null ? null : readBoard(boardFile);
  const gitDir = path.dirname(dir);
  const root = path.basename(gitDir) === '.git' ? path.dirname(gitDir) : gitDir;
  return {
    board,
    rev: text === null ? '' : crypto.createHash('sha1').update(text).digest('hex'),
    seen: readSeen(dir),
    view: readView(dir),
    proposal: readProposal(dir),
    proposalRev: proposalRev(dir),
    project: { name: (board && board.project) || path.basename(root), root, gitDir },
    projects: projectList(),
    tour: readTour(),
    home: os.homedir(),
    now: new Date().toISOString(),
  };
}

// Other projects' boards are only read, never written, from here.
function projectList() {
  return readProjects().map((p) => {
    const out = { name: p.name, root: p.root, gitDir: p.gitDir, hasBoard: false, tasks: 0, waiting: 0 };
    if (!fs.existsSync(p.gitDir)) return { ...out, missing: true };
    try {
      const b = readBoard(path.join(p.gitDir, 'projboard', 'board.json'));
      if (b) {
        const live = b.tasks.filter((t) => t.status !== 'removed');
        Object.assign(out, {
          hasBoard: true,
          name: b.project || p.name,
          tasks: live.length,
          waiting: live.filter((t) => t.question && !t.answer).length,
        });
      }
    } catch {
      // A broken board shows as not mapped.
    }
    return out;
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
    });
    req.on('end', () => {
      if (size > MAX_BODY) return reject(Object.assign(new Error('Too big.'), { code: 413 }));
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Not JSON.'), { code: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// Each write runs a locked helper command. `cwd` is the project's git folder.
function writes(dir) {
  const cwd = path.dirname(dir);
  return {
    '/api/answer': (b) => commands.answer(cwd, b.id, b.answer, typeof b.question === 'string' ? b.question : ''),
    '/api/unanswer': (b) => commands.unanswer(cwd, b.id, typeof b.answer === 'string' ? b.answer : ''),
    '/api/seen': (b) => {
      const s = stateOf(dir);
      if (!s.board) throw new BoardError('There is no board yet.');
      if (b.rev !== s.rev) throw new BoardError('The board just changed. Look again, then click Got it.');
      writeSeen(dir, s.board);
      return 'Marked as seen.';
    },
    '/api/tour': () => {
      markTourSeen();
      return 'Saved.';
    },
    '/api/view': (b) => {
      writeView(dir, b);
      return 'Saved.';
    },
    '/api/confirm': (b) => commands.confirmDates(cwd, b.items),
    '/api/confirm-connection': (b) => commands.confirmConnection(cwd, b),
    '/api/apply-map': (b) => applyProposal(cwd, b.proposal, b.proposalRev),
    '/api/switch': async (b) => {
      const hit = readProjects().find((p) => p.gitDir === b.gitDir);
      if (!hit) throw new BoardError("That project isn't in the project list.");
      const { open } = require('./open');
      const r = await open(hit.gitDir, { browser: false });
      return { url: r.url };
    },
  };
}

function statusFor(err) {
  if (!(err instanceof BoardError)) return 500;
  if (/busy/i.test(err.message)) return 503;
  if (/changed|reload/i.test(err.message)) return 409;
  return 400;
}

// Start serving `dir` (the shared projboard folder). Resolves once listening.
function startServer({ dir, token = crypto.randomBytes(16).toString('hex'), idle = idleMs(), onStop } = {}) {
  let timer = null;
  let port = 0;
  const routes = writes(dir);

  const send = (res, code, type, body, nonce) => {
    // Only the page's own scripts run: each page gets a fresh nonce, so a script
    // that slipped into the board's text could not run even if it escaped.
    const scripts = nonce ? `'nonce-${nonce}'` : "'none'";
    res.writeHead(code, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': `default-src 'none'; script-src ${scripts}; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    });
    res.end(body);
  };
  const json = (res, code, value) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(value));

  async function write(req, res, route) {
    // Writes must come from this page: same Origin, the token in a header (which
    // other sites can't send without a CORS preflight we never answer), and JSON.
    const origin = String(req.headers.origin || '');
    if (origin !== `http://${HOST}:${port}` && origin !== `http://localhost:${port}`) {
      return json(res, 403, { error: 'Wrong origin.' });
    }
    if (!sameToken(req.headers['x-projboard-token'], token)) return json(res, 403, { error: 'Wrong or missing token.' });
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) {
      return json(res, 415, { error: 'Send JSON.' });
    }
    let body;
    try {
      body = await readBody(req);
    } catch (err) {
      return json(res, err.code === 413 ? 413 : 400, { error: err.message });
    }
    try {
      const out = await route(body && typeof body === 'object' ? body : {});
      return json(res, 200, typeof out === 'string' ? { ok: true, message: out } : { ok: true, ...out });
    } catch (err) {
      const code = statusFor(err);
      return json(res, code, { error: code === 500 ? "Couldn't save, try again." : err.message });
    }
  }

  const server = http.createServer((req, res) => {
    armIdle();
    // Only this machine, by the exact address we handed out (blocks DNS rebinding).
    const host = String(req.headers.host || '').toLowerCase();
    if (host !== `${HOST}:${port}` && host !== `localhost:${port}`) return json(res, 403, { error: 'Wrong host.' });
    const url = new URL(req.url, `http://${host}`);

    if (req.method === 'POST' && routes[url.pathname]) return write(req, res, routes[url.pathname]);
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Not allowed.' });
    if (!sameToken(url.searchParams.get('t'), token)) return json(res, 403, { error: 'Wrong or missing token.' });

    if (url.pathname === '/') {
      const nonce = crypto.randomBytes(16).toString('base64');
      return send(res, 200, 'text/html; charset=utf-8', page(token, nonce), nonce);
    }
    if (url.pathname === '/api/ping') return json(res, 200, { ok: true, pid: process.pid, dir });
    if (url.pathname === '/api/state' || url.pathname === '/api/board') {
      try {
        return json(res, 200, stateOf(dir));
      } catch (err) {
        return json(res, 500, { error: err.message });
      }
    }
    return json(res, 404, { error: 'Not found.' });
  });

  function stop() {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections?.();
    if (onStop) onStop();
  }
  function armIdle() {
    clearTimeout(timer);
    timer = setTimeout(stop, idle);
    timer.unref?.();
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, () => {
      port = server.address().port;
      armIdle();
      resolve({ server, port, token, stop });
    });
  });
}

async function main(dir) {
  const { port, token } = await startServer({
    dir,
    onStop: () => {
      clearViewer(dir, process.pid, token);
      process.exit(0);
    },
  });
  writeViewer(dir, {
    pid: process.pid,
    port,
    token,
    url: `http://${HOST}:${port}/?t=${token}`,
    startedAt: new Date().toISOString(),
  });
  // An idle timer that is unref'd would let Node exit early; the server keeps it alive.
  const bye = () => {
    clearViewer(dir, process.pid, token);
    process.exit(0);
  };
  process.on('SIGTERM', bye);
  process.on('SIGINT', bye);
}

if (require.main === module) {
  main(path.resolve(process.argv[2] || '.')).catch((err) => {
    process.stderr.write(`projboard viewer: ${err.message}\n`);
    process.exit(1);
  });
}

module.exports = { startServer, stateOf, readViewer, viewerFile, HOST, IDLE_MS };
