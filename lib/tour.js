'use strict';

// The board page's first-run tour shows once per install, not once per project:
// the "seen it" flag is in the ProjBoard home folder (~/.projboard/tour.json),
// not the browser, whose storage changes with the viewer's port.

const fs = require('node:fs');
const path = require('node:path');
const { home } = require('./projects');

const tourFile = () => path.join(home(), 'tour.json');

function readTour() {
  try {
    const t = JSON.parse(fs.readFileSync(tourFile(), 'utf8'));
    return { seen: !!(t && t.seen === true) };
  } catch {
    return { seen: false };
  }
}

function markTourSeen() {
  fs.mkdirSync(home(), { recursive: true });
  const tmp = `${tourFile()}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify({ seen: true, at: new Date().toISOString() }, null, 2)}\n`);
  fs.renameSync(tmp, tourFile());
  return { seen: true };
}

module.exports = { tourFile, readTour, markTourSeen };
