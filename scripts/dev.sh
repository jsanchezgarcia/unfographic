#!/bin/sh
set -e
cd "$(dirname "$0")/.."
if [ -n "$OPENROUTER_API_KEY" ] && [ ! -f .dev.vars ]; then
  printf 'MODEL_API_KEY=%s\nPUBLIC=yes\n' "$OPENROUTER_API_KEY" > .dev.vars
fi
mkdir -p dist
pnpm exec wrangler dev --port 8787 --ip 127.0.0.1 &
trap 'kill $!' EXIT
pnpm exec vite --host 127.0.0.1 --port "${PORT:-5173}"
