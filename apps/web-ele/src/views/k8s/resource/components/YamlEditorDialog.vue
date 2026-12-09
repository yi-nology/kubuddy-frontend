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
 * 保存时由调用方解析 YAML 并 PUT（对比确认省略，见差距报告）。
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';

import { yaml } from '@codemirror/lang-yaml';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';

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

function onSave() {
  const text = view?.state.doc.toString() ?? props.value;
  emit('save', text);
}

watch(
  () => props.modelValue,
  async (next) => {
    if (!next) return;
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
</template>

<style scoped>
.yaml-editor {
  height: calc(90vh - 260px);
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}
</style>
