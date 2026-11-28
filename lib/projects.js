'use strict';

// The list of projects set up on this machine, for the viewer's project switcher:
// ~/.projboard/projects.json (PROJBOARD_HOME moves it, for tests).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gitCommonDir, repoRoot, repoName } = require('./git');
const { withLock } = require('./lock');

function home() {
  return process.env.PROJBOARD_HOME || path.join(os.homedir(), '.projboard');
}

const listFile = () => path.join(home(), 'projects.json');

function readProjects() {
  try {
    const data = JSON.parse(fs.readFileSync(listFile(), 'utf8'));
    return Array.isArray(data.projects) ? data.projects.filter((p) => p && p.gitDir && p.root) : [];
  } catch {
    return [];
  }
}

function writeProjects(projects) {
  fs.mkdirSync(home(), { recursive: true });
  const tmp = `${listFile()}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, projects }, null, 2)}\n`);
  fs.renameSync(tmp, listFile());
}

function change(fn) {
  fs.mkdirSync(home(), { recursive: true });
  return withLock(path.join(home(), '.lock'), () => {
    const before = readProjects();
    const { projects, result } = fn(before);
    if (projects) writeProjects(projects);
    return result;
  });
}

// The project's main checkout folder (the same from every worktree).
function projectOf(cwd) {
  const gitDir = gitCommonDir(cwd);
  const root = path.basename(gitDir) === '.git' ? path.dirname(gitDir) : repoRoot(cwd);
  return { name: repoName(cwd), root, gitDir };
}

// Add this project to the list. Returns true if it wasn't there.
function registerProject(cwd) {
  const p = projectOf(cwd);
  return change((list) => {
    const hit = list.find((x) => x.gitDir === p.gitDir);
    if (hit && hit.root === p.root && hit.name === p.name) return { result: false };
    const rest = list.filter((x) => x.gitDir !== p.gitDir);
    const entry = { ...p, addedAt: hit ? hit.addedAt : new Date().toISOString() };
    return { projects: [...rest, entry], result: !hit };
  });
}

function unregisterProject(cwd) {
  const { gitDir } = projectOf(cwd);
  return change((list) => {
    if (!list.some((x) => x.gitDir === gitDir)) return { result: false };
    return { projects: list.filter((x) => x.gitDir !== gitDir), result: true };
  });
}

module.exports = { home, listFile, readProjects, registerProject, unregisterProject, projectOf };
