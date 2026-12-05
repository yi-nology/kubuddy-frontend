<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { parse } from 'yaml';

/**
 * 「从 YAML 创建」弹窗 —— 对齐原版 `previewAsYamlAndCreate()` 的对话框形态。
 *
 * 上游调用点（原版 `create-Bc32Dxjm.js` 的确定逻辑）：
 *
 *   ```
 *   previewAsYamlAndCreate({
 *     data: { apiVersion, kind, metadata: { namespace, name: '' } },
 *     clusterId, title: t('createFromYaml'),
 *     readOnly: false, disableHideFieldsControl: true,
 *     success() { close(); emit('refresh'); },
 *   })
 *   ```
 *
 * 原版实测（集群内探针，kb-orig v4.3.7.1 / /k8s/apps/deployments → 新增 → 从 YAML 创建 → 确认）：
 *   · 标题 `从 YAML 创建`，宽度 1360px（1600 视口下），页脚 `取消` / `保存`；
 *   · 正文顶部一条工具条：`跟随界面主题`（el-switch small，默认开）+ `编辑器主题`
 *     + 主题下拉（当前值 `（浅色）base16-light`）；
 *   · 编辑器**带行号**，初始内容即上游拼的那段（`name: ""` 在 `namespace` 之前）：
 *       apiVersion: apps/v1
 *       kind: Deployment
 *       metadata:
 *         name: ""
 *         namespace: alert-platform
 *
 * ⚠️ 与上游的差异（有意）：上游编辑器是 CodeMirror（语法着色 + 折叠 + 主题）；
 * 本仓**不新增依赖** ⇒ 行号 + 等宽 textarea 承载，主题只切浅色/深色底色。
 * 文本内容、行号、按钮、工具条文案与原版一致；着色未复刻（未人眼验证）。
 */
import { ElMessage } from '#/adapter/element-plus';
import { k8sPostPath } from '#/api/core/k8s';

const props = withDefaults(
  defineProps<{
    /** apiVersion 全形态（'apps/v1' / 'v1'）。 */
    apiVersion: string;
    clusterId: string;
    modelValue: boolean;
    /** 名称空间（命名空间级时作为 metadata.namespace 的兜底）。 */
    namespace?: string;
    /** 命名空间级资源才拼 /namespaces/{namespace}。 */
    namespaced?: boolean;
    resource: string;
    title?: string;
    /** 初始 YAML 文本（上游 data 序列化后的样子）。 */
    yaml: string;
  }>(),
  {
    namespaced: true,
    namespace: '',
    title: '从 YAML 创建',
  },
);

const emit = defineEmits<{
  saved: [];
  'update:modelValue': [boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const text = ref('');
const saving = ref(false);
/** 跟随界面主题（上游默认开）。 */
const followTheme = ref(true);
const editorTheme = ref('base16-light');

const lineCount = computed(() =>
  Math.max(1, (text.value ?? '').split('\n').length),
);

/** 编辑器主题：跟随界面时恒为浅色（本仓界面是浅色主题）。 */
const effectiveTheme = computed(() =>
  followTheme.value ? 'base16-light' : editorTheme.value,
);

/** 集合端点：POST 用。apiVersion 全形态 ⇒ `apps/v1` → /apis/apps/v1，`v1` → /api/v1。 */
const collectionPath = computed(() => {
  const index = props.apiVersion.indexOf('/');
  const base =
    index === -1
      ? `/api/${props.apiVersion}`
      : `/apis/${props.apiVersion.slice(0, index)}/${props.apiVersion.slice(index + 1)}`;
  const ns =
    props.namespaced && props.namespace ? `/namespaces/${props.namespace}` : '';
  return `${base}${ns}/${props.resource}`;
});

/** 打开时同步初始文本（上游每次 previewAsYamlAndCreate 都重新给 data）。 */
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    text.value = props.yaml ?? '';
    saving.value = false;
  },
  { immediate: true },
);

/** 编辑区滚动 ⇒ 行号栏同步（行号不在 textarea 内，必须手动跟）。 */
function syncGutter(event: Event) {
  const area = event.target as HTMLTextAreaElement;
  const gutter =
    area?.parentElement?.querySelector<HTMLElement>('.kb-yaml__gutter');
  if (gutter) gutter.scrollTop = area.scrollTop;
}

/** Tab 键插入两个空格（YAML 缩进刚需；不让焦点跳走）。 */
function onTab(event: KeyboardEvent) {
  const area = event.target as HTMLTextAreaElement;
  if (event.key !== 'Tab') return;
  event.preventDefault();
  const start = area.selectionStart ?? 0;
  const end = area.selectionEnd ?? 0;
  const value = area.value;
  text.value = `${value.slice(0, start)}  ${value.slice(end)}`;
  requestAnimationFrame(() => {
    area.selectionStart = start + 2;
    area.selectionEnd = start + 2;
  });
}

/** 保存：解析 → 校验 metadata.name → POST 到集合端点。 */
async function save() {
  if (!props.clusterId) {
    ElMessage.warning('请选择集群');
    return;
  }
  let payload: any;
  try {
    payload = parse(text.value);
  } catch (error: any) {
    ElMessage.error(`YAML 解析失败：${error?.message ?? error}`);
    return;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    ElMessage.warning('YAML 内容不是一个 K8s 对象');
    return;
  }
  if (!payload?.metadata?.name) {
    ElMessage.warning('请在 YAML 的 metadata.name 里填写对象名称');
    return;
  }
  // 命名空间级资源：YAML 里没写就补上对话框选中的名称空间（上游由 data 带过来）
  if (props.namespaced && props.namespace && !payload.metadata.namespace) {
    payload.metadata.namespace = props.namespace;
  }
  saving.value = true;
  try {
    await k8sPostPath(props.clusterId, collectionPath.value, payload);
    ElMessage.success('创建成功');
    emit('update:modelValue', false);
    emit('saved');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '创建失败');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    :title="title"
    class="kb-yaml-dialog"
    width="1360px"
  >
    <div class="kb-yaml" :class="`kb-yaml--${effectiveTheme}`">
      <div class="kb-yaml__toolbar">
        <el-switch v-model="followTheme" size="small" />
        <span class="kb-yaml__label">跟随界面主题</span>
        <span class="kb-yaml__label">编辑器主题</span>
        <el-select
          v-model="editorTheme"
          :disabled="followTheme"
          class="kb-yaml__theme"
          size="small"
        >
          <el-option label="（浅色）base16-light" value="base16-light" />
          <el-option label="（深色）base16-dark" value="base16-dark" />
        </el-select>
      </div>
      <div class="kb-yaml__editor">
        <div class="kb-yaml__gutter">
          <div v-for="n in lineCount" :key="n">{{ n }}</div>
        </div>
        <textarea
          v-model="text"
          class="kb-yaml__area"
          spellcheck="false"
          wrap="off"
          @keydown="onTab"
          @scroll="syncGutter"
        ></textarea>
      </div>
    </div>
    <template #footer>
      <div>
        <el-button @click="visible = false">取消</el-button>
        <el-button :loading="saving" type="primary" @click="save"
          >
保存
</el-button
        >
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.kb-yaml-dialog :deep(.el-dialog) {
  max-width: calc(100vw - 32px);
}

.kb-yaml__toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
  padding-bottom: 8px;
}

.kb-yaml__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.kb-yaml__theme {
  width: 180px;
}

.kb-yaml__editor {
  display: flex;
  height: 60vh;
  min-height: 420px;
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 2px;
  background: #fafafa;
}

.kb-yaml--base16-dark .kb-yaml__editor {
  background: #23241f;
  border-color: #3c3f41;
}

.kb-yaml__gutter {
  overflow: hidden;
  flex: 0 0 auto;
  padding: 8px 6px 8px 10px;
  font-family: Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 20px;
  color: var(--el-text-color-placeholder);
  text-align: right;
  background: #f2f2f2;
  user-select: none;
}

.kb-yaml--base16-dark .kb-yaml__gutter {
  color: #7c7c68;
  background: #1d1f1a;
}

.kb-yaml__area {
  box-sizing: border-box;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  padding: 8px 10px;
  overflow: auto;
  font-family: Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 20px;
  color: var(--el-text-color-primary);
  white-space: pre;
  resize: none;
  background: transparent;
  border: 0;
  outline: none;
}

.kb-yaml--base16-dark .kb-yaml__area {
  color: #f8f8f2;
}
</style>
