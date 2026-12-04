<script setup lang="ts">
import type { ResourceProblemRow } from '../helpers';

/**
 * 集群问题面板（对齐原版 v4.3.7.1 ClusterProblemPanel）。
 *
 * 原版口径：选中集群不是 healthy（导入中 / 导入失败 / 不可用 / 未知）时，
 * 用它替代「当前集群概览」与「资源用量」两段，并给出：
 *   状态胶囊 + 最近检查时间 + 结论 + 原因（可复制）
 *   「同步异常的资源」表（资源 / 全量同步 / 实时同步 / 对象数 / 原因）
 *   重启同步 / 查看集群
 */
import { computed, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { restartFullSync } from '#/api/core/cluster';

import { HOME_TEXT } from '../constants';
import { clusterProblemKind, formatDateTime } from '../helpers';
import KbStatusPill from './KbStatusPill.vue';

defineOptions({ name: 'ClusterProblemPanel' });

const props = withDefaults(
  defineProps<{
    cluster: any;
    resourceProblems?: ResourceProblemRow[];
  }>(),
  { resourceProblems: () => [] },
);

const emit = defineEmits<{
  (e: 'updated'): void;
  (e: 'view'): void;
}>();

const restarting = ref(false);

const kind = computed(() => clusterProblemKind(props.cluster));

const headline = computed(() => {
  switch (kind.value) {
    case 'import-failed': {
      return HOME_TEXT.problemImportFailed;
    }
    case 'syncing': {
      return HOME_TEXT.problemSyncing;
    }
    case 'unreachable': {
      return HOME_TEXT.problemUnreachable;
    }
    default: {
      return HOME_TEXT.problemUnknown;
    }
  }
});

const reason = computed(() => {
  switch (kind.value) {
    case 'import-failed': {
      return HOME_TEXT.problemReasonImportFailed;
    }
    case 'syncing': {
      return HOME_TEXT.problemReasonSyncing;
    }
    case 'unreachable': {
      return HOME_TEXT.problemReasonUnreachable;
    }
    default: {
      return HOME_TEXT.problemReasonUnknown;
    }
  }
});

const rawReason = computed(() => {
  const text = String(props.cluster?.healthStatusReason ?? '').trim();
  return text && text.toLowerCase() !== 'ok' ? text : '';
});

const lastCheck = computed(() =>
  formatDateTime(props.cluster?.healthStatusLastCheckTime),
);

const healthPill = computed(() => {
  if (props.cluster?.healthStatus === 'error') {
    return { label: HOME_TEXT.unhealthy, tone: 'danger' as const };
  }
  if (props.cluster?.healthStatus === 'ready') {
    return { label: HOME_TEXT.healthy, tone: 'success' as const };
  }
  return { label: HOME_TEXT.unknown, tone: 'info' as const };
});

const importPill = computed(() => {
  if (props.cluster?.importStatus === 'failed') {
    return { label: HOME_TEXT.importFailed, tone: 'danger' as const };
  }
  if (props.cluster?.importStatus === 'importing') {
    return { label: HOME_TEXT.importing, tone: 'warning' as const };
  }
  return { label: HOME_TEXT.unknown, tone: 'info' as const };
});

/** 同步状态 ⇒ 标签语气与文案（原版 P()）。 */
function syncPill(status?: string): {
  label: string;
  type: 'danger' | 'info' | 'success' | 'warning';
} {
  switch (status) {
    case 'created': {
      return { label: HOME_TEXT.syncCreated, type: 'warning' };
    }
    case 'failed': {
      return { label: HOME_TEXT.syncFailed, type: 'danger' };
    }
    case 'processing': {
      return { label: HOME_TEXT.syncProcessing, type: 'warning' };
    }
    case 'success': {
      return { label: HOME_TEXT.syncSuccess, type: 'success' };
    }
    default: {
      return { label: HOME_TEXT.syncNone, type: 'info' };
    }
  }
}

/** 资源展示（原版 J()：apiGroup 为空 ⇒ 只显示资源名）。 */
function resourceText(row: ResourceProblemRow): string {
  return row.apiGroup ? `${row.apiGroup}/${row.resource}` : row.resource || '-';
}

/** 失败原因（原版 I()：优先 failureInfo 详情，其次集群健康原因）。 */
function rowReason(row: ResourceProblemRow): string {
  const detail = String(row.failureInfo?.detail?.message ?? '').trim();
  if (detail) return detail;
  const text = String(row.reason ?? '').trim();
  return text && text.toLowerCase() !== 'ok' ? text : '';
}

async function restart() {
  const id = props.cluster?.id;
  if (!id || restarting.value) return;
  restarting.value = true;
  try {
    await restartFullSync(id);
    ElMessage.success(HOME_TEXT.restartSyncSubmitted);
    emit('updated');
  } catch {
    /* 失败提示由请求层统一处理 */
  } finally {
    restarting.value = false;
  }
}
</script>

<template>
  <div class="cluster-problem" data-testid="dashboard-cluster-problem">
    <div class="cluster-problem__header">
      <div class="cluster-problem__title">
        <span class="cluster-problem__title-text">
          {{ HOME_TEXT.problemTitle }}
        </span>
        <span class="cluster-problem__cluster-name">{{ cluster?.name }}</span>
      </div>
      <div class="cluster-problem__tags">
        <KbStatusPill v-if="cluster?.importStatus" :tone="importPill.tone">
          {{ importPill.label }}
        </KbStatusPill>
        <KbStatusPill :tone="healthPill.tone" dot>
          {{ healthPill.label }}
        </KbStatusPill>
        <span class="cluster-problem__check-time">
          {{ HOME_TEXT.problemLastCheck }} {{ lastCheck }}
        </span>
      </div>
    </div>

    <div
      class="cluster-problem__headline"
      data-testid="dashboard-cluster-problem-headline"
    >
      {{ headline }}
    </div>

    <div class="cluster-problem__reason">
      <div class="cluster-problem__reason-header">
        <span class="cluster-problem__reason-label">
          {{ HOME_TEXT.problemReason }}
        </span>
      </div>
      <div
        class="cluster-problem__reason-value"
        data-testid="dashboard-cluster-problem-reason"
      >
        {{ reason }}
      </div>
      <div v-if="rawReason" class="cluster-problem__reason-raw">
        {{ rawReason }}
      </div>
    </div>

    <!-- 同步异常的资源 -->
    <div v-if="resourceProblems.length > 0" class="cluster-problem__resources">
      <div class="cluster-problem__resources-title">
        {{ HOME_TEXT.problemResourceTable }}
      </div>
      <el-table
        border
        class="cluster-problem__table"
        :data="resourceProblems"
        size="small"
        style="width: 100%"
      >
        <el-table-column :label="HOME_TEXT.problemResource" min-width="220">
          <template #default="{ row }">
            <span class="cluster-problem__mono">{{ resourceText(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="HOME_TEXT.problemFullSync" width="120">
          <template #default="{ row }">
            <el-tag :type="syncPill(row.fullSyncStatus).type" size="small">
              {{ syncPill(row.fullSyncStatus).label }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="HOME_TEXT.problemIncrementalSync" width="120">
          <template #default="{ row }">
            <el-tag
              :type="syncPill(row.incrementalSyncStatus).type"
              size="small"
            >
              {{ syncPill(row.incrementalSyncStatus).label }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="HOME_TEXT.problemObjectCount" width="110">
          <template #default="{ row }">{{ row.objectCount ?? '-' }}</template>
        </el-table-column>
        <el-table-column :label="HOME_TEXT.problemReason" min-width="180">
          <template #default="{ row }">
            <span
              v-if="rowReason(row)"
              data-testid="dashboard-cluster-problem-row-reason"
            >
              {{ rowReason(row) }}
            </span>
            <span v-else>-</span>
          </template>
        </el-table-column>
      </el-table>
    </div>
    <el-empty
      v-else
      class="cluster-problem__empty"
      :description="HOME_TEXT.problemNoSyncTask"
      :image-size="56"
    >
      <template #default>
        <span class="cluster-problem__empty-title">
          {{ HOME_TEXT.problemNoSyncTaskTitle }}
        </span>
      </template>
    </el-empty>

    <div class="cluster-problem__actions">
      <el-button :loading="restarting" type="primary" @click="restart">
        {{ HOME_TEXT.restartSync }}
      </el-button>
      <el-button link type="primary" @click="emit('view')">
        {{ HOME_TEXT.viewCluster }}
      </el-button>
    </div>
  </div>
</template>
