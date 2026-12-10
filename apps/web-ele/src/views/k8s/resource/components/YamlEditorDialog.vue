<script setup lang="ts">
/**
 * YAML 编辑弹窗（原版 KbCodeEditorDialog 的等价实现）。
 *
 * 原版真相源：kuboard v4.3.7.1 的 `index.js` 里的 `KbCodeEditorDialog`
 * （AppGlobalDialogs 的 `editAsYaml` 打开的就是它）。
 *
 * 原版口径：
 *   · CodeMirror YAML 编辑器（可编辑）+ 取消 / 保存；
 *   · 保存时先弹「对比 YAML」确认，再 PUT 回 apiserver；
 *   · 编辑前保留原对象的 resourceVersion / uid / managedFields。
 *
 * 本仓：编辑器用 CodeMirror 6（与只读的 YamlViewer 同一套依赖），
 * 保存时先弹「对比 YAML」确认（行级 diff，见 `../yamlDiff`），确认后由调用方解析并 PUT。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';

import { yaml } from '@codemirror/lang-yaml';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';

import { diffLines, diffSummary, isSameYaml } from '../yamlDiff';

const props = withDefaults(
  defineProps<{
    /** 弹窗可见性。 */
    modelValue: boolean;
    /** 保存中（禁用保存按钮）。 */
    saving?: boolean;
    /** 弹窗标题。 */
    title?: string;
    /** YAML 文本（打开时灌入编辑器）。 */
    value: string;
  }>(),
  { saving: false, title: '编辑 YAML' },
);

const emit = defineEmits<{
  /** 保存：回传编辑后的 YAML 文本。 */
  save: [string];
  'update:modelValue': [boolean];
}>();

const host = ref<HTMLDivElement>();
let view: EditorView | null = null;

/** 「对比 YAML」确认框。 */
const compareVisible = ref(false);
/** 待保存的文本（确认框里做 diff 的右值）。 */
const pendingText = ref('');

/** 行级 diff（上下文 3 行，与原版确认框一致）。 */
const diffRows = computed(() => diffLines(props.value, pendingText.value, 3));
/** 改动计数。 */
const summary = computed(() => diffSummary(diffRows.value));

/** 等宽 + 撑满容器。 */
const THEME = EditorView.theme({
  '&': { fontSize: '12px', height: '100%' },
  '.cm-content': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  '.cm-scroller': { fontFamily: 'inherit', overflow: 'auto' },
});

function ensure() {
  if (view || !host.value) return;
  view = new EditorView({
    doc: props.value,
    extensions: [basicSetup, yaml(), THEME],
    parent: host.value,
  });
}

/** 文本变化时就地替换（保留滚动位置）。 */
function replace(value: string) {
  if (!view) return;
  const current = view.state.doc.toString();
  if (current === value) return;
  view.dispatch({ changes: { from: 0, insert: value, to: current.length } });
}

/**
 * 保存：先算 diff。
 *
 * 原版同样是「改了就弹对比、确认后才发请求」；没改则直接保存（等价于空操作，
 * 仍走一次 PUT 以保持与原版一致的提交路径）。
 */
function onSave() {
  const text = view?.state.doc.toString() ?? props.value;
  if (isSameYaml(text, props.value)) {
    emit('save', text);
    return;
  }
  pendingText.value = text;
  compareVisible.value = true;
}

function confirmSave() {
  compareVisible.value = false;
  emit('save', pendingText.value);
}

watch(
  () => props.modelValue,
  async (next) => {
    if (!next) {
      compareVisible.value = false;
      return;
    }
    await nextTick();
    ensure();
    replace(props.value);
  },
);

onBeforeUnmount(() => {
  view?.destroy();
  view = null;
});
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :title="title"
    top="6vh"
    width="760px"
    :close-on-click-modal="false"
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
  >
    <div ref="host" class="yaml-editor"></div>
    <template #footer>
      <el-button @click="emit('update:modelValue', false)"> 取消 </el-button>
      <el-button type="primary" :loading="saving" @click="onSave">
        保存
      </el-button>
    </template>
  </el-dialog>

  <!-- 对比 YAML（原版保存前的确认框） -->
  <el-dialog
    v-model="compareVisible"
    title="对比 YAML"
    top="8vh"
    width="820px"
    append-to-body
    :close-on-click-modal="false"
  >
    <div class="compare__summary" data-testid="yaml-diff-summary">
      新增 <b>{{ summary.added }}</b> 行，删除
      <b>{{ summary.removed }}</b> 行（仅显示改动附近 3 行）
    </div>
    <div class="compare__body">
      <div
        v-for="(line, index) in diffRows"
        :key="index"
        class="compare__line"
        :class="[`compare__line--${line.kind}`]"
        :data-kind="line.kind"
      >
        <span class="compare__sign">{{
          line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '
        }}</span>
        <span class="compare__text">{{ line.text }}</span>
      </div>
    </div>
    <template #footer>
      <el-button @click="compareVisible = false"> 取消 </el-button>
      <el-button type="primary" :loading="saving" @click="confirmSave">
        确认保存
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.yaml-editor {
  height: calc(90vh - 260px);
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}

.compare__summary {
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.compare__body {
  max-height: calc(90vh - 300px);
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}

.compare__line {
  display: flex;
  padding: 0 8px;
  white-space: pre;
}

.compare__line--add {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.compare__line--del {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.compare__sign {
  flex: none;
  width: 12px;
  user-select: none;
}
</style>
