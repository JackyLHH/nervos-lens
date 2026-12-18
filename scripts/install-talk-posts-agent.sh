#!/bin/bash
# Install as the signed-in macOS user, without sudo.
set -euo pipefail
umask 077

if [[ $(uname -s) != Darwin || $EUID == 0 ]]; then
  echo "Run as the signed-in macOS user." >&2
  exit 1
fi
node=$(command -v node)
[[ $node == /* && -x $node ]] || { echo "Node.js must be on PATH." >&2; exit 1; }
source_file="$(cd "$(dirname "$0")" && pwd)/talk-posts.mjs"
"$node" --check "$source_file"

label=com.nervoslens.talk-posts
domain="gui/$EUID"
support="$HOME/Library/Application Support/Nervos Lens/Talk"
agents="$HOME/Library/LaunchAgents"
script="$support/talk-posts.mjs"
plist="$agents/$label.plist"
mkdir -p "$support" "$agents"
[[ -O $support && ! -L $support ]] || { echo "Unsafe Talk directory." >&2; exit 1; }
chmod 700 "$support"
if [[ -e $plist ]] && [[ $(plutil -extract Label raw "$plist") != "$label" ||
    $(plutil -extract ProgramArguments.1 raw "$plist") != "$script" ]]; then
  echo "A different LaunchAgent already uses this path." >&2
  exit 1
fi

# Stage on the destination filesystem so each rename is atomic.
script_tmp=$(mktemp "$support/.collector.XXXXXXXX")
plist_tmp=$(mktemp "$agents/.$label.XXXXXXXX")
trap 'rm -f "$script_tmp" "$plist_tmp"' EXIT
cat "$source_file" > "$script_tmp"
"$node" - "$label" "$node" "$script" "$support/posts.json" <<'JS' | plutil -convert xml1 -o "$plist_tmp" -
const [label, node, script, out] = process.argv.slice(2);
process.stdout.write(JSON.stringify({
  Label: label,
  ProgramArguments: [node, script, '--out', out],
  StartCalendarInterval: { Minute: 2 },
  RunAtLoad: true,
  ProcessType: 'Background',
  Umask: 0o077,
  StandardOutPath: '/dev/null',
  StandardErrorPath: '/dev/null'
}));
JS
chmod 600 "$plist_tmp"
plutil -lint "$plist_tmp"
mv -f "$script_tmp" "$script"
mv -f "$plist_tmp" "$plist"

# A single launchd label serializes hourly and login runs.
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl bootout "$domain/$label"
fi
launchctl bootstrap "$domain" "$plist"
echo "Loaded $label at login and minute 02 of each hour."
