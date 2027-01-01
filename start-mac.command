#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 24以上が必要です。https://nodejs.org/ から入れてください。"
  exit 1
fi
exec node server/start.mjs
