<script setup lang="ts">
import type { HelmEvent } from '#/api/core/helm';

import { onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { streamReleaseEvents } from '#/api/core/helm';

import { releaseOutcome } from './releaseSession';

const props = defineProps<{
  clusterId: string;
  namespace: string;
  releaseName: string;
  sessionId: string;
}>();
const emit = defineEmits<{ finished: [event: HelmEvent] }>();
const sessionId = ref(props.sessionId);
const connected = ref(false);
const outcome = ref('');
let stopStream: (() => void) | undefined;
let resume = false;

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'time', title: '时间', width: 200 },
      { field: 'type', title: '类型', width: 120 },
      { field: 'action', title: '操作', width: 110 },
      { field: 'exitCode', title: '退出码', width: 90 },
      { field: 'message', title: '消息', minWidth: 320 },
    ],
    data: [],
    height: 'auto',
  },
});

function disconnect() {
  stopStream?.();
  stopStream = undefined;
  connected.value = false;
}

function connect() {
  const id = sessionId.value.trim();
  if (!id) {
    ElMessage.warning('请填写会话 ID');
    return;
  }
  disconnect();
  const rows: Record<string, unknown>[] = [];
  gridApi.setGridOptions({ data: [] });
  connected.value = true;
  outcome.value = '';
  stopStream = streamReleaseEvents(
    props.clusterId,
    props.namespace,
    props.releaseName,
    id,
    {
      onEnd: () => {
        connected.value = false;
        if (!outcome.value) outcome.value = '连接已断开，操作结果未知';
      },
      onError: () => {
        connected.value = false;
        if (!outcome.value) outcome.value = '事件流连接失败';
      },
      onEvent: (event, eventType) => {
        if (event.sessionId && event.sessionId !== id) return;
        rows.push({
          action: event.action ?? '',
          exitCode: event.exitCode ?? '',
          message: event.logLine ?? '',
          time: new Date().toLocaleString(),
          type: event.type || eventType,
        });
        gridApi.setGridOptions({ data: [...rows] });
        const result = releaseOutcome(event, eventType);
        if (result) {
          outcome.value = result;
          disconnect();
          if (event.terminated) emit('finished', event);
        }
      },
    },
  );
}

onMounted(() => {
  if (sessionId.value) connect();
});
onDeactivated(() => {
  resume = connected.value;
  disconnect();
});
onActivated(() => {
  if (resume) connect();
  resume = false;
});
onUnmounted(disconnect);
</script>

<template>
  <div class="bar">
    <el-input
      v-model="sessionId"
      :disabled="connected"
      class="w-64"
      placeholder="请输入会话 ID（提交操作后返回）"
    />
    <el-button type="primary" @click="connect">连接</el-button>
    <el-button :disabled="!connected" @click="disconnect">断开</el-button>
    <el-tag role="status" :type="outcome === '操作成功' ? 'success' : 'info'">
      {{ outcome || (connected ? '已连接' : '未连接') }}
    </el-tag>
  </div>

  <div v-if="!sessionId" class="empty">
    未找到会话 ID，操作可能已完成。可填写会话 ID 后重新连接。
  </div>

  <Grid />
</template>

<style scoped>
.bar {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

.w-64 {
  width: 360px;
}

.empty {
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
