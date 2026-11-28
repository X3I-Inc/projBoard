#!/usr/bin/env node
'use strict';

// Stop hook: fires at the end of every turn. Runs the quick, read-only `check`.
// If recent commits on HEAD aren't on the board, asks the agent once to run
// `projboard sync`. Never blocks twice in a row (stop_hook_active), never writes,
// never commits, and lets the turn end on any error.

const { readInput, cwdOf } = require('./common');
const { check } = require('../lib/sync');

function stop(input) {
  if (input.stop_hook_active === true) return null;
  try {
    const { pending } = check(cwdOf(input));
    if (!pending.length) return null;
    return {
      decision: 'block',
      reason:
        `ProjBoard: ${pending.length} recent commit(s) aren't on the board yet. ` +
        'Run `projboard sync` so the board reflects what changed.',
    };
  } catch {
    return null;
  }
}

if (require.main === module) {
  const out = stop(readInput());
  if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
}

module.exports = { stop };
