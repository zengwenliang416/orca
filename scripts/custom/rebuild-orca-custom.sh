#!/usr/bin/env bash
# Rebuild "Orca Custom": an official release tag + open upstream PRs + the local identity commit.
# Usage: scripts/custom/rebuild-orca-custom.sh <tag> [--push] [--skip-build]
#   <tag>         official release tag, e.g. v1.4.312 ("latest" = newest v* tag on upstream)
#   --push        after a successful build, push custom/orca-custom to origin with --force-with-lease
#   --skip-build  stop after the branch is assembled (no install, no package)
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

BRANCH=${ORCA_CUSTOM_BRANCH:-custom/orca-custom}
IDENTITY_SUBJECT='custom: Orca Custom identity'
# The build tree must sit on APFS: pnpm links and Orca's profile state need hard links, which exFAT lacks.
BUILD_ROOT=${ORCA_CUSTOM_BUILD_ROOT:-$HOME/orca-custom-build}
WORKTREE=${ORCA_CUSTOM_WORKTREE:-$BUILD_ROOT/orca}
OUTPUT_DIR=${ORCA_CUSTOM_OUTPUT_DIR:-/Volumes/zwl/orca-custom}
MIN_SYSTEM_FREE_KIB=$((15 * 1024 * 1024))
# The default stable rustc can be too old for the helpers' crates; a pinned toolchain is installed beside it.
RUST_TOOLCHAIN=${ORCA_CUSTOM_RUST_TOOLCHAIN:-1.100.1}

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
for arg in "$@"; do
  case $arg in
    --push) PUSH=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    *) die "unknown argument: $arg" ;;
  esac
done
[[ -n $TAG ]] || die "usage: $0 <tag|latest> [--push] [--skip-build]"

[[ -d $WORKTREE/.git || -f $WORKTREE/.git ]] || die "no worktree at $WORKTREE (git worktree add $WORKTREE $BRANCH)"
cd "$WORKTREE"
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
if ! git cherry-pick "$IDENTITY^..$OLD" >/dev/null; then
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
step "package Orca Custom.app (arm64, unpacked, ad-hoc signed)"
COMMIT=$(git rev-parse --short=12 HEAD)
rm -rf "$WORKTREE/dist/mac-arm64"
# Ship the release's own version: a "-custom" prerelease suffix would sort below that release in daemon,
# orcad and update-policy comparisons. The commit stays visible through ORCA_BUILD_COMMIT.
ORCA_BUILD_COMMIT=$COMMIT \
  low node_modules/.bin/electron-builder --config config/electron-builder.config.cjs --mac dir --arm64 -c.mac.identity=-
APP="$WORKTREE/dist/mac-arm64/Orca Custom.app"
[[ -d $APP ]] || die "missing $APP"
codesign --verify --deep --strict "$APP"

step "publish to $OUTPUT_DIR"
mkdir -p "$OUTPUT_DIR"
rm -rf "$OUTPUT_DIR/Orca Custom.app"
ditto "$APP" "$OUTPUT_DIR/Orca Custom.app"
codesign --verify --deep --strict "$OUTPUT_DIR/Orca Custom.app"
echo "app: $OUTPUT_DIR/Orca Custom.app"

if [[ $PUSH == 1 ]]; then
  step "push $BRANCH"
  # Lease on the tip this run started from, so a push made elsewhere since then is never overwritten.
  git push --force-with-lease="refs/heads/$BRANCH:$OLD" origin "$BRANCH:refs/heads/$BRANCH"
fi
