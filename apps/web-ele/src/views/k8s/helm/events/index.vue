<script setup lang="ts">
/**
 * Helm Release 操作事件（菜单路由 /helm/events/:clusterId/:namespace/:name）。
 *
 * 取数：SSE  GET /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}/events?sessionId=...
 *
 * 会话 ID 来自提交安装 / 升级 / 回滚后返回的 sessionId（可由 query 传入）。
 */
import { onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { streamReleaseEvents } from '#/api/core/helm';

defineOptions({ name: 'HelmReleaseEvents' });

const route = useRoute();

const clusterId = String(route.params.clusterId ?? '');
const namespace = String(route.params.namespace ?? '');
const releaseName = String(route.params.name ?? '');

const sessionId = ref(String(route.query.sessionId ?? ''));
const connected = ref(false);
const eventRows = ref<Record<string, any>[]>([]);
let stopStream: (() => void) | null = null;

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
  stopStream = null;
  connected.value = false;
}

function connect() {
  if (!sessionId.value) {
    ElMessage.warning('请填写会话 ID');
    return;
  }
  disconnect();
  eventRows.value = [];
  gridApi.setGridOptions({ data: [] });
  stopStream = streamReleaseEvents(
    clusterId,
    namespace,
    releaseName,
    sessionId.value,
    {
      onEnd: () => {
        connected.value = false;
      },
      onError: (error: any) => {
        connected.value = false;
        ElMessage.error(error?.message ?? '事件流连接失败');
      },
      onEvent: (event: any) => {
        eventRows.value = [
          ...eventRows.value,
          {
            action: event.action ?? '',
            exitCode: event.exitCode ?? '',
            message: event.logLine ?? '',
            time: new Date().toLocaleString(),
            type: event.type ?? '',
          },
        ];
        gridApi.setGridOptions({ data: eventRows.value });
      },
    },
  );
  connected.value = true;
}

onMounted(() => {
  if (sessionId.value) connect();
});

onUnmounted(() => {
  disconnect();
});
</script>

<template>
  <div class="page">
    <div class="head">
      <h3 class="title">操作进度: {{ releaseName }}</h3>
      <el-tag :type="connected ? 'success' : 'info'">
        {{ connected ? '已连接' : '未连接' }}
      </el-tag>
    </div>

    <el-descriptions :column="2" border class="info">
      <el-descriptions-item label="Release 名称">
        {{ releaseName }}
      </el-descriptions-item>
      <el-descriptions-item label="集群">
        {{ clusterId }}
      </el-descriptions-item>
      <el-descriptions-item label="命名空间">
        {{ namespace }}
      </el-descriptions-item>
      <el-descriptions-item label="会话 ID">
        {{ sessionId || '-' }}
      </el-descriptions-item>
    </el-descriptions>

    <div class="bar">
      <el-input
        v-model="sessionId"
        class="w-64"
        placeholder="请输入会话 ID（提交操作后返回）"
      />
      <el-button type="primary" @click="connect">连接</el-button>
      <el-button @click="disconnect">断开</el-button>
    </div>

    <div v-if="!sessionId" class="empty">
      未找到会话 ID，操作可能已完成。可填写会话 ID 后重新连接。
    </div>

    <Grid />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.head {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-bottom: 14px;
}

.title {
  margin: 0;
}

.info {
  margin-bottom: 12px;
}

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
