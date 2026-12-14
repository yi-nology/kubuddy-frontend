<script setup lang="ts">
/**
 * 导出 CSV 对话框（对齐原版 v4.3.7.1 / v4.3.7.2 的 ExportCsvDialog）。
 *
 * ⚠️ 2026-12-13 现网原版活体实测（:30896）—— 本轮按它重做：
 *   · 四个范围 radio 的**值与文案**逐字对齐：
 *     selected =「已选 N 项」/ page =「当前页 N 行」/ filtered =「当前筛选结果」/ all =「全部」；
 *   · 默认选中 **page**（原版默认档）；
 *   · filtered 档带副文案「范围内共 N 行」、all 档带「当前范围内的全部数据（忽略筛选条件）」；
 *   · 导出列默认**全选**，标题行是「已选 M / 共 M」；
 *   · 底部说明「UTF-8 with BOM · RFC 4180 · 数值不带单位后缀」；
 *   · 底部按钮是「取消 / **确认**」（原版没有「行数上限」输入框 ⇒ 本版移除）。
 *
 * 实现差异（有意为之，已记档）：
 *   原版的前两档（已选 / 当前页）是**前端拼 CSV**；复刻端改成**服务端**按 id / 页码切片
 *   （kubuddy-service 的 cluster-cache/export 新增 rowIds / pageNum / pageSize）——
 *   列序与取值仍由服务端白名单投影 ⇒ CSV 内容与原版等价。
 */
import type { ExportColumn, ExportFilters } from '#/api/core/cluster-export';

import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { downloadCsv, exportClusterCacheCsv } from '#/api/core/cluster-export';

import { exportColumnsOf } from '../exportColumns';
import { exportColumnsFromTable } from '../exportColumnsFromTable';
import {
  buildCsvText,
  downloadCsvBlob,
  exportCsvFileName,
  exportCsvValue,
} from '../exportCsv';

defineOptions({ name: 'ExportCsvDialog' });

const props = defineProps<{
  /** API 组（core 组为空串）。 */
  apiGroup: string;
  /** 集群 id（导出范围限定在当前集群）。 */
  clusterId?: string;
  /** 运行时追加的导出列（原版「集群」列不在静态列定义里）。 */
  extraColumns?: { field: string; title: string }[];
  /** 筛选条件（scope=filtered 时下发）。 */
  filters?: ExportFilters;
  modelValue: boolean;
  /** 是否命名空间级资源。 */
  namespaced: boolean;
  /** 当前页码（scope=page 时下发）。 */
  pageNum?: number;
  /** 当前页实际行数（radio 文案「当前页 N 行」）。 */
  pageRowCount?: number;
  /** 每页行数（scope=page 时下发）。 */
  pageSize?: number;
  /** 复数资源名。 */
  resource: string;
  /** 资源中文名（标题用）。 */
  resourceLabel?: string;
  /**
   * 当前页的表格行数据（原版推导导出列时用：取不到值的列算「仅界面展示」）。
   * 行对象是 `toRow()` 的产物（字段名 = 表格列的 field）。
   */
  rows?: Record<string, any>[];
  /** 导出范围（clusterId 或 clusterId/namespace；空 = 授权范围内全部）。 */
  scopes?: string[];
  /** 已选行数（radio 文案「已选 N 项」）。 */
  selectedCount?: number;
  /** 已选行的缓存行 id（scope=selected 时下发）。 */
  selectedIds?: string[];
  /** 已选行的**行对象**（原版前端拼档时从选中行取值）。 */
  selectedRows?: Record<string, any>[];
  /** 范围内总行数（filtered 档副文案「范围内共 N 行」）。 */
  totalCount?: number;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

/** 行数上限（服务端夹到 [1, 10000]）。 */
const DEFAULT_LIMIT = 10_000;

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

/** 导出范围（值与原版 radio 同名）。 */
const scope = ref<'all' | 'filtered' | 'page' | 'selected'>('page');
/** 选中的列 key。 */
const selectedKeys = ref<string[]>([]);
const limit = ref(DEFAULT_LIMIT);
const exporting = ref(false);

/**
 * 该资源的可导出列（原版口径 `ke = Te ?? ze.columns`）：
 *   · 有**专属**列（nodes / pods / deployments）⇒ 用专属列；
 *   · 其余资源 ⇒ 用**表格当前列**（且当前页数据里取不到值的列算「仅界面展示」）。
 */
const tableDerived = computed(() =>
  exportColumnsFromTable(props.resource, props.rows ?? [], props.extraColumns),
);
const dedicated = computed(() =>
  exportColumnsOf(props.apiGroup, props.resource),
);
const columns = computed(() =>
  dedicated.value.length > 0 ? dedicated.value : tableDerived.value.columns,
);
/** 「N 列仅界面展示，不会导出」（原版 csvSkippedColumns）。 */
const skippedCount = computed(() =>
  dedicated.value.length > 0 ? 0 : tableDerived.value.skipped.length,
);
/** 服务端两档是否可用（原版 `server-export-enabled = !!专属列`）。 */
const serverExportEnabled = computed(() => dedicated.value.length > 0);

const title = computed(() =>
  props.resourceLabel ? `导出 CSV · ${props.resourceLabel}` : '导出 CSV',
);

/** 是否可提交（至少选一列）。 */
const canConfirm = computed(
  () => selectedKeys.value.length > 0 && !exporting.value,
);

/** 「已选 N 项」在没勾选时不可用（原版同款：已选 0 项时不导出）。 */
const selectedDisabled = computed(() => (props.selectedCount ?? 0) <= 0);

/** 打开时重置为「全选 + 当前页」（原版默认档 = page）。 */
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    scope.value = 'page';
    selectedKeys.value = columns.value.map((c) => c.key);
    limit.value = DEFAULT_LIMIT;
  },
);

/** 前端拼 CSV 的两档（已选 / 当前页）在原版里不带集群段文件名。 */
function localFileName(): string {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const stamp =
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
    `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `${props.resource}-${stamp}.csv`;
}

/** 发起导出（服务端返回 CSV 流 ⇒ blob 下载 + 响应头提示）。 */
/**
 * 前端拼 CSV（逐字照抄原版 `$t`）。
 *
 * 原版只有「已选 / 当前页」两档走前端拼；「当前筛选结果 / 全部」走服务端。
 * 复刻此前**四档全走服务端** ⇒ 非专属资源（服务端白名单只有 nodes/pods/deployments）
 * 点「确认」直接 400（现网实测）⇒ 这里按原版把前两档改回前端拼。
 *
 * 取值走**原始对象的 prop 路径**（原版 `Ha(row, prop)`）：
 * 原版行对象是 `{data: <K8s obj>}`，复刻这边是 `toRow()` 产物 + `__raw` 原始对象
 * ⇒ 用列的 `rawPath`（相对 `__raw`）取原始值，
 *    所以「创建时间」是 **ISO 串**（`2026-11-12T16:29:47Z`）而非表格上的相对时间。
 */
function exportClientSide(): number {
  const picked = columns.value.filter((c) => selectedKeys.value.includes(c.key));
  const sourceRows =
    scope.value === 'selected'
      ? (props.selectedRows ?? [])
      : (props.rows ?? []);
  if (picked.length === 0 || sourceRows.length === 0) return 0;
  const table: Record<string, any>[] = [];
  for (const row of sourceRows) {
    const raw = (row?.__raw ?? {}) as Record<string, any>;
    table.push(
      Object.fromEntries(
        picked.map((col) => {
          // 「集群」列不在 K8s 对象上（原版取行对象的 clusterName）⇒ 直接用行上的值。
          if (col.key === 'clusterName') {
            return [col.key, row.clusterName ?? row.cluster ?? ''];
          }
          const path = RAW_PATHS[col.key] ?? col.key;
          return [col.key, exportCsvValue(raw, path)];
        }),
      ),
    );
  }
  const headers = picked.map((col) => col.header);
  const body = buildCsvText(
    headers,
    table.map((row) => picked.map((col) => row[col.key])),
  );
  downloadCsvBlob(
    exportCsvFileName(props.resource, ''),
    body,
  );
  return sourceRows.length;
}

/** 各导出列的原始取值路径（相对 `__raw`）。 */
const RAW_PATHS: Record<string, string> = {
  createdAt: 'metadata.creationTimestamp',
  name: 'metadata.name',
  namespace: 'metadata.namespace',
};

async function onConfirm() {
  if (!canConfirm.value) return;
  exporting.value = true;
  try {
    const picked: ExportColumn[] = columns.value
      .filter((c) => selectedKeys.value.includes(c.key))
      .map((c) => ({ header: c.header, key: c.key }));
    // 原版：前两档（已选 / 当前页）前端拼；后两档（当前筛选结果 / 全部）服务端。
    // 专属资源（nodes/pods/deployments）两路都走服务端（保持已验证的逐字节一致）。
    const clientSide =
      (scope.value === 'page' || scope.value === 'selected') &&
      dedicated.value.length === 0;
    if (clientSide) {
      const count = exportClientSide();
      ElMessage.success(`已导出 ${count} 行`);
      visible.value = false;
      return;
    }
    const body: any = {
      apiGroup: props.apiGroup,
      clusterId: props.clusterId,
      columns: picked,
      limit: limit.value,
      namespaced: props.namespaced,
      resource: props.resource,
      scopes: props.scopes,
      filters: scope.value === 'all' ? {} : (props.filters ?? {}),
    };
    if (scope.value === 'page') {
      body.pageNum = props.pageNum ?? 1;
      body.pageSize = props.pageSize ?? props.pageRowCount ?? 20;
    } else if (scope.value === 'selected') {
      body.rowIds = props.selectedIds ?? [];
    }
    const result = await exportClusterCacheCsv(body);
    // 前端拼的两档文件名不带集群段（原版实测：nodes-20261213-092218.csv）。
    if (scope.value === 'page' || scope.value === 'selected') {
      result.fileName = localFileName();
    }
    downloadCsv(result);
    const hints: string[] = [`已导出 ${result.exportedRows} 行`];
    if (result.truncated) {
      hints.push('超出上限已截断');
    }
    if (result.skippedScopes > 0) {
      hints.push(
        `有 ${result.skippedScopes} 个范围因无权限被跳过${result.skippedScopesDetail ? `（${result.skippedScopesDetail}）` : ''}`,
      );
    }
    ElMessage.success(hints.join('；'));
    visible.value = false;
  } catch (error: any) {
    ElMessage.error(`导出失败：${error?.message ?? String(error)}`);
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="title"
    width="560px"
    :close-on-click-modal="false"
  >
    <div class="export-csv">
      <section class="export-csv__section">
        <div class="export-csv__label">导出范围</div>
        <el-radio-group v-model="scope" class="export-csv__scopes">
          <div class="export-csv__scope">
            <el-radio value="selected" :disabled="selectedDisabled">
              已选 {{ selectedCount ?? 0 }} 项
            </el-radio>
          </div>
          <div class="export-csv__scope">
            <el-radio value="page">当前页 {{ pageRowCount ?? 0 }} 行</el-radio>
          </div>
          <!--
            服务端两档（当前筛选结果 / 全部）**只有有专属导出列的资源可用**
            （原版 server-export-enabled = !!专属列 ⇒ nodes / pods / deployments）；
            其余资源这两档锁定，tooltip =「服务端稍后支持」。
          -->
          <div class="export-csv__scope">
            <el-tooltip
              content="服务端稍后支持"
              placement="right"
              :disabled="serverExportEnabled"
            >
              <span class="export-csv__range-locked">
                <el-radio value="filtered" :disabled="!serverExportEnabled">
                  当前筛选结果
                </el-radio>
              </span>
            </el-tooltip>
            <div
              v-if="
                serverExportEnabled &&
                typeof totalCount === 'number' &&
                totalCount >= 0
              "
              class="export-csv__scope-hint"
              data-testid="kb-export-filtered-hint"
            >
              范围内共 {{ totalCount }} 行
            </div>
          </div>
          <div class="export-csv__scope">
            <el-tooltip
              content="服务端稍后支持"
              placement="right"
              :disabled="serverExportEnabled"
            >
              <span class="export-csv__range-locked">
                <el-radio value="all" :disabled="!serverExportEnabled"
                  >全部</el-radio
                >
              </span>
            </el-tooltip>
            <div
              v-if="serverExportEnabled"
              class="export-csv__scope-hint"
              data-testid="kb-export-all-hint"
            >
              当前范围内的全部数据（忽略筛选条件）
            </div>
          </div>
        </el-radio-group>
      </section>

      <section class="export-csv__section">
        <div class="export-csv__label">
          导出列
          <span class="export-csv__meta">
            已选 {{ selectedKeys.length }} / 共 {{ columns.length }}
          </span>
        </div>
        <el-checkbox-group v-if="columns.length > 0" v-model="selectedKeys">
          <el-checkbox v-for="c in columns" :key="c.key" :value="c.key">
            {{ c.header }}
          </el-checkbox>
        </el-checkbox-group>
        <div v-else class="export-csv__hint">本页暂无可导出列</div>
        <!-- 「N 列仅界面展示，不会导出」（原版 csvSkippedColumns） -->
        <div v-if="skippedCount > 0" class="export-csv__hint">
          {{ skippedCount }} 列仅界面展示，不会导出
        </div>
      </section>

      <div class="export-csv__format">
        UTF-8 with BOM · RFC 4180 · 数值不带单位后缀
      </div>
    </div>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :disabled="!canConfirm" type="primary" @click="onConfirm">
        确认
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.export-csv__section {
  margin-bottom: 14px;
}

.export-csv__label {
  margin-bottom: 6px;
  font-weight: 600;
}

.export-csv__scopes {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
}

.export-csv__scope {
  line-height: 1.5;
}

.export-csv__meta {
  margin-left: 8px;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.export-csv__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.export-csv__format {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
