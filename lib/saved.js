'use strict';

// The saved copy of the board, .board/board.json, committed with the work.

const fs = require('node:fs');
const path = require('node:path');
const { repoRoot } = require('./git');
const { serialize, writeBoard } = require('./board');

const SAVED_COPY = '.board/board.json';

function savedCopyPath(cwd) {
  return path.join(repoRoot(cwd), SAVED_COPY);
}

// Write the copy if it differs. Returns the path.
function writeSavedCopy(cwd, board) {
  const file = savedCopyPath(cwd);
  let current = null;
  try {
    current = fs.readFileSync(file, 'utf8');
  } catch {
    // Not there yet.
  }
  if (current !== serialize(board)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeBoard(file, board);
  }
  return file;
}

module.exports = { SAVED_COPY, savedCopyPath, writeSavedCopy };
