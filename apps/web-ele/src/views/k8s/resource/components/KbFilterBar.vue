<script setup lang="ts">
import type {
  FilterConditions,
  LabelCondition,
  LabelOperator,
  NodeStatusFilter,
  TaintCondition,
} from '../nodeFilters';
import { computed, ref, watch } from 'vue';

import {
  conditionText,
  countConditions,
  emptyFilterConditions,
  taintText,
} from '../nodeFilters';

defineOptions({ name: 'KbFilterBar' });

/**
 * 节点页的「添加筛选」条（原版 FilterBar-CBAJqDzA.js 的同构实现）。
 *
 * 结构逐字对齐原版：标题「筛选」/ 空态「未设置筛选条件」/ 条件标签（类型 + 值 + 编辑）/
 * 「清空筛选」/ 编辑器 / 「添加筛选」下拉（标签·污点·状态）/ 右侧计数。
 */
const props = withDefaults(
  defineProps<{
    conditions: FilterConditions;
    total?: number;
    unfilteredTotal?: number;
  }>(),
  { total: 0, unfilteredTotal: undefined },
);
const emit = defineEmits<{ change: [FilterConditions] }>();

/** 文案（逐字取自原版 zh-DSLMAh6f.js 的 zh 词条）。 */
const T = {
  addFilter: '添加筛选',
  appliedCount: '共 {count} 条（已筛选）',
  apply: '应用',
  cancel: '取消',
  clearAll: '清空筛选',
  edit: '编辑',
  filterLabel: '标签',
  filterStatus: '状态',
  filterTaint: '污点',
  filterTitle: '筛选',
  hitCount: '命中 {hit} / 总 {total}',
  labelKey: '标签键',
  labelKeyPlaceholder: '选择或输入标签键',
  labelOperator: '操作符',
  labelValue: '标签值',
  labelValuePlaceholder: '输入标签值',
  labelValuesPlaceholder: '多个值用英文逗号分隔',
  noFilter: '未设置筛选条件',
  operatorEquals: '等于',
  operatorExists: '存在',
  operatorIn: '属于',
  operatorNotEquals: '不等于',
  operatorNotExists: '不存在',
  operatorNotIn: '不属于',
  statusCordoned: '已封禁',
  statusNotReady: '未就绪',
  statusReady: '就绪',
  statusSchedulable: '可调度',
  taintEffect: '效果',
  taintEffectAny: '不限',
  taintKey: '污点键',
  taintKeyPlaceholder: '输入污点键',
  taintValue: '污点值',
  taintValuePlaceholder: '输入污点值（可留空）',
  totalCount: '共 {count} 条',
} as const;

const LABEL_OPERATORS: { label: string; value: LabelOperator }[] = [
  { label: T.operatorEquals, value: 'equals' },
  { label: T.operatorNotEquals, value: 'notEquals' },
  { label: T.operatorExists, value: 'exists' },
  { label: T.operatorNotExists, value: 'notExists' },
  { label: T.operatorIn, value: 'in' },
  { label: T.operatorNotIn, value: 'notIn' },
];

const NODE_STATUS_OPTIONS: { label: string; value: NodeStatusFilter }[] = [
  { label: T.statusReady, value: 'ready' },
  { label: T.statusNotReady, value: 'notReady' },
  { label: T.statusCordoned, value: 'cordoned' },
  { label: T.statusSchedulable, value: 'schedulable' },
];

const TAINT_EFFECTS = ['NoSchedule', 'PreferNoSchedule', 'NoExecute'];

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${++seq}`;

const labelEditor = ref<null | {
  id: string;
  key: string;
  operator: LabelOperator;
  valuesText: string;
}>(null);
const taintEditor = ref<null | {
  effect: string;
  id: string;
  key: string;
  value: string;
}>(null);
const statusEditor = ref<null | { id: string; status: NodeStatusFilter }>(null);

const all = computed(() => [
  ...props.conditions.labels,
  ...props.conditions.taints,
  ...props.conditions.status,
]);
const hasAny = computed(() => countConditions(props.conditions) > 0);

const countText = computed(() => {
  const total = props.total ?? 0;
  if (!hasAny.value) {
    return T.totalCount.replace('{count}', String(total));
  }
  if (props.unfilteredTotal !== undefined && props.unfilteredTotal >= 0) {
    return T.hitCount
      .replace('{hit}', String(total))
      .replace('{total}', String(props.unfilteredTotal));
  }
  return T.appliedCount.replace('{count}', String(total));
});

function kindLabel(kind: string) {
  if (kind === 'label') {
    return T.filterLabel;
  }
  if (kind === 'taint') {
    return T.filterTaint;
  }
  return T.filterStatus;
}

function kindType(kind: string): 'info' | 'success' | 'warning' {
  if (kind === 'label') {
    return 'info';
  }
  if (kind === 'taint') {
    return 'warning';
  }
  return 'success';
}

function statusText(status: NodeStatusFilter) {
  return (
    NODE_STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status
  );
}

function openEditor(command: string) {
  if (command === 'label') {
    labelEditor.value = {
      id: nextId('label'),
      key: '',
      operator: 'equals',
      valuesText: '',
    };
    return;
  }
  if (command === 'taint') {
    taintEditor.value = {
      effect: '',
      id: nextId('taint'),
      key: '',
      value: '',
    };
    return;
  }
  statusEditor.value = { id: nextId('status'), status: 'ready' };
}

function closeEditor() {
  labelEditor.value = null;
  taintEditor.value = null;
  statusEditor.value = null;
}

function applyLabel() {
  const draft = labelEditor.value;
  if (!draft?.key) {
    closeEditor();
    return;
  }
  const values = draft.valuesText
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const condition: LabelCondition = {
    id: draft.id,
    key: draft.key.trim(),
    operator: draft.operator,
    values,
  };
  emit('change', {
    ...props.conditions,
    labels: [
      ...props.conditions.labels.filter((c) => c.id !== draft.id),
      condition,
    ],
  });
  closeEditor();
}

function applyTaint() {
  const draft = taintEditor.value;
  if (!draft?.key) {
    closeEditor();
    return;
  }
  const condition: TaintCondition = {
    effect: draft.effect,
    id: draft.id,
    key: draft.key.trim(),
    value: draft.value.trim(),
  };
  emit('change', {
    ...props.conditions,
    taints: [
      ...props.conditions.taints.filter((c) => c.id !== draft.id),
      condition,
    ],
  });
  closeEditor();
}

function applyStatus() {
  const draft = statusEditor.value;
  if (!draft) {
    closeEditor();
    return;
  }
  emit('change', {
    ...props.conditions,
    status: [draft.status],
  });
  closeEditor();
}

function editCondition(kind: string, id: string) {
  closeEditor();
  if (kind === 'label') {
    const found = props.conditions.labels.find((c) => c.id === id);
    if (found) {
      labelEditor.value = {
        ...found,
        valuesText: found.values.join(','),
      };
    }
    return;
  }
  if (kind === 'taint') {
    const found = props.conditions.taints.find((c) => c.id === id);
    if (found) {
      taintEditor.value = { ...found };
    }
    return;
  }
  const found = props.conditions.status[0];
  if (found) {
    statusEditor.value = { id: nextId('status'), status: found };
  }
}

function removeCondition(kind: string, id: string) {
  if (kind === 'label') {
    emit('change', {
      ...props.conditions,
      labels: props.conditions.labels.filter((c) => c.id !== id),
    });
    return;
  }
  if (kind === 'taint') {
    emit('change', {
      ...props.conditions,
      taints: props.conditions.taints.filter((c) => c.id !== id),
    });
    return;
  }
  emit('change', { ...props.conditions, status: [] });
}

function clearAll() {
  emit('change', emptyFilterConditions());
  closeEditor();
}

watch(
  () => props.conditions,
  () => {
    // 条件被外部重置（例如「重置」按钮）⇒ 关掉编辑器
    closeEditor();
  },
);
</script>

<template>
  <div class="kb-filter-bar">
    <span class="kb-filter-bar__title">{{ T.filterTitle }}</span>
    <span v-if="!hasAny" class="kb-filter-bar__empty">{{ T.noFilter }}</span>
    <template v-else>
      <el-tag
        v-for="condition in props.conditions.labels"
        :key="condition.id"
        class="kb-filter-bar__tag"
        closable
        type="info"
        @close="removeCondition('label', condition.id)"
      >
        <span class="kb-filter-bar__tag-kind">{{ T.filterLabel }}</span>
        <span class="kb-filter-bar__tag-value">{{
          conditionText(condition)
        }}</span>
        <el-button
          class="kb-filter-bar__edit"
          link
          @click.stop="editCondition('label', condition.id)"
        >
          {{ T.edit }}
        </el-button>
      </el-tag>
      <el-tag
        v-for="condition in props.conditions.taints"
        :key="condition.id"
        class="kb-filter-bar__tag"
        closable
        type="warning"
        @close="removeCondition('taint', condition.id)"
      >
        <span class="kb-filter-bar__tag-kind">{{ T.filterTaint }}</span>
        <span class="kb-filter-bar__tag-value">{{ taintText(condition) }}</span>
        <el-button
          class="kb-filter-bar__edit"
          link
          @click.stop="editCondition('taint', condition.id)"
        >
          {{ T.edit }}
        </el-button>
      </el-tag>
      <el-tag
        v-for="condition in props.conditions.status"
        :key="condition"
        class="kb-filter-bar__tag"
        closable
        type="success"
        @close="removeCondition('status', condition)"
      >
        <span class="kb-filter-bar__tag-kind">{{ T.filterStatus }}</span>
        <span class="kb-filter-bar__tag-value">{{
          statusText(condition)
        }}</span>
        <el-button
          class="kb-filter-bar__edit"
          link
          @click.stop="editCondition('status', condition)"
        >
          {{ T.edit }}
        </el-button>
      </el-tag>
      <el-button link type="danger" @click="clearAll">
        {{ T.clearAll }}
      </el-button>
    </template>

    <!-- 编辑器：标签 / 污点 / 状态 -->
    <div v-if="labelEditor" class="kb-filter-bar__editor">
      <el-form inline @submit.prevent="applyLabel">
        <el-form-item :label="T.labelKey">
          <el-input
            v-model="labelEditor.key"
            class="kb-filter-key"
            clearable
            :placeholder="T.labelKeyPlaceholder"
          />
        </el-form-item>
        <el-form-item :label="T.labelOperator">
          <el-select v-model="labelEditor.operator" class="kb-filter-operator">
            <el-option
              v-for="item in LABEL_OPERATORS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="T.labelValue">
          <el-input
            v-model="labelEditor.valuesText"
            class="kb-filter-value"
            clearable
            :placeholder="T.labelValuePlaceholder"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="applyLabel">
            {{ T.apply }}
          </el-button>
          <el-button @click="closeEditor">{{ T.cancel }}</el-button>
        </el-form-item>
      </el-form>
    </div>
    <div v-else-if="taintEditor" class="kb-filter-bar__editor">
      <el-form inline @submit.prevent="applyTaint">
        <el-form-item :label="T.taintKey">
          <el-input
            v-model="taintEditor.key"
            class="kb-filter-key"
            clearable
            :placeholder="T.taintKeyPlaceholder"
          />
        </el-form-item>
        <el-form-item :label="T.taintValue">
          <el-input
            v-model="taintEditor.value"
            class="kb-filter-value"
            clearable
            :placeholder="T.taintValuePlaceholder"
          />
        </el-form-item>
        <el-form-item :label="T.taintEffect">
          <el-select v-model="taintEditor.effect" class="kb-filter-operator">
            <el-option :label="T.taintEffectAny" value="" />
            <el-option
              v-for="effect in TAINT_EFFECTS"
              :key="effect"
              :label="effect"
              :value="effect"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="applyTaint">
            {{ T.apply }}
          </el-button>
          <el-button @click="closeEditor">{{ T.cancel }}</el-button>
        </el-form-item>
      </el-form>
    </div>
    <div v-else-if="statusEditor" class="kb-filter-bar__editor">
      <el-form inline @submit.prevent="applyStatus">
        <el-form-item :label="T.filterStatus">
          <el-radio-group v-model="statusEditor.status">
            <el-radio
              v-for="item in NODE_STATUS_OPTIONS"
              :key="item.value"
              :value="item.value"
            >
              {{ item.label }}
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="applyStatus">
            {{ T.apply }}
          </el-button>
          <el-button @click="closeEditor">{{ T.cancel }}</el-button>
        </el-form-item>
      </el-form>
    </div>
    <el-dropdown v-else @command="openEditor">
      <el-button plain icon="Plus">{{ T.addFilter }}</el-button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item command="label">{{ T.filterLabel }}</el-dropdown-item>
          <el-dropdown-item command="taint">{{ T.filterTaint }}</el-dropdown-item>
          <el-dropdown-item command="status">{{ T.filterStatus }}</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
    <span class="kb-filter-bar__count">{{ countText }}</span>
  </div>
</template>

<style scoped>
/* 逐字对齐原版 FilterBar-D4z-Sarc.css */
.kb-filter-bar {
  display: flex;
  gap: var(--kb-space-2);
  align-items: center;
  flex-wrap: wrap;
  padding: var(--kb-space-2) 0;
}

.kb-filter-bar__title {
  font-size: var(--kb-font-size-sm);
  color: var(--kb-color-text-secondary);
}

.kb-filter-bar__tag {
  display: inline-flex;
  gap: var(--kb-space-1);
  align-items: center;
}

.kb-filter-bar__tag-kind {
  opacity: 0.7;
}

.kb-filter-bar__tag-value {
  font-family: var(--kb-font-family-mono);
}

.kb-filter-bar__edit {
  font-size: var(--kb-font-size-xs);
}

.kb-filter-bar__empty {
  font-size: var(--kb-font-size-sm);
  color: var(--kb-color-text-secondary);
}

.kb-filter-bar__editor {
  flex-basis: 100%;
}

.kb-filter-bar__count {
  margin-left: auto;
  font-size: var(--kb-font-size-sm);
  color: var(--kb-color-text-regular);
}
</style>