<script setup lang="ts">
/** Kuboard Addon 市场详情页。 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';

defineOptions({ name: 'KuboardAddonDetail' });

const route = useRoute();

const info = computed(() => ({
  clusterId: String(route.params.clusterId ?? ''),
  name: String(route.params.name ?? ''),
  namespace: String(route.params.namespace ?? ''),
}));
</script>

<template>
  <div class="page">
    <el-card shadow="never">
      <template #header>Addon 详情</template>
      <el-descriptions :column="2" border>
        <el-descriptions-item label="集群">
          {{ info.clusterId }}
        </el-descriptions-item>
        <el-descriptions-item label="名称空间">
          {{ info.namespace }}
        </el-descriptions-item>
        <el-descriptions-item label="名称">
          {{ info.name }}
        </el-descriptions-item>
      </el-descriptions>
      <el-alert
        class="mt-4"
        :closable="false"
        show-icon
        title="Addon 市场目录由内置目录提供，vben 版暂以定位信息展示（待接目录数据）"
        type="info"
      />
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
</style>
