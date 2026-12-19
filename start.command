#!/bin/sh
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
runtime="./dist/mac-runtime/bin/node"
if [ "$(uname -m)" = arm64 ] && [ -f "$runtime" ]; then
  if [ ! -x "$runtime" ]; then chmod u+x "$runtime" || exit 1; fi
  exec "$runtime" launch.mjs
fi
if command -v node >/dev/null 2>&1; then exec node launch.mjs; fi
echo "需要 Apple Silicon 运行环境，或本机安装 Node.js 24。"
exit 1
