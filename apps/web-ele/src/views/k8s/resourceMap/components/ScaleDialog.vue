<script setup lang="ts">
import type { GraphNode } from '../graph';

/**
 * 资源全景图 —— 伸缩对话框（对齐原版 `ScaleDialog.vue`）。
 *
 * 原版没有专用 scale 端点：对话框只负责「确定目标副本数」，真正写入是
 * GET 整个对象 → 改 `spec.replicas` → PUT 回去（见 `scale.ts` 的说明）。
 *
 * 失败分型（比原版多做了两步，原版只弹原始错误）：
 *   · 403 ⇒ 「无权限访问 X」；
 *   · 409 ⇒ 「对象已被修改，请刷新后重试」（并发编辑）；
 *   · 其余 ⇒ 原始 message。
 */
import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { k8sGetPath, k8sPutPath } from '#/api/core/k8s';

import {
  applyScale,
  currentReplicas,
  MAX_REPLICAS,
  SCALE_TARGETS,
  validateReplicas,
} from '../scale';

defineOptions({ name: 'ResourceMapScaleDialog' });

const props = defineProps<{
  /** 打开状态。 */
  modelValue: boolean;
  /** 目标节点（null = 关闭）。 */
  node: GraphNode | null;
}>();

const emit = defineEmits<{
  /** 已成功写入（父组件据此刷新）。 */
  confirm: [replicas: number];
  /** 关闭。 */
  'update:modelValue': [boolean];
}>();

const loading = ref(false);
const replicas = ref(1);

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

/** 目标定位（Kind → apiVersion / resource）。 */
const target = computed(() => {
  const kind = props.node?.kind ?? '';
  return SCALE_TARGETS[kind] ?? null;
});

/** 校验错误文案（null = 合法）。 */
const invalid = computed(() => validateReplicas(replicas.value));

/**
 * 打开时把输入框填成当前副本数（对齐原版 open 钩子）。
 *
 * ⚠️ 必须 immediate：父组件用 `v-if="scaleTarget"` + `v-model="scaleVisible"`
 * 挂载本组件，而 `scaleVisible` 的 getter 就是 `scaleTarget !== null` ——
 * 点「伸缩」时两个条件在**同一个 tick** 变真，组件挂载时 `modelValue` 已经是
 * `true`，watch 若不 immediate 就**永远不会**在首次打开时触发 ⇒ 输入框停在
 * `ref(1)` 的默认值。用户对一个 10 副本的对象只点「确认」就会被缩到 1。
 */
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    replicas.value = currentReplicas(props.node?.kubeObject);
  },
  { immediate: true },
);

/** 拼对象路径（apps/v1 ⇒ /apis/apps/v1；v1 ⇒ /api/v1）。 */
function objectPath(namespace: string, name: string) {
  const t = target.value;
  if (!t) return '';
  const [group, version] = t.apiVersion.includes('/')
    ? t.apiVersion.split('/')
    : ['', t.apiVersion];
  const base = group ? `/apis/${group}/${version}` : `/api/${version}`;
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `${base}${ns}/${t.resource}/${encodeURIComponent(name)}`;
}

/** 提交。 */
async function submit() {
  const node = props.node;
  const t = target.value;
  const clusterId = node?.clusterId ?? '';
  if (!node || !t || !clusterId || invalid.value) return;

  const path = objectPath(node.namespace, node.label);
  if (!path) return;

  loading.value = true;
  try {
    const current: any = await k8sGetPath(clusterId, path);
    // 有些封装会把对象包在 data 里
    const obj = current?.data ?? current;
    await k8sPutPath(clusterId, path, applyScale(obj, replicas.value));
    ElMessage.success(
      `${node.kind} ${node.label} 的副本数已更新为 ${replicas.value}`,
    );
    emit('confirm', replicas.value);
    visible.value = false;
  } catch (error: any) {
    const status = Number(error?.response?.status ?? 0);
    if (status === 403) {
      ElMessage.error(`无权限访问 ${t.resource}`);
    } else if (status === 409) {
      ElMessage.error('对象已被修改，请刷新后重试');
    } else {
      ElMessage.error(
        error?.response?.data?.message ?? error?.message ?? '伸缩失败',
      );
    }
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="`伸缩 — ${node?.label ?? ''}`"
    width="420px"
    :close-on-click-modal="false"
    append-to-body
    destroy-on-close
  >
    <el-form v-if="node" label-width="100px" size="default">
      <el-form-item label="类型">
        <span class="text-mono">{{ node.kind }} / {{ node.label }}</span>
      </el-form-item>
      <el-form-item label="命名空间">
        <span class="text-mono">{{ node.namespace || '-' }}</span>
      </el-form-item>
      <el-form-item label="副本数">
        <el-input-number
          v-model="replicas"
          :max="MAX_REPLICAS"
          :min="0"
          controls-position="right"
        />
        <div class="form-hint">更新 spec.replicas</div>
        <div v-if="invalid" class="form-error">{{ invalid }}</div>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button
        :disabled="!!invalid || !target"
        :loading="loading"
        type="primary"
        @click="submit"
      >
        确认
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.text-mono {
  font-family: var(--el-font-family-mono, monospace);
}

.form-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}

.form-error {
  font-size: 12px;
  color: var(--el-color-danger, #f56c6c);
}
</style>
