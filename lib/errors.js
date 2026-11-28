'use strict';

// An error meant for the person reading the terminal: the CLI prints only the message.
class BoardError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BoardError';
  }
}

class NotGitRepoError extends BoardError {
  constructor() {
    super('projboard needs a git repo. Run it inside your project folder.');
    this.name = 'NotGitRepoError';
  }
}

module.exports = { BoardError, NotGitRepoError };
