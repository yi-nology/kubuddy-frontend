<script setup lang="ts">
/**
 * 「问题检测」列表（逐字移植原版 v4.3.7.1 `FindingList-BOJui_n3.js`）。
 *
 * 原版形态是**一列 el-alert**，不是表格：
 *   · 标题行 = 严重程度标签 + `findingTitle[id]`；
 *   · 正文 = `findingDetail[id]`（evidence 插值）+ 可选的后端 message（等宽字体）；
 *   · 右侧「执行修复」按钮（文案随 action kind / target 变化）。
 * 空列表时显示 KbEmptyState（`findingsEmpty` + `findingsEmptyDesc`）。
 *
 * 传入的 findings 由页面**先过滤 severity==='ok' 并按严重程度排序**（原版 `v`），
 * 「共 N 项问题」计的是过滤后的长度。
 */
import type { DiagnosticsFinding } from '#/api/core/diagnostics';

import { computed } from 'vue';

import {
  findingActionText,
  findingDetail,
  findingKey,
  findingTitle,
} from '#/utils/diagnostics-finding';
import { SEVERITY_ALERT, SEVERITY_TAG } from '#/utils/diagnostics-format';

defineOptions({ name: 'HealthFindingList' });

const props = defineProps<{
  findings: DiagnosticsFinding[];
  runningId?: string;
}>();

const emit = defineEmits<{ fix: [finding: DiagnosticsFinding] }>();

const rows = computed(() => props.findings ?? []);

function alertType(finding: DiagnosticsFinding): string {
  return SEVERITY_ALERT[finding.severity] ?? 'info';
}

function tagType(finding: DiagnosticsFinding): string {
  return SEVERITY_TAG[finding.severity] ?? 'info';
}

function severityText(finding: DiagnosticsFinding): string {
  if (finding.severity === 'critical') {
    return '严重';
  }
  if (finding.severity === 'warning') {
    return '警告';
  }
  return finding.severity === 'info' ? '提示' : (finding.severity ?? '');
}

function hasAction(finding: DiagnosticsFinding): boolean {
  return Boolean(finding.action?.kind);
}

function isRunning(finding: DiagnosticsFinding): boolean {
  return props.runningId === findingKey(finding);
}
</script>

<template>
  <div class="health-findings">
    <div v-if="rows.length === 0" class="health-findings__empty">
      <p class="health-findings__empty-title">未发现已知问题</p>
      <p class="health-findings__empty-desc">
        所有检测项均正常。若后续出现异常，这里会直接给出成因与修复动作。
      </p>
    </div>

    <el-alert
      v-for="finding in rows"
      :key="findingKey(finding)"
      :closable="false"
      :type="alertType(finding) as any"
      class="health-findings__item"
      show-icon
    >
      <template #title>
        <div class="health-findings__title">
          <el-tag :type="tagType(finding) as any">
            {{ severityText(finding) }}
          </el-tag>
          <span class="health-findings__title-text">{{
            findingTitle(finding.id)
          }}</span>
        </div>
      </template>
      <div class="health-findings__detail">{{ findingDetail(finding) }}</div>
      <div v-if="finding.message" class="health-findings__message">
        {{ finding.message }}
      </div>
      <div v-if="hasAction(finding)" class="health-findings__actions">
        <el-button
          :loading="isRunning(finding)"
          size="small"
          text
          @click="emit('fix', finding)"
        >
          {{ findingActionText(finding) }}
        </el-button>
      </div>
    </el-alert>
  </div>
</template>

<style scoped>
.health-findings {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.health-findings__empty {
  padding: 8px 0;
}

.health-findings__empty-title {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.health-findings__empty-desc {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.health-findings__title {
  display: flex;
  gap: 8px;
  align-items: center;
}

.health-findings__title-text {
  font-weight: 500;
}

.health-findings__detail {
  font-size: 12px;
  line-height: 1.6;
}

.health-findings__message {
  margin-top: 4px;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.health-findings__actions {
  margin-top: 6px;
}
</style>
