<script setup lang="ts">
/** 集群详情页。 */
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { getCluster } from '#/api/core/cluster';
import { requestClient } from '#/api/request';
import DetailPanel from '#/views/_shared/DetailPanel.vue';

import CapabilityPanel from './components/CapabilityPanel.vue';

defineOptions({ name: 'ClusterDetail' });

const route = useRoute();
const loading = ref(false);
const error = ref('');
const detail = ref<any>(null);

const uid = computed(() => String(route.params.uid ?? ''));
const requestUrl = computed(
  () => `/api/cluster.kubuddy.cn/v4/cluster/${encodeURIComponent(uid.value)}`,
);

const rows = computed(() => {
  const d = detail.value;
  if (!d) return [];
  return [
    { label: '名称', value: d?.metadata?.name ?? '' },
    { label: 'UID', value: d?.metadata?.uid ?? '' },
    { label: 'API Server 地址', value: d?.spec?.apiServerUrl ?? '' },
    { label: '代理地址', value: d?.spec?.proxyUrl ?? '' },
    {
      label: '跳过主机名校验',
      value: String(d?.spec?.apiServerSkipVerifyHostname ?? false),
    },
    { label: '导入类型', value: d?.spec?.importType ?? '' },
    { label: '时区', value: d?.spec?.timeZone ?? '' },
    { label: '描述', value: d?.spec?.description ?? '' },
    { label: '导入状态', value: d?.status?.importStatus ?? '' },
    { label: '健康状态', value: d?.status?.status ?? '' },
    { label: '健康原因', value: d?.status?.healthStatusReason ?? '' },
    { label: '创建时间', value: d?.metadata?.createTime ?? '' },
  ];
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    detail.value = await getCluster(uid.value);
  } catch (error_: any) {
    error.value = error_?.message ?? '加载失败';
    detail.value = null;
  } finally {
    loading.value = false;
  }
}

async function ping() {
  try {
    await requestClient.post<any>(
      `/api/cluster.kubuddy.cn/v4/cluster/${encodeURIComponent(uid.value)}/ping-apiserver`,
    );
    await load();
  } catch (error_: any) {
    error.value = error_?.message ?? '探测失败';
  }
}

onMounted(load);
</script>

<template>
  <div class="page">
    <div class="toolbar">
      <el-button size="small" @click="ping">探测连通性</el-button>
      <el-button size="small" @click="load">刷新</el-button>
    </div>
    <DetailPanel
      :error="error"
      :loading="loading"
      :request-url="requestUrl"
      :rows="rows"
    />

    <CapabilityPanel v-if="uid" :cluster-id="uid" class="mt-3" />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.mt-3 {
  margin-top: 12px;
}
</style>
