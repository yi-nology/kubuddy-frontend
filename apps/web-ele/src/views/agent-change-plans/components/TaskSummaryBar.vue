<script setup lang="ts">
/**
 * 审批任务概览条（对齐上游 v4.3.7.1 的 TaskSummaryBar 组件）。
 *
 * 数据源：GET /api/mcp.kuboard.cn/v4/change-plans/task-summary
 *   ⚠️ 上游这条接口返回**裸 JSON 数组**（不是 KuBuddy 响应信封），
 *      元素按 clientTaskId 聚合：待批数 / 已批准数 / 未决数 / 冲突数 /
 *      最早过期时间 / planId 列表。
 *
 * 交互（对齐上游）：
 *  - 点任务卡 = 按任务筛选下面的计划列表；
 *  - 卡上的「批量批准」= 把该任务下的未决计划**全部批准**
 *    （上游只支持全批，部分批准要在单个计划的审批弹窗里做）。
 */
import type { ChangePlanTaskSummary } from '#/api/core/change-plan';

import { computed } from 'vue';

defineOptions({ name: 'TaskSummaryBar' });

const props = defineProps<{
  /** 当前选中的任务 id（null = 全部）。 */
  activeKey?: null | string;
  /** 任务分组摘要（裸数组）。 */
  groups: ChangePlanTaskSummary[];
}>();

const emit = defineEmits<{
  approve: [ChangePlanTaskSummary];
  select: [null | string];
}>();

/** 分钟数（上游口径：向上取整；<= 0 视为已过期）。 */
const MINUTE = 60_000;

/** 卡片标题（任务标题 → 任务 id → 未分组）。 */
function titleOf(group: ChangePlanTaskSummary): string {
  if (group.taskTitle) return group.taskTitle;
  if (group.taskId) return group.taskId;
  return '未分组';
}

/** 最早过期时间的剩余分钟数（null = 未知）。 */
function expiresMinutesOf(group: ChangePlanTaskSummary): null | number {
  if (!group.oldestExpiresAt) return null;
  const t = Date.parse(group.oldestExpiresAt);
  if (!Number.isFinite(t)) return null;
  return Math.ceil((t - Date.now()) / MINUTE);
}

/** 过期文案。 */
function expiresTextOf(group: ChangePlanTaskSummary): string {
  const minutes = expiresMinutesOf(group);
  if (minutes === null) return '';
  if (minutes <= 0) return '已过期';
  return `${minutes} 分钟后过期`;
}

/** 冲突提示。 */
function conflictTextOf(group: ChangePlanTaskSummary): string {
  return `${group.conflictCount ?? 0} 个计划修改同一资源，可能相互冲突`;
}

/** 是否有待批计划。 */
function hasPending(group: ChangePlanTaskSummary): boolean {
  return (group.pendingCount ?? 0) > 0;
}

/** 未决且未过期的计划数（决定「批量批准」是否可点）。 */
function actionableCount(group: ChangePlanTaskSummary): number {
  if (!hasPending(group)) return 0;
  const minutes = expiresMinutesOf(group);
  if (minutes === null || minutes > 0) return group.pendingCount ?? 0;
  return 0;
}

/** 是否渲染（没有分组就不占版面）。 */
const visible = computed(() => props.groups.length > 0);

/** 点卡片：再点一次取消筛选。 */
function onSelect(group: ChangePlanTaskSummary) {
  const key = group.taskId ?? null;
  emit('select', props.activeKey === key ? null : key);
}
</script>

<template>
  <div v-if="visible" class="task-summary-bar">
    <div
      v-for="group in groups"
      :key="group.taskId ?? '__ungrouped__'"
      class="task-card"
      :class="{ 'is-active': (group.taskId ?? null) === (activeKey ?? null) }"
      role="button"
      tabindex="0"
      @click="onSelect(group)"
      @keydown.enter.prevent="onSelect(group)"
    >
      <div class="task-card__head">
        <span class="task-card__title" :title="titleOf(group)">
          {{ titleOf(group) }}
        </span>
        <el-tooltip
          v-if="(group.conflictCount ?? 0) > 0"
          placement="top"
          :content="conflictTextOf(group)"
        >
          <span class="task-card__conflict">
            冲突 {{ group.conflictCount }}
          </span>
        </el-tooltip>
      </div>

      <div class="task-card__meta">
        <span class="task-card__client">{{ group.clientName || '-' }}</span>
        <span v-if="group.taskId" class="task-card__taskid text-mono">
          {{ group.taskId }}
        </span>
      </div>

      <div class="task-card__stats">
        <el-tag size="small" :type="hasPending(group) ? 'warning' : 'info'">
          {{ group.pendingCount ?? 0 }} 待批
        </el-tag>
        <el-tag v-if="(group.approvedCount ?? 0) > 0" size="small" type="info">
          {{ group.approvedCount }} 已批准待执行
        </el-tag>
        <span
          v-if="hasPending(group) && expiresTextOf(group)"
          class="task-card__expires"
          :class="{ 'is-expired': (expiresMinutesOf(group) ?? 1) <= 0 }"
        >
          {{ expiresTextOf(group) }}
        </span>
      </div>

      <div v-if="actionableCount(group) > 0" class="task-card__actions">
        <el-button
          type="primary"
          plain
          size="small"
          @click.stop="emit('approve', group)"
        >
          批量批准
        </el-button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.task-summary-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 12px;
}

.task-card {
  min-width: 220px;
  padding: 10px 12px;
  cursor: pointer;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;

  &.is-active {
    border-color: var(--el-color-primary);
  }
}

.task-card__head {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}

.task-card__title {
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 600;
  white-space: nowrap;
}

.task-card__conflict {
  font-size: 12px;
  color: var(--el-color-warning);
}

.task-card__meta {
  display: flex;
  gap: 8px;
  margin: 4px 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.task-card__taskid {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.task-card__stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.task-card__expires {
  font-size: 12px;
  color: var(--el-text-color-secondary);

  &.is-expired {
    color: var(--el-color-danger);
  }
}

.task-card__actions {
  margin-top: 8px;
}

.text-mono {
  font-family: SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace;
}
</style>
