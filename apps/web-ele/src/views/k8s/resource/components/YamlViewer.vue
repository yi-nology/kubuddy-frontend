<script setup lang="ts">
/**
 * YAML 只读视图（CodeMirror 6）。
 *
 * 原版对应物：详情页 YAML 页签的 `CodeEditor`（`language="yaml"`、`readonly`、
 * 内容是 `js-yaml.dump(obj,{indent:2})`）。这里用 CodeMirror 6 提供同等的
 * 编辑器体验（行号、折叠、语法高亮、只读、可搜索），并按原版 6 套主题色板
 * （yamlThemes.ts）着色：material-palenight / nord / yonce / neo / paraiso-light / base16-light。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { yaml } from '@codemirror/lang-yaml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';

import { yamlThemeExtensions } from './yamlThemes';

defineOptions({ name: 'YamlViewer' });

const props = withDefaults(
  defineProps<{
    /** 编辑器高度（原版默认 calc(100vh - 360px)）。 */
    height?: string;
    /** 编辑器主题名（对齐原版 6 套 CodeMirror 主题；缺省 base16-light）。 */
    theme?: string;
    /** YAML 文本。 */
    value: string;
  }>(),
  { height: 'calc(100vh - 360px)', theme: 'base16-light' },
);

const host = ref<HTMLDivElement>();
let view: EditorView | null = null;

function destroy() {
  view?.destroy();
  view = null;
}

function create() {
  if (!host.value) return;
  destroy();
  view = new EditorView({
    doc: props.value,
    extensions: [
      basicSetup,
      yaml(),
      // 只读：既不可编辑（无光标/无输入），也不允许通过 API 改内容。
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      ...yamlThemeExtensions(props.theme),
    ],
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

onMounted(create);
watch(() => props.value, replace);
watch(() => props.theme, create);
onBeforeUnmount(destroy);
</script>

<template>
  <div ref="host" class="yaml-viewer" :style="{ height }"></div>
</template>

<style scoped>
.yaml-viewer {
  overflow: hidden;
  border-radius: 4px;
}
</style>
