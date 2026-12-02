<script setup lang="ts">
/**
 * 重启工作负载（对齐上游 CdController.restartWorkload）。
 *
 * 上游真相源：
 *   - cn/kuboard/k8s/cd/CdController.java:62-70
 *     （POST /api/cd.kuboard.cn/v4/restart-workload，dryRun 是 query 参数）
 *   - cn/kuboard/k8s/cd/model/RestartWorkloadRequest.java
 *     （cluster / kind / namespace / name）
 *
 * kind 取上游枚举：deployments / statefulsets / daemonsets。
 *
 * 另对齐上游 `RestartWorkload-Bdara1kF.js` 的一步：真正 PATCH 之前先用
 * **kind-to-resource-name** 把对象自身的 apiVersion + kind 换成权威的复数
 * resource（上游：`mapKindToResourceName({clusterId, apiVersion, kind})`，
 * 拿返回的 `s.kind / s.apiVersion / s.resource` 拼请求）。
 *   收益：kind 不再依赖路由段推断（路由给的是复数 resource，名字对不上时
 *   后端会 400）；解析失败也能在弹窗里当场说清楚，而不是提交后才报错。
 */
import type { ClusterKindInfo } from '#/api/core/cluster-cache-ext';

import { computed, ref, watch } from 'vue';

import { RotateCw } from '@kubuddy/icons';

import { mapKindToResourceName } from '#/api/core/cluster-cache-ext';
import { restartWorkload } from '#/api/core/k8s-ops';

defineOptions({ name: 'RestartWorkloadDialog' });

const props = defineProps<{
  /** 对象自身的 apiVersion（'apps/v1'），kind-to-resource-name 的入参。 */
  apiVersion?: string;
  cluster: string;
  /** 路由推导的复数 resource（解析失败时的兜底值）。 */
  kind: string;
  modelValue: boolean;
  name: string;
  namespace: string;
  /** 对象自身的 Kind（'Deployment'），kind-to-resource-name 的入参。 */
  objectKind?: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const loading = ref(false);
const dryRun = ref(false);
const error = ref('');
/** 后端权威的 kind/resource 映射结果。 */
const resolved = ref<ClusterKindInfo | null>(null);
/** 解析中。 */
const resolving = ref(false);
/** 解析失败原因（有值时禁止提交）。 */
const resolveError = ref('');

/** 实际提交给后端的 resource（权威值优先）。 */
const targetKind = computed(() => resolved.value?.resource || props.kind);

/** 弹窗里展示的类型文案。 */
const kindText = computed(() =>
  resolved.value
    ? `${resolved.value.kind}（${resolved.value.resource}）`
    : props.kind,
);

/**
 * 解析对象的规范 kind / resource（对齐上游 mapKindToResourceName 那一步）。
 *
 * apiVersion 传对象自身的（'apps/v1'）；缺失时不解析、直接用路由兜底值。
 */
async function resolveTarget() {
  resolved.value = null;
  resolveError.value = '';
  if (!props.cluster || !props.apiVersion || !props.objectKind) return;
  resolving.value = true;
  try {
    resolved.value = await mapKindToResourceName({
      apiVersion: props.apiVersion,
      clusterId: props.cluster,
      kind: props.objectKind,
    });
  } catch (error_: any) {
    resolveError.value =
      error_?.message ?? '无法在该集群上解析出该资源的类型信息';
  } finally {
    resolving.value = false;
  }
}

/** 每次打开弹窗都重新解析（集群可能变）。 */
watch(
  () => props.modelValue,
  (visible) => {
    if (visible) resolveTarget();
  },
);

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

async function submit() {
  if (!props.cluster || !props.name) {
    error.value = '缺少集群或工作负载名';
    return;
  }
  if (resolveError.value) {
    error.value = resolveError.value;
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    await restartWorkload(
      {
        cluster: props.cluster,
        kind: targetKind.value,
        name: props.name,
        namespace: props.namespace,
      },
      dryRun.value,
    );
    visible.value = false;
  } catch (error_: any) {
    error.value = error_?.message ?? '重启失败';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="重启工作负载" width="440px">
    <el-alert
      v-if="error || resolveError"
      class="mb-3"
      :closable="false"
      :title="error || resolveError"
      type="error"
    />
    <el-descriptions :column="1" border class="mb-3">
      <el-descriptions-item label="名称">
        {{ name }}
      </el-descriptions-item>
      <el-descriptions-item label="命名空间">
        {{ namespace || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="类型">
        <span v-if="resolving">解析中…</span>
        <span v-else>{{ kindText }}</span>
      </el-descriptions-item>
    </el-descriptions>
    <el-checkbox v-model="dryRun">
      仅预演（dryRun，不实际触发重启）
    </el-checkbox>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button
        :disabled="Boolean(resolveError)"
        :loading="loading"
        type="primary"
        @click="submit"
      >
        <RotateCw class="btn-icon" :size="14" />
        重启
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.mb-3 {
  margin-bottom: 12px;
}

.btn-icon {
  margin-right: 4px;
}
</style>
