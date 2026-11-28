'use strict';

// The local viewer: a tiny read-only server for one project's board.
// Run as `node lib/viewer.js <projboard dir>`; `projboard open` starts it detached.

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { readBoard } = require('./board');
const { page } = require('./viewer-page');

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

// Start serving `dir` (the shared projboard folder). Resolves once listening.
function startServer({ dir, token = crypto.randomBytes(16).toString('hex'), idle = idleMs(), onStop } = {}) {
  const boardFile = path.join(dir, 'board.json');
  let timer = null;
  let port = 0;

  const send = (res, code, type, body) => {
    res.writeHead(code, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
    });
    res.end(body);
  };
  const json = (res, code, value) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(value));

  const server = http.createServer((req, res) => {
    armIdle();
    // Only this machine, by the exact address we handed out (blocks DNS rebinding).
    const host = String(req.headers.host || '').toLowerCase();
    if (host !== `${HOST}:${port}` && host !== `localhost:${port}`) return json(res, 403, { error: 'Wrong host.' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Read-only viewer.' });
    const url = new URL(req.url, `http://${host}`);
    if (!sameToken(url.searchParams.get('t'), token)) return json(res, 403, { error: 'Wrong or missing token.' });

    if (url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', page(token));
    if (url.pathname === '/api/ping') return json(res, 200, { ok: true, pid: process.pid, dir });
    if (url.pathname === '/api/board') {
      try {
        return json(res, 200, { board: readBoard(boardFile), now: new Date().toISOString() });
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

module.exports = { startServer, readViewer, viewerFile, HOST, IDLE_MS };
