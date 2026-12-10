<script setup lang="ts">
import type { PanelProps } from './helpers';

/**
 * Event 行展开面板（原版 EventExpandedRow-CYsNHD0g.js，面板 class `event-expand-panel`）。
 *
 * 区块：概览 / 事件详情（规格 §5）。
 * ⚠️ message **不截断**（原版的 80 字截断函数在展开行里没被调用）；
 *    时间戳按原文字符串展示，不做本地化。
 */
import { computed } from 'vue';

import ExpandCard from '../blocks/ExpandCard.vue';
import ExpandField from '../blocks/ExpandField.vue';
import { num, rawOf } from './helpers';
import PanelIcon from './PanelIcon.vue';

defineOptions({ name: 'EventExpandPanel' });

const props = defineProps<PanelProps>();

const raw = computed(() => rawOf(props.row));

const eventType = computed(() => raw.value?.type ?? '');
const reason = computed(() => raw.value?.reason ?? '');
const message = computed(() => raw.value?.message ?? '');
const source = computed(
  () => raw.value?.source?.component || raw.value?.reportingComponent || '',
);
const count = computed(() => num(raw.value?.count));
const firstTimestamp = computed(() => raw.value?.firstTimestamp ?? '');
const lastTimestamp = computed(
  () =>
    raw.value?.lastTimestamp ||
    raw.value?.eventTime ||
    raw.value?.metadata?.creationTimestamp ||
    '',
);

const involved = computed(() => {
  const target = raw.value?.involvedObject;
  if (!target) return undefined;
  return {
    kind: target.kind || '',
    name: target.name || '',
    namespace: target.namespace || '',
  };
});

/** 次数 >= 100 ⇒ warning 标签 + tooltip。 */
const highFrequency = computed(() => count.value >= 100);
const highFrequencyTip = computed(
  () => `已重复发生 ${count.value} 次，可能存在持续故障`,
);
</script>

<template>
  <div class="kb-expand-panel event-expand-panel">
    <ExpandCard
      body-class="expand-card-body--2col"
      title="概览"
      variant="narrow"
    >
      <template #icon><PanelIcon name="tickets" /></template>
      <ExpandField label="类型">
        <el-tag
          class="text-mono"
          effect="dark"
          size="small"
          :type="eventType === 'Warning' ? 'danger' : 'primary'"
        >
          {{ eventType || '-' }}
        </el-tag>
      </ExpandField>
      <ExpandField label="原因" mono>{{ reason || '-' }}</ExpandField>
      <ExpandField full label="关联对象">
        <template v-if="involved">
          <el-tag class="text-mono" effect="plain" size="small" type="primary">
            {{ involved.kind || '-' }}
          </el-tag>
          <span class="text-mono">
            {{ involved.namespace ? `${involved.namespace}/` : ''
            }}{{ involved.name || '-' }}
          </span>
        </template>
        <template v-else>-</template>
      </ExpandField>
      <ExpandField label="来源" mono>{{ source || '-' }}</ExpandField>
      <ExpandField label="次数" mono>
        <el-tooltip
          v-if="highFrequency"
          :content="highFrequencyTip"
          effect="light"
          placement="top"
        >
          <el-tag class="text-mono" effect="dark" size="small" type="warning">
            {{ count }}
          </el-tag>
        </el-tooltip>
        <template v-else>{{ count || 0 }}</template>
      </ExpandField>
      <ExpandField label="首次发生" mono>
        {{ firstTimestamp || '-' }}
      </ExpandField>
      <ExpandField label="最近发生" mono>
        {{ lastTimestamp || '-' }}
      </ExpandField>
    </ExpandCard>

    <ExpandCard plain title="事件详情">
      <template #icon><PanelIcon name="chat" /></template>
      <div v-if="message" class="evt-message text-mono">{{ message }}</div>
      <el-empty v-else description="无消息" :image-size="48" />
    </ExpandCard>
  </div>
</template>

<style scoped>
.evt-message {
  font-size: 12px;
  line-height: 18px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
