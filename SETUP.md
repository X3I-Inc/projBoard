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

> ProjBoard is installed. Open a **new** session in a project (a session that was already open won't have it), then type `/projboard` to set up its board. In the command list it may show as `projboard:projboard`.

Don't run `/projboard` or set up a project yourself in this session. The plugin isn't loaded until the next session starts.

## Uninstall

If the user asks to uninstall ProjBoard:

1. Remove the `projboard` entry from `extraKnownMarketplaces` and the `projboard@projboard` entry from `enabledPlugins` in `~/.claude/settings.json`. Leave everything else as it is.
2. Tell the user that each project's board stays in its `.git/projboard/` folder and the rules block stays in its `CLAUDE.md` until they delete them.
