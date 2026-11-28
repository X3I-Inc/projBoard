---
name: projboard
description: Set up ProjBoard in this project (the shared board, the CLAUDE.md rules block and the .gitignore line), map the repo into a first board for the founder to review, or take their first tasks. Also opens the board, and removes ProjBoard from a project with "uninstall". Use when the founder runs /projboard, or asks to set up, open, see or remove the project board.
argument-hint: "[uninstall | open | starting tasks, one per line or separated by ;]"
---

# ProjBoard

Keep every message to the founder short and plain.

If `$ARGUMENTS` is `uninstall`, go to **Uninstall**. If it is `open`, go to
**Open the board**. Otherwise set the project up.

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
- Otherwise show the lines it printed, in one short list.

`init` is safe to run again: it never overwrites the board and only replaces
the text between the `projboard:start` and `projboard:end` markers in CLAUDE.md.

## 2. Pick the path

Run `projboard status`.

- If it says a first map is waiting for review, run `projboard open` and tell
  the founder to finish the review on "What Claude mapped". Stop there.
- If the board already has tasks, show the summary and ask whether to add more.
  If the founder says no, go to **5. Wrap up**.
- If tasks were given with the command (`$ARGUMENTS`), use **4. The founder's
  own tasks**.
- Otherwise ask once:

  > Should I map this project from the repo (I'll propose phases, tasks, dates
  > and a structure map for you to check), or would you rather give me the
  > first tasks yourself?

  Mapping is the default if they don't mind.

## 3. Map the repo

Read, without changing anything:

- `README*`, everything under `docs/`, and any plan, roadmap or TODO files
  (`ROADMAP*`, `PLAN*`, `TODO*`, `CHANGELOG*`, `*.md` at the top level).
- The folder tree: `git ls-files | head -400` (top two levels are enough).
- The last 30 days of history: `git log --since=30.days --all --date=short --format='%h %ad %s'`.
- Branch names: `git branch --all --sort=-committerdate | head -20`.

Then write one JSON file with your proposal to a temp path
(`f=$(mktemp -t projboard-map).json`), never inside the repo:

```json
{
  "readFrom": ["README.md", "docs/ROADMAP.md", "git log, last 30 days"],
  "launch": { "date": "2027-01-29", "guessed": true, "why": "ROADMAP.md says beta in late January." },
  "phases": [
    { "name": "Mac foundation", "start": "2026-11-10", "end": "2026-12-05" },
    { "name": "Mac platform layer", "start": "2026-12-01", "end": "2027-01-22", "guessed": true, "why": "M2 lands mid-January." }
  ],
  "tasks": [
    { "title": "Set up the Xcode project", "phase": "Mac foundation", "owner": "ai", "status": "done", "part": "mac" },
    { "title": "Menu bar and window chrome", "phase": "Mac foundation", "owner": "ai", "status": "progress",
      "note": "Branch window-chrome has commits from this week." },
    { "title": "Pick the signing team", "phase": "Mac foundation", "owner": "me", "status": "next" },
    { "title": "Keychain-backed sync tokens", "phase": "Mac platform layer", "owner": "ai", "status": "backlog",
      "due": "2026-12-18", "dateGuessed": true, "why": "About the same size as part 1, so two weeks after it." }
  ],
  "structure": {
    "parts": [
      { "id": "mac", "kind": "App", "name": "Mac app", "what": "The app people download and use on their Mac." },
      { "id": "sync", "kind": "Service", "name": "Sync service", "what": "Keeps each person's data the same on all their devices." }
    ],
    "connections": [
      { "from": "mac", "verb": "talks to", "to": "sync", "text": "Changes go to the sync service so other devices get them.",
        "guessed": true, "why": "Saw sync calls in the code but no notes about them." }
    ]
  }
}
```

How to fill it:

- **Tasks in order**, the order they should be done. 5 to 30 tasks. Short
  titles in plain words. `status` is `done` only for work the history clearly
  shows finished, `progress` for work under way now, one or two `next`, the
  rest `backlog`.
- **Owners**: `"me"` for anything that needs the founder (accounts, payments,
  design or product choices, decisions, real-device testing), else `"ai"`.
- **Dates**: never present a date as firm unless a doc states it. Every date you
  infer gets `"guessed": true` (tasks: `"dateGuessed": true`) and a one-line
  `why`. Leave `due` out when there's nothing to go on. Do propose a guessed
  launch date, with its reason.
- **Notes**: one short line of context a later session would need, only when useful.
- **Structure map**: 3 to 8 parts a founder would recognise (kinds like App,
  Service, Building block, Data, Outside tool), each with a plain one-line
  `what`. Ids are lowercase with dashes. Connections use a short verb ("is built
  on", "talks to", "is pushed to"). Mark a connection `"guessed": true` with a
  `why` when you inferred it from code rather than read it in docs. Link tasks
  to parts with `"part"`.
- Phases: 2 to 5, in order, with dates when you can (guessed if inferred).

Save it for review, then open the board:

```bash
projboard propose --file "$f"
projboard open
```

`propose` checks the file and says what's wrong if anything is; fix the JSON
and run it again. Nothing goes on the board yet.

Tell the founder, in about these words:

> I mapped the project. The board opened on "What Claude mapped": tick the
> guesses that look right, edit or drop anything that's off, then click
> **Save board**. The first time, a short tour shows you around. Tell me
> when it's saved.

Show the link `open` printed, in case the browser didn't open. When the
founder says it's saved, run `projboard status` and go to **5. Wrap up**. If
they ask you to change the map instead, edit the JSON and run `propose` again
(it replaces the waiting map).

## 4. The founder's own tasks

If tasks were given with the command, use those. Otherwise ask once:

> What are the first 3-5 tasks for this project? One line each, in the order
> you want them done. Add "(me)" to any task that's yours, not mine.

For each task, in order:

```bash
projboard add "task title"
```

Add `--owner me` for tasks marked "(me)". Put the first task in `next`
by passing `--status next`; the rest stay in backlog. Then run
`projboard status` and show the founder the result.

## 5. Wrap up

Tell the founder, in two or three short lines:
- The rules block in CLAUDE.md is how the board stays current: you'll run
  `projboard start`, `done` and `ask` as you work.
- CLAUDE.md and .gitignore changed, and `.board/board.json` (the saved copy)
  appears after the next sync on the default branch. Commit them with the next
  piece of work.
- "Open the board" shows it any time.

## Open the board

```bash
projboard open
```

It opens the board in the founder's browser (this machine only) and prints the
link. Show the link in case the browser didn't open. The page refreshes itself
and stops after 30 minutes with no visits. The founder can answer questions,
click Got it and confirm dates there.

## Uninstall

Run:

```bash
projboard uninstall
```

It removes the rules block from CLAUDE.md and the `.board/*.lock` line from
.gitignore, and takes the project off the project list. It leaves the board
(`.git/projboard/` and `.board/`) in place. Show what it printed.

Only if the founder asks to delete the board too, run
`projboard uninstall --delete-board` (it deletes `.git/projboard/` and
`.board/board.json`; it can't be undone). Ask first if they haven't said so
plainly.

Then tell the founder to commit the CLAUDE.md and .gitignore changes, and that
removing the plugin itself is separate: see "Uninstall" in the README.
