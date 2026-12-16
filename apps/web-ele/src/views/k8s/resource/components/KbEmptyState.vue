<script setup lang="ts">
/**
 * 列表空态 —— 文案与结构对齐原版 `KbEmptyState`。
 *
 * 两处在用（都照抄上游 k8sList / kbCachedList 的调用点）：
 *   - 单范围没选集群：`请先选择一个集群` + `单范围一次只查一个集群，选定后即可查看该范围内的对象。`
 *     （上游把**整张表**换成它，连表头都不渲染）；
 *   - 表格空：#empty 插槽里的 `当前范围内没有 {resource}` + `当前集群 / 名称空间筛选条件下没有资源。可以切换范围，或先创建对象。`
 *     （上游保留表头与分页，只换表体）。
 *
 * ⚠️ 与上游的唯一差别：上游这两处都**没有**可点入口，用户会卡在空屏上；
 *    这里加了 actions 槽，由调用方给出「使用当前集群 / 选择范围」等一键入口。
 */
withDefaults(
  defineProps<{
    /** 紧凑模式（替代整表的空态，上游 compact）。 */
    compact?: boolean;
    description?: string;
    title?: string;
  }>(),
  { compact: false, description: '', title: '' },
);
</script>

<template>
  <div
    class="kb-empty-state"
    :class="{ 'kb-empty-state--compact': compact }"
    data-testid="kb-empty-state"
    role="status"
  >
    <div aria-hidden="true" class="kb-empty-state__art">
      <svg
        class="kb-empty-state__glyph"
        fill="none"
        viewBox="0 0 24 24"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M3.75 13.5h4l1.2 2.1h6.1l1.2-2.1h4"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.5"
        />
        <path
          d="M5.6 13.5 7 6.2a1.8 1.8 0 0 1 1.77-1.45h6.46A1.8 1.8 0 0 1 17 6.2l1.4 7.3v4.05a1.7 1.7 0 0 1-1.7 1.7H7.3a1.7 1.7 0 0 1-1.7-1.7V13.5Z"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.5"
        />
        <path
          d="M10 8.6h4"
          opacity=".55"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-width="1.5"
        />
      </svg>
    </div>
    <p class="kb-empty-state__title">{{ title }}</p>
    <p class="kb-empty-state__desc">{{ description }}</p>
    <div v-if="$slots.default" class="kb-empty-state__actions">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.kb-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 240px;
  padding: 24px 16px;
  text-align: center;
}

.kb-empty-state--compact {
  min-height: 120px;
  padding: 16px;
}

.kb-empty-state__art {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  margin-bottom: 12px;
  color: var(--kb-color-primary-text, #395a8f);
  background-color: var(--kb-color-primary-soft, #ebeff4);
  border-radius: 9999px;
}

.kb-empty-state--compact .kb-empty-state__art {
  width: 48px;
  height: 48px;
  margin-bottom: 8px;
}

.kb-empty-state__glyph {
  width: 32px;
  height: 32px;
}

.kb-empty-state--compact .kb-empty-state__glyph {
  width: 24px;
  height: 24px;
}

.kb-empty-state__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 21px;
  color: var(--kb-color-text-primary, #1f2329);
}

.kb-empty-state__desc {
  max-width: 480px;
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--kb-color-text-secondary, #6b7280);
  overflow-wrap: anywhere;
}

.kb-empty-state__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  margin-top: 16px;
}
</style>
