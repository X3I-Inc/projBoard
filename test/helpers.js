'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BIN = path.join(ROOT, 'lib', 'main.js');

const tmpDirs = [];
process.on('exit', () => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

function tmpDir(prefix = 'projboard-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  tmpDirs.push(dir);
  return dir;
}

// Never touch the real ~/.projboard from tests.
const PB_HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'projboard-home-')));
tmpDirs.push(PB_HOME);
process.env.PROJBOARD_HOME = PB_HOME;

const GIT_ENV = {
  ...process.env,
  PROJBOARD_HOME: PB_HOME,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

function git(cwd, args, env = {}) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8', env: { ...GIT_ENV, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

// A fresh repo on branch main with one commit.
function makeRepo() {
  const dir = tmpDir('projboard-repo-');
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  commit(dir, 'README.md', 'hello\n', 'Initial commit');
  return dir;
}

// Write a file and commit it. `daysAgo` backdates the commit.
function commit(dir, file, content, message, { daysAgo = 0 } = {}) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  git(dir, ['add', '--', file]);
  const date = new Date(Date.now() - daysAgo * 86400000).toISOString();
  git(dir, ['commit', '-q', '-m', message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  return git(dir, ['rev-parse', 'HEAD']);
}

// Run the real CLI. Returns { code, stdout, stderr }.
function cli(cwd, args, { input, env = {} } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [BIN, ...args], {
      cwd, encoding: 'utf8', env: { ...GIT_ENV, ...env }, input, stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { code: 0, stdout, stderr: '' };
  } catch (err) {
    return { code: err.status, stdout: err.stdout || '', stderr: err.stderr || '' };
  }
}

function cliAsync(cwd, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd, env: GIT_ENV });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function boardFile(repo) {
  return path.join(repo, '.git', 'projboard', 'board.json');
}

function readBoardJson(repo) {
  return JSON.parse(fs.readFileSync(boardFile(repo), 'utf8'));
}

function addedId(stdout) {
  const m = /Added (T-[a-z0-9]{4})/.exec(stdout);
  if (!m) throw new Error(`no task id in: ${stdout}`);
  return m[1];
}

module.exports = {
  ROOT, BIN, GIT_ENV, PB_HOME, tmpDir, git, makeRepo, commit, cli, cliAsync, boardFile, readBoardJson, addedId,
};
