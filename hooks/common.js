'use strict';

const fs = require('node:fs');

// Hook input arrives as JSON on stdin. Bad or missing input is treated as empty.
function readInput() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function cwdOf(input) {
  return typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
}

module.exports = { readInput, cwdOf };
