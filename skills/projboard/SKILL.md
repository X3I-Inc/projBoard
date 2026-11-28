---
name: projboard
description: Set up ProjBoard in this project (the shared board, the CLAUDE.md rules block and the .gitignore line), then add the founder's first 3-5 tasks. Use when the founder runs /projboard or asks to set up the project board, or to open or see the board.
argument-hint: "[optional: starting tasks, one per line or separated by ;]"
---

# Set up ProjBoard (pilot)

You are setting up the project board in the current project. Keep every message
to the founder short and plain.

## 1. Set up the project

Run:

```bash
projboard init
```

- If the shell says `projboard: command not found`, the plugin isn't loaded.
  Tell the founder to start a new session (a plugin installed in this session
  only loads in the next one) and check that `projboard@projboard` is enabled.
  Then stop.
- If it says ProjBoard needs Node 18 or newer, pass that message on as is and stop.
- If it reports a broken projboard block in CLAUDE.md, show the founder the
  message and stop. Don't fix the markers yourself unless they ask.
- Otherwise show the lines it printed. The last one says which Node ProjBoard uses.

`init` is safe to run again: it never overwrites the board and only replaces
the text between the `projboard:start` and `projboard:end` markers in CLAUDE.md.

## 2. Get the first tasks

Run `projboard status`. If the board already has tasks, show the summary and
ask whether to add more. If the founder says no, you're done.

If tasks were given with the command (`$ARGUMENTS`), use those. Otherwise ask
the founder once:

> What are the first 3-5 tasks for this project? One line each, in the order
> you want them done. Add "(me)" to any task that's yours, not mine.

Don't map the repo or guess tasks yourself in the pilot.

## 3. Add them

For each task, in order:

```bash
projboard add "task title"
```

Add `--owner me` for tasks marked "(me)". Put the first task in `next`
by passing `--status next`; the rest stay in backlog.

Then run `projboard status` and show the founder the result.

## 4. Wrap up

Tell the founder, in two or three short lines:
- The rules block in CLAUDE.md is how the board stays current: you'll run
  `projboard start`, `done` and `ask` as you work.
- CLAUDE.md and .gitignore changed. Commit them with the next piece of work.
- The live board is shared by every worktree of this repo, in
  `.git/projboard/board.json`.

## Open the board

When the founder asks to see or open the board, run:

```bash
projboard open
```

It opens a read-only page in their browser (this machine only) and prints the
link. Show the link in case the browser didn't open. The page refreshes itself
and stops after 30 minutes with no visits. To answer a question, the founder
tells you in the session for now.
