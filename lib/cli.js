'use strict';

const { BoardError } = require('./errors');
const commands = require('./commands');
const { sync, check } = require('./sync');
const { load, boardPaths } = require('./store');
const { summary } = require('./summary');
const { open, openReport } = require('./open');
const proposal = require('./proposal');
const fs = require('node:fs');
const { savedCopyPath } = require('./saved');

const HELP = `projboard: the one writer for this project's board

  projboard init                    set up this project: board, CLAUDE.md rules, .gitignore
  projboard sync                    pick up answers and list commits not on the board
  projboard check                   quick read-only check: does the board need a sync?
  projboard status [--all]          print the board summary (--all lists every task)
  projboard start <id>              mark a task in progress
  projboard done <id>               mark a task done
  projboard ask <id> "question" [--option "quick reply"]...
                                    ask the founder; the task waits for the answer
  projboard answer <id> "answer" [--question "the question you saw"]
  projboard add "title" [--phase <p>] [--after <id>] [--owner ai|me] [--status <s>] [--from <sha>]
  projboard edit <id> [--title <t>] [--phase <p>] [--owner ai|me] [--due <date> [--guessed] [--why <w>]]
                      [--after <id>] [--note <n>] [--part <part id>]
                                    change a task (--due none, --note "" clear them)
  projboard remove <id>             drop a task (kept in the file as removed)
  projboard dismiss <sha>           clear a commit from Other work
  projboard launch <date> [--guessed] [--why <w>]
                                    set the launch date (without --guessed it's confirmed)
  projboard phase "<name>" [--start <date>] [--end <date>] [--guessed] [--why <w>]
                                    add a phase or set its dates
  projboard map --file <map.json>   save the structure map (parts and connections)
  projboard propose --file <map.json> [--drop]
                                    save Claude's first map for the founder's review
                                    (nothing reaches the board until they save it)
  projboard snapshot                rewrite .board/board.json from the live board
  projboard open [--no-browser]     show the board in the browser (this machine only)
  projboard uninstall [--delete-board]
                                    remove the CLAUDE.md rules block and the .gitignore line;
                                    the board stays unless --delete-board

  projboard --version               print the installed version

Dates look like 2027-01-29. Task IDs look like T-k3f9.
`;

const VALUE_FLAGS = new Set([
  'phase', 'after', 'owner', 'from', 'question', 'status', 'title', 'due', 'note', 'part',
  'why', 'file', 'start', 'end',
]);
const LIST_FLAGS = new Set(['option']);
const BOOL_FLAGS = new Set(['all', 'no-browser', 'guessed', 'drop', 'delete-board', 'version']);
const NEEDS_ID = new Set(['start', 'done', 'ask', 'answer', 'edit', 'remove']);

function parse(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg.startsWith('--')) {
      const [name, inline] = arg.slice(2).split(/=(.*)/s);
      if (BOOL_FLAGS.has(name) && inline === undefined) {
        flags[name] = true;
        continue;
      }
      if (BOOL_FLAGS.has(name)) throw new BoardError(`--${name} takes no value.`);
      if (!VALUE_FLAGS.has(name) && !LIST_FLAGS.has(name)) throw new BoardError(`Unknown option --${name}.`);
      const value = inline !== undefined ? inline : argv[++i];
      if (value === undefined) throw new BoardError(`--${name} needs a value.`);
      if (LIST_FLAGS.has(name)) (flags[name] = flags[name] || []).push(value);
      else flags[name] = value;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function syncReport(result) {
  if (result.noBoard) return `${commands.NO_BOARD}\n`;
  const head = (result.imported ? 'Imported the board from .board/board.json.\n' : '') +
    (result.added.length ? `Synced. ${result.added.length} new commit(s) under Other work.\n` : 'Synced.\n');
  return head + summary(result.board);
}

function checkReport(result) {
  if (result.noBoard) return `${commands.NO_BOARD}\n`;
  if (!result.pending.length) return 'The board is up to date.\n';
  return `${result.pending.length} commit(s) aren't on the board yet. Run \`projboard sync\`.\n`;
}

function run(argv, cwd = process.cwd()) {
  const { positional, flags } = parse(argv);
  const [cmd, ...args] = positional;
  if (flags.version || cmd === 'version') return `projboard ${require('../package.json').version}\n`;
  if (!cmd || flags.help || cmd === 'help') return HELP;
  if (NEEDS_ID.has(cmd) && !args[0]) throw new BoardError(`Give a task ID, like \`projboard ${cmd} T-k3f9\`.`);
  switch (cmd) {
    case 'init':
      return `${commands.init(cwd)}\n`;
    case 'sync':
      return syncReport(sync(cwd));
    case 'check':
      return checkReport(check(cwd));
    case 'status': {
      const board = load(cwd);
      const waiting = proposal.readProposal(boardPaths(cwd).dir)
        ? 'A first map is waiting for the founder\'s review. Run `projboard open`.\n' : '';
      if (board) return `${summary(board, { all: flags.all })}${waiting}`;
      // A fresh clone: the saved copy is there, the live board isn't yet.
      if (fs.existsSync(savedCopyPath(cwd))) return 'The board is saved in .board/board.json but not loaded yet. Run `projboard sync` to load it.\n';
      return `${commands.NO_BOARD}\n${waiting}`;
    }
    case 'start':
      return `${commands.start(cwd, args[0])}\n`;
    case 'done':
      return `${commands.done(cwd, args[0])}\n`;
    case 'ask':
      return `${commands.ask(cwd, args[0], args.slice(1).join(' '), flags.option)}\n`;
    case 'answer':
      return `${commands.answer(cwd, args[0], args.slice(1).join(' '), flags.question)}\n`;
    case 'add':
      return `${commands.add(cwd, args.join(' '), flags)}\n`;
    case 'edit':
      return `${commands.edit(cwd, args[0], flags)}\n`;
    case 'remove':
      return `${commands.remove(cwd, args[0])}\n`;
    case 'dismiss':
      return `${commands.dismiss(cwd, args[0])}\n`;
    case 'launch':
      return `${commands.launch(cwd, args[0], flags)}\n`;
    case 'phase':
      return `${commands.phase(cwd, args.join(' '), flags)}\n`;
    case 'map':
      return `${commands.map(cwd, flags.file || args[0])}\n`;
    case 'propose':
      return `${flags.drop ? proposal.dropProposal(cwd) : proposal.propose(cwd, flags.file || args[0])}\n`;
    case 'snapshot':
      return `${commands.snapshot(cwd)}\n`;
    case 'uninstall':
      return `${commands.uninstall(cwd, { deleteBoard: !!flags['delete-board'] })}\n`;
    case 'open':
      return open(cwd, flags['no-browser'] ? { browser: false } : {}).then(openReport);
    default:
      throw new BoardError(`Unknown command "${cmd}". Run \`projboard --help\`.`);
  }
}

function fail(err) {
  if (!(err instanceof BoardError)) throw err;
  process.stderr.write(`projboard: ${err.message}\n`);
  process.exitCode = 1;
}

// `run` returns a string, or a promise of one for commands that wait (open).
function main(argv) {
  let out;
  try {
    out = run(argv);
  } catch (err) {
    return fail(err);
  }
  if (typeof out === 'string') return process.stdout.write(out);
  return out.then((text) => process.stdout.write(text), fail);
}

// Commands that work today. The rules block may only name these.
const COMMANDS = [
  'init', 'sync', 'check', 'status', 'start', 'done', 'ask', 'answer', 'add', 'edit', 'remove',
  'dismiss', 'launch', 'phase', 'map', 'propose', 'snapshot', 'open', 'uninstall',
];

module.exports = { main, run, syncReport, checkReport, COMMANDS };
