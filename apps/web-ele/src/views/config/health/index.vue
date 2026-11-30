<script setup lang="ts">
/** 平台健康诊断。 */
import { onMounted, ref } from 'vue';

import { getDiagnostics } from '#/api/core/diagnostics';

defineOptions({ name: 'ConfigHealth' });

const loading = ref(false);
const diagnostics = ref<any>(null);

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
      <el-descriptions :column="2" border>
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

    <el-card class="mt-4" shadow="never">
      <template #header>诊断结论</template>
      <el-table
        :data="diagnostics?.findings ?? []"
        empty-text="暂无诊断项"
        size="small"
      >
        <el-table-column label="ID" prop="id" width="220" />
        <el-table-column label="级别" prop="severity" width="120" />
        <el-table-column label="证据" min-width="320">
          <template #default="{ row }">
            <pre class="raw">{{
              JSON.stringify(row.evidence ?? {}, null, 2)
            }}</pre>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.mt-4 {
  margin-top: 16px;
}

.raw {
  margin: 0;
  font-family: monospace;
  font-size: 12px;
  white-space: pre-wrap;
}
</style>
