# ProjBoard pilot log (T4)

Goal: find out whether the agent keeps the board current by following the
CLAUDE.md rules block, before building the viewer. Run it for 3-5 days on 2 repos,
with parallel sessions where you'd normally use them.

Start Claude Code in each pilot repo with:

```bash
claude --plugin-dir /Users/emilh/Documents/Projs/projBoard
```

Then run `/projboard` once per repo.

## Each evening

1. Run `projboard status` in each repo.
2. Compare it with what really happened today (git log, your memory, the chats).
3. Write down every task the board got wrong or missed, and why.

**Why codes:**
- `forgot` the agent didn't run a rule it should have (start, done, ask, add)
- `unclear` the rule was there but the agent read it differently
- `no-rule` nothing in the rules covers this case
- `tool` projboard or a hook failed or got in the way
- `me` I changed something outside the board

### Day 1: YYYY-MM-DD

| Repo | Task (ID or what) | Wrong or missed | What the board said | What really happened | Why | Fix idea |
|------|-------------------|-----------------|---------------------|----------------------|-----|----------|
|      |                   |                 |                     |                      |     |          |

Sessions today: _how many, parallel or not_
Tasks that changed today: _count_
Anything else:

### Day 2: YYYY-MM-DD

| Repo | Task (ID or what) | Wrong or missed | What the board said | What really happened | Why | Fix idea |
|------|-------------------|-----------------|---------------------|----------------------|-----|----------|
|      |                   |                 |                     |                      |     |          |

Sessions today:
Tasks that changed today:
Anything else:

### Day 3: YYYY-MM-DD

| Repo | Task (ID or what) | Wrong or missed | What the board said | What really happened | Why | Fix idea |
|------|-------------------|-----------------|---------------------|----------------------|-----|----------|
|      |                   |                 |                     |                      |     |          |

Sessions today:
Tasks that changed today:
Anything else:

_Copy a day block for days 4 and 5 if you need them._

## End of pilot

| Repo | Days | Tasks that changed | Wrong or missed | Drift (wrong or missed / changed) |
|------|------|--------------------|-----------------|-----------------------------------|
|      |      |                    |                 |                                   |
|      |      |                    |                 |                                   |

Most common why:

Decision (pick one):
- [ ] Drift is low: go on to T5 (edit, remove, dismiss, snapshot, saved copy).
- [ ] Drift is high: change the rules block (lib/rules.js), then pilot again for 2 days.
- [ ] One rule is often forgotten (likely `done`): consider bringing back "done" guessing from commits.

"High" is your call. A starting guess: more than 1 in 5 changed tasks wrong or missed.
