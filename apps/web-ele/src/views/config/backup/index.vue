<script setup lang="ts">
/**
 * 备份提醒状态。
 *
 * 「静音」按钮对应 `POST /api/login.kubuddy.cn/v4/login-backup-reminder/mute`
 * （ISSUE-122 第 ⑨ 组的一条）：后端把 `backup_reminder_muted_until` 设为
 * `now + ConfigBackup.reminderIntervalDays`（默认 7 天）并返回该时间。
 * 上游把这个动作放在铃铛通知里，复刻端挂在**备份配置页**（功能等价、位置不同，
 * 偏差记在台账第二十八轮）。
 */
import { onMounted, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { muteBackupReminderApi } from '#/api/core/account';
import { requestClient } from '#/api/request';

defineOptions({ name: 'ConfigBackup' });

const loading = ref(false);
const status = ref<any>(null);

async function load() {
  loading.value = true;
  try {
    status.value = await requestClient.get<any>(
      '/api/login.kubuddy.cn/v4/login-backup-reminder/status',
    );
  } catch {
    status.value = null;
  } finally {
    loading.value = false;
  }
}

const muting = ref(false);
/** 本次会话静音后的截止时间（后端返回值）。 */
const mutedUntil = ref('');

async function onMute() {
  muting.value = true;
  try {
    const until = await muteBackupReminderApi();
    mutedUntil.value = typeof until === 'string' ? until : '';
    ElMessage.success(
      `已静音备份提醒${mutedUntil.value ? `至 ${mutedUntil.value}` : ''}`,
    );
    load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '静音备份提醒失败');
  } finally {
    muting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <template #header>
        <div class="head">
          <span>备份提醒</span>
          <span>
            <el-button :loading="muting" size="small" @click="onMute">
              静音提醒
            </el-button>
            <el-button size="small" @click="load">刷新</el-button>
          </span>
        </div>
      </template>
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
        <el-descriptions-item label="静音截止时间">
          {{
            mutedUntil || status?.mutedUntil || status?.mutedUntilTime || '-'
          }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>
