#!/bin/bash
# Install as the signed-in macOS user with Node 24 and GitHub credentials.
set -euo pipefail
umask 077
[[ $(uname -s) == Darwin && $EUID != 0 && $(date +%z) == +0800 ]] ||
  { echo 'Use the signed-in macOS account in the Beijing time zone.' >&2; exit 1; }
cd "$(dirname "$0")/.."
node=$(command -v node)
"$node" -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)'
label=com.nervoslens.weekly-archive
domain="gui/$EUID"
base="$HOME/Library/Application Support/Nervos Lens/Archive"
repo="$base/nervos-lens-archive"
plist="$HOME/Library/LaunchAgents/$label.plist"
url=https://github.com/JackyLHH/nervos-lens-archive.git
export GIT_TERMINAL_PROMPT=0
mkdir -p "$base/scripts" "$HOME/Library/LaunchAgents"
[[ -O $base && ! -L $base && ! -L $base/scripts && ! -L $repo && ! -L $plist ]] || exit 1
if [[ -f "$plist" ]]; then
  [[ $(plutil -extract Label raw "$plist") == "$label" && $(plutil -extract ProgramArguments.1 raw "$plist") == "$base/scripts/sync-briefing-library.sh" ]] || exit 1
fi
if [[ ! -d "$repo/.git" ]]; then git clone --depth=1 --branch main "$url" "$repo"; fi
[[ "$(git -C "$repo" remote get-url origin)" == "$url" ]]
# No runtime access to Documents, Downloads, npm installs, Codex or the private collector.
node_modules/.bin/esbuild scripts/preserve-{briefings,analysis}.mjs --bundle --platform=node --target=node24 --format=esm \
  --banner:js="import { createRequire as archiveRequire } from 'node:module'; const require = archiveRequire(import.meta.url);" \
  --outdir="$base/scripts" --out-extension:.js=.mjs
for file in archive-week.mjs verify-library.mjs sync-briefing-library.sh; do
  install -m 600 "scripts/$file" "$base/scripts/$file"
done
"$node" --check "$base/scripts/preserve-analysis.mjs"
"$node" --check "$base/scripts/preserve-briefings.mjs"
tmp=$(mktemp "$HOME/Library/LaunchAgents/.$label.XXXXXXXX")
"$node" - "$label" "$base" "$(dirname "$node")" <<'JS' | plutil -convert xml1 -o "$tmp" -
const [label, base, bin] = process.argv.slice(2);
process.stdout.write(JSON.stringify({
  Label: label,
  ProgramArguments: ['/bin/bash', base + '/scripts/sync-briefing-library.sh', base + '/nervos-lens-archive'],
  EnvironmentVariables: { PATH: bin + ':/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' },
  WorkingDirectory: base,
  StartCalendarInterval: { Weekday: 1, Hour: 11, Minute: 0 },
  RunAtLoad: false, ProcessType: 'Background', Umask: 0o077,
  StandardOutPath: base + '/weekly.log', StandardErrorPath: base + '/weekly.log'
}));
JS
plutil -lint "$tmp"
chmod 600 "$tmp"
mv -f "$tmp" "$plist"
if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
launchctl bootstrap "$domain" "$plist"
echo "Loaded $label on Mondays at 11:00 local time."
