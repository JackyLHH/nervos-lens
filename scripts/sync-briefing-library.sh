#!/bin/bash
# The weekly job includes previous gaps but never the current, incomplete UTC week.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
repo=$(cd "${1:?Pass the local nervos-lens-archive checkout}" && pwd -P)
export GIT_TERMINAL_PROMPT=0
mode=all
if [[ ${2:-} == --weekly-only ]]; then
  mode=weekly
  through=$(node scripts/archive-week.mjs)
else
  through=${2:-$(node scripts/archive-week.mjs)}
fi
report=${3:-"$repo/.git/archive-status.json"}
echo "Starting weekly archive through $through UTC"
archive() { git -C "$repo" "$@"; }
for url in "$(archive remote get-url origin)" "$(archive remote get-url --push origin)"; do
  case "$url" in
    https://github.com/JackyLHH/nervos-lens-archive.git|git@github.com:JackyLHH/nervos-lens-archive.git) ;;
    *) echo "Unexpected archive origin." >&2; exit 1 ;;
  esac
done
[[ "$(archive branch --show-current)" == main && -z "$(archive status --porcelain)" ]] ||
  { echo 'Expected a clean main branch in the archive checkout.' >&2; exit 1; }
archive pull --ff-only origin main
[[ "$(archive rev-parse HEAD)" == "$(archive rev-parse FETCH_HEAD)" ]] ||
  { echo 'Unpublished local archive commits. Review before syncing.' >&2; exit 1; }

# A failure leaves the original checkout clean for an unattended retry.
scratch=$(mktemp -d)
tree="$scratch/library"
cleanup() {
  if [[ -f "$tree/.git" ]]; then archive worktree remove --force "$tree"; fi
  rmdir "$scratch"
}
trap cleanup EXIT
archive worktree add --quiet --detach "$tree" HEAD
if [[ "$mode" == all ]]; then
  node scripts/preserve-briefings.mjs --repo "$tree" --through "$through"
  node scripts/preserve-analysis.mjs --repo "$tree" --published
  node scripts/preserve-briefings.mjs --repo "$tree" --index-only
  git -C "$tree" add -- README.md '[0-9][0-9][0-9][0-9]/*'
fi
# A late weekly issue or failed weekly download must not block the daily archive.
weekly_status=0
if node scripts/preserve-briefings.mjs --repo "$tree" --through "$through" --weekly-only; then
  if [[ -f "$tree/weekly/README.md" ]]; then git -C "$tree" add -- README.md weekly/; fi
else
  weekly_status=$?
  [[ "$mode" == all ]] || exit "$weekly_status"
  echo 'Weekly archive incomplete. Keeping daily changes and retrying the weekly index next run.' >&2
fi
node scripts/verify-library.mjs "$tree"
if ! git -C "$tree" diff --cached --quiet; then
  git -C "$tree" commit -m "Archive verified Nervos Lens briefings and public figures through $through"
  git -C "$tree" push origin HEAD:refs/heads/main
  archive pull --ff-only origin main
fi
[[ "$(archive rev-parse HEAD)" == "$(archive ls-remote --exit-code origin refs/heads/main | cut -f1)" ]]
archive log -1 --format='Verified archive on GitHub %H'
node scripts/archive-week.mjs "$repo" "$through" "$report"
exit "$weekly_status"
