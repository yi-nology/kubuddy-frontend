<script setup lang="ts">
/**
 * 注入调试容器（对齐上游 PodDebugContainerController.injectDebugContainer）。
 *
 * 上游真相源：
 *   - cn/kuboard/k8s/shell/PodDebugContainerController.java:44-52
 *     （POST /api/cluster.kuboard.cn/v4/pods/ephemeral-containers）
 *   - cn/kuboard/k8s/shell/model/DebugContainerRequest.java
 *     （clusterId / namespace / podName / containerName / image / command / securityContext）
 *
 * 默认值与原版前端一致：镜像 nicolaka/netshoot、命令 /bin/sh、特权容器。
 */
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { Boxes } from '@kubuddy/icons';

import { injectDebugContainer } from '#/api/core/k8s-ops';
import { podExecPath } from '#/views/k8s/resource/helpers';

defineOptions({ name: 'DebugContainerDialog' });

const props = defineProps<{
  clusterId: string;
  modelValue: boolean;
  namespace: string;
  podName: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const router = useRouter();

const loading = ref(false);
const error = ref('');
const containerName = ref('debugger');
const image = ref('nicolaka/netshoot');
const command = ref('/bin/sh');

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    error.value = '';
    // 原版默认容器名：debugger-<6 位随机串>（原版 bundle 的 DebugContainerDialog）
    containerName.value = `debugger-${Math.random().toString(36).slice(2, 8)}`;
    image.value = 'nicolaka/netshoot';
    command.value = '/bin/sh';
  },
);

async function submit() {
  if (!props.clusterId || !props.namespace || !props.podName) {
    error.value = '缺少集群 / 命名空间 / Pod 名';
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const res = await injectDebugContainer({
      clusterId: props.clusterId,
      command: [command.value.trim() || '/bin/sh'],
      containerName: containerName.value.trim() || 'debugger',
      image: image.value.trim() || 'nicolaka/netshoot',
      namespace: props.namespace,
      podName: props.podName,
      securityContext: { privileged: true },
    });
    visible.value = false;
    // 原版成功后直接打开 execUrl；复刻端跳同形态的 Pod 终端页。
    const target =
      res?.execUrl ??
      podExecPath({
        clusterId: props.clusterId,
        container: res?.containerName ?? containerName.value,
        namespace: props.namespace,
        podName: res?.podName ?? props.podName,
      });
    router.push(target).catch(() => undefined);
  } catch (error_: any) {
    error.value = error_?.message ?? '注入调试容器失败';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="注入调试容器" width="480px">
    <el-alert
      v-if="error"
      class="mb-3"
      :closable="false"
      :title="error"
      type="error"
    />
    <el-form label-width="100px">
      <el-form-item label="Pod">
        {{ podName }}
      </el-form-item>
      <el-form-item label="命名空间">
        {{ namespace }}
      </el-form-item>
      <el-form-item label="容器名">
        <el-input v-model="containerName" placeholder="debugger" />
      </el-form-item>
      <el-form-item label="镜像">
        <el-input v-model="image" placeholder="nicolaka/netshoot" />
      </el-form-item>
      <el-form-item label="命令">
        <el-input v-model="command" placeholder="/bin/sh" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="loading" type="primary" @click="submit">
        <Boxes class="btn-icon" :size="14" />
        注入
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
