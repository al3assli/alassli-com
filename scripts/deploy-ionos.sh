#!/usr/bin/env bash
# Safe manual deploy wrapper (Mac -> IONOS static webspace).
# - Does NOT upload .env / secrets / node_modules.
# - Uses the existing ./deploy.sh for the proven static rsync path.
# - Confirm the actual IONOS product/runtime before adding SSR/API deploy steps.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BRANCH="${DEPLOY_BRANCH:-main}"
SKIP_TESTS="${SKIP_TESTS:-0}"

echo "== deploy preflight =="
echo "branch:   $(git rev-parse --abbrev-ref HEAD)"
echo "commit:   $(git rev-parse --short HEAD)"
echo "remote:   $(git remote get-url origin 2>/dev/null || echo 'none')"

if [[ "$(git rev-parse --abbrev-ref HEAD)" != "$BRANCH" ]]; then
  echo "Refusing: current branch is not '$BRANCH' (set DEPLOY_BRANCH to override)." >&2
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Refusing: working tree is not clean. Commit/stash first (or handle intentionally)." >&2
  git status --short
  exit 1
fi

if [[ "$SKIP_TESTS" != "1" && -f apps/web/package.json ]]; then
  echo "== web checks (apps/web) =="
  if [[ -f apps/web/package-lock.json ]]; then
    (cd apps/web && npm ci)
  else
    echo "No apps/web/package-lock.json; skipping npm install (install deps intentionally before deploy)."
  fi
  (cd apps/web && npm run lint --if-present)
  (cd apps/web && npm run typecheck --if-present)
  (cd apps/web && npm run test --if-present)
  (cd apps/web && npm run build --if-present)
fi

echo "== deploy static site (legacy/root) =="
./deploy.sh

echo "== smoke test =="
bash scripts/smoke-test.sh

echo "== deployed =="
echo "commit: $(git rev-parse HEAD)"
