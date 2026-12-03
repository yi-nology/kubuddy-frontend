<script setup lang="ts">
/**
 * 范围栏 —— 逐条对齐上游 `ScopeBar-D57nVFxt.js`（组件名 KbScopeBar）。
 *
 * DOM 与 class 名保持原样式产物的选择器：`kb-scope-bar__modes / __mode / __divider /
 * __label / __select / __hint / __notice* / __spacer / __toggle`，样式由
 * `../styles/list.css`（从 `ScopeBar-iEi5nuSN.css` 剥 data-v 生成）提供。
 *
 * 文案逐字取自上游 zh i18n：多范围 / 单范围 / 范围模式 / 集群 / 名称空间 /
 * 范围 · {count} / 已收窄为 {label}（原 {count} 项）/ 返回多范围 / 关闭提示 /
 * 筛选 / 两条模式提示语 / 单范围提示语。
 */
interface ClusterOption {
  id: string;
  name: string;
}

const props = withDefaults(
  defineProps<{
    clusterId?: string;
    clusters?: ClusterOption[];
    /** 收窄提示的原始范围文案（多范围被点选收窄时用）。 */
    narrowedCount?: number;
    narrowedLabel?: string;
    namespace?: string;
    namespaces?: string[];
    namespaced?: boolean;
    /** 未使用但按上游 props 保留：筛选面板开合态。 */
    panelVisible?: boolean;
    scopeCount?: number;
    mode?: 'search' | 'tree';
    variant?: 'bar' | 'panel';
  }>(),
  {
    clusterId: '',
    clusters: () => [],
    narrowedCount: 0,
    narrowedLabel: '',
    namespace: '*',
    namespaces: () => [],
    namespaced: false,
    panelVisible: false,
    scopeCount: 0,
    mode: 'tree',
    variant: 'bar',
  },
);

const emit = defineEmits<{
  'back-to-tree': [];
  'dismiss-narrowed': [];
  'toggle-panel': [];
  'update:clusterId': [string];
  'update:mode': ['search' | 'tree'];
  'update:namespace': [string];
}>();

/** ←/→ 在两种范围模式间切换（上游同款键盘语义）。 */
function onModesKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  emit('update:mode', props.mode === 'tree' ? 'search' : 'tree');
}

</script>

<template>
  <div
    class="kb-scope-bar"
    :class="'kb-scope-bar--' + variant"
    data-testid="kb-scope-bar"
  >
    <div class="kb-scope-bar__row">
      <div
        aria-label="范围模式"
        class="kb-scope-bar__modes"
        role="radiogroup"
        @keydown="onModesKeydown"
      >
        <el-tooltip
          content="可同时选择多个集群 / 名称空间"
          placement="bottom"
          :show-after="300"
        >
          <button
            :aria-checked="mode === 'tree'"
            class="kb-scope-bar__mode"
            :class="{ 'is-on': mode === 'tree' }"
            data-testid="kb-scope-mode-tree"
            role="radio"
            :tabindex="mode === 'tree' ? 0 : -1"
            type="button"
            @click="emit('update:mode', 'tree')"
          >
            多范围
          </button>
        </el-tooltip>
        <el-tooltip
          content="只查一个集群内的一个名称空间，结果更聚焦"
          placement="bottom"
          :show-after="300"
        >
          <button
            :aria-checked="mode === 'search'"
            class="kb-scope-bar__mode"
            :class="{ 'is-on': mode === 'search' }"
            data-testid="kb-scope-mode-search"
            role="radio"
            :tabindex="mode === 'search' ? 0 : -1"
            type="button"
            @click="emit('update:mode', 'search')"
          >
            单范围
          </button>
        </el-tooltip>
      </div>

      <template v-if="mode === 'search' && variant === 'bar'">
        <span aria-hidden="true" class="kb-scope-bar__divider"></span>
        <span class="kb-scope-bar__label">集群</span>
        <el-select
          class="kb-scope-bar__select text-mono"
          :model-value="clusterId"
          placeholder="请选择集群"
          @update:model-value="emit('update:clusterId', $event)"
        >
          <el-option
            v-for="item in clusters"
            :key="item.id"
            :label="item.name"
            :value="item.id"
          />
        </el-select>
        <template v-if="namespaced">
          <span class="kb-scope-bar__label">名称空间</span>
          <el-select
            class="kb-scope-bar__select text-mono"
            :disabled="!clusterId"
            :model-value="namespace"
            @update:model-value="emit('update:namespace', $event)"
          >
            <el-option label="全部" value="*" />
            <el-option
              v-for="ns in namespaces"
              :key="ns"
              :label="ns"
              :value="ns"
            />
          </el-select>
        </template>
        <el-tooltip
          content="单范围一次只查一个名称空间。需要同时查看多个名称空间时，切回「多范围」。"
          placement="bottom"
          :show-after="200"
        >
          <span class="kb-scope-bar__hint" data-testid="kb-scope-single-hint"
            >ⓘ</span
          >
        </el-tooltip>
      </template>

      <div
        v-if="narrowedLabel"
        class="kb-scope-bar__notice"
        data-testid="kb-scope-narrowed"
        role="status"
      >
        <span class="kb-scope-bar__notice-icon">ⓘ</span>
        <span class="kb-scope-bar__notice-text"
          >已收窄为 {{ narrowedLabel }}（原 {{ narrowedCount }} 项）</span
        >
        <button
          class="kb-scope-bar__notice-action"
          type="button"
          @click="emit('back-to-tree')"
        >
          返回多范围
        </button>
        <button
          aria-label="关闭提示"
          class="kb-scope-bar__notice-close"
          title="关闭提示"
          type="button"
          @click="emit('dismiss-narrowed')"
        >
          ✕
        </button>
      </div>

      <template v-if="mode === 'tree' && variant === 'bar'">
        <span
          v-if="scopeCount > 0"
          class="kb-scope-chip"
          data-testid="kb-scope-summary"
          >范围 · {{ scopeCount }}</span
        >
        <button
          aria-label="筛选"
          :aria-expanded="panelVisible ? 'true' : 'false'"
          class="kb-scope-bar__toggle"
          data-testid="kb-scope-toggle"
          title="筛选"
          type="button"
          @click="emit('toggle-panel')"
        >
          ⚙
        </button>
      </template>

      <span class="kb-scope-bar__spacer"></span>
    </div>
  </div>
</template>
