# Find a Node 18+ for ProjBoard. Prints its path, or nothing if none is found.
# The desktop app doesn't always share the terminal's PATH, so this also looks
# where Homebrew, Volta, asdf and nvm usually put Node.
# POSIX sh, sourced by bin/projboard and hooks/run.sh.

pb_node_ok() {
  [ -x "$1" ] || return 1
  _pb_major=$("$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null) || return 1
  [ -n "$_pb_major" ] && [ "$_pb_major" -ge 18 ] 2>/dev/null
}

pb_find_node() {
  if [ -n "${PROJBOARD_NODE:-}" ] && pb_node_ok "$PROJBOARD_NODE"; then
    printf '%s\n' "$PROJBOARD_NODE"; return 0
  fi
  _pb_path=$(command -v node 2>/dev/null || true)
  for _pb_c in "$_pb_path" /opt/homebrew/bin/node /usr/local/bin/node \
               "$HOME/.volta/bin/node" "$HOME/.asdf/shims/node"; do
    if [ -n "$_pb_c" ] && pb_node_ok "$_pb_c"; then printf '%s\n' "$_pb_c"; return 0; fi
  done
  # nvm: try installed versions, newest first.
  for _pb_c in $(ls -d "$HOME"/.nvm/versions/node/v*/bin/node 2>/dev/null | sort -t v -k2 -rn); do
    if pb_node_ok "$_pb_c"; then printf '%s\n' "$_pb_c"; return 0; fi
  done
  return 1
}
