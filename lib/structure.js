'use strict';

// The structure map: the parts of the project and how they connect.
// Claude writes it as JSON and saves it with `projboard map --file map.json`.

const { BoardError } = require('./errors');

const PART_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const str = (v) => (typeof v === 'string' ? v.trim() : '');

function bad(msg) {
  throw new BoardError(`The structure map isn't right: ${msg}`);
}

// Check a map and return a clean copy. `previous` is the board's current map:
// a connection the founder already confirmed stays confirmed.
function cleanStructure(input, previous) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad('it must be a JSON object with "parts" and "connections".');
  const partsIn = input.parts;
  if (!Array.isArray(partsIn) || !partsIn.length) bad('"parts" must be a list with at least one part.');
  if (partsIn.length > 24) bad('keep it to 24 parts or fewer.');
  const ids = new Set();
  const parts = partsIn.map((p, i) => {
    if (!p || typeof p !== 'object') bad(`part ${i + 1} isn't an object.`);
    const id = str(p.id).toLowerCase();
    if (!PART_ID.test(id)) bad(`part ${i + 1} needs an "id" like "mac-app" (lowercase letters, digits and dashes).`);
    if (ids.has(id)) bad(`two parts have the id "${id}".`);
    ids.add(id);
    const name = str(p.name);
    if (!name) bad(`part "${id}" needs a "name".`);
    const out = { id, name };
    if (str(p.kind)) out.kind = str(p.kind);
    if (str(p.what)) out.what = str(p.what);
    if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
      out.x = Math.round(p.x);
      out.y = Math.round(p.y);
    }
    return out;
  });

  const connIn = input.connections === undefined ? [] : input.connections;
  if (!Array.isArray(connIn)) bad('"connections" must be a list.');
  const before = (previous && Array.isArray(previous.connections)) ? previous.connections : [];
  const connIds = new Set();
  const connections = connIn.map((c, i) => {
    if (!c || typeof c !== 'object') bad(`connection ${i + 1} isn't an object.`);
    const from = str(c.from).toLowerCase();
    const to = str(c.to).toLowerCase();
    if (!ids.has(from) || !ids.has(to)) bad(`connection ${i + 1} must join two listed parts ("from" and "to" are part ids).`);
    if (from === to) bad(`connection ${i + 1} joins "${from}" to itself.`);
    const verb = str(c.verb);
    if (!verb) bad(`connection ${i + 1} needs a "verb", like "talks to".`);
    let id = str(c.id) || `c${i + 1}`;
    while (connIds.has(id)) id = `${id}x`;
    connIds.add(id);
    const out = { id, from, verb, to };
    if (str(c.text)) out.text = str(c.text);
    const prev = before.find((b) => b.from === from && b.to === to && b.verb === verb && !b.guessed);
    if (prev && prev.confirmedAt) out.confirmedAt = prev.confirmedAt;
    if (c.guessed === true && !prev) {
      out.guessed = true;
      if (str(c.why)) out.why = str(c.why);
    }
    return out;
  });
  return { parts, connections };
}

module.exports = { cleanStructure, PART_ID };
