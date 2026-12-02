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
 */
import { computed, ref } from 'vue';

import { RotateCw } from '@kubuddy/icons';

import { restartWorkload } from '#/api/core/k8s-ops';

defineOptions({ name: 'RestartWorkloadDialog' });

const props = defineProps<{
  cluster: string;
  kind: string;
  modelValue: boolean;
  name: string;
  namespace: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const loading = ref(false);
const dryRun = ref(false);
const error = ref('');

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

async function submit() {
  if (!props.cluster || !props.name) {
    error.value = '缺少集群或工作负载名';
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    await restartWorkload(
      {
        cluster: props.cluster,
        kind: props.kind,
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
      v-if="error"
      class="mb-3"
      :closable="false"
      :title="error"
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
        {{ kind }}
      </el-descriptions-item>
    </el-descriptions>
    <el-checkbox v-model="dryRun">
      仅预演（dryRun，不实际触发重启）
    </el-checkbox>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="loading" type="primary" @click="submit">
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
