# Installing ProjBoard (steps for Claude)

These steps are for Claude Code. The user pasted something like "Install ProjBoard: https://github.com/X3I-Inc/projBoard". Follow these steps in order, keep every message to the user short and plain, and change nothing besides what's listed here.

## 1. Check what's needed

Run `node --version` and `git --version`.

- If Node is missing or older than 18, tell the user ProjBoard needs Node 18 or newer, suggest installing it from https://nodejs.org, and stop.
- If git is missing, tell the user ProjBoard needs git, and stop.

## 2. Turn the plugin on

Open `~/.claude/settings.json` (create it with `{}` if it doesn't exist) and merge in these two entries. Keep everything else in the file exactly as it is, and if either key already exists, add to it instead of replacing it:

```json
"extraKnownMarketplaces": {
  "projboard": { "source": { "source": "github", "repo": "X3I-Inc/projBoard" } }
},
"enabledPlugins": {
  "projboard@projboard": true
}
```

Then check that the file is still valid JSON.

This is the only change installing makes. It doesn't touch any project.

## 3. Tell the user what's next

Tell the user, in about these words:

> ProjBoard is installed. Open a **new** session in a project (a session that was already open won't have it), then type `/projboard` to set up its board. Claude maps the project and you check its map on the board page before anything is saved. In the command list it may show as `projboard:projboard`.

Don't run `/projboard` or set up a project yourself in this session. The plugin isn't loaded until the next session starts.

## Uninstall

If the user asks to uninstall ProjBoard:

1. If the current session is inside a project that has ProjBoard set up (its `CLAUDE.md` has a `projboard:start` marker) and the `projboard` command works, run `projboard uninstall` there and show what it printed. It removes the rules block and the `.gitignore` line and keeps the board. Don't pass `--delete-board` unless the user asked to delete the board.
2. Remove the `projboard` entry from `extraKnownMarketplaces` and the `projboard@projboard` entry from `enabledPlugins` in `~/.claude/settings.json`. Leave everything else as it is, and check that the file is still valid JSON.
3. Tell the user, in about these words:

> ProjBoard is off. In any other project you set up, type `/projboard uninstall` first next time, or remove the block between the `projboard:start` and `projboard:end` markers in its `CLAUDE.md` by hand. Each project's board stays in `.git/projboard/` and `.board/` until you delete it. The `~/.projboard` folder (project list, tour) can be deleted too.
