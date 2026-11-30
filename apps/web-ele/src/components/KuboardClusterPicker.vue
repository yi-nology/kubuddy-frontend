<script setup lang="ts">
/** 顶栏集群选择器（KuBuddy 语义：选中集群全局生效）。 */
import { computed, onMounted } from 'vue';

import { useClusterStore } from '#/store/cluster';

defineOptions({ name: 'KuboardClusterPicker' });

const clusterStore = useClusterStore();

const options = computed(() =>
  clusterStore.clusters.map((c: any) => ({
    label: c?.metadata?.name ?? '',
    value: c?.metadata?.uid ?? '',
  })),
);

onMounted(() => {
  clusterStore.load();
});
</script>

<template>
  <el-select
    v-if="options.length > 0"
    v-model="clusterStore.currentId"
    class="cluster-picker"
    placeholder="选择集群"
    size="small"
  >
    <el-option
      v-for="o in options"
      :key="o.value"
      :label="o.label"
      :value="o.value"
    />
  </el-select>
</template>

<style scoped>
.cluster-picker {
  width: 180px;
  margin-right: 12px;
}
</style>
