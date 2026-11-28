'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { BoardError } = require('./errors');

const WAIT_MS = 5000;
const STALE_MS = 30000;
const POLL_MS = 50;

const sleepBuf = new Int32Array(new SharedArrayBuffer(4));
function sleep(ms) {
  Atomics.wait(sleepBuf, 0, 0, ms);
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // exists, just not ours
  }
}

// Returns { info, token } for the lock at `file`, or null if it's gone.
function readLock(file) {
  let raw, stat;
  try {
    stat = fs.statSync(file);
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  try {
    const info = JSON.parse(raw);
    if (typeof info.time === 'number') return info;
  } catch {
    // Half-written lock: judge it by the file's age only.
  }
  return { pid: null, time: stat.mtimeMs, token: null };
}

function isStale(info, now, staleMs) {
  if (now - info.time > staleMs) return true;
  return info.pid !== null && !pidAlive(info.pid);
}

// Move a stale lock out of the way. If someone replaced it with a fresh lock in the
// meantime, put theirs back.
function clearStale(file, stale, myToken) {
  const aside = `${file}.stale-${myToken}`;
  try {
    fs.renameSync(file, aside);
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  const moved = readLock(aside);
  if (moved && stale.token && moved.token !== stale.token) {
    try {
      fs.linkSync(aside, file);
    } catch {
      // A third writer already took the lock; theirs wins.
    }
  }
  fs.rmSync(aside, { force: true });
}

function acquire(file, { waitMs = WAIT_MS, staleMs = STALE_MS } = {}) {
  const token = crypto.randomBytes(8).toString('hex');
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const fd = fs.openSync(file, 'wx');
      try {
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, time: Date.now(), token }));
      } finally {
        fs.closeSync(fd);
      }
      return token;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
    const info = readLock(file);
    if (info && isStale(info, Date.now(), staleMs)) {
      clearStale(file, info, token);
      continue;
    }
    if (Date.now() >= deadline) {
      throw new BoardError(
        'The board is busy: another projboard command is still writing it. Try again in a moment.'
      );
    }
    sleep(POLL_MS);
  }
}

function release(file, token) {
  const info = readLock(file);
  if (info && info.token === token) fs.rmSync(file, { force: true });
}

function withLock(file, fn, opts) {
  const token = acquire(file, opts);
  try {
    return fn();
  } finally {
    release(file, token);
  }
}

module.exports = { withLock, acquire, release, readLock, pidAlive, WAIT_MS, STALE_MS };
