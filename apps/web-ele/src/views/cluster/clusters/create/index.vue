<script setup lang="ts">
/** 导入 Kubernetes 集群（结构对齐原版 v4.3.7.1）。 */
import { ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

import ClusterImportForm from '../components/ClusterImportForm.vue';

defineOptions({ name: 'ClusterCreate' });

const router = useRouter();
const submitting = ref(false);

async function onSubmit(payload: any) {
  submitting.value = true;
  try {
    await requestClient.post<any>(
      '/api/cluster.kubuddy.cn/v4/cluster',
      payload,
    );
    ElMessage.success('导入成功');
    router.push('/cluster/clusters');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '导入失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <span class="page-title">导入 Kubernetes 集群</span>
    </div>
    <div class="header-card">
      <span class="header-text"
        >将 Kubernetes 集群导入到 Kuboard 之后，并不影响 Kubernetes
        集群的独立性。 也就是说，即使在 Kuboard 不可用的情况下，Kubernetes
        集群仍然可以正常工作。</span
      >
    </div>
    <div class="main-card">
      <ClusterImportForm
        submit-text="导入集群"
        :submitting="submitting"
        @cancel="router.back()"
        @submit="onSubmit"
      />
    </div>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
}

.page-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.header-card,
.main-card {
  padding: 14px 18px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.header-text {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
