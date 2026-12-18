<script setup lang="ts">
/**
 * 顶栏的 K8s 对象上下文条（集群 / 名称空间 / 详情 + 页签按钮组）。
 *
 * 位置对齐原版：`header > .tool-bar-lf > .tool-bar-lf__context`
 *   `.k8s-object-crumb`（k8s-object-key-value 段）＋ `.object-view-tabs`（el-button-group）。
 * 仅资源详情页显示（detail.vue 挂载时调用 showDetailTabs）。
 */
import { detailTabsState as s } from '#/views/k8s/resource/detailTabs';
</script>

<template>
  <div v-if="s.visible" class="kb-detail-context text-mono">
    <div class="k8s-object-crumb">
      <template v-for="(seg, index) in s.crumb" :key="seg.key">
        <span v-if="index > 0" class="k8s-object-slash"> / </span>
        <span class="k8s-object-key-value">
          <span class="k8s-object-key">{{ seg.key }}</span>
          <span class="k8s-object-value" :title="seg.value">{{
            seg.value
          }}</span>
        </span>
      </template>
    </div>
    <el-button-group class="object-view-tabs">
      <el-button
        v-for="item in s.tabs"
        :key="item.name"
        :data-testid="`view-tab-${item.name}`"
        :plain="s.active !== item.name"
        :type="s.active === item.name ? 'primary' : 'default'"
        size="small"
        @click="s.switchTab(item.name)"
      >
        {{ item.label }}
      </el-button>
    </el-button-group>
  </div>
</template>

<style scoped>
.kb-detail-context {
  display: flex;
  gap: 12px;
  align-items: center;
  min-width: 0;
  margin-left: 8px;
}

.k8s-object-crumb {
  display: flex;
  gap: 4px;
  align-items: center;
  font-size: 12px;
  white-space: nowrap;
}

.k8s-object-key-value {
  display: inline-flex;
  gap: 4px;
  align-items: baseline;
}

.k8s-object-key {
  color: var(--el-text-color-secondary);
}

.k8s-object-slash {
  color: var(--el-text-color-placeholder);
}

.object-view-tabs {
  flex-shrink: 0;
}
</style>
