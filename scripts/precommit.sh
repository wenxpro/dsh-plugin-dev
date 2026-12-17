#!/bin/sh
# DSH 插件开发模板的提交前自检（与 CI verify.yml 步骤一致）。
#
#   sh scripts/precommit.sh           # 缺依赖时自动 npm ci，否则复用现有 node_modules
#   sh scripts/precommit.sh --clean   # 强制删除 node_modules 后重新 npm ci
set -eu

cd "$(dirname "$0")/.."

CLEAN=0
for arg in "$@"; do
  case "$arg" in
    --clean) CLEAN=1 ;;
    *) echo "未知参数：$arg" >&2; exit 2 ;;
  esac
done

SERVER_DIR=template/packages/dsh-plugin-demo
CLIENT_TEST=template/packages/dsh-plugin-demo-client/test/client.test.mjs

step() { printf '\n=== %s ===\n' "$1"; }

if [ "$CLEAN" = "1" ] || [ ! -d "$SERVER_DIR/node_modules/@deepseek-ai/schemastery" ]; then
  step "0/4 安装模板服务端依赖（npm ci）"
  if [ "$CLEAN" = "1" ]; then
    rm -rf "$SERVER_DIR/node_modules"
  fi
  (cd "$SERVER_DIR" && npm ci --no-audit --no-fund)
fi

step "1/4 模板包元数据与客户端契约"
node scripts/validate-plugin-packages.mjs template

step "2/4 服务端模板测试"
(cd "$SERVER_DIR" && node --test)

step "3/4 客户端 bundle 契约/取数/渲染测试"
node "$CLIENT_TEST"

step "4/4 发布包烟测（npm pack + 解包运行）"
node scripts/smoke-clean-install.mjs template

printf '\n全部通过。\n'
