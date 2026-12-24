<script setup lang="ts">
/** 编辑 Kubernetes 集群基本信息（结构对齐原版 v4.3.7.1）。 */
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { getCluster } from '#/api/core/cluster';
import { requestClient } from '#/api/request';

import ClusterImportForm from '../components/ClusterImportForm.vue';

defineOptions({ name: 'ClusterEdit' });

const route = useRoute();
const router = useRouter();
const loading = ref(false);
const submitting = ref(false);
const cluster = ref<any>(null);

const uid = computed(() => String(route.params.uid ?? ''));

async function load() {
  loading.value = true;
  try {
    cluster.value = await getCluster(uid.value);
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
}

/** 这些字段只能随「全量 PUT /cluster/:uid」一起改（后端 /config 不接收）。 */
function importFieldsChanged(payload: any): boolean {
  const spec = cluster.value?.spec ?? {};
  const next = payload?.spec ?? {};
  return (
    (payload?.metadata?.name ?? '') !== (cluster.value?.metadata?.name ?? '') ||
    (next.apiServerUrl ?? '') !== (spec.apiServerUrl ?? '') ||
    (next.proxyUrl ?? '') !== (spec.proxyUrl ?? '') ||
    Boolean(next.apiServerSkipVerifyHostname) !==
      Boolean(spec.apiServerSkipVerifyHostname ?? true) ||
    (next.importType ?? 'kubeconfig') !== (spec.importType ?? 'kubeconfig')
  );
}

/**
 * 保存集群基本信息。
 *
 * 后端全量 PUT /cluster/:uid 要求 spec.importType / importSecretInfo / apiServerUrl
 * 全部非空，而 GET 不回传 importSecretInfo ⇒ 未重填凭据时改基本信息必 400（#94）：
 *   · 重填了凭据（kubeconfig / Token）⇒ 走全量 PUT（会校验凭据并探活）；
 *   · 未重填凭据 ⇒ 走部分更新端点 /config，只更新
 *     description / timeZone / serviceNodePortRange；
 *   · 未重填凭据却改了导入相关字段 ⇒ 提示需重新填写凭据，不发必失败请求。
 */
async function onSubmit(payload: any) {
  const secret = String(payload?.spec?.importSecretInfo ?? '').trim();
  if (!secret && importFieldsChanged(payload)) {
    ElMessage.warning(
      '修改集群名称 / apiServer / proxyUrl / 跳过主机名校验 / 导入方式 时，请重新填写 kubeconfig 或 Token 以校验凭据',
    );
    return;
  }
  submitting.value = true;
  try {
    const base = `/api/cluster.kubuddy.cn/v4/cluster/${encodeURIComponent(uid.value)}`;
    if (secret) {
      await requestClient.put<any>(base, payload);
    } else {
      await requestClient.put<any>(`${base}/config`, {
        description: payload?.spec?.description ?? '',
        serviceNodePortRange: payload?.spec?.serviceNodePortRange ?? '',
        timeZone: payload?.spec?.timeZone ?? '',
      });
    }
    ElMessage.success('修改成功');
    router.push(`/cluster/clusters/${uid.value}`);
  } catch (error: any) {
    ElMessage.error(error?.message ?? '修改失败');
  } finally {
    submitting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="page-head">
      <span class="page-title">编辑 Kubernetes 集群基本信息</span>
    </div>
    <div class="header-card">
      <span class="header-text"
        >在 kubeconfig 或 secret token 失效后，可以在此处修改集群对应的
        kubeconfig / secret token 信息，以便正确连接集群。</span
      >
    </div>
    <div class="main-card">
      <ClusterImportForm
        v-if="cluster"
        :initial="cluster"
        submit-text="修改集群导入信息"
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
