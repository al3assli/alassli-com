#!/usr/bin/env bash
set -euo pipefail

if find . -type f \( -name '*.env' -o -name '*.env.local' \) -not -path './node_modules/*' | grep -q .; then
  echo 'Secret environment files must not be committed.' >&2
  exit 1
fi

if find . -path './src/*' -type f \( -name '*.html' -o -name '*.tsx' -o -name '*.jsx' \) | grep -q .; then
  echo 'UI source files are outside the requested scope.' >&2
  exit 1
fi

npm test
npm run check
printf 'backend-only verification passed\n'
