'use strict';

// The founder's own view of the board page: where they dragged the structure
// map's parts and which Timeline phases they folded. Kept in view.json next to
// the board (not in the browser, whose storage changes with the viewer's port).
// Claude never reads it, and it never changes the board.

const fs = require('node:fs');
const path = require('node:path');
const { BoardError } = require('./errors');

const viewFile = (dir) => path.join(dir, 'view.json');
const MAX = 200;

function cleanView(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BoardError('Bad view settings.');
  const out = { pos: {}, fold: {} };
  const pos = input.pos && typeof input.pos === 'object' ? input.pos : {};
  for (const [id, p] of Object.entries(pos).slice(0, MAX)) {
    if (typeof id !== 'string' || id.length > 80 || !p || typeof p !== 'object') continue;
    const x = Number(p.x);
    const y = Number(p.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.pos[id] = { x: Math.min(100, Math.max(0, Math.round(x * 10) / 10)), y: Math.min(20000, Math.max(0, Math.round(y))) };
  }
  const fold = input.fold && typeof input.fold === 'object' ? input.fold : {};
  for (const [k, v] of Object.entries(fold).slice(0, MAX)) {
    if (typeof k === 'string' && k.length <= 200 && typeof v === 'boolean') out.fold[k] = v;
  }
  if (typeof input.dark === 'boolean') out.dark = input.dark;
  return out;
}

function readView(dir) {
  try {
    return cleanView(JSON.parse(fs.readFileSync(viewFile(dir), 'utf8')));
  } catch {
    return { pos: {}, fold: {} };
  }
}

function writeView(dir, input) {
  const clean = cleanView(input);
  const tmp = `${viewFile(dir)}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(clean, null, 2)}\n`);
  fs.renameSync(tmp, viewFile(dir));
  return clean;
}

module.exports = { viewFile, readView, writeView, cleanView };
