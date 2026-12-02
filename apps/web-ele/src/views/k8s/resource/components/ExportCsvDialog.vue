<script setup lang="ts">
/**
 * 导出 CSV 对话框（对齐上游 v4.3.7.1 的 ExportCsvDialog 组件）。
 *
 * 与上游的差异（有意为之）：
 *  - 上游首版的「已选 / 当前页」两个范围是**前端**拼 CSV，
 *    「当前筛选结果 / 全部」才是服务端导出（上游把后两个选项标成
 *    「后续版本提供」）；复刻端后端已实现 cluster-cache/export ⇒
 *    这里直接提供**服务端导出**的两个范围，语义与上游同名同义：
 *      filtered = 按当前筛选条件生成；
 *      all      = 当前范围内的全部数据（忽略筛选条件）。
 *  - 导出列按服务端**白名单**给（见 exportColumns.ts），不接受任意列。
 */
import type { ExportColumn, ExportFilters } from '#/api/core/cluster-export';

import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { downloadCsv, exportClusterCacheCsv } from '#/api/core/cluster-export';

import { exportColumnsOf } from '../exportColumns';

defineOptions({ name: 'ExportCsvDialog' });

const props = defineProps<{
  /** API 组（core 组为空串）。 */
  apiGroup: string;
  /** 集群 id（导出范围限定在当前集群）。 */
  clusterId?: string;
  /** 筛选条件（scope=filtered 时下发）。 */
  filters?: ExportFilters;
  modelValue: boolean;
  /** 是否命名空间级资源。 */
  namespaced: boolean;
  /** 复数资源名。 */
  resource: string;
  /** 资源中文名（标题用）。 */
  resourceLabel?: string;
  /** 导出范围（clusterId 或 clusterId/namespace；空 = 授权范围内全部）。 */
  scopes?: string[];
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

/** 行数上限（服务端夹到 [1, 10000]）。 */
const DEFAULT_LIMIT = 10_000;

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

/** 导出范围。 */
const scope = ref<'all' | 'filtered'>('filtered');
/** 选中的列 key。 */
const selectedKeys = ref<string[]>([]);
/** 行数上限。 */
const limit = ref(DEFAULT_LIMIT);
const exporting = ref(false);

/** 该资源的可导出列（白名单）。 */
const columns = computed(() => exportColumnsOf(props.apiGroup, props.resource));

/** 标题。 */
const title = computed(() =>
  props.resourceLabel ? `导出 CSV · ${props.resourceLabel}` : '导出 CSV',
);

/** 是否可提交（至少选一列）。 */
const canConfirm = computed(
  () => selectedKeys.value.length > 0 && !exporting.value,
);

/** 打开时重置为「全选 + 当前筛选结果」。 */
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    scope.value = 'filtered';
    selectedKeys.value = columns.value.map((c) => c.key);
    limit.value = DEFAULT_LIMIT;
  },
);

/** 发起导出（服务端返回 CSV 流 ⇒ blob 下载 + 响应头提示）。 */
async function onConfirm() {
  if (!canConfirm.value) return;
  exporting.value = true;
  try {
    const picked: ExportColumn[] = columns.value
      .filter((c) => selectedKeys.value.includes(c.key))
      .map((c) => ({ header: c.header, key: c.key }));
    const result = await exportClusterCacheCsv({
      apiGroup: props.apiGroup || '',
      clusterId: props.clusterId,
      columns: picked,
      filters: scope.value === 'filtered' ? props.filters : undefined,
      limit: limit.value,
      namespaced: props.namespaced,
      resource: props.resource,
      scopes: props.scopes,
    });
    downloadCsv(result);

    // 响应头提示（上游靠这三个头告知用户结果是否被裁剪 / 有无 scope 被跳过）。
    const hints: string[] = [`已导出 ${result.exportedRows} 行`];
    if (result.truncated) {
      hints.push(
        `结果超过 ${limit.value} 行上限，只导出了前 ${result.exportedRows} 行`,
      );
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
        <el-radio-group v-model="scope">
          <el-radio value="filtered">当前筛选结果</el-radio>
          <el-radio value="all">全部（忽略筛选条件）</el-radio>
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
      </section>

      <section class="export-csv__section">
        <div class="export-csv__label">行数上限</div>
        <el-input-number v-model="limit" :min="1" :max="10000" :step="1000" />
      </section>

      <div class="export-csv__format">
        UTF-8 with BOM · RFC 4180 · 数值不带单位后缀
      </div>
    </div>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :disabled="!canConfirm" type="primary" @click="onConfirm">
        导出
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

.export-csv__meta {
  margin-left: 8px;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.export-csv__hint {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.export-csv__format {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
