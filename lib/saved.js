'use strict';

// The saved copy of the board, .board/board.json, committed with the work.

const fs = require('node:fs');
const path = require('node:path');
const { repoRoot, currentBranch, defaultBranch, isMainCheckout } = require('./git');
const { serialize, writeBoard, readBoard } = require('./board');
const { BoardError } = require('./errors');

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

// Sync keeps the saved copy only in the main checkout on the default branch,
// so other branches never clash over it.
function keepsSavedCopy(cwd) {
  if (!isMainCheckout(cwd)) return false;
  const branch = currentBranch(cwd);
  return !!branch && branch === defaultBranch(cwd);
}

// The saved copy as a board, or null if there is none. A broken copy is an error.
function readSavedCopy(cwd) {
  const file = savedCopyPath(cwd);
  try {
    return readBoard(file);
  } catch {
    throw new BoardError(
      `${SAVED_COPY} isn't valid JSON (a merge conflict?). Fix it by hand, or delete it and run \`projboard init\`.`
    );
  }
}

module.exports = { SAVED_COPY, savedCopyPath, writeSavedCopy, keepsSavedCopy, readSavedCopy };
