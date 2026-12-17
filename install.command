#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  printf '\n  ❌  安装未完成\n  请先安装 Node.js 22.18 或更高版本及 npm，再重新打开此文件。\n\n' >&2
  exit 1
fi
exec node scripts/setup.mjs "$@"
