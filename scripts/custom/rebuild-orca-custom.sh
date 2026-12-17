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
SCRIPT_SUBJECT='custom: add Orca Custom rebuild script'
IMAGE=${ORCA_CUSTOM_IMAGE:-/Volumes/zwl/orca-custom/build.sparseimage}
BUILD_ROOT=${ORCA_CUSTOM_BUILD_ROOT:-/Volumes/orca-custom-build}
WORKTREE=${ORCA_CUSTOM_WORKTREE:-$BUILD_ROOT/orca}
OUTPUT_DIR=${ORCA_CUSTOM_OUTPUT_DIR:-/Volumes/zwl/orca-custom}
MIN_SYSTEM_FREE_KIB=$((2 * 1024 * 1024))

die() { echo "rebuild-orca-custom: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }

check_system_disk() {
  local free
  free=$(df -k / | awk 'NR==2 {print $4}')
  if (( free < MIN_SYSTEM_FREE_KIB )); then
    die "system disk has $((free / 1024)) MiB free (< 2 GiB); stopping before $1"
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

if [[ ! -d $BUILD_ROOT ]]; then
  step "attach build image $IMAGE"
  hdiutil attach -nobrowse "$IMAGE" >/dev/null
fi
[[ -d $WORKTREE/.git || -f $WORKTREE/.git ]] || die "no worktree at $WORKTREE (git worktree add $WORKTREE $BRANCH)"
cd "$WORKTREE"
[[ -z $(git status --porcelain --untracked-files=no) ]] || die "worktree $WORKTREE has uncommitted changes"

export TMPDIR=$BUILD_ROOT/tmp
export ELECTRON_CACHE=$BUILD_ROOT/cache/electron
export electron_config_cache=$BUILD_ROOT/cache/electron
export ELECTRON_BUILDER_CACHE=$BUILD_ROOT/cache/electron-builder
export npm_config_cache=$BUILD_ROOT/cache/npm
export XDG_CACHE_HOME=$BUILD_ROOT/cache/xdg
export CARGO_HOME=$BUILD_ROOT/cargo-home
export PATH="$HOME/.cargo/bin:$PATH"
mkdir -p "$TMPDIR" "$ELECTRON_CACHE" "$ELECTRON_BUILDER_CACHE" "$npm_config_cache" "$XDG_CACHE_HOME" "$CARGO_HOME"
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
SCRIPT=$(git log "$OLD" --format=%H --grep="^$SCRIPT_SUBJECT\$" -1)
[[ -n $IDENTITY ]] || die "no '$IDENTITY_SUBJECT' commit on $BRANCH"
[[ -n $SCRIPT ]] || die "no '$SCRIPT_SUBJECT' commit on $BRANCH"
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
for commit in "$IDENTITY" "$SCRIPT"; do
  if ! git cherry-pick "$commit" >/dev/null; then
    git cherry-pick --abort
    git checkout --quiet "$BRANCH"
    die "cherry-pick of $(git log -1 --format=%s "$commit") conflicts; nothing was changed on $BRANCH"
  fi
done
NEW=$(git rev-parse HEAD)
git checkout --quiet -B "$BRANCH" "$NEW"
echo "$BRANCH: $OLD -> $NEW"

[[ $SKIP_BUILD == 1 ]] && exit 0

check_system_disk "install"
step "install dependencies"
pnpm install --frozen-lockfile --store-dir "$BUILD_ROOT/pnpm-store"

check_system_disk "build"
step "typecheck, build renderer/main, native helpers"
pnpm run build
pnpm run build:cli
pnpm run ensure:electron-runtime

check_system_disk "package"
step "package Orca Custom.app (arm64, unpacked)"
VERSION=$(node -p "require('./package.json').version")
COMMIT=$(git rev-parse --short=12 HEAD)
ORCA_BUILD_COMMIT=$COMMIT ORCA_LOCAL_BUILD_VERSION="$VERSION-custom.$COMMIT" CSC_IDENTITY_AUTO_DISCOVERY=false \
  pnpm exec electron-builder --config config/electron-builder.config.cjs --mac dir --arm64
APP="$WORKTREE/dist/mac-arm64/Orca Custom.app"
[[ -d $APP ]] || die "missing $APP"
if ! codesign --verify --strict "$APP" 2>/dev/null; then
  codesign --force --sign - --entitlements resources/build/entitlements.mac.plist "$APP"
fi
codesign --verify --strict "$APP"

step "publish to $OUTPUT_DIR"
mkdir -p "$OUTPUT_DIR"
rm -f "$OUTPUT_DIR/Orca Custom.zip"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$OUTPUT_DIR/Orca Custom.zip"
echo "app: $APP"
echo "zip: $OUTPUT_DIR/Orca Custom.zip"

if [[ $PUSH == 1 ]]; then
  step "push $BRANCH"
  # Lease on the tip this run started from, so a push made elsewhere since then is never overwritten.
  git push --force-with-lease="refs/heads/$BRANCH:$OLD" origin "$BRANCH:refs/heads/$BRANCH"
fi
