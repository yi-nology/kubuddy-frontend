<script setup lang="ts">
/** 审计策略（ConfigAudit）。 */
import { onMounted, ref } from 'vue';

import { requestClient } from '#/api/request';

defineOptions({ name: 'AuditPolicy' });

const loading = ref(false);
const policy = ref<any>(null);

async function load() {
  loading.value = true;
  try {
    policy.value = await requestClient.get<any>(
      '/api/config.kuboard.cn/v4/system-config/00000000600',
    );
  } catch {
    policy.value = null;
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <template #header>审计策略</template>
      <pre class="raw">{{
        JSON.stringify(policy?.spec?.data ?? policy, null, 2)
      }}</pre>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.raw {
  max-height: 65vh;
  overflow: auto;
  font-family: monospace;
  font-size: 12px;
}
</style>
