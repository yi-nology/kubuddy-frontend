<script setup lang="ts">
/**
 * YAML 只读视图（CodeMirror 6）。
 *
 * 原版对应物：详情页 YAML 页签的 `CodeEditor`（`language="yaml"`、`readonly`、
 * `height="calc(100vh - 360px)"`，内容是 `js-yaml.dump(obj,{indent:2})`）。
 * 这里用 CodeMirror 6 提供同等的编辑器体验（行号、折叠、语法高亮、只读、可搜索），
 * 内容由调用方用 `yaml` 包的 stringify 生成。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { yaml } from '@codemirror/lang-yaml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';

defineOptions({ name: 'YamlViewer' });

const props = withDefaults(
  defineProps<{
    /** 深色编辑器（资源全景图详情抽屉的 YAML 主题选择）。 */
    dark?: boolean;
    /** 编辑器高度（原版 calc(100vh - 360px)）。 */
    height?: string;
    /** YAML 文本。 */
    value: string;
  }>(),
  { dark: false, height: 'calc(100vh - 360px)' },
);

const host = ref<HTMLDivElement>();
let view: EditorView | null = null;

/** 只读 + 等宽字体 + 撑满容器（CM 默认高度跟随内容）。 */
function themeFor(dark: boolean) {
  return EditorView.theme(
    {
      '&': {
        fontSize: '12px',
        height: '100%',
        ...(dark
          ? {
              backgroundColor: '#282c34',
              color: '#d7dae0',
            }
          : {}),
      },
      '.cm-content': {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        ...(dark ? { caretColor: '#d7dae0' } : {}),
      },
      '.cm-gutters': dark
        ? {
            backgroundColor: '#282c34',
            borderRight: '1px solid #3b4048',
            color: '#7f848e',
          }
        : {},
      '.cm-scroller': { fontFamily: 'inherit', overflow: 'auto' },
      ...(dark
        ? {
            '.cm-content span': { color: '#d7dae0' },
            '.cm-activeLine': { backgroundColor: '#2c313a' },
          }
        : {}),
    },
    { dark },
  );
}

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
      themeFor(props.dark === true),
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
watch(() => props.dark, create);
onBeforeUnmount(destroy);
</script>

<template>
  <div ref="host" class="yaml-viewer" :style="{ height }"></div>
</template>

<style scoped>
.yaml-viewer {
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}
</style>
