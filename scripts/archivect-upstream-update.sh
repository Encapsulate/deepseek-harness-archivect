#!/usr/bin/env bash
set -euo pipefail

# Safe upstream-audit helper for the Archivect custom Harness branch.
# It snapshots local work before comparing upstream. It never merges, rebases,
# resets, overwrites source, restarts services, or changes the live app.

repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root"

remote=${DSH_UPSTREAM_REMOTE:-origin}
branch=${DSH_UPSTREAM_BRANCH:-master}
do_fetch=0
for arg in "$@"; do
  case "$arg" in
    --fetch) do_fetch=1 ;;
    --help|-h)
      printf '%s\n' "Usage: $0 [--fetch]" "  --fetch  refresh $remote/$branch before auditing (bounded to 90s)"
      exit 0
      ;;
    *) printf 'unknown option: %s\n' "$arg" >&2; exit 2 ;;
  esac
done

stamp=$(date +%Y%m%d-%H%M%S)
backup_root=${DSH_UPDATE_BACKUP_ROOT:-${XDG_STATE_HOME:-$HOME/.local/state}/deepseek-harness-updates}
backup="$backup_root/$stamp"
mkdir -p "$backup"

git rev-parse HEAD > "$backup/current-head"
git status --short > "$backup/status"
git diff --binary > "$backup/tracked-worktree.patch"
git ls-files --others --exclude-standard -z > "$backup/untracked.list"
if [ -s "$backup/untracked.list" ]; then
  tar --null --files-from="$backup/untracked.list" --create --file="$backup/untracked.tar" --
fi

if [ "$do_fetch" -eq 1 ]; then
  if ! timeout 90 git fetch --no-tags "$remote" "$branch:refs/remotes/$remote/$branch"; then
    printf '%s\n' "Upstream fetch did not complete; local source and service were not changed." >&2
    printf 'Backup: %s\n' "$backup" >&2
    exit 3
  fi
fi

upstream="refs/remotes/$remote/$branch"
if ! git rev-parse --verify "$upstream" >/dev/null 2>&1; then
  printf '%s\n' "No $remote/$branch ref is available. Re-run with --fetch." >&2
  printf 'Backup: %s\n' "$backup" >&2
  exit 4
fi

printf 'Backup: %s\n' "$backup"
printf 'Current: %s\n' "$(git rev-parse --short HEAD)"
printf 'Upstream: %s (%s)\n' "$(git rev-parse --short "$upstream")" "$(git log -1 --format='%s' "$upstream")"
printf 'Divergence (current upstream): '
git rev-list --left-right --count HEAD..."$upstream"
printf '%s\n' 'High-risk custom zones changed upstream:'
git diff --name-only HEAD.."$upstream" -- \
  packages/client/ui-model-selection \
  packages/compaction \
  cordis.patch.yml \
  profiles \
  | sed -n '1,120p'
printf '%s\n' 'No merge or service restart was performed.'
