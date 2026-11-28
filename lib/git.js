'use strict';

const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { NotGitRepoError } = require('./errors');

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

// The folder all worktrees of a repo share (the main .git folder).
function gitCommonDir(cwd) {
  let out;
  try {
    out = git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  } catch (err) {
    try {
      // git before 2.31 has no --path-format.
      out = path.resolve(cwd, git(cwd, ['rev-parse', '--git-common-dir']).trim());
    } catch {
      throw new NotGitRepoError();
    }
  }
  return fs.realpathSync(out);
}

function hasHead(cwd) {
  try {
    git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD']);
    return true;
  } catch {
    return false;
  }
}

// Commits reachable from `revs` since `since`, newest first, with the files each one touches.
function logCommits(cwd, revs, since) {
  const out = git(cwd, [
    'log',
    ...revs,
    `--since=${since.toISOString()}`,
    '--format=%x1e%H%x1f%P%x1f%cI%x1f%B%x1f',
    '--name-only',
    '--no-renames',
  ]);
  return out
    .split('\x1e')
    .filter((rec) => rec.trim())
    .map((rec) => {
      const [sha, parents, date, body, files = ''] = rec.split('\x1f');
      const message = body.trim();
      return {
        sha,
        parents: parents.trim() ? parents.trim().split(' ') : [],
        date: new Date(date).toISOString(),
        message,
        subject: message.split('\n')[0],
        files: files.split('\n').map((f) => f.trim()).filter(Boolean),
      };
    });
}

function commitInfo(cwd, ref) {
  let out;
  try {
    out = git(cwd, ['log', '-1', '--format=%H%x1f%cI%x1f%s', `${ref}^{commit}`, '--']).trim();
  } catch {
    return null;
  }
  const [sha, date, subject] = out.split('\x1f');
  return { sha, date: new Date(date).toISOString(), subject };
}

// Top folder of the checkout `cwd` is in (the worktree's own folder in a worktree).
function repoRoot(cwd) {
  try {
    return git(cwd, ['rev-parse', '--show-toplevel']).trim();
  } catch {
    throw new NotGitRepoError();
  }
}

// The project's name: the main checkout's folder, the same from every worktree.
function repoName(cwd) {
  try {
    return path.basename(path.dirname(gitCommonDir(cwd)));
  } catch {
    return path.basename(cwd);
  }
}

// The current branch's short name, or null when HEAD is detached.
function currentBranch(cwd) {
  try {
    return git(cwd, ['symbolic-ref', '--short', '-q', 'HEAD']).trim() || null;
  } catch {
    return null;
  }
}

// The default branch: origin's HEAD if known, else main or master if it exists,
// else the only local branch.
function defaultBranch(cwd) {
  try {
    const ref = git(cwd, ['symbolic-ref', '-q', 'refs/remotes/origin/HEAD']).trim();
    if (ref) return ref.replace(/^refs\/remotes\/origin\//, '');
  } catch {
    // No remote HEAD.
  }
  let branches = [];
  try {
    branches = git(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']).split('\n').filter(Boolean);
  } catch {
    return null;
  }
  for (const name of ['main', 'master']) if (branches.includes(name)) return name;
  if (branches.length === 1) return branches[0];
  // A fresh repo with no commits has no branches yet.
  return branches.length ? null : currentBranch(cwd);
}

// True in the main checkout (not a linked worktree).
function isMainCheckout(cwd) {
  try {
    const gitDir = fs.realpathSync(git(cwd, ['rev-parse', '--absolute-git-dir']).trim());
    return gitDir === gitCommonDir(cwd);
  } catch {
    return false;
  }
}

module.exports = {
  git, gitCommonDir, hasHead, logCommits, commitInfo, repoRoot, repoName,
  currentBranch, defaultBranch, isMainCheckout,
};
