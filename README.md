# ProjBoard

A project board for solo founders who build with Claude Code.

Claude keeps the board up to date while it works. Open it any time to see, in a few seconds, where the project stands: what's done, what's next, and what Claude is waiting on you for.

> **Status: pilot (v0.1).** It works, but some parts aren't built yet. See [What's not built yet](#whats-not-built-yet).

## How it works

- **One board per project.** It lives in the project's own `.git` folder, so every Claude session on that project sees the same board, even sessions running in separate worktrees. Boards from different projects never mix.
- **Claude follows simple rules.** Setup writes a short rules block into your project's `CLAUDE.md`: start a task before working on it, mark it done when finished, ask you when it needs a decision. Every change goes through the `projboard` command, so two sessions can't overwrite each other.
- **Hooks back the rules up.** When a session starts, Claude sees the board. When a turn ends, it gets a reminder if recent commits aren't on the board yet.
- **Nothing leaves your computer.** There's no account and no cloud. The board page runs only on your machine.

## Requirements

- Claude Code (the desktop app or the terminal)
- Node.js 18 or newer
- git

## Install

Paste this into any Claude Code session:

```
Install the ProjBoard plugin for me. Add these two entries to ~/.claude/settings.json, merging with what's already there and changing nothing else:
"extraKnownMarketplaces": { "projboard": { "source": { "source": "github", "repo": "X3I-Inc/projBoard" } } }
"enabledPlugins": { "projboard@projboard": true }
Then tell me to start a new session and type /projboard.
```

Or, in the terminal:

```bash
claude plugin marketplace add X3I-Inc/projBoard
```

```bash
claude plugin install projboard@projboard
```

Installing only makes ProjBoard available. It doesn't touch any project until you set that project up.

## Set up a project

Open the project in Claude Code and type:

```
/projboard
```

This creates the project's board, adds the rules block to `CLAUDE.md`, adds one line to `.gitignore`, and asks you for your first 3–5 tasks. Mark a task with "(me)" if it's yours instead of Claude's.

Running it again is safe: it never overwrites the board, and it only replaces the text between the `projboard:start` and `projboard:end` markers in `CLAUDE.md`.

## See the board

Ask Claude to "open the board". The page opens in your browser and updates by itself while Claude works. It's read-only for now and only reachable from your own computer.

Or ask Claude to "show the board" for a summary in chat.

## Commands

You rarely need these yourself, because Claude runs them by following the rules.

| Command | What it does |
|---|---|
| `projboard init` | Set up this project: board, CLAUDE.md rules, .gitignore |
| `projboard status [--all]` | Print the board summary (`--all` lists every task) |
| `projboard start <id>` | Mark a task in progress |
| `projboard done <id>` | Mark a task done |
| `projboard ask <id> "question"` | Ask you a question; the task waits for your answer |
| `projboard answer <id> "answer"` | Record your answer |
| `projboard add "title"` | Add a task (`--phase`, `--after <id>`, `--owner ai\|me`, `--status`, `--from <sha>`) |
| `projboard sync` | Pick up answers and list commits that aren't on the board |
| `projboard check` | Quick read-only check: does the board need a sync? |
| `projboard open` | Show the board in the browser |

## What's not built yet

- Editing, removing and dismissing tasks (`edit`, `remove`, `dismiss`)
- Answering questions and clicking "Got it" on the board page
- A saved copy of the board committed to the repo, for history and new machines
- Claude mapping your repo into a first board on its own
- An uninstall command that removes the rules block

## Uninstall

```bash
claude plugin uninstall projboard@projboard
```

If you installed with the pasted prompt, also remove the two `projboard` entries from `~/.claude/settings.json`. Each project's board stays in its `.git/projboard/` folder, and the rules block stays in its `CLAUDE.md` until you delete them.

## Development

```bash
npm test
```

The design is in [docs/designs/projboard-v1.md](docs/designs/projboard-v1.md).
