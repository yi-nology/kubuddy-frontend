<script setup lang="ts">
/**
 * 平台健康诊断（路由 `/config/health`，菜单「平台健康诊断」）。
 *
 * 三个区块与上游 `index-BF7Tq08J.js` 一一对应：
 *   问题检测（FindingList，动作走 `POST /diagnostics/actions`）、
 *   反向代理（ProxyProbePanel，探测走 `/k8s-ws/reachability` + `/k8s-ws/probe` 后
 *   上报 `POST /diagnostics/proxy-probe`）、
 *   集群同步状态（ClusterTable，动作同样走 `/diagnostics/actions`）。
 *
 * ⚠️ 与上游的偏差（ISSUE-122 ⑦ 记档）：
 *   上游诊断页还渲染数据库 / 许可证 / 缓存资源等完整快照区块；本仓只落地与
 *   ⑦ 三个端点相关的那三块，其余区块仍属 ISSUE-097 的「健康页整体重做」范围。
 */
import type { Diagnostics } from '#/api/core/diagnostics';

import { onMounted, ref } from 'vue';

import { getDiagnostics } from '#/api/core/diagnostics';

import ClusterTable from './components/ClusterTable.vue';
import FindingList from './components/FindingList.vue';
import ProxyProbePanel from './components/ProxyProbePanel.vue';
import RequestSizePanel from './components/RequestSizePanel.vue';

defineOptions({ name: 'ConfigHealth' });

const loading = ref(false);
const diagnostics = ref<Diagnostics | null>(null);

async function load() {
  loading.value = true;
  try {
    diagnostics.value = await getDiagnostics();
  } catch {
    diagnostics.value = null;
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <template #header>平台信息</template>
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="版本">
          {{ diagnostics?.platform?.version ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="启动时间">
          {{ diagnostics?.platform?.startedAt ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="集群数">
          {{ diagnostics?.clusters?.length ?? 0 }}
        </el-descriptions-item>
        <el-descriptions-item label="诊断项">
          {{ diagnostics?.findings?.length ?? 0 }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <FindingList
      class="mt-4"
      :findings="diagnostics?.findings ?? []"
      @changed="load"
    />

    <ProxyProbePanel class="mt-4" :diagnostics="diagnostics" @probed="load" />

    <ClusterTable
      class="mt-4"
      :clusters="diagnostics?.clusters ?? []"
      @changed="load"
    />

    <RequestSizePanel class="mt-4" />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.mt-4 {
  margin-top: 16px;
}
</style>
