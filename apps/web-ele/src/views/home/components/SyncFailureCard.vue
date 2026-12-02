<script setup lang="ts">
/**
 * 同步失败待办卡片（对齐上游 Kuboard v4.3.7.1 的 SyncFailureCard）。
 *
 * 上游把这块做在「登录待办」里：用户登录后在首页看到一条**聚合**提示，
 * 说明有多少资源同步失败，并允许**按人静音**若干天（静音只对这个用户生效）。
 *
 * 接口（上游 v4.3.7.1 login 模块）：
 *   GET  /api/login.kuboard.cn/v4/login-sync-failed/status
 *        ⇒ { enabled, mutedUntil, muted, failingResourceCount, todoVisible }
 *   POST /api/login.kuboard.cn/v4/login-sync-failed/mute    （静音「同步失败」）
 *   POST /api/login.kuboard.cn/v4/login-sync-degraded/mute （静音「受限同步」）
 *
 * 展示口径（对齐上游）：todoVisible（enabled && !muted && count>0）时才出卡片；
 * 但「已静音」时仍要把静音态与剩余时间讲清楚 ⇒ 这里在 enabled && count>0
 * 时也保留卡片（置为静音态）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import {
  getSyncFailedTodoStatus,
  muteSyncDegradedTodo,
  muteSyncFailedTodo,
} from '#/api/core/login-todo';

import SyncRestartConfirmDialog from './SyncRestartConfirmDialog.vue';

defineOptions({ name: 'SyncFailureCard' });

defineProps<{
  /** 当前选中集群 uid（重启同步用）。 */
  clusterId?: string;
  /** 当前选中集群名。 */
  clusterName?: string;
}>();

const loading = ref(false);
const muting = ref(false);
const enabled = ref(false);
const muted = ref(false);
const mutedUntil = ref('');
const failingResourceCount = ref(0);
const todoVisible = ref(false);

/** 静音倒计时的当前时刻（每 30s 走一次）。 */
const now = ref(Date.now());
let timer: number | undefined;

/** 重启同步确认框。 */
const restartVisible = ref(false);

/** 是否展示卡片。 */
const visible = computed(
  () =>
    todoVisible.value ||
    (enabled.value && failingResourceCount.value > 0) ||
    (enabled.value && muted.value),
);

/** 静音剩余时间文案。 */
const mutedText = computed(() => {
  if (!muted.value) return '';
  if (!mutedUntil.value) return '已静音';
  const end = Date.parse(mutedUntil.value);
  if (!Number.isFinite(end)) return '已静音';
  const left = end - now.value;
  if (left <= 0) return '静音已到期';
  const hours = Math.floor(left / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  if (hours > 0) return `已静音，还剩 ${hours} 小时 ${minutes} 分钟`;
  return `已静音，还剩 ${minutes} 分钟`;
});

/** 拉待办状态。 */
async function load() {
  loading.value = true;
  try {
    const res = await getSyncFailedTodoStatus();
    enabled.value = res?.enabled ?? false;
    muted.value = res?.muted ?? false;
    mutedUntil.value = res?.mutedUntil ?? '';
    failingResourceCount.value = Number(res?.failingResourceCount ?? 0);
    todoVisible.value = res?.todoVisible ?? false;
  } catch {
    // 读不到状态就不打扰用户（首页其它模块照常）。
    enabled.value = false;
    todoVisible.value = false;
  } finally {
    loading.value = false;
  }
}

/** 静音「同步失败」待办。 */
async function onMute() {
  muting.value = true;
  try {
    const until = await muteSyncFailedTodo();
    mutedUntil.value = typeof until === 'string' ? until : '';
    muted.value = true;
    todoVisible.value = false;
    ElMessage.success('已静音同步失败待办');
    await load();
  } catch (error: any) {
    ElMessage.error(`静音失败：${error?.message ?? String(error)}`);
  } finally {
    muting.value = false;
  }
}

/** 静音「受限同步」待办。 */
async function onMuteDegraded() {
  muting.value = true;
  try {
    const until = await muteSyncDegradedTodo();
    ElMessage.success(`已静音受限同步待办${until ? `（至 ${until}）` : ''}`);
  } catch (error: any) {
    ElMessage.error(`静音失败：${error?.message ?? String(error)}`);
  } finally {
    muting.value = false;
  }
}

onMounted(() => {
  load();
  timer = window.setInterval(() => {
    now.value = Date.now();
  }, 30_000);
});

onBeforeUnmount(() => {
  if (timer !== undefined) window.clearInterval(timer);
});
</script>

<template>
  <div
    v-if="visible"
    v-loading="loading"
    class="sync-failure"
    data-testid="sync-failure-card"
  >
    <div class="sync-failure__head">
      <span class="sync-failure__label">同步失败待办</span>
      <span class="sync-failure__main">
        {{ failingResourceCount }} 个资源同步失败
      </span>
      <span v-if="mutedText" class="sync-failure__meta">{{ mutedText }}</span>
    </div>

    <div class="sync-failure__row">
      <span class="sync-failure__label">处理建议</span>
      <ul class="sync-failure__list">
        <li>失败资源不会自动恢复，可在集群列表页重启该集群的全量同步。</li>
        <li>若暂时不处理，可将本提示静音（仅对当前用户生效）。</li>
      </ul>
    </div>

    <div class="sync-failure__actions">
      <el-button v-if="!muted" :loading="muting" size="small" @click="onMute">
        静音
      </el-button>
      <el-button :loading="muting" size="small" @click="onMuteDegraded">
        静音受限同步
      </el-button>
      <el-button
        v-if="clusterId"
        size="small"
        type="primary"
        plain
        @click="restartVisible = true"
      >
        重启同步
      </el-button>
    </div>

    <SyncRestartConfirmDialog
      v-model="restartVisible"
      :cluster-id="clusterId ?? ''"
      :cluster-name="clusterName ?? ''"
    />
  </div>
</template>

<style scoped>
.sync-failure {
  padding: 12px 16px;
  background: var(--el-color-warning-light-9);
  border: 1px solid var(--el-color-warning-light-7);
  border-radius: 8px;
}

.sync-failure__head {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: baseline;
}

.sync-failure__label {
  font-weight: 600;
}

.sync-failure__main {
  font-size: 14px;
}

.sync-failure__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.sync-failure__row {
  display: flex;
  gap: 10px;
  margin-top: 6px;
}

.sync-failure__list {
  padding-left: 18px;
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.sync-failure__actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
</style>
