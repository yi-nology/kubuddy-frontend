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
  >
    <div class="kb-empty-state__body">
      <div class="kb-empty-state__title">{{ title }}</div>
      <p class="kb-empty-state__desc">{{ description }}</p>
      <div v-if="$slots.default" class="kb-empty-state__actions">
        <slot></slot>
      </div>
    </div>
  </div>
</template>

<style scoped>
.kb-empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48px 16px;
  text-align: center;
}

.kb-empty-state--compact {
  padding: 64px 16px;
}

.kb-empty-state__title {
  font-size: 14px;
  font-weight: 600;
  line-height: 22px;
  color: var(--kb-color-text-primary, #1f2329);
}

.kb-empty-state__desc {
  max-width: 520px;
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--kb-color-text-secondary, #6b7280);
}

.kb-empty-state__actions {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin-top: 14px;
}
</style>
