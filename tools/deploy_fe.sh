#!/bin/bash
# KuBuddy 控制台前端构建 + 部署唯一入口。
#
# 纪律（沿用原 deploy_fe.sh，ISSUE-020）：
#   - set -euo pipefail ⇒ 构建失败**绝不**部署旧产物；
#   - 部署前跑类型门（vue-tsc）；
#   - 产物来源固定：apps/web-ele/dist。
#
# 拆仓后路径不再写死 —— 按「工作区目录 → 三仓兄弟布局」推导，可用环境变量覆盖：
#   KUBUDDY_WORKSPACE    工作区根（默认：本仓的上一级目录）
#   KUBUDDY_SERVICE_DIR  服务端仓目录（默认：${WORKSPACE}/kubuddy-service）
#   KUBUDDY_PUBLIC       前端产物投递目录（默认：${SERVICE_DIR}/public）
#   KUBOARD_PUBLIC       旧变量名，仍兼容
#
# 用法: tools/deploy_fe.sh [--fast]
#   --fast  跳过类型门（仅 vite 构建）
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "${REPO_ROOT}"

WORKSPACE="${KUBUDDY_WORKSPACE:-$(cd "${REPO_ROOT}/.." && pwd)}"
SERVICE_DIR="${KUBUDDY_SERVICE_DIR:-${WORKSPACE}/kubuddy-service}"
TARGET="${KUBUDDY_PUBLIC:-${KUBOARD_PUBLIC:-${SERVICE_DIR}/public}}"

if [ "${1:-}" != "--fast" ]; then
  echo "==> vue-tsc 类型门"
  pnpm --filter @kubuddy/web-ele typecheck
  echo "==> eslint 静态门"
  pnpm --filter @kubuddy/web-ele lint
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
echo "    （工作区：${WORKSPACE}｜服务端仓：${SERVICE_DIR}）"
rm -rf "${TARGET}"
cp -R apps/web-ele/dist "${TARGET}"

echo "DEPLOY_OK $(date '+%H:%M:%S')"
