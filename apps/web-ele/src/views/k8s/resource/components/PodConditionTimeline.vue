<script setup lang="ts">
/**
 * Pod 状态条件的**时序行**呈现（原版 PodDetailsCondition 的等价实现）。
 *
 * 原版真相源：kuboard v4.3.7.1 的 `PodDetailsCondition-BRh6EtW-.js`。
 *
 * 原版实测（43，Pod 详情，2026-12-08）：
 *   「已初始化 2026-12-08 21:04:18+08:00
 *     已调度  2026-12-08 21:04:18+08:00
 *     可启动容器 2026-12-08 21:04:19+08:00
 *     容器组已就绪 2026-12-08 21:04:25+08:00
 *     容器已就绪 2026-12-08 21:04:25+08:00」
 *
 * 原版逐字口径：
 *   · 每条 = 图标（True⇒成功 / 其它⇒错误）+ 类型文案 + 时间；
 *   · 类型文案：status === 'True' ⇒ {type}；否则 ⇒ {type}False 的中文；
 *   · Ready / ContainersReady 且 reason === 'PodCompleted' ⇒ 显示「容器组已完成」/「容器已完成」；
 *   · 有 message 时下面补一行 reason + message。
 *
 * 文案映射取自原版 `zh` 语言包（PodDetailsCondition 的 zh 段）。
 */
import { computed } from 'vue';

const props = defineProps<{
  /** status.conditions 数组。 */
  conditions: any[];
}>();

/** 类型 ⇒ True 时的中文文案（原版 zh 段逐字）。 */
const TRUE_TEXT: Record<string, string> = {
  ContainersReady: '容器已就绪',
  Initialized: '已初始化',
  PodReadyToStartContainers: '可启动容器',
  PodScheduled: '已调度',
  Ready: '容器组已就绪',
};

/** 类型 ⇒ False 时的中文文案（原版 zh 段逐字）。 */
const FALSE_TEXT: Record<string, string> = {
  ContainersReady: '容器未就绪',
  Initialized: '未初始化',
  PodReadyToStartContainers: '未启动容器',
  PodScheduled: '未调度',
  Ready: '容器组未就绪',
};

/** Ready / ContainersReady 且 PodCompleted ⇒ 完成态文案。 */
const COMPLETED_TEXT: Record<string, string> = {
  ContainersReady: '容器已完成',
  Ready: '容器组已完成',
};

/** 时序行。 */
const rows = computed(() => {
  const out: {
    key: string;
    message: string;
    reason: string;
    success: boolean;
    text: string;
    time: string;
  }[] = [];
  for (const c of props.conditions ?? []) {
    const type = String(c?.type ?? '');
    if (!type) continue;
    const status = String(c?.status ?? '');
    const reason = String(c?.reason ?? '');
    const isCompleted =
      (type === 'Ready' || type === 'ContainersReady') &&
      reason === 'PodCompleted';
    let text: string;
    if (isCompleted) {
      text = COMPLETED_TEXT[type] ?? type;
    } else if (status === 'True') {
      text = TRUE_TEXT[type] ?? type;
    } else {
      text = FALSE_TEXT[type] ?? `${type}False`;
    }
    out.push({
      key: type + status + String(c?.lastTransitionTime ?? ''),
      message: String(c?.message ?? ''),
      reason,
      success: status === 'True',
      text,
      time: String(c?.lastTransitionTime ?? ''),
    });
  }
  return out;
});
</script>

<template>
  <div class="conditions">
    <div v-for="row in rows" :key="row.key" class="condition text-mono">
      <span class="condition__icon" :class="row.success ? 'success' : 'error'">
        {{ row.success ? '✓' : '✕' }}
      </span>
      <span class="condition__type" :class="row.success ? '' : 'error'">
        {{ row.text }}
      </span>
      <span class="condition__time">{{ row.time }}</span>
      <div v-if="row.message" class="condition__desc">
        <span>{{ row.reason }}</span>
        <span>{{ row.message }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.conditions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.condition {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-size: 13px;
}

.condition__icon.success {
  color: var(--el-color-success);
}

.condition__icon.error {
  color: var(--el-color-danger);
}

.condition__type.error {
  color: var(--el-color-danger);
}

.condition__time {
  color: var(--el-text-color-secondary);
}

.condition__desc {
  display: flex;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
