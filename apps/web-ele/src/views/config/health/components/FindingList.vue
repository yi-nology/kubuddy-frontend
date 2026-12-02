<script setup lang="ts">
/**
 * 「问题检测」列表（逐字移植上游 `FindingList-CalCCvE3.js`）。
 *
 * 行为：
 *   · 表头区展示「共 {count} 项问题」；空列表展示「未发现已知问题」＋
 *     「所有检测项均正常。若后续出现异常，这里会直接给出成因与修复动作。」；
 *   · 每条 finding 的 `action` 决定按钮文案：`cache-evict` ⇒ 清理缓存、
 *     `cluster-sync-restart` ⇒ 重启全量同步、`cluster-ping` ⇒ 检测连通性、
 *     `navigate` ⇒ 去备份，其余一律「执行修复」（上游通用兜底）；
 *   · 点击后发 `POST /diagnostics/actions`，请求体 = `{action: kind, ...params}`
 *     （上游 API 层再包一层 `requestBody`，本仓直接发对象）；
 *   · 成功 toast 用后端回填的 `message`；`cache-evict` 另按 `scope` 追加提示
 *     （本地缓存只影响本实例 / 共享缓存对所有实例生效）。
 */
import type {
  DiagnosticsActionBody,
  DiagnosticsFinding,
} from '#/api/core/diagnostics';

import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { runDiagnosticsAction } from '#/api/core/diagnostics';

defineOptions({ name: 'HealthFindingList' });

const props = defineProps<{
  findings: DiagnosticsFinding[];
}>();

const emit = defineEmits<{ changed: [] }>();

const router = useRouter();
const running = ref('');

/** 严重程度文案（上游 severityCritical / severityWarning / severityInfo）。 */
const SEVERITY_TEXT: Record<string, string> = {
  critical: '严重',
  info: '提示',
  warning: '警告',
};

const SEVERITY_TAG: Record<string, 'danger' | 'info' | 'warning'> = {
  critical: 'danger',
  info: 'info',
  warning: 'warning',
};

/** 动作按钮文案（上游 S(e) 映射 + 通用兜底）。 */
const ACTION_TEXT: Record<string, string> = {
  'cache-evict': '清理缓存',
  'cluster-ping': '检测连通性',
  'cluster-sync-restart': '重启全量同步',
  navigate: '去备份',
};

/** 只读副本（避免直接改动父组件传入的数组）。 */
const rows = computed(() => props.findings ?? []);

function actionText(finding: DiagnosticsFinding): string {
  const kind = String(finding.action?.kind ?? '');
  return ACTION_TEXT[kind] ?? '执行修复';
}

function evidenceText(finding: DiagnosticsFinding): string {
  const evidence = finding.evidence ?? {};
  const entries = Object.entries(evidence);
  if (entries.length === 0) {
    return '';
  }
  return entries
    .map(([key, value]) => `${key}=${formatValue(value)}`)
    .join(' · ');
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

async function onAction(finding: DiagnosticsFinding) {
  const kind = String(finding.action?.kind ?? '');
  if (!kind) {
    return;
  }
  if (kind === 'navigate') {
    await router.push('/config/backup');
    return;
  }
  const params = finding.action?.params ?? {};
  const body: DiagnosticsActionBody = { action: kind, ...params };
  running.value = finding.id;
  try {
    const result = await runDiagnosticsAction(body);
    ElMessage.success(result?.message || '已生效');
    if (kind === 'cache-evict') {
      ElMessage.info(
        result?.scope === 'shared'
          ? '本次清理已对所有实例生效（共享缓存）。'
          : '本次清理只影响当前实例（本地缓存）。多副本部署请设置 KUBOARD_CACHE_PROVIDER=redis 以全实例生效。',
      );
    }
    emit('changed');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '执行失败');
  } finally {
    running.value = '';
  }
}
</script>

<template>
  <el-card shadow="never">
    <template #header>
      <div class="card-header">
        <span>问题检测</span>
        <span class="count">共 {{ rows.length }} 项问题</span>
      </div>
    </template>

    <el-empty v-if="rows.length === 0" description="未发现已知问题">
      <div class="empty-desc">
        所有检测项均正常。若后续出现异常，这里会直接给出成因与修复动作。
      </div>
    </el-empty>

    <el-table v-else :data="rows" size="small" row-key="id">
      <el-table-column label="严重程度" width="110">
        <template #default="{ row }">
          <el-tag :type="SEVERITY_TAG[row.severity] ?? 'info'">
            {{ SEVERITY_TEXT[row.severity] ?? row.severity }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="问题" min-width="260">
        <template #default="{ row }">
          <div class="mono">{{ row.message || row.id }}</div>
        </template>
      </el-table-column>
      <el-table-column label="证据" min-width="320">
        <template #default="{ row }">
          <div class="evidence">{{ evidenceText(row) }}</div>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="150">
        <template #default="{ row }">
          <el-button
            v-if="row.action?.kind"
            :loading="running === row.id"
            size="small"
            type="primary"
            @click="onAction(row)"
          >
            {{ actionText(row) }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>
  </el-card>
</template>

<style scoped>
.card-header {
  display: flex;
  gap: 12px;
  align-items: baseline;
}

.count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.empty-desc {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}

.evidence {
  font-size: 12px;
  color: var(--el-text-color-regular);
  word-break: break-all;
}
</style>
