#!/bin/sh
# Runs a ProjBoard hook with a Node 18+. If there's no such Node, it stays quiet
# so the user doesn't get an error every turn. At session start in a project that
# has a board, it adds one short line so Claude can tell the user.
here=$(cd "$(dirname "$0")" && pwd -P)
. "$here/../lib/find-node.sh"
if node_bin=$(pb_find_node); then
  exec "$node_bin" "$here/$1"
fi
cat >/dev/null  # drain hook input
if [ "$1" = "session-start.js" ]; then
  dir=$(git rev-parse --git-common-dir 2>/dev/null) || exit 0
  [ -f "$dir/projboard/board.json" ] &&
    echo "ProjBoard: Node 18 or newer wasn't found, so the board wasn't synced. Tell the user to install Node from https://nodejs.org and start a new session."
fi
exit 0
