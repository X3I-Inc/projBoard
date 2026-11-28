#!/usr/bin/env node
'use strict';

// SessionStart hook: run `projboard sync` and print the board summary.
// Claude Code adds this output to the agent's context. Backup for the CLAUDE.md rule.

const { readInput, cwdOf } = require('./common');
const { sync } = require('../lib/sync');
const { summary } = require('../lib/summary');
const { NotGitRepoError } = require('../lib/errors');

function sessionStart(input) {
  try {
    const result = sync(cwdOf(input));
    if (result.noBoard) return ''; // ProjBoard isn't set up in this project.
    const imported = result.imported ? 'Imported the board from .board/board.json (no live board yet).\n' : '';
    const extra = result.added.length
      ? `${result.added.length} new commit(s) are listed under Other work.\n`
      : '';
    return `${imported}${summary(result.board)}${extra}`;
  } catch (err) {
    if (err instanceof NotGitRepoError) return '';
    return `ProjBoard: couldn't sync the board (${err.message}). Run \`projboard sync\` yourself.\n`;
  }
}

if (require.main === module) {
  process.stdout.write(sessionStart(readInput()));
}

module.exports = { sessionStart };
