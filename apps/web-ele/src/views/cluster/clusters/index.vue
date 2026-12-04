<script setup lang="ts">
import type { ClusterRow } from './helpers';

/**
 * Kubernetes 集群列表。
 *
 * 列口径 / 状态文案 / 展开详情对齐原版 Kuboard v4.3.7.1（2026-12-03）：
 *   - 列：编号 / 集群名称 / 描述 / 集群版本 / 导入方式 / 导入状态 / 集群状态 / 创建时间 / 操作
 *   - 状态用中文标签，文案与配色逐字取自原版 bundle 的 KuboardCluster*EnumWrapper
 *     （见 ./helpers.ts 顶部的取证说明）
 *   - 创建时间显示相对时间，排序仍按真实时间戳
 *   - 行可展开出「集群信息」卡片（4 列栅格，字段与顺序同原版）
 *   - 操作列保留复刻既有的「证书」入口（原版 v4.3.7.1 的 Certificates 能力也挂在操作列）
 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listClusters } from '#/api/core/cluster';

import CertificatesDrawer from './components/CertificatesDrawer.vue';
import {
  ageText,
  healthStatusOf,
  importStatusOf,
  importTypeText,
  infoItems,
  toRow,
} from './helpers';

defineOptions({ name: 'ClusterList' });

const router = useRouter();
const uidKeyword = ref('');
const keyword = ref('');
const loading = ref(false);
const expandAll = ref(false);

/** 证书抽屉（对齐上游 v4.3.7.1 新增的 Certificates 入口）。 */
const certVisible = ref(false);
const certRow = ref<null | Record<string, any>>(null);

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      {
        slots: { content: 'clusterInfo' },
        title: '',
        type: 'expand',
        width: 44,
      },
      { field: 'uid', title: '编号', width: 160 },
      { field: 'name', sortable: true, title: '集群名称', width: 160 },
      {
        field: 'description',
        minWidth: 160,
        slots: { default: 'description' },
        title: '描述',
      },
      { field: 'k8sVersion', sortable: true, title: '集群版本', width: 160 },
      {
        field: 'importType',
        slots: { default: 'importType' },
        title: '导入方式',
        width: 180,
      },
      {
        field: 'importStatus',
        slots: { default: 'importStatus' },
        sortable: true,
        title: '导入状态',
        width: 120,
      },
      {
        field: 'status',
        slots: { default: 'healthStatus' },
        sortable: true,
        title: '集群状态',
        width: 110,
      },
      {
        field: 'createdAt',
        slots: { default: 'createdAt' },
        sortable: true,
        title: '创建时间',
        width: 140,
      },
      {
        field: 'action',
        slots: { default: 'action' },
        title: '操作',
        width: 170,
      },
    ],
    data: [],
    expandConfig: { padding: true },
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
    rowConfig: { isHover: true, keyField: 'uid' },
  },
});

async function load() {
  loading.value = true;
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 1000 });
    const rows = (res?.list ?? []).map((item: any) => toRow(item));
    const uid = uidKeyword.value.trim();
    const kw = keyword.value.trim();
    let filtered = rows;
    if (uid) filtered = filtered.filter((r: any) => r.uid.includes(uid));
    if (kw) filtered = filtered.filter((r: any) => r.name.includes(kw));
    gridApi.setGridOptions({ data: filtered });
  } catch {
    gridApi.setGridOptions({ data: [] });
  } finally {
    loading.value = false;
  }
}

function reset() {
  uidKeyword.value = '';
  keyword.value = '';
  load();
}

function goDetail(row: any) {
  router.push(`/cluster/clusters/${row.uid}`);
}

function goEdit(row: any) {
  router.push(`/cluster/clusters/${row.uid}/edit`);
}

/** 打开证书抽屉（快照由后端异步采集，抽屉内轮询读取）。 */
function openCertificates(row: any) {
  certRow.value = row;
  certVisible.value = true;
}

/** 模板插槽里的 row 是 any，这里收口一次类型。 */
function clusterInfoItems(row: Record<string, any>) {
  return infoItems(row as ClusterRow);
}

/** 展开 / 收起全部（原版工具条「展开」同语义）。 */
function toggleExpandAll() {
  expandAll.value = !expandAll.value;
  (gridApi.grid as any)?.setAllRowExpand?.(expandAll.value);
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="toolbar">
      <el-input
        v-model="uidKeyword"
        class="w-56"
        clearable
        placeholder="请输入编号"
        @keyup.enter="load"
      />
      <el-input
        v-model="keyword"
        class="w-56"
        clearable
        placeholder="请输入集群名称"
        @keyup.enter="load"
      />
      <el-button type="primary" @click="load">查询</el-button>
      <el-button @click="reset">重置</el-button>
      <el-button @click="toggleExpandAll">
        {{ expandAll ? '收起' : '展开' }}
      </el-button>
      <el-button
        type="success"
        @click="router.push('/cluster/clusters/create')"
      >
        导入集群
      </el-button>
    </div>
    <Grid>
      <template #importType="{ row }">
        <el-tag v-if="row.importType" size="small" type="success">
          {{ importTypeText(row.importType) }}
        </el-tag>
        <span v-else>-</span>
      </template>

      <template #importStatus="{ row }">
        <el-tag
          v-if="importStatusOf(row.importStatus)"
          size="small"
          :type="importStatusOf(row.importStatus)?.tagType"
        >
          {{ importStatusOf(row.importStatus)?.text }}
        </el-tag>
        <span v-else>-</span>
      </template>

      <template #healthStatus="{ row }">
        <el-tag
          v-if="healthStatusOf(row.status)"
          size="small"
          :type="healthStatusOf(row.status)?.tagType"
        >
          {{ healthStatusOf(row.status)?.text }}
        </el-tag>
        <span v-else>-</span>
      </template>

      <template #description="{ row }">
        {{ row.description || '--' }}
      </template>

      <template #createdAt="{ row }">
        {{ ageText(row.createdAt) || '--' }}
      </template>

      <template #action="{ row }">
        <a class="row-action" @click.stop="goEdit(row)">编辑</a>
        <a class="row-action" @click.stop="goDetail(row)">查看</a>
        <a class="row-action" @click.stop="openCertificates(row)">证书</a>
      </template>

      <template #clusterInfo="{ row }">
        <div class="cluster-info">
          <div class="cluster-info__card">
            <div class="cluster-info__title">
              <i class="el-icon cluster-info__icon">
                <svg
                  aria-hidden="true"
                  fill="none"
                  height="1em"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                  width="1em"
                >
                  <rect height="14" rx="2" width="18" x="3" y="4" />
                  <path d="M8 21h8M12 17v4" />
                </svg>
              </i>
              <span>集群信息</span>
            </div>
            <div class="cluster-info__grid">
              <div
                v-for="item in clusterInfoItems(row)"
                :key="item.label"
                class="cluster-info__item"
                :style="{ gridColumn: `span ${item.span ?? 1}` }"
              >
                <div class="cluster-info__label">{{ item.label }}</div>
                <div
                  class="cluster-info__value"
                  :class="{
                    'cluster-info__value--mono': item.mono,
                    'cluster-info__value--secondary': item.secondary,
                  }"
                >
                  <el-tag
                    v-if="item.kind === 'tag'"
                    size="small"
                    :type="item.tagType"
                  >
                    {{ item.text }}
                  </el-tag>
                  <span v-else>{{ item.text }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </Grid>

    <CertificatesDrawer
      v-model="certVisible"
      :cluster-id="certRow?.uid ?? ''"
      :cluster-name="certRow?.name ?? ''"
    />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.w-56 {
  width: 224px;
}

.row-action {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;
}

/* 「集群信息」展开卡片：口径同原版 ClusterExpandedRow 的
   .cluster-expand-panel / .expand-card / .expand-card-body（4 列栅格 gap 10px 24px）。 */
.cluster-info {
  /* 原版 .cluster-expand-panel / .el-card.expand-card 的实底色都是 #f9fafb，
     边框 #eef0f3（原版主题取值）。用局部变量承载，暗色下回落到 EP 变量。 */
  --kb-ci-border: #eef0f3;
  --kb-ci-card-bg: #f9fafb;
  --kb-ci-panel-bg: #f9fafb;

  padding: 8px 16px;
  background: var(--kb-ci-panel-bg);
}

:global(html.dark) .cluster-info {
  --kb-ci-border: var(--el-border-color-light);
  --kb-ci-card-bg: var(--el-fill-color-light);
  --kb-ci-panel-bg: var(--el-fill-color);
}

.cluster-info__card {
  min-width: 300px;
  background: var(--kb-ci-card-bg);
  border: 1px solid var(--kb-ci-border);
  border-radius: 8px;
}

.cluster-info__title {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 10px 16px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  border-bottom: 1px solid var(--kb-ci-border);
}

.cluster-info__icon {
  font-size: 20px;
  color: var(--el-color-primary);
}

.cluster-info__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px 24px;
  padding: 12px 16px;
}

.cluster-info__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: flex-start;
  min-width: 0;
}

.cluster-info__label {
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
}

.cluster-info__value {
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.cluster-info__value--mono {
  /* 与原版 .text-mono 的计算栈一致（EP 未定义 --el-font-family-monospace）。 */
  font-family:
    ui-monospace, sfmono-regular, 'SF Mono', 'JetBrains Mono', menlo, consolas,
    'Liberation Mono', monospace;
}

.cluster-info__value--secondary {
  color: var(--el-text-color-secondary);
}
</style>
