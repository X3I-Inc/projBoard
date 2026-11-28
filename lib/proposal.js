'use strict';

// Claude's first map of a project, waiting for the founder's review.
// (Filled in by the mapping step.)

const fs = require('node:fs');
const path = require('node:path');
const { BoardError } = require('./errors');

const proposalFile = (dir) => path.join(dir, 'proposal.json');

function readProposal(dir) {
  try {
    return JSON.parse(fs.readFileSync(proposalFile(dir), 'utf8'));
  } catch {
    return null;
  }
}

function applyProposal() {
  throw new BoardError('There is no map to save.');
}

module.exports = { proposalFile, readProposal, applyProposal };
