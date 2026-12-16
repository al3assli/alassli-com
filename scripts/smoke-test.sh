#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-https://www.alassli.com}"

check() {
  local path="$1"
  local expect="${2:-200}"
  local code
  code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 20 "${BASE_URL}${path}")
  printf '%-28s %s\n' "$path" "$code"
  [[ "$code" == "$expect" ]]
}

echo "Smoke test: $BASE_URL"
check "/" 200
check "/store.html" 200
check "/store/" 200
check "/shop/" 200
check "/dashboard/" 200
check "/styles.css" 200
check "/main.js" 200
check "/terminal.js" 200
check "/robots.txt" 200
check "/sitemap.xml" 200
# /shop (no slash) may redirect depending on server; accept 200/301
code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 20 "${BASE_URL}/shop")
printf '%-28s %s\n' "/shop" "$code"
[[ "$code" == "200" || "$code" == "301" || "$code" == "302" ]]
echo "OK"
