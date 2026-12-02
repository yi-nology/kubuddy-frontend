<script setup lang="ts">
/**
 * 节点 Shell（对齐上游 NodeShellController）。
 *
 * 上游真相源：
 *   - cn/kuboard/k8s/shell/NodeShellController.java:44-52（start）
 *     :54-68（cleanup，DELETE /node-shell/{podName}?clusterId=&namespace=）
 *     :70-78（listActive，GET /node-shell?clusterId=&node=）
 *   - cn/kuboard/k8s/shell/NodeShellService.java:45-46
 *     （默认镜像 nicolaka/netshoot、默认命名空间 kube-system）
 *
 * 流程与原版一致：启动 ⇒ 轮询 session 状态 ⇒ Ready 后打开容器终端 ⇒ 可清理。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { SquareCode } from '@kubuddy/icons';

import {
  cleanupNodeShell,
  listNodeShells,
  startNodeShell,
} from '#/api/core/k8s-ops';
import { podExecPath } from '#/views/k8s/resource/helpers';

defineOptions({ name: 'NodeShellDialog' });

const props = defineProps<{
  clusterId: string;
  modelValue: boolean;
  nodeName: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const router = useRouter();

const loading = ref(false);
const error = ref('');
const image = ref('nicolaka/netshoot');
const namespace = ref('kube-system');
const containerName = ref('');
/** 当前 session（启动后拿到 podName / containerName）。 */
const session = ref<null | {
  containerName?: string;
  namespace?: string;
  podName?: string;
  status?: string;
}>(null);

let timer: ReturnType<typeof setInterval> | undefined;

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

/** session 是否已就绪（可打开终端）。 */
const ready = computed(() => {
  const s = session.value;
  return !!s?.podName && /ready|running/i.test(s.status ?? '');
});

function stopPolling() {
  if (timer) {
    clearInterval(timer);
    timer = undefined;
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      error.value = '';
      session.value = null;
      image.value = 'nicolaka/netshoot';
      namespace.value = 'kube-system';
      containerName.value = '';
    } else {
      stopPolling();
    }
  },
);

onBeforeUnmount(stopPolling);

/** 轮询 session 列表，直到出现该节点上的会话。 */
async function poll() {
  if (!props.clusterId || !session.value?.podName) return;
  try {
    const list = await listNodeShells({
      clusterId: props.clusterId,
      node: props.nodeName,
    });
    const hit = (list ?? []).find(
      (it) => it.podName === session.value?.podName,
    );
    if (hit) {
      session.value = {
        containerName: hit.containerName,
        namespace: hit.namespace,
        podName: hit.podName,
        status: hit.status,
      };
      if (ready.value) stopPolling();
    }
  } catch {
    // 轮询失败不打断 UI（下次继续）
  }
}

async function start() {
  if (!props.clusterId || !props.nodeName) {
    error.value = '缺少集群或节点名';
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const res = await startNodeShell({
      clusterId: props.clusterId,
      containerName: containerName.value.trim() || undefined,
      image: image.value.trim() || undefined,
      namespace: namespace.value.trim() || undefined,
      nodeName: props.nodeName,
    });
    session.value = {
      containerName: res?.containerName,
      namespace: res?.namespace,
      podName: res?.podName,
      status: res?.status ?? 'Starting',
    };
    stopPolling();
    timer = setInterval(() => {
      void poll();
    }, 3000);
  } catch (error_: any) {
    error.value = error_?.message ?? '启动节点 Shell 失败';
  } finally {
    loading.value = false;
  }
}

function openTerminal() {
  const s = session.value;
  if (!s?.podName) return;
  const target = podExecPath({
    clusterId: props.clusterId,
    container: s.containerName,
    namespace: s.namespace ?? namespace.value,
    podName: s.podName,
  });
  router.push(target).catch(() => undefined);
}

async function cleanup() {
  const s = session.value;
  if (!s?.podName) return;
  loading.value = true;
  error.value = '';
  try {
    await cleanupNodeShell(s.podName, {
      clusterId: props.clusterId,
      namespace: s.namespace ?? namespace.value,
    });
    stopPolling();
    session.value = null;
  } catch (error_: any) {
    error.value = error_?.message ?? '清理节点 Shell 失败';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="节点 Shell" width="520px">
    <el-alert
      v-if="error"
      class="mb-3"
      :closable="false"
      :title="error"
      type="error"
    />
    <el-alert
      class="mb-3"
      :closable="false"
      title="Node Shell 会在目标节点上创建特权调试 Pod，通过容器终端访问节点的文件系统、进程与网络命名空间。"
      type="info"
    />

    <el-descriptions :column="1" border class="mb-3">
      <el-descriptions-item label="节点">
        {{ nodeName }}
      </el-descriptions-item>
      <el-descriptions-item v-if="session" label="会话 Pod">
        {{ session.podName }}
      </el-descriptions-item>
      <el-descriptions-item v-if="session" label="状态">
        <el-tag :type="ready ? 'success' : 'warning'">
          {{ session.status || 'Starting' }}
        </el-tag>
      </el-descriptions-item>
    </el-descriptions>

    <el-form v-if="!session" label-width="100px">
      <el-form-item label="镜像">
        <el-input v-model="image" placeholder="nicolaka/netshoot" />
      </el-form-item>
      <el-form-item label="命名空间">
        <el-input v-model="namespace" placeholder="kube-system" />
      </el-form-item>
      <el-form-item label="容器名">
        <el-input v-model="containerName" placeholder="留空自动生成" />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
      <el-button
        v-if="session"
        :loading="loading"
        type="danger"
        @click="cleanup"
      >
        清理
      </el-button>
      <el-button
        v-if="session"
        :disabled="!ready"
        type="primary"
        @click="openTerminal"
      >
        <SquareCode class="btn-icon" :size="14" />
        打开终端
      </el-button>
      <el-button v-else :loading="loading" type="primary" @click="start">
        启动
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
