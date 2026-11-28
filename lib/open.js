'use strict';

// `projboard open`: show the board in the browser through one viewer per project.

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { boardPaths } = require('./store');
const { acquire, release, pidAlive } = require('./lock');
const { readViewer, HOST } = require('./viewer');
const { BoardError } = require('./errors');

const START_WAIT_MS = 5000;
const SERVER = path.join(__dirname, 'viewer.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const urlOf = (info) => `http://${HOST}:${info.port}/?t=${info.token}`;

// Does the viewer in viewer.json still answer, for this board folder?
function ping(info, dir, timeoutMs = 1000) {
  if (!info || !pidAlive(info.pid)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const req = http.get(
      { host: HOST, port: info.port, path: `/api/ping?t=${encodeURIComponent(info.token)}`, timeout: timeoutMs },
      (res) => {
        let body = '';
        res.on('data', (d) => { body += d; });
        res.on('end', () => {
          try {
            const r = JSON.parse(body);
            resolve(res.statusCode === 200 && r.ok && r.pid === info.pid && r.dir === dir);
          } catch {
            resolve(false);
          }
        });
      }
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

async function startViewer(dir) {
  const child = spawn(process.execPath, [SERVER, dir], {
    detached: true,
    stdio: 'ignore',
    env: process.env,
  });
  child.unref();
  const deadline = Date.now() + START_WAIT_MS;
  while (Date.now() < deadline) {
    const info = readViewer(dir);
    if (info && info.pid === child.pid && (await ping(info, dir))) return info;
    await sleep(50);
  }
  try {
    process.kill(child.pid);
  } catch {
    // Already gone.
  }
  throw new BoardError("Couldn't start the viewer. Try `projboard open` again.");
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  return new Promise((resolve) => {
    execFile(cmd, [url], (err) => resolve(!err));
  });
}

// Returns { url, reused, opened }.
async function open(cwd, { browser = !process.env.PROJBOARD_NO_BROWSER } = {}) {
  const { dir, board } = boardPaths(cwd);
  if (!fs.existsSync(board)) {
    throw new BoardError('There is no board in this project yet. Run `projboard init` first.');
  }
  const lock = path.join(dir, '.viewer.lock');
  const token = acquire(lock);
  let info;
  let reused = true;
  try {
    info = readViewer(dir);
    if (!(await ping(info, dir))) {
      reused = false;
      info = await startViewer(dir);
    }
  } finally {
    release(lock, token);
  }
  // A map waiting for review opens on "What Claude mapped".
  const url = urlOf(info) + (fs.existsSync(path.join(dir, 'proposal.json')) ? '#mapped' : '');
  const opened = browser ? await openBrowser(url) : false;
  return { url, reused, opened, pid: info.pid, port: info.port };
}

function openReport(r) {
  const head = r.reused ? 'The viewer is already running.' : 'Started the viewer.';
  const tail = r.opened ? 'Opened it in your browser.' : 'Open this link in your browser:';
  return `${head} ${tail}\n${r.url}\nIt stops by itself after 30 minutes with no visits.\n`;
}

module.exports = { open, openReport, ping };
