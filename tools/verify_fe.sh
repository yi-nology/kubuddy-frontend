#!/bin/bash
# KuBuddy 控制台前端**一条可复跑的验收门禁**。
#
# 纪律：
#   - set -euo pipefail ⇒ 任一门禁红 ⇒ 整体红，不吞错；
#   - **顺序不可换**：浏览器探针（登录 + 大量请求）必须先跑完，
#     再跑 819 契约 / 168 API 差分（它们会登录并复位登录锁），
#     否则并发登录同账号 ⇒ 探针出现空页 / 401（第二轮探针 322/325 空白的教训）。
#   - 只做**验收**，不部署；部署仍走 tools/deploy_fe.sh（唯一入口）。
#
# 用法:
#   tools/verify_fe.sh                # 全量
#   tools/verify_fe.sh --quick        # 跳过 325 页全量探针（只跑快速门）
#   tools/verify_fe.sh --no-diff      # 跳过 168 API 差分（需原版 19080 在跑）
set -uo pipefail
cd "$(dirname "$0")/.."

BASE="${KB_BASE:-http://127.0.0.1:19090}"
ORIG="${KB_ORIG:-http://127.0.0.1:19080}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORKSPACE="${KUBUDDY_WORKSPACE:-$(cd "${REPO_ROOT}/.." && pwd)}"
SERVICE_DIR="${KUBUDDY_SERVICE_DIR:-${WORKSPACE}/kubuddy-service}"
PUBLIC="${KUBUDDY_PUBLIC:-${KUBOARD_PUBLIC:-${SERVICE_DIR}/public}}"
GO_DIR="${KUBUDDY_GO_DIR:-${SERVICE_DIR}}"
ROUTE_FILE="${KB_ROUTE_FILE:-/tmp/kb_routes.txt}"
QUICK=0
DIFF=1
for a in "$@"; do
  case "${a}" in
    --quick) QUICK=1 ;;
    --no-diff) DIFF=0 ;;
  esac
done

FAILED=()
STEP=0

run() {  # run <名称> <命令...>
  STEP=$((STEP + 1))
  local name="$1"; shift
  echo ""
  echo "=============================================================================="
  echo "[步骤 ${STEP}] ${name}"
  echo "=============================================================================="
  if "$@"; then
    echo "--- PASS: ${name}"
  else
    echo "--- FAIL: ${name}"
    FAILED+=("${name}")
  fi
}

# ---------- 1. 静态门 ----------
run "vue-tsc 类型门" pnpm --filter @kubuddy/web-ele typecheck
run "eslint 静态门（app 源码）" npx eslint apps/web-ele/src --no-error-on-unmatched-pattern
run "模板组件注册门（<el-xxx> 必须已注册）" node tools/kb_ep_registry_check.mjs
run "菜单图标注册门（菜单 svgicon ⇄ 白名单 ⇄ 打包文件）" node tools/kb_icon_registry_check.mjs
run "离线图标门（禁止 iconify CDN 依赖）" node tools/kb_icon_offline_check.mjs

# ---------- 2. 构建 ----------
run "vite build" pnpm build:ele

# ⚠️ 部署新鲜度对账（2026-11-30 变更 #21，防假绿）：
#   后端服务的是 ${PUBLIC}（kubuddy/public），而门禁只构建不部署
#   ⇒ 源码改了没部署 ⇒ 浏览器步骤测的是**旧资产** ⇒ 门禁照样全绿。
#   ⇒ 构建后强制对账：public 与最新构建的 index.html sha 必须一致。
run "部署新鲜度对账（public ⇄ 最新构建）" node tools/kb_deploy_freshness.mjs --dist apps/web-ele/dist --public "${PUBLIC}"

# ---------- 3. 浏览器门（必须先于 API 差分）----------
if [ "${QUICK}" = "0" ]; then
  # ⚠️ 路由清单必须来自**实时菜单**（2026-11-30 变更 #17）：
  #   静态快照会随「集群重导入（uid 变）」与「CRD 增删」失效 ⇒
  #   实测 11-28 的那份快照里 26 个 /k8s/cr/** 页指向**集群根本没装的 CRD**
  #   （apiserver 对 cilium.io/v2beta1/ciliumendpoints 直接 404）⇒ 探针整轮假红。
  #   前端的动态路由表本来就来自菜单 ⇒ 清单也必须来自菜单。
  if python3 "${GO_DIR}/tools/probe/probe_menu_routes.py" --base "${BASE}" --out "${ROUTE_FILE}"; then
    ROUTES="$(tr '\n' ',' < "${ROUTE_FILE}" | sed 's/,$//')"
    run "路由可达性探针（实时菜单清单）" node tools/kb_route_probe.mjs --base "${BASE}" --routes "${ROUTES}"
  else
    echo "--- FAIL: 路由清单刷新（实时菜单）失败 ⇒ 跳过路由探针"
    FAILED+=("路由清单刷新（实时菜单）")
  fi
fi
run "登录页对拍门（品牌/表单/按钮/无模板广告语/不加载表单引擎）" node tools/kb_login_check.mjs --base "${BASE}"
run "壳层活体检查（铃铛/浮层/集群选择器/未解析组件）" node tools/kb_shell_check.mjs --base "${BASE}"
run "分页器口径检查（总数/行数/空单元格/可见行）" node tools/kb_pager_check.mjs
run "翻页语义检查（客户端切片 + 服务端 pageNum）" node tools/kb_pager_paging.mjs

# ---------- 3.4 导入/导出 K8S 对象 功能门（非破坏路径）----------
# ⚠️ 语义对拍只看得见「页面长什么样」，看不见「流程走不走得通」：
#   本轮就靠这个门抓出两个真 bug ——
#     ① 导出页第 1 步「下一步」恒 disabled（canNext 误把第 2 步才有的对象类别算进去）
#        ⇒ **导出页完全不可用**；
#     ② 进入第 2 步时清单按「零类别」拉取，勾类别不刷新 ⇒ 恒显「共 0 个待导出的对象」
#        （集群里明明有 4 个工作负载）。
#   本门只走**非破坏路径**（解析 YAML / 列清单 / 对账行数），**绝不点「确 定」**。
run "导入/导出 K8S 对象 功能门（解析+列清单+行数对账，不写集群）" node tools/kb_import_export_check.mjs --base "${BASE}"

# ---------- 3.5 页面语义对拍（棘轮；需原版在跑）----------
# ⚠️ 这一步补的是「页面能打开 ≠ 语义对」的盲区：
#   ISSUE-093（调整镜像版本页做成平台版本页）、ISSUE-094（导入/导出 K8S 对象
#   两页做成别的页）都是**页面能打开、旧门禁全绿**的情况下漏网的。
#   判据（棘轮）：基线内任一页的语义覆盖率**不得回退**；
#   基线外的新页面若覆盖率 < 0.5 ⇒ 红（防止新增缺口无人发现）。
#   需要原版在跑；原版不可达时**显式跳过**（不冒充通过）。
if [ "${DIFF}" = "1" ]; then
  run "页面语义对拍（棘轮：覆盖率不得回退）" node tools/kb_page_semantics.mjs --orig "${ORIG}" --repl "${BASE}" --baseline tools/kb_semantics_baseline.json --quiet
else
  echo "--- SKIP: 页面语义对拍（--no-diff，需要原版在跑）"
fi

# ---------- 4. 契约与差分（HTTP，最后跑）----------
run "819 SPA 契约采集" python3 "${GO_DIR}/tools/probe/probe_spa_contract.py" "${BASE}" /tmp/spa_verify.json
if [ "${DIFF}" = "1" ]; then
  run "819 SPA 契约对拍（对原版 ${ORIG}）" python3 "${GO_DIR}/tools/probe/probe_spa_contract.py" "${ORIG}" "${GO_DIR}/tools/probe/golden/spa-golden-orig.json" "${BASE}" /tmp/spa_verify.json --compare
  run "168 路 API 差分（对原版）" bash "${GO_DIR}/tools/diff.sh"
else
  echo "--- SKIP: API 差分（--no-diff）"
fi

echo ""
echo "=============================================================================="
if [ "${#FAILED[@]}" -eq 0 ]; then
  echo "VERIFY_ALL_GREEN（步骤 ${STEP}）"
  exit 0
fi
echo "VERIFY_FAILED: ${#FAILED[@]} 个门禁红："
for f in "${FAILED[@]}"; do echo "  - ${f}"; done
exit 1
