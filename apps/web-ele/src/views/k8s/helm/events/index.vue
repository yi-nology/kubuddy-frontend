<script setup lang="ts">
/**
 * Helm Release 操作事件（菜单路由 /helm/events/:clusterId/:namespace/:name）。
 *
 * 取数：SSE  GET /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}/events?sessionId=...
 *
 * 会话 ID 来自提交安装 / 升级 / 回滚后返回的 sessionId（可由 query 传入）。
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import ReleaseEvents from '../ReleaseEvents.vue';

defineOptions({ name: 'HelmReleaseEvents' });

const route = useRoute();
const clusterId = computed(() => String(route.params.clusterId ?? ''));
const namespace = computed(() => String(route.params.namespace ?? ''));
const releaseName = computed(() => String(route.params.name ?? ''));
const sessionId = computed(() => String(route.query.sessionId ?? ''));
</script>

<template>
  <div class="page">
    <div class="head">
      <h3 class="title">操作进度: {{ releaseName }}</h3>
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

    <ReleaseEvents
      :key="route.fullPath"
      :cluster-id="clusterId"
      :namespace="namespace"
      :release-name="releaseName"
      :session-id="sessionId"
    />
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
</style>
