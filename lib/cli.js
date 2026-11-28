'use strict';

const { BoardError } = require('./errors');
const commands = require('./commands');
const { sync, check } = require('./sync');
const { load } = require('./store');
const { summary } = require('./summary');
const { open, openReport } = require('./open');

const HELP = `projboard: the one writer for this project's board

  projboard init                    set up this project: board, CLAUDE.md rules, .gitignore
  projboard sync                   pick up answers and list commits not on the board
  projboard check                   quick read-only check: does the board need a sync?
  projboard status [--all]          print the board summary (--all lists every task)
  projboard start <id>              mark a task in progress
  projboard done <id>               mark a task done
  projboard ask <id> "question"     ask the founder; the task waits for the answer
  projboard answer <id> "answer" [--question "the question you saw"]
  projboard add "title" [--phase <p>] [--after <id>] [--owner ai|me] [--status <s>] [--from <sha>]
  projboard open [--no-browser]     show the board in the browser (read-only, this machine only)

Not built yet: edit, remove, dismiss, snapshot.
`;

const LATER = new Set(['edit', 'remove', 'dismiss', 'snapshot']);
const VALUE_FLAGS = new Set(['phase', 'after', 'owner', 'from', 'question', 'status']);
const BOOL_FLAGS = new Set(['all', 'no-browser']);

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
      if (!VALUE_FLAGS.has(name)) throw new BoardError(`Unknown option --${name}.`);
      const value = inline !== undefined ? inline : argv[++i];
      if (value === undefined) throw new BoardError(`--${name} needs a value.`);
      flags[name] = value;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function syncReport(result) {
  if (result.noBoard) return `${commands.NO_BOARD}\n`;
  const head = result.added.length
    ? `Synced. ${result.added.length} new commit(s) under Other work.\n`
    : 'Synced.\n';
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
  if (!cmd || flags.help || cmd === 'help') return HELP;
  if (LATER.has(cmd)) throw new BoardError(`\`projboard ${cmd}\` isn't built yet.`);
  switch (cmd) {
    case 'init':
      return `${commands.init(cwd)}\n`;
    case 'sync':
      return syncReport(sync(cwd));
    case 'check':
      return checkReport(check(cwd));
    case 'status': {
      const board = load(cwd);
      return board ? summary(board, { all: flags.all }) : `${commands.NO_BOARD}\n`;
    }
    case 'start':
      return `${commands.start(cwd, args[0])}\n`;
    case 'done':
      return `${commands.done(cwd, args[0])}\n`;
    case 'ask':
      return `${commands.ask(cwd, args[0], args.slice(1).join(' '))}\n`;
    case 'answer':
      return `${commands.answer(cwd, args[0], args.slice(1).join(' '), flags.question)}\n`;
    case 'add':
      return `${commands.add(cwd, args.join(' '), flags)}\n`;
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
const COMMANDS = ['init', 'sync', 'check', 'status', 'start', 'done', 'ask', 'answer', 'add', 'open'];

module.exports = { main, run, syncReport, checkReport, COMMANDS };
