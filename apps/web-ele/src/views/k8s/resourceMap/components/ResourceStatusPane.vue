<script setup lang="ts">
import type { GraphNode } from '../graph';
/**
 * 资源全景图 —— 详情抽屉「状态」页。
 *
 * 上半是最近事件时间线（对齐原版 EventTimeline：图标 + 标题 + 条数徽标，
 * 空态「暂无事件」，每条是 reason 标签 + message + 相对时间）；
 * 下半按 Kind 渲染原版 components/status/* 的字段、表格与 Conditions。
 */
import type { StatusBlock, TableColumn } from '../statusModel';

import { computed } from 'vue';

import { statusModel } from '../statusModel';

defineOptions({ name: 'ResourceStatusPane' });

const props = withDefaults(
  defineProps<{
    events?: any[];
    eventsLoading?: boolean;
    node: GraphNode;
  }>(),
  { events: () => [], eventsLoading: false },
);

function relativeTime(value: unknown): string {
  if (!value) return '';
  const ts = new Date(String(value)).getTime();
  if (Number.isNaN(ts)) return '';
  const sec = Math.floor(Math.max(0, Date.now() - ts) / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hour = Math.floor(min / 60);
  return hour < 24 ? `${hour}h` : `${Math.floor(hour / 24)}d`;
}

const eventRows = computed(() =>
  (props.events ?? [])
    .map((raw: any) => {
      const o = raw?.data ?? raw ?? {};
      const ts = o.lastTimestamp || o.metadata?.creationTimestamp;
      return {
        message: o.message || '',
        reason: o.reason || o.type || '',
        relativeTime: relativeTime(ts),
        type: o.type || 'Normal',
        uid: o.metadata?.uid || raw?.id || o.reason + o.message,
      };
    })
    .filter((e) => e.message)
    .slice(0, 5),
);

const blocks = computed<StatusBlock[]>(() =>
  statusModel(props.node?.kind ?? '', props.node?.kubeObject ?? {}),
);

function tagTypeOf(col: TableColumn): any {
  return col.tagType ?? 'info';
}
</script>

<template>
  <div class="status-pane">
    <!-- 最近事件（原版 EventTimeline） -->
    <div class="event-timeline">
      <div class="event-header">
        <span class="event-icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="14" height="14">
            <path
              d="M2.5 4.5h11v8h-11zM2.5 4.5 8 9l5.5-4.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <span class="event-title">最近事件</span>
        <el-tag
          v-if="eventRows.length > 0"
          effect="plain"
          size="small"
          type="info"
        >
          {{ eventRows.length }}
        </el-tag>
      </div>
      <div v-if="eventsLoading" class="event-loading">加载中...</div>
      <div v-else-if="eventRows.length === 0" class="event-empty">暂无事件</div>
      <ul v-else class="event-list">
        <li
          v-for="e in eventRows"
          :key="e.uid"
          class="event-item"
          :class="`event-${e.type === 'Warning' ? 'warning' : 'normal'}`"
        >
          <el-tag
            class="event-reason"
            effect="plain"
            size="small"
            :type="e.type === 'Warning' ? 'warning' : 'info'"
          >
            {{ e.reason || e.type }}
          </el-tag>
          <span class="event-message">{{ e.message }}</span>
          <span class="event-time">{{ e.relativeTime }}</span>
        </li>
      </ul>
    </div>

    <!-- Kind 专属状态块 -->
    <template v-for="(b, bi) in blocks" :key="bi">
      <template v-if="b.kind === 'desc'">
        <h4 v-if="b.title" class="status-heading">{{ b.title }}</h4>
        <el-descriptions
          border
          class="status-desc"
          :column="b.column"
          size="small"
        >
          <el-descriptions-item
            v-for="(item, ii) in b.items"
            :key="ii"
            :label="item.label"
            :span="item.span ?? 1"
          >
            <template v-if="item.kind === 'tag'">
              <el-tag size="small" :type="item.tagType ?? 'info'">
                {{ item.value }}
              </el-tag>
            </template>
            <template v-else-if="item.kind === 'tags'">
              <el-tag
                v-for="t in item.tags ?? []"
                :key="t"
                class="tag-gap"
                size="small"
                :type="item.tagType ?? 'info'"
              >
                {{ t }}
              </el-tag>
            </template>
            <template v-else-if="item.kind === 'mono'">
              <span class="text-mono">{{ item.value }}</span>
            </template>
            <template v-else-if="item.kind === 'muted'">
              <span class="text-muted">{{ item.value }}</span>
            </template>
            <template v-else>
              {{ item.value }}
            </template>
          </el-descriptions-item>
        </el-descriptions>
      </template>

      <template v-else-if="b.kind === 'table'">
        <h4 v-if="b.title" class="status-heading">{{ b.title }}</h4>
        <el-table border class="status-table" :data="b.rows" size="small">
          <el-table-column
            v-for="col in b.columns"
            :key="col.key"
            :label="col.label"
            :min-width="col.minWidth"
            :prop="col.key"
            :show-overflow-tooltip="
              col.isTooltip === true || col.kind === 'truncate'
            "
            :width="col.width"
          >
            <template #default="{ row }">
              <template v-if="col.kind === 'boolTag'">
                <el-tag
                  size="small"
                  :type="row[col.key] ? 'success' : 'danger'"
                >
                  {{ row[col.key] ? '✓' : '✗' }}
                </el-tag>
              </template>
              <template v-else-if="col.kind === 'checkTag'">
                <el-tag
                  size="small"
                  :type="row[col.key] ? 'success' : 'warning'"
                >
                  {{ row[col.key] ? '✓' : '✗' }}
                </el-tag>
              </template>
              <template v-else-if="col.kind === 'condStatus'">
                <el-tag
                  size="small"
                  :type="row[col.key] === 'True' ? 'success' : 'danger'"
                >
                  {{ row[col.key] }}
                </el-tag>
              </template>
              <template v-else-if="col.kind === 'tag'">
                <el-tag size="small" :type="tagTypeOf(col)">
                  {{ row[col.key] }}
                </el-tag>
              </template>
              <template v-else-if="col.kind === 'tags'">
                <el-tag
                  v-for="t in row[col.key] ?? []"
                  :key="String(t)"
                  class="tag-gap"
                  size="small"
                  type="info"
                >
                  {{ t }}
                </el-tag>
              </template>
              <template
                v-else-if="col.kind === 'mono' || col.kind === 'truncate'"
              >
                <span class="text-mono">{{ row[col.key] }}</span>
              </template>
              <template v-else>
                {{ row[col.key] }}
              </template>
            </template>
          </el-table-column>
        </el-table>
      </template>

      <h4 v-else-if="b.kind === 'heading'" class="status-heading">
        {{ b.text }}
      </h4>
      <el-alert
        v-else-if="b.kind === 'alert'"
        :closable="false"
        class="secret-alert"
        :title="b.text"
        :type="b.type ?? 'warning'"
        show-icon
      />
      <div v-else-if="b.kind === 'empty'" class="status-empty">
        {{ b.text }}
      </div>
      <div v-else-if="b.kind === 'footer'" class="status-footer">
        <span class="text-mono">{{ b.text }}</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.status-pane {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.event-timeline {
  padding: 12px 16px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.event-header {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.event-icon {
  display: inline-flex;
  color: var(--el-text-color-secondary);
}

.event-title {
  flex: 1;
}

.event-loading,
.event-empty {
  padding: 8px 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.event-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.event-item {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 6px 0;
  font-size: 12px;
  border-bottom: 1px dashed var(--el-border-color-lighter);
}

.event-item:last-child {
  border-bottom: none;
}

.event-reason {
  flex-shrink: 0;
}

.event-message {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--el-text-color-regular);
}

.event-warning .event-message {
  color: var(--el-color-warning);
}

.event-time {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.status-heading {
  padding-bottom: 6px;
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  border-bottom: 1px solid var(--el-border-color-light);
}

.status-desc,
.status-table {
  width: 100%;
}

.tag-gap {
  margin-right: 6px;
  margin-bottom: 2px;
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}

.text-muted {
  color: var(--el-text-color-secondary);
}

.secret-alert {
  margin-bottom: 4px;
}

.status-empty {
  padding: 6px 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.status-footer {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
