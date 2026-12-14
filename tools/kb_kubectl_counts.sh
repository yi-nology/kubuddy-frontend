#!/usr/bin/env bash
# 43 集群「实数」采集 —— 页面回归的第二判据源（ISSUE-145 修复，2026-12-14）。
#
# 为什么要有这个脚本：上一轮全量页面回归里，页面上「0 行」与 kubectl 实数比对时，
# 实数本身把 **jobs 记成 0（实际 7 条）** —— 判据的判据坏了，于是
# 「页面 0 行 ∧ 实数 > 0」这种判定会造出**假缺陷**。
#
# 本脚本的处置：
#   1. 每个资源用 `kubectl get <res> -A --no-headers -o custom-columns=:.metadata.name`
#      取行数（不依赖表格标题，避免表头被算成一行）；
#   2. 计数为 0 或命令失败（returncode != 0）时**自动重跑一次**并记录两次的
#      returncode —— 0 行是真的 0 行，还是取数失败，必须能分辨；
#   3. 输出 JSON：{context, namespace, resources:[{resource,count,count2,returncode,confirmed,note}]}
#      其中 confirmed = 两次计数一致（true ⇒ 该数可直接当实数用）。
#
# 用法:
#   CTX=k3s43 bash tools/kb_kubectl_counts.sh [out.json]
#   CTX=k3s43 NS_ARG="" bash tools/kb_kubectl_counts.sh   # 只数当前命名空间
set -uo pipefail

CTX="${CTX:-k3s43}"
OUT="${1:-/tmp/kb-kubectl-counts.json}"
NS_ARG="${NS_ARG:--A}"

RESOURCES="${RESOURCES:-pods deployments replicasets statefulsets daemonsets jobs cronjobs services endpoints configmaps secrets events persistentvolumes persistentvolumeclaims storageclasses nodes namespaces serviceaccounts ingresses networkpolicies roles clusterroles rolebindings clusterrolebindings customresourcedefinitions apiservices validatingadmissionpolicies validatingwebhookconfigurations mutatingwebhookconfigurations horizontalpodautoscalers poddisruptionbudgets priorityclasses csidrivers csinodes ingressclasses leases endpointslices controllerrevisions}"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/kb-counts.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

count_once() {   # count_once <resource> <outfile> <errfile> ⇒ 返回 kubectl 的 returncode
  local res="$1" outf="$2" errf="$3" rc
  kubectl --context "$CTX" get "$res" $NS_ARG --no-headers \
    -o custom-columns=NAME:.metadata.name >"$outf" 2>"$errf"
  rc=$?
  return $rc
}

rows_of() { grep -c '[^[:space:]]' "$1" 2>/dev/null || true; }

printf '{"context":"%s","namespace":"%s","generatedAt":"%s","resources":[' \
  "$CTX" "${NS_ARG:--A}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$OUT"

first=1
for res in $RESOURCES; do
  count_once "$res" "$TMP/out" "$TMP/err"
  rc1=$?
  n1="$(rows_of "$TMP/out")"
  err1="$(head -c 160 "$TMP/err" | tr '\n' ' ' | sed 's/"/\\"/g')"

  n2=""
  rc2=""
  confirmed="true"
  note=""

  # 0 行 / 取数失败 ⇒ 复核一次（ISSUE-145 的核心：分清「真的 0」与「没取到」）
  if [ "$rc1" != "0" ] || [ "$n1" = "0" ]; then
    count_once "$res" "$TMP/out2" "$TMP/err2"
    rc2=$?
    n2="$(rows_of "$TMP/out2")"
    err2="$(head -c 160 "$TMP/err2" | tr '\n' ' ' | sed 's/"/\\"/g')"
    if [ "$n1" = "$n2" ]; then
      confirmed="true"
    else
      confirmed="false"
      note="两次计数不一致(n1=$n1 rc1=$rc1 / n2=$n2 rc2=$rc2)"
    fi
    [ -n "$err1" ] && note="$note; stderr1=$err1"
    [ -n "$err2" ] && note="$note; stderr2=$err2"
    if [ "$rc1" != "0" ] && [ "$rc2" != "0" ]; then
      note="$note; 两次都取数失败 ⇒ 该资源实数不可信，不得据此判页面缺陷"
    fi
  fi

  [ $first -eq 0 ] && printf ',' >>"$OUT"
  first=0
  if [ -n "$n2" ]; then
    printf '{"resource":"%s","count":%s,"count2":%s,"returncode":%s,"returncode2":%s,"confirmed":%s,"note":"%s"}' \
      "$res" "$n1" "$n2" "$rc1" "$rc2" "$confirmed" "$note" >>"$OUT"
  else
    printf '{"resource":"%s","count":%s,"returncode":%s,"confirmed":%s,"note":"%s"}' \
      "$res" "$n1" "$rc1" "$confirmed" "$note" >>"$OUT"
  fi
  printf '  %-32s count=%-6s rc=%s\n' "$res" "$n1" "$rc1"
done

printf ']}\n' >>"$OUT"
echo "报告: $OUT"
