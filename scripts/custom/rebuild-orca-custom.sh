#!/usr/bin/env bash
# Rebuild "Orca Custom": an official release tag + open upstream PRs + the local identity commit.
# Usage: scripts/custom/rebuild-orca-custom.sh <tag> [--push] [--skip-build | --plan-publish]
#   <tag>           official release tag, e.g. v1.4.312 ("latest" = newest v* tag on upstream)
#   --push          after a successful build, push custom/orca-custom to origin with --force-with-lease
#   --skip-build    stop after the branch is assembled (no install, no package)
#   --plan-publish  touch nothing: print where the current HEAD's build would be published and the replace steps
# Each build is published to a new folder, never over the installed app: the running terminal daemon
# executes code from inside the installed bundle, so replacing it is a manual step done with no live sessions.
# Stops with a non-zero exit on any merge conflict that has no recorded (rerere) resolution.

set -euo pipefail

# One line per upstream PR; delete a line once the PR is merged upstream and released.
PRS=(
  70022 # themes: chat composer caret and focus edge
  70021 # pet perches on the chat composer
  49949 # move a saved Orca server to another SSH host
  49837 # keep plugin panel tabs on a bot group's page
  44525 # Fleet view
)
# 61812 rides as a local merge (Answer bot items from plugins, yhdhaidong); re-merge by hand to update.
# It sits above the identity commit because our pushed phase A commits conflict with it; listing it here
# would merge it below them and the replay would stop.

BRANCH=${ORCA_CUSTOM_BRANCH:-custom/orca-custom}
IDENTITY_SUBJECT='custom: Orca Custom identity'
# The build tree must sit on APFS: pnpm links and Orca's profile state need hard links, which exFAT lacks.
BUILD_ROOT=${ORCA_CUSTOM_BUILD_ROOT:-$HOME/orca-custom-build}
WORKTREE=${ORCA_CUSTOM_WORKTREE:-$BUILD_ROOT/orca}
OUTPUT_DIR=${ORCA_CUSTOM_OUTPUT_DIR:-/Volumes/zwl/orca-custom}
# Earlier names of the installed bundle; the replace steps move these aside too.
PREVIOUS_INSTALLED_APPS=('/Applications/Orca Custom.app')
MIN_SYSTEM_FREE_KIB=$((15 * 1024 * 1024))
# The default stable rustc can be too old for the helpers' crates; a pinned toolchain is installed beside it.
RUST_TOOLCHAIN=${ORCA_CUSTOM_RUST_TOOLCHAIN:-1.100.1}

LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

die() { echo "rebuild-orca-custom: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }

check_system_disk() {
  local free
  free=$(df -k / | awk 'NR==2 {print $4}')
  if (( free < MIN_SYSTEM_FREE_KIB )); then
    die "system disk has $((free / 1024)) MiB free (< 15 GiB); stopping before $1"
  fi
}

TAG=${1:-}
shift || true
PUSH=0
SKIP_BUILD=0
PLAN_PUBLISH=0
for arg in "$@"; do
  case $arg in
    --push) PUSH=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    --plan-publish) PLAN_PUBLISH=1 ;;
    *) die "unknown argument: $arg" ;;
  esac
done
[[ -n $TAG ]] || die "usage: $0 <tag|latest> [--push] [--skip-build | --plan-publish]"

# Every bundle path Launch Services knows for this app id, one per line.
registered_copies() {
  "$LSREGISTER" -dump | awk -v id="$APP_ID" '
    /^-{10,}/ { if (found && path != "") print path; path = ""; found = 0 }
    /^path:/ { sub(/^path: */, ""); sub(/ \(0x[0-9a-f]+\)$/, ""); path = $0 }
    /^identifier:/ { if ($2 == id) found = 1 }
    END { if (found && path != "") print path }' | sort -u
}

# Build copies would otherwise show in Launchpad and Spotlight next to the installed app.
unregister_build_copy() {
  # lsregister -u fails (-10814) for a path it never registered, which is normal for a fresh copy.
  if ! registered_copies | grep -qxF "$1"; then
    echo "not registered with Launch Services: $1"
    return
  fi
  "$LSREGISTER" -u "$1"
  if registered_copies | grep -qxF "$1"; then
    die "Launch Services still lists $1 after lsregister -u"
  fi
  echo "unregistered from Launch Services: $1"
}

# A new folder per build: <OUTPUT_DIR>/builds/<tag>-<12-char sha>/<product name>.app.
publish_dest() {
  local commit dest
  commit=$(git rev-parse --short=12 HEAD)
  dest="$OUTPUT_DIR/builds/$TAG-$commit/$APP_BUNDLE"
  case "$dest/" in
    /Applications/* | /System/Volumes/Data/Applications/*) die "refusing to publish into /Applications: $dest" ;;
  esac
  [[ $dest != "$INSTALLED_APP" ]] || die "refusing to publish over $INSTALLED_APP"
  echo "$dest"
}

print_replace_steps() {
  local dest=$1 stamp old
  stamp=$(date +%Y%m%d-%H%M%S)
  cat <<STEPS

== to install this build (manual; this script never touches /Applications)
The running terminal daemon executes code from inside the installed bundle, so replace it only when no
session needs to survive: quit the app (Cmd+Q) with no sessions you need, or right after a reboot.
  1. Quit the app, then check that nothing still runs from an old bundle. The terminal daemon keeps
     running after Cmd+Q; if this lists anything, sessions are still live, so stop here:
STEPS
  for old in "$INSTALLED_APP" "${PREVIOUS_INSTALLED_APPS[@]}"; do
    echo "       pgrep -fl \"$old/\" || echo \"nothing running from $old\""
  done
  cat <<STEPS
  2. Move every old bundle aside (ditto merges into an existing bundle, and stale files break its signature;
     an old name left in /Applications keeps showing in Launchpad and Spotlight), then copy the new one in:
STEPS
  for old in "$INSTALLED_APP" "${PREVIOUS_INSTALLED_APPS[@]}"; do
    echo "       [ -e \"$old\" ] && mv \"$old\" \"\$HOME/.Trash/$(basename "$old" .app) $stamp.app\""
  done
  cat <<STEPS
       ditto "$dest" "$INSTALLED_APP"
       codesign --verify --deep --strict "$INSTALLED_APP"
  3. Open $APP_NAME. Expect the Keychain prompt for "orca Safe Storage" again (new ad-hoc signature); choose Always Allow.
     userData stays ~/Library/Application Support/orca: it comes from package.json's name, not the bundle name.
STEPS
}

[[ -d $WORKTREE/.git || -f $WORKTREE/.git ]] || die "no worktree at $WORKTREE (git worktree add $WORKTREE $BRANCH)"
cd "$WORKTREE"
APP_ID=$(node -p "require('./config/electron-builder.config.cjs').appId")
# One source for the display name: the builder config reads the same file.
APP_NAME=$(node -p "require('./config/orca-custom-identity.json').productName")
APP_BUNDLE="$APP_NAME.app"
INSTALLED_APP="/Applications/$APP_BUNDLE"

if [[ $PLAN_PUBLISH == 1 ]]; then
  if [[ $TAG == latest ]]; then
    TAG=$(git tag -l 'v*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1)
  fi
  DEST=$(publish_dest)
  echo "HEAD:        $(git rev-parse HEAD)"
  echo "build from:  $WORKTREE/dist/mac-arm64/$APP_BUNDLE"
  echo "publish to:  $DEST"
  if [[ -e $DEST ]]; then
    echo "status:      already published; a real run would stop instead of overwriting it"
  else
    echo "status:      new folder; a real run would create it with ditto"
  fi
  print_replace_steps "$DEST"
  exit 0
fi
[[ -z $(git status --porcelain --untracked-files=no) ]] || die "worktree $WORKTREE has uncommitted changes"

export TMPDIR=$BUILD_ROOT/tmp
export ELECTRON_CACHE=$BUILD_ROOT/cache/electron
export electron_config_cache=$BUILD_ROOT/cache/electron
export ELECTRON_BUILDER_CACHE=$BUILD_ROOT/cache/electron-builder
export npm_config_cache=$BUILD_ROOT/cache/npm
export PATH="$HOME/.cargo/bin:$PATH"
export RUSTUP_TOOLCHAIN=$RUST_TOOLCHAIN
export CARGO_BUILD_JOBS=2 MAKEFLAGS=-j2 JOBS=2 npm_config_jobs=2
# @electron/get only honors the shell proxy through global-agent.
export ELECTRON_GET_USE_PROXY=1 GLOBAL_AGENT_HTTPS_PROXY=${HTTPS_PROXY:-${https_proxy:-}}
mkdir -p "$TMPDIR" "$ELECTRON_CACHE" "$ELECTRON_BUILDER_CACHE" "$npm_config_cache"
# Outer Orca sessions leak ORCA_* into child builds and change their behavior.
while IFS= read -r name; do unset "$name"; done < <(env | grep -oE '^(ORCA_[A-Z0-9_]+|CLAUDE_CODE_SESSION[A-Z0-9_]*|CODEX_THREAD_ID)=' | tr -d '=')

check_system_disk "fetch"
step "fetch upstream tags and PR heads"
git fetch upstream --tags --quiet
if [[ $TAG == latest ]]; then
  TAG=$(git tag -l 'v*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1)
fi
git rev-parse -q --verify "refs/tags/$TAG" >/dev/null || die "tag $TAG not found"
for pr in "${PRS[@]}"; do
  git fetch upstream "refs/pull/$pr/head:refs/custom-pr/$pr" --force --quiet
done

OLD=$(git rev-parse "refs/heads/$BRANCH")
IDENTITY=$(git log "$OLD" --format=%H --grep="^$IDENTITY_SUBJECT\$" -1)
[[ -n $IDENTITY ]] || die "no '$IDENTITY_SUBJECT' commit on $BRANCH"
echo "base $TAG, previous $BRANCH $OLD"

step "assemble on $TAG"
git -c rerere.enabled=true -c rerere.autoupdate=false checkout --quiet --detach "$TAG"
for pr in "${PRS[@]}"; do
  echo "-- merge #$pr ($(git rev-parse --short "refs/custom-pr/$pr"))"
  if ! git -c rerere.enabled=true -c rerere.autoupdate=false \
    merge --no-ff --no-edit -m "custom: merge upstream PR #$pr" "refs/custom-pr/$pr"; then
    unresolved=$(git diff --name-only --diff-filter=U)
    if [[ -n $unresolved ]] && ! grep -l -E '^(<<<<<<<|>>>>>>>)( |$)' -- $unresolved >/dev/null; then
      echo "   conflicts replayed from a recorded rerere resolution: $unresolved"
      echo "   review: git show HEAD after this run"
      git add -- $unresolved
      git commit --no-edit --quiet
    else
      echo "conflict merging #$pr in:" >&2
      git diff --name-only --diff-filter=U >&2
      git merge --abort
      git checkout --quiet "$BRANCH"
      die "resolve #$pr by hand: on a detached $TAG checkout run git -c rerere.enabled=true merge refs/custom-pr/$pr, fix, git -c rerere.enabled=true commit, then rerun (rerere replays it); nothing was changed on $BRANCH"
    fi
  fi
done
# The identity commit and every local commit after it (this script included) ride on top of the merges.
# One first-parent commit at a time: a merge on that line (a PR carried as a local merge) replays as its change
# against its first parent; -m is given to merge commits only.
replay_failed=0
for commit in $(git rev-list --reverse --first-parent "$IDENTITY^..$OLD"); do
  if [[ $(git rev-list --parents -n 1 "$commit" | wc -w) -gt 2 ]]; then
    git cherry-pick -m 1 "$commit" >/dev/null || replay_failed=1
  else
    git cherry-pick "$commit" >/dev/null || replay_failed=1
  fi
  [[ $replay_failed == 0 ]] || break
done
if [[ $replay_failed == 1 ]]; then
  git cherry-pick --abort
  git checkout --quiet "$BRANCH"
  die "replaying the local commits $IDENTITY^..$OLD conflicts; nothing was changed on $BRANCH"
fi
NEW=$(git rev-parse HEAD)
git checkout --quiet -B "$BRANCH" "$NEW"
echo "$BRANCH: $OLD -> $NEW"

[[ $SKIP_BUILD == 1 ]] && exit 0

# Background QoS (taskpolicy -b) stalls vitest's bun child, so heavy steps run at utility QoS.
low() { nice -n 19 taskpolicy -c utility "$@"; }

check_system_disk "install"
step "install dependencies"
low pnpm install --frozen-lockfile --prefer-offline --child-concurrency=2
low pnpm -C mobile install --frozen-lockfile --prefer-offline --child-concurrency=2
rustup toolchain list | grep -q "^$RUST_TOOLCHAIN" || rustup toolchain install "$RUST_TOOLCHAIN" --profile minimal --no-self-update

check_system_disk "build"
step "typecheck and build"
low pnpm run typecheck
low pnpm run build:desktop:assets
low pnpm run build:native

check_system_disk "package"
step "package $APP_BUNDLE (arm64, unpacked, ad-hoc signed)"
COMMIT=$(git rev-parse --short=12 HEAD)
rm -rf "$WORKTREE/dist/mac-arm64"
# Ship the release's own version: a "-custom" prerelease suffix would sort below that release in daemon,
# orcad and update-policy comparisons. The commit stays visible through ORCA_BUILD_COMMIT.
ORCA_BUILD_COMMIT=$COMMIT \
  low node_modules/.bin/electron-builder --config config/electron-builder.config.cjs --mac dir --arm64 -c.mac.identity=-
APP="$WORKTREE/dist/mac-arm64/$APP_BUNDLE"
[[ -d $APP ]] || die "missing $APP"
codesign --verify --deep --strict "$APP"
unregister_build_copy "$APP"

DEST=$(publish_dest)
step "publish to $DEST"
[[ ! -e $DEST ]] || die "$DEST already exists; not overwriting a published build"
mkdir -p "$(dirname "$DEST")"
ditto "$APP" "$DEST"
codesign --verify --deep --strict "$DEST"
unregister_build_copy "$DEST"
echo "app: $DEST"
echo "Launch Services copies of $APP_ID (only /Applications should be listed):"
while IFS= read -r copy; do
  case $copy in
    /Applications/*) echo "  $copy" ;;
    *) echo "  $copy  <- outside /Applications; remove with: $LSREGISTER -u \"$copy\"" ;;
  esac
done < <(registered_copies)
print_replace_steps "$DEST"

if [[ $PUSH == 1 ]]; then
  step "push $BRANCH"
  # Lease on the tip this run started from, so a push made elsewhere since then is never overwritten.
  git push --force-with-lease="refs/heads/$BRANCH:$OLD" origin "$BRANCH:refs/heads/$BRANCH"
fi
