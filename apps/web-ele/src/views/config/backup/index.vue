<script setup lang="ts">
/** 备份提醒状态。 */
import { onMounted, ref } from 'vue';

import { requestClient } from '#/api/request';

defineOptions({ name: 'ConfigBackup' });

const loading = ref(false);
const status = ref<any>(null);

async function load() {
  loading.value = true;
  try {
    status.value = await requestClient.get<any>(
      '/api/login.kuboard.cn/v4/login-backup-reminder/status',
    );
  } catch {
    status.value = null;
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <template #header>备份提醒</template>
      <el-descriptions :column="2" border>
        <el-descriptions-item label="已启用">
          {{ status?.enabled ? '是' : '否' }}
        </el-descriptions-item>
        <el-descriptions-item label="提醒间隔（天）">
          {{ status?.reminderIntervalDays ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="严重阈值（天）">
          {{ status?.criticalThresholdDays ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="距上次导出（天）">
          {{ status?.daysSinceLastExport ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="上次导出时间">
          {{ status?.lastExportTime ?? '-' }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}
</style>
