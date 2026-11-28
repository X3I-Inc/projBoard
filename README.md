# ProjBoard

A project board for solo founders who build with Claude Code.

Claude keeps the board up to date while it works. Open it any time to see, in a few seconds, where the project stands: what's done, what's next, and what Claude is waiting on you for.

> **Status: v0.2.6.** All of v1 is built. See [What's in v1](#whats-in-v1).

![The ProjBoard overview: what changed since you last looked, progress, what's waiting on you and the launch date](docs/images/overview.png)

## How it works

- **One board per project.** It lives in the project's own `.git` folder, so every Claude session on that project sees the same board, even sessions running in separate worktrees. Boards from different projects never mix.
- **Claude maps your project first.** On the first run, Claude reads your README, docs, plans and recent commits and proposes phases, tasks, owners, dates and a map of how the project fits together. You check it on the board page before anything is saved.
- **Claude follows simple rules.** Setup writes a short rules block into your project's `CLAUDE.md`: start a task before working on it, mark it done when finished, ask you when it needs a decision. Every change goes through the `projboard` command, so two sessions can't overwrite each other.
- **Hooks back the rules up.** When a session starts, Claude sees the board. When a turn ends, it gets a reminder if recent commits aren't on the board yet.
- **A saved copy goes in the repo.** `.board/board.json` is updated on your default branch and committed with your work, so a fresh clone or a new machine gets the board back.
- **Nothing leaves your computer.** There's no account and no cloud. The board page runs only on your machine.

## Requirements

- Claude Code (the desktop app or the terminal)
- Node.js 18 or newer
- git

## Install

Paste this into any Claude Code session:

```
Install ProjBoard: https://github.com/X3I-Inc/projBoard (follow SETUP.md)
```

Claude reads [SETUP.md](SETUP.md), checks that you have Node and git, and turns the plugin on. Then you start a new session.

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

This creates the project's board, adds the rules block to `CLAUDE.md` and one line to `.gitignore`, and then either:

- **maps the project for you** (the default): Claude proposes phases, tasks in order, owners, notes, a guessed launch date and a structure map. The board opens on **What Claude mapped**, where you tick the guesses that look right, edit or drop the rest, and click **Save board**; or
- **takes your first 3–5 tasks** if you'd rather give them yourself. Mark a task with "(me)" if it's yours instead of Claude's.

Running it again is safe: it never overwrites the board, and it only replaces the text between the `projboard:start` and `projboard:end` markers in `CLAUDE.md`. After updating ProjBoard, run `/projboard` once in each project to get the newest rules.

## See the board

Ask Claude to "open the board" (or type `/projboard open`). The page opens in your browser, only reachable from your own computer, and updates by itself while Claude works. The first time, a short tour shows you around; **Show the tour again** in the sidebar replays it.

- **Overview**: a one-line summary, **Since you last looked** (what changed since you last clicked **Got it**), progress, what's waiting on you, the launch date, the current phase, every task and every phase.
- **Decisions**: answer Claude's questions (with quick replies), undo an answer Claude hasn't picked up yet, and read the log of everything decided.
- **Timeline**: phases, tasks and the launch on one timeline. Claude's guessed dates are marked; **Confirm** them one by one or all at once.
- **Structure**: the parts of your project, how they connect, and the tasks for each part.
- **What Claude mapped**: what Claude read and mapped, and every guess still waiting for you (dates and connections), each with Claude's reason and a **Confirm** button. A number on it in the sidebar shows how many are open.
- **board.json**, a task page for each task, and a project switcher for every project you've set up.

| Timeline | Structure |
|---|---|
| ![Timeline with phases, tasks and Claude's guessed dates to confirm](docs/images/timeline.png) | ![Structure map of a project's parts and how they connect](docs/images/structure.png) |

*Screenshots use a made-up example project.*

It's light by default, with a dark mode switch at the bottom of the sidebar (top right on a narrow window). If Claude changes a question while you're typing an answer, the page refuses the save and keeps your text.

Or ask Claude to "show the board" for a summary in chat.

## Commands

You rarely need these yourself, because Claude runs them by following the rules. Task IDs look like `T-k3f9`. Dates look like `2027-01-29`.

| Command | What it does |
|---|---|
| `projboard init` | Set up this project: board, CLAUDE.md rules, .gitignore, project list |
| `projboard status [--all]` | Print the board summary (`--all` lists every task) |
| `projboard sync` | Pick up answers, list commits that aren't on the board, keep the saved copy |
| `projboard check` | Quick read-only check: does the board need a sync? |
| `projboard start <id>` | Mark a task in progress |
| `projboard done <id>` | Mark a task done |
| `projboard ask <id> "question"` | Ask you a question (`--option "reply"` adds quick replies); the task waits for your answer |
| `projboard answer <id> "answer"` | Record your answer |
| `projboard add "title"` | Add a task (`--phase`, `--after <id>`, `--owner ai\|me`, `--status`, `--from <sha>`) |
| `projboard edit <id>` | Change a task (`--title`, `--phase`, `--owner`, `--due <date> [--guessed --why]`, `--after <id>`, `--note`, `--part`) |
| `projboard remove <id>` | Drop a task (kept in the file as removed) |
| `projboard dismiss <sha>` | Clear a commit from "Other work" without adding a task |
| `projboard launch <date> [--guessed]` | Set the launch date (without `--guessed` it's confirmed) |
| `projboard phase "name"` | Add a phase or set its dates (`--start`, `--end`, `--guessed`) |
| `projboard map --file map.json` | Save the structure map |
| `projboard propose --file map.json` | Save Claude's first map for your review (`--drop` discards it) |
| `projboard snapshot` | Rewrite `.board/board.json` from the live board (after a merge conflict) |
| `projboard open` | Show the board in the browser |
| `projboard uninstall [--delete-board]` | Remove ProjBoard from this project |
| `projboard --version` | Print the installed version |

## What's in v1

- The shared live board in `.git/projboard/`, with a lock so sessions never overwrite each other
- Every command above, the CLAUDE.md rules block, and the SessionStart and Stop hooks
- First-run mapping with your review before anything is saved
- The saved copy in `.board/board.json`, imported on a fresh clone
- The board page with every view, answering, Got it, confirming dates and the project switcher
- `/projboard uninstall`

Not in v1: guessing "done" from commits, other agents (AGENTS.md, MCP), and claude.ai or Cowork.

## Uninstall

First, in each project you set up, type:

```
/projboard uninstall
```

This removes the rules block from `CLAUDE.md` and the line from `.gitignore`. The board stays in `.git/projboard/` and `.board/` unless you ask Claude to delete it too.

Then remove the plugin. If you installed with the pasted prompt, ask Claude:

```
Uninstall ProjBoard: https://github.com/X3I-Inc/projBoard (follow SETUP.md)
```

If you installed in the terminal:

```bash
claude plugin uninstall projboard@projboard
```

Removing the plugin doesn't clean up projects, so run `/projboard uninstall` in them first. ProjBoard also keeps a small `~/.projboard` folder (your project list and whether you've seen the tour); delete it if you want nothing left behind.

## Development

```bash
npm test
```

The design is in [docs/designs/projboard-v1.md](docs/designs/projboard-v1.md), and the interactive mockup the board page is built from is [docs/designs/projboard-v1-mockup.html](docs/designs/projboard-v1-mockup.html).

## License

[MIT](LICENSE)
