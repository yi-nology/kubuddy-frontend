<script setup lang="ts">
/**
 * 资源修订历史（复刻上游 K8sHistory，v4.3.7.1）。
 *
 * 上游证据（/tmp/kb_audit/K8sHistory-BE8nc7If.pretty.js）：
 *   - **按月加载**（不是分页器）：页大小 100；初始查「当前自然月」；
 *     若 `list.length + (page-1)*100 < total` ⇒ 同月再取下一页，
 *     否则 `deltaMonth--`、`currentPage=1`，改查上一个月；
 *   - 表格数据是**累加**（push），不是替换；
 *   - 底部状态三种：本月还能继续加载（含剩余条数）/ 需加载上一个月（YYYY-MM）/
 *     该月无审计表。
 *
 * ⚠️ 与上游的差异：
 *   1) 上游是 el-popover（宽 1240），本任务按要求用 el-dialog 等价承载；
 *   2) 上游行内还有「对比 / 回滚」按钮（compareVersion），依赖 codemirror merge view
 *      （compareAsYamlAndSave）。**本仓没有该依赖且不允许新增** ⇒ 未移植
 *      （见 docs/ISSUES.md 记账），也不留死按钮；
 *   3) 上游在该月无审计表时禁用「加载更多」（会卡住无法往前翻），本实现保持按钮可用
 *      —— 语义仍是「加载上一个月」，只是允许从空月继续往前。
 */
import type { AuditEvent, RevisionHistoryPage } from '#/api/core/audit';

import { computed, ref, watch } from 'vue';

import { ChevronsDown } from '@kubuddy/icons';

import dayjs from 'dayjs';

import { ElMessage } from '#/adapter/element-plus';
import { listRevisionHistory } from '#/api/core/audit';
import AuditEventDialog from '#/views/audit/event/components/AuditEventDialog.vue';

defineOptions({ name: 'ResourceHistory' });

const props = defineProps<{
  apiGroup: string;
  clusterId: string;
  modelValue: boolean;
  name: string;
  namespace: string;
  namespaced: boolean;
  resource: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

/** 上游固定页大小 100（按月累加，不走分页器）。 */
const PAGE_SIZE = 100;

const rows = ref<AuditEvent[]>([]);
const auditResponse = ref<RevisionHistoryPage>();
const loading = ref(false);
const loadingMore = ref(false);
const deltaMonth = ref(0);
const currentPage = ref(1);

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
});

const detailRef = ref<InstanceType<typeof AuditEventDialog>>();

/** 状态码色阶（与 AuditEventDialog / 上游一致）。 */
function statusType(
  code?: number,
): 'danger' | 'primary' | 'success' | 'warning' {
  if (code === undefined || code === null) return 'danger';
  if (code < 200) return 'primary';
  if (code < 300) return 'success';
  if (code < 400) return 'warning';
  return 'danger';
}

const dash = (v: any) =>
  v === undefined || v === null || v === '' ? '--' : String(v);

const dateTime = (v?: string) =>
  v ? dayjs(v).format('YYYY-MM-DD HH:mm:ss') : '--';

const rowKey = (row: AuditEvent) => row.metadata?.uid ?? '';

/** 当前月份游标（上游 w）：同月还有剩余 ⇒ 本月；否则本月已取尽 ⇒ 上一个月。 */
const nextMonth = computed(() => {
  const res = auditResponse.value;
  if (!res) return dayjs().startOf('month');
  // 该月没有审计分表 ⇒ 游标停在当前尝试的月份
  if (res.tableExists === false) {
    return dayjs().add(deltaMonth.value, 'month').startOf('month');
  }
  if (!res.list) return dayjs().startOf('month');
  const loaded = res.list.length + (currentPage.value - 1) * PAGE_SIZE;
  return loaded < res.total
    ? dayjs().add(deltaMonth.value, 'month').startOf('month')
    : dayjs()
        .add(deltaMonth.value - 1, 'month')
        .startOf('month');
});

/** 剩余条数（仅「同月还能继续加载」时有意义）。 */
const remaining = computed(() => {
  const res = auditResponse.value;
  if (!res?.list) return 0;
  return res.total - res.list.length - (currentPage.value - 1) * PAGE_SIZE;
});

/** 底部状态文案（上游 q）：加载中 / 本月可继续 / 需加载上月 / 该月无表。 */
const statusText = computed(() => {
  if (loading.value || loadingMore.value) return '加载中...';
  const res = auditResponse.value;
  if (!res?.list) return '';
  const month = nextMonth.value.format('YYYY-MM');
  if (res.tableExists) {
    return remaining.value > 0
      ? `加载更多 ${month} 的记录（剩余 ${remaining.value} 条）`
      : `加载 ${month} 的记录`;
  }
  return `${month} 没有修订历史记录`;
});

/** 查一页（startTime/endTime 为当月自然月起止 ISO）。 */
async function fetchPage(
  pageNum: number,
  pageSize: number,
  startTime: string,
  endTime: string,
) {
  const res = await listRevisionHistory({
    apiGroup: props.apiGroup,
    endTime,
    name: props.name,
    pageNum,
    pageSize,
    resource: props.resource,
    scopeCluster: props.clusterId,
    scopeNamespace: props.namespaced ? props.namespace : undefined,
    scopeType: props.namespaced ? 'namespace' : 'cluster',
    startTime,
    verbs: ['create', 'update', 'delete'],
  });
  auditResponse.value = res;
  // 上游是累加（push），不是替换
  rows.value.push(...(res?.list ?? []));
}

/** 打开对话框：重置并查「当前自然月」第 1 页。 */
async function open() {
  rows.value = [];
  auditResponse.value = undefined;
  deltaMonth.value = 0;
  currentPage.value = 1;
  loading.value = true;
  loadingMore.value = true;
  try {
    await fetchPage(
      1,
      PAGE_SIZE,
      dayjs().startOf('month').toJSON(),
      dayjs().endOf('month').toJSON(),
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载修订历史失败');
  } finally {
    loading.value = false;
    loadingMore.value = false;
  }
}

/** 加载更多：同月下一页，否则上一个月第 1 页（上游 K）。 */
async function loadMore() {
  const res = auditResponse.value;
  loadingMore.value = true;
  try {
    const loaded =
      (res?.list?.length ?? 0) + (currentPage.value - 1) * PAGE_SIZE;
    if (res?.list && loaded < res.total) {
      currentPage.value += 1;
    } else {
      deltaMonth.value -= 1;
      currentPage.value = 1;
    }
    await fetchPage(
      currentPage.value,
      PAGE_SIZE,
      dayjs().add(deltaMonth.value, 'month').startOf('month').toJSON(),
      dayjs().add(deltaMonth.value, 'month').endOf('month').toJSON(),
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载修订历史失败');
  } finally {
    loadingMore.value = false;
  }
}

/** 行内「查看详情」⇒ 打开审计事件详情对话框。 */
function openDetail(row: AuditEvent) {
  detailRef.value?.show(row.metadata?.uid ?? '', row.spec?.reqTime ?? '');
}

watch(
  () => props.modelValue,
  (value) => {
    if (value) open();
  },
);
</script>

<template>
  <el-dialog
    v-model="visible"
    class="resource-history-dialog"
    top="5vh"
    width="1240px"
    title="修订历史"
  >
    <div v-loading="loading" class="table-box">
      <el-table
        :data="rows"
        :row-key="rowKey"
        border
        empty-text="暂无修订历史记录"
        max-height="560"
        size="small"
      >
        <el-table-column label="操作人">
          <el-table-column label="用户 ID" width="100">
            <template #default="{ row }">
              {{ dash(row.spec?.userId) }}
            </template>
          </el-table-column>
          <el-table-column label="用户名" width="160">
            <template #default="{ row }">
              {{ dash(row.spec?.userName) }}
            </template>
          </el-table-column>
        </el-table-column>

        <el-table-column label="操作对象">
          <el-table-column label="资源类型" width="180">
            <template #default="{ row }">
              {{ dash(row.spec?.resource) }}
            </template>
          </el-table-column>
          <el-table-column label="metadata.uid">
            <template #default="{ row }">
              <span class="text-mono">{{ dash(row.spec?.uid) }}</span>
            </template>
          </el-table-column>
        </el-table-column>

        <el-table-column label="操作">
          <el-table-column label="操作" width="70">
            <template #default="{ row }">
              {{ dash(row.spec?.method) }}
            </template>
          </el-table-column>
          <el-table-column label="状态码" width="60">
            <template #default="{ row }">
              <el-tag
                :type="statusType(row.status?.status)"
                effect="dark"
                round
                size="small"
              >
                {{ row.status?.status }}
              </el-tag>
            </template>
          </el-table-column>
        </el-table-column>

        <el-table-column label="发起时间" width="160">
          <template #default="{ row }">
            {{ dateTime(row.spec?.reqTime) }}
          </template>
        </el-table-column>

        <!--
          上游在此还有「对比 / 回滚」（compareVersion，依赖 codemirror merge view）：
          本仓无该依赖 ⇒ 未移植（见 docs/ISSUES.md 记账），不留死按钮。
        -->
        <el-table-column label="操作" width="120">
          <template #default="{ row }">
            <el-button
              link
              size="small"
              type="primary"
              @click="openDetail(row)"
            >
              查看详情
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <div class="history-footer">
      <div class="footer-left">已加载 {{ rows.length }} 条修订历史记录</div>
      <div class="footer-center">
        <el-button plain text :loading="loadingMore" @click="loadMore">
          <ChevronsDown class="btn-icon" :size="14" />
          {{ statusText }}
        </el-button>
      </div>
      <div class="footer-right">
        <el-button text @click="visible = false">关闭</el-button>
      </div>
    </div>

    <AuditEventDialog ref="detailRef" />
  </el-dialog>
</template>

<style scoped>
.table-box {
  width: 100%;
}

.history-footer {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  padding-top: 12px;
}

.footer-left,
.footer-right {
  width: 30%;
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.footer-right {
  text-align: right;
}

.footer-center {
  flex: 1;
  text-align: center;
}

.btn-icon {
  margin-right: 4px;
  vertical-align: -2px;
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
</style>
