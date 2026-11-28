'use strict';

const fs = require('node:fs');
const { BoardError } = require('./errors');

const START = '<!-- projboard:start -->';
const END = '<!-- projboard:end -->';

// The rules block from the design. It may name only commands that exist
// (test/rules.test.js checks this against the CLI).
const RULES_BLOCK = `${START}
## Project board
Change the board only with the \`projboard\` command, never by editing a file.
Task IDs look like T-k3f9 (T- and four letters or digits).
- Session start: run \`projboard sync\` (picks up answers), then read the board.
- Before starting a task: \`projboard start T-k3f9\`.
- After finishing a task: \`projboard done T-k3f9\`.
- Need a decision from the founder: \`projboard ask T-k3f9 "question"\` (add
  \`--option "reply"\` for quick replies), then work on something else instead of stopping.
- Before starting each new task, check for new answers with \`projboard sync\`.
- Put the task ID in commit messages ("T-k3f9: ...").
- Never invent firm dates. Any date you infer is set with \`--guessed --why "reason"\`.
- New work that isn't on the board: \`projboard add "title"\` before starting it.
- Changing a task (title, phase, owner, date, order, note): \`projboard edit T-k3f9 ...\`.
  Dropping a task: \`projboard remove T-k3f9\`.
- Dates for the launch and phases: \`projboard launch <date>\`, \`projboard phase "name" --start <date> --end <date>\`.
- Commits listed under "Other work": add them with \`projboard add --from <sha>\`
  or clear them with \`projboard dismiss <sha>\`.
- The project's parts changed: update the structure map with \`projboard map --file map.json\`.
- If .board/board.json has a merge conflict, run \`projboard snapshot\`.
- Founder asks to see the board: \`projboard open\`.
- Before ending a session, run \`projboard sync\` so the board reflects what changed.
${END}`;

function count(text, needle) {
  return text.split(needle).length - 1;
}

// Put the rules block into `text`: replace an existing block, or append one.
// Everything outside the markers is kept byte for byte.
function withRulesBlock(text) {
  const starts = count(text, START);
  const ends = count(text, END);
  if (starts === 0 && ends === 0) {
    if (!text) return `${RULES_BLOCK}\n`;
    const sep = text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
    return `${text}${sep}${RULES_BLOCK}\n`;
  }
  const s = text.indexOf(START);
  const e = text.indexOf(END);
  if (starts !== 1 || ends !== 1 || e < s) {
    throw new BoardError(
      'CLAUDE.md has a broken projboard block (a missing or extra projboard:start/end marker). ' +
        'Fix the markers by hand, then run `projboard init` again. Nothing was changed.'
    );
  }
  return text.slice(0, s) + RULES_BLOCK + text.slice(e + END.length);
}

// Returns true if the file changed.
function writeRulesBlock(file) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const next = withRulesBlock(text);
  if (next === text) return false;
  fs.writeFileSync(file, next);
  return true;
}

// Add `line` to a .gitignore file once. Returns true if the file changed.
function ensureIgnoreLine(file, line) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (text.split(/\r?\n/).some((l) => l.trim() === line)) return false;
  const sep = text && !text.endsWith('\n') ? '\n' : '';
  fs.writeFileSync(file, `${text}${sep}${line}\n`);
  return true;
}

// Take the rules block out of `text`, with the blank line init put before it.
// Everything else is kept byte for byte. Returns the text unchanged if there's no block.
function withoutRulesBlock(text) {
  const starts = count(text, START);
  const ends = count(text, END);
  if (starts === 0 && ends === 0) return text;
  const s = text.indexOf(START);
  const e = text.indexOf(END);
  if (starts !== 1 || ends !== 1 || e < s) {
    throw new BoardError(
      'CLAUDE.md has a broken projboard block (a missing or extra projboard:start/end marker). ' +
        'Fix the markers by hand, then run `projboard uninstall` again. Nothing was changed.'
    );
  }
  let before = text.slice(0, s);
  let after = text.slice(e + END.length);
  if (after.startsWith('\r\n')) after = after.slice(2);
  else if (after.startsWith('\n')) after = after.slice(1);
  if (!after) before = before.replace(/\n\n$/, '\n');
  else if (before.endsWith('\n\n') && after.startsWith('\n')) after = after.slice(1);
  return before + after;
}

// Returns 'removed', 'deleted' (the file held only the block) or false.
function removeRulesBlock(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  const next = withoutRulesBlock(text);
  if (next === text) return false;
  if (!next.trim()) {
    fs.rmSync(file);
    return 'deleted';
  }
  fs.writeFileSync(file, next);
  return 'removed';
}

// Remove `line` from a .gitignore. Returns 'removed', 'deleted' or false.
function removeIgnoreLine(file, line) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  const lines = text.split('\n');
  const kept = lines.filter((l) => l.replace(/\r$/, '').trim() !== line);
  if (kept.length === lines.length) return false;
  const next = kept.join('\n');
  if (!next.trim()) {
    fs.rmSync(file);
    return 'deleted';
  }
  fs.writeFileSync(file, next);
  return 'removed';
}

module.exports = {
  START, END, RULES_BLOCK, withRulesBlock, writeRulesBlock, ensureIgnoreLine,
  withoutRulesBlock, removeRulesBlock, removeIgnoreLine,
};
