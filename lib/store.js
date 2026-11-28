'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { gitCommonDir } = require('./git');
const { withLock } = require('./lock');
const { readBoard, writeBoard } = require('./board');

// One live board per project, in the folder every worktree shares.
function boardPaths(cwd) {
  const dir = path.join(gitCommonDir(cwd), 'projboard');
  return { dir, board: path.join(dir, 'board.json'), lock: path.join(dir, '.lock') };
}

function load(cwd) {
  return readBoard(boardPaths(cwd).board);
}

// Locked read-change-write. `change(board)` gets the board as it is on disk right now
// (or null) and returns { board, result }: `board` is written if given, else nothing is.
function update(cwd, change, lockOpts) {
  const paths = boardPaths(cwd);
  fs.mkdirSync(paths.dir, { recursive: true });
  return withLock(paths.lock, () => {
    const { board, result } = change(readBoard(paths.board));
    if (board) writeBoard(paths.board, board);
    return result;
  }, lockOpts);
}

module.exports = { boardPaths, load, update };
