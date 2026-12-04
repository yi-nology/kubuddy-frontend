<script setup lang="ts">
/**
 * KPI 统计卡（对齐原版 design-system 的 KbStatCard）。
 *
 * 原版：div.kb-stat-card.kb-stat-card--{tone}
 *   ├ div.kb-stat-card__header  （图标 + 标签）
 *   ├ div.kb-stat-card__value   （数字，可 is-muted / is-loading）
 *   └ div.kb-stat-card__hint    （副文案）
 */
defineOptions({ name: 'KbStatCard' });

withDefaults(
  defineProps<{
    hint?: string;
    /** 图标键（原版用 element 图标，这里用等价内联矢量图）。 */
    icon?: 'bell' | 'cpu' | 'memory' | 'monitor' | 'warning';
    label: string;
    loading?: boolean;
    /** 数值置灰（指标不可用时）。 */
    muted?: boolean;
    tone?: 'danger' | 'primary' | 'success' | 'warning';
    value?: number | string;
  }>(),
  {
    hint: '',
    icon: 'monitor',
    loading: false,
    muted: false,
    tone: 'primary',
    value: '',
  },
);
</script>

<template>
  <div class="kb-stat-card" :class="`kb-stat-card--${tone}`">
    <div class="kb-stat-card__header">
      <i class="el-icon kb-stat-card__icon">
        <svg
          aria-hidden="true"
          fill="none"
          height="1em"
          viewBox="0 0 24 24"
          width="1em"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
        >
          <template v-if="icon === 'cpu'">
            <rect height="16" rx="2" width="16" x="4" y="4" />
            <rect height="6" width="6" x="9" y="9" />
            <path
              d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"
            />
          </template>
          <template v-else-if="icon === 'memory'">
            <ellipse cx="12" cy="5" rx="8" ry="3" />
            <path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
            <path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
          </template>
          <template v-else-if="icon === 'warning'">
            <path d="M12 2 2 21h20L12 2Z" />
            <path d="M12 9v5M12 18h.01" />
          </template>
          <template v-else-if="icon === 'bell'">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.7 21a2 2 0 0 1-3.4 0" />
          </template>
          <template v-else>
            <rect height="14" rx="2" width="18" x="3" y="4" />
            <path d="M8 21h8M12 17v4" />
          </template>
        </svg>
      </i>
      <span class="kb-stat-card__label">{{ label }}</span>
    </div>
    <div
      class="kb-stat-card__value"
      :class="{ 'is-loading': loading, 'is-muted': muted }"
    >
      <span class="kb-stat-card__num">{{ loading ? '' : value }}</span>
    </div>
    <div class="kb-stat-card__hint">{{ hint }}</div>
  </div>
</template>
