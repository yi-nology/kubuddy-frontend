<script setup lang="ts">
import { computed, ref, watch } from 'vue';

/**
 * KuBuddy 通知浮层（顶栏铃铛）。
 *
 * 结构沿用原版：「K8S事件 (N)」/「待办 (M)」两个页签 + 底部「关闭」；
 * 待办里出现 modifyPassword / bindMfa ⇒ **自动展开并切到「待办」页签**。
 */
import { EpBell } from '#/components/epIcons';
import { useNoticeEvents } from '#/composables/useNoticeEvents';

defineOptions({ name: 'KubuddyNotice' });

const { eventCount, noticeEvents, noticeOpen, noticeTab, todoCount, todos } =
  useNoticeEvents();

const visible = ref(false);
const tab = ref<'events' | 'todos'>('events');

watch(noticeOpen, (v) => {
  if (v) {
    visible.value = true;
    tab.value = noticeTab.value;
  }
});
watch(noticeTab, (v) => {
  tab.value = v;
});

const badge = computed(() => eventCount.value + todoCount.value);
</script>

<template>
  <div id="message" class="message kb-header-message">
    <el-popover
      v-model:visible="visible"
      placement="bottom-end"
      :width="800"
      trigger="click"
    >
      <template #reference>
        <el-badge
          class="item notice-trigger"
          :hidden="badge === 0"
          :value="badge"
        >
          <button
            aria-label="消息通知"
            class="header-icon-btn header-icon-btn--default"
            type="button"
          >
            <i class="el-icon"><EpBell /></i>
          </button>
        </el-badge>
      </template>

      <el-tabs v-model="tab" class="notice-tabs">
        <el-tab-pane :label="`K8S事件 (${eventCount})`" name="events">
          <div class="notice-list">
            <div v-if="noticeEvents.length === 0" class="notice-empty">
              暂无事件
            </div>
            <div
              v-for="(e, idx) in noticeEvents"
              :key="idx"
              class="notice-item"
            >
              <div class="notice-item-title">
                {{ e.clusterName }} {{ e.namespace }}/{{ e.name }}
              </div>
              <div class="notice-item-desc">{{ e.reason }} {{ e.message }}</div>
              <div class="notice-item-time">{{ e.time }}</div>
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane :label="`待办 (${todoCount})`" name="todos">
          <div class="notice-list">
            <div v-if="todos.length === 0" class="notice-empty">暂无待办</div>
            <div v-for="(t, idx) in todos" :key="idx" class="notice-item">
              <div class="notice-item-title">{{ t.type }}</div>
              <div class="notice-item-desc">{{ t.description }}</div>
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>

      <div class="notice-footer">
        <el-button link size="small" @click="visible = false">关闭</el-button>
      </div>
    </el-popover>
  </div>
</template>

<style scoped>
.notice-trigger {
  cursor: pointer;
}

.notice-tabs :deep(.el-tabs__content) {
  max-height: 320px;
  overflow: auto;
}

.notice-list {
  min-height: 60px;
}

.notice-item {
  padding: 8px 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.notice-item-title {
  font-size: 13px;
  font-weight: 600;
}

.notice-item-desc {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.notice-item-time {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.notice-empty {
  padding: 24px 0;
  color: var(--el-text-color-secondary);
  text-align: center;
}

.notice-footer {
  padding-top: 6px;
  text-align: right;
}
</style>
