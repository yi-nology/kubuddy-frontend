#!/bin/bash
# Kuboard 前端（vue-vben-admin v5.7.0 单仓）构建 + 部署唯一入口。
#
# 纪律（同旧版 deploy_fe.sh，ISSUE-020）：
#   - set -euo pipefail ⇒ 构建失败**绝不**部署旧产物；
#   - 部署前跑类型门（vue-tsc）；
#   - 产物来源固定：apps/web-ele/dist。
#
# 用法: tools/deploy_fe.sh [--fast]
#   --fast  跳过类型门（仅 vite 构建）
set -euo pipefail
cd "$(dirname "$0")/.."

TARGET="${KUBOARD_PUBLIC:-/Users/zhangyi/kuboard/kubuddy/public}"

if [ "${1:-}" != "--fast" ]; then
  echo "==> vue-tsc 类型门"
  pnpm --filter @vben/web-ele typecheck
  echo "==> eslint 静态门"
  pnpm --filter @vben/web-ele lint
  echo "==> 模板组件注册门（<el-xxx> 必须已注册）"
  node tools/kb_ep_registry_check.mjs
  echo "==> 菜单图标注册门（后端菜单 svgicon ⇄ 前端白名单 ⇄ 打包文件 三方对账）"
  node tools/kb_icon_registry_check.mjs
  echo "==> 离线图标门（禁止走 iconify CDN 的图标字符串）"
  node tools/kb_icon_offline_check.mjs
fi

echo "==> vite build（turbo）"
pnpm build:ele

echo "==> 部署 apps/web-ele/dist → ${TARGET}"
rm -rf "${TARGET}"
cp -R apps/web-ele/dist "${TARGET}"

echo "DEPLOY_OK $(date '+%H:%M:%S')"
