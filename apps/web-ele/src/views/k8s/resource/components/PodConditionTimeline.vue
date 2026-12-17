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

import { formatDisplayDateTime } from '#/utils/date-format';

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

/** 原版展示顺序（同一时刻时的次序；其余按时间升序）。 */
const TYPE_ORDER = [
  'Initialized',
  'PodScheduled',
  'PodReadyToStartContainers',
  'Ready',
  'ContainersReady',
];

/** 时序行（原版：按 lastTransitionTime 升序，同一时刻按 TYPE_ORDER）。 */
const rows = computed(() => {
  const out: {
    key: string;
    message: string;
    order: number;
    reason: string;
    success: boolean;
    text: string;
    time: string;
    ts: number;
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
    const rawTime = String(c?.lastTransitionTime ?? '');
    out.push({
      key: type + status + rawTime,
      message: String(c?.message ?? ''),
      order: TYPE_ORDER.includes(type) ? TYPE_ORDER.indexOf(type) : 99,
      reason,
      success: status === 'True',
      text,
      time: formatDisplayDateTime(rawTime),
      ts: new Date(rawTime).getTime() || 0,
    });
  }
  return out.toSorted((a, b) => a.ts - b.ts || a.order - b.order);
});
</script>

<template>
  <div class="conditions">
    <div v-for="row in rows" :key="row.key" class="condition text-mono">
      <el-icon
        class="condition__icon"
        :class="row.success ? 'success' : 'error'"
      >
        <svg v-if="row.success" fill="currentColor" viewBox="0 0 1024 1024">
          <path
            d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896m0 64a384 384 0 1 0 0 768 384 384 0 0 0 0-768m202.88 252.608L505.6 655.104 374.784 536.32l-42.88 47.488 173.824 157.568L757.12 358.4z"
          />
        </svg>
        <svg v-else fill="currentColor" viewBox="0 0 1024 1024">
          <path
            d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896m0 64a384 384 0 1 0 0 768 384 384 0 0 0 0-768m149.184 209.92 45.248 45.248L557.248 512l149.184 149.184-45.248 45.248L512 557.248 362.816 706.432l-45.248-45.248L466.752 512 317.568 362.816l45.248-45.248L512 466.752z"
          />
        </svg>
      </el-icon>
      <div class="condition__type" :class="row.success ? '' : 'error'">
        {{ row.text }}
      </div>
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
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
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

.condition__icon {
  font-size: 14px;
}

.condition__time {
  color: var(--el-text-color-secondary);
}

.condition__desc {
  display: flex;
  flex-basis: 100%;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
