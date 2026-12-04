<script setup lang="ts">
import type { CapabilityEntry } from '#/api/core/k8s-capability';

import { onMounted, ref } from 'vue';

/**
 * 集群能力探测面板（GET /k8s-capability）。
 *
 * 上游没有「能力探测」专属页面：原版 `k8sCapability-BhsBjZI1.js` 是个 Pinia
 * store，被 `useK8sCapability-CNibDYLA.js` 暴露成 feat/apiVersion/cacheable/
 * can/version 五个读取器，再被 Job / CronJob / DaemonSet / NetworkPolicy /
 * VolumeClaimTemplate 等 8 个以上表单用来决定「当前集群支不支持这个字段」。
 *
 * 复刻端此前完全没有接这条端点 ⇒ 这里补一个**可直接观察**的面板：
 * 把 26 项默认能力的原始判定结果摊开，既能自证能力探测通了，也为后续把
 * useK8sCapability 接进各表单提供唯一真相源。
 */
import { ElMessage } from '#/adapter/element-plus';
import {
  getCapabilities,
  K8S_CAPABILITY_FEATURES,
} from '#/api/core/k8s-capability';

defineOptions({ name: 'ClusterCapabilityPanel' });

const props = defineProps<{ clusterId: string }>();

const loading = ref(false);
const error = ref('');
const version = ref('');
const rows = ref<{ log: string; name: string; value: string }[]>([]);

/** 能力值可能是 bool / string / 对象 ⇒ 统一成可读文本。 */
function renderValue(entry?: CapabilityEntry) {
  const v = entry?.value;
  if (v === undefined || v === null) {
    return '-';
  }
  if (typeof v === 'string') {
    return v;
  }
  if (typeof v === 'boolean') {
    return String(v);
  }
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

async function load() {
  if (!props.clusterId) {
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const res = await getCapabilities({
      clusterId: props.clusterId,
      features: K8S_CAPABILITY_FEATURES.join(','),
    });
    version.value = res?.clusterVersion ?? '';
    const caps = res?.capabilities ?? {};
    rows.value = K8S_CAPABILITY_FEATURES.map((name) => ({
      log: caps[name]?.decisionLog ?? '',
      name,
      value: renderValue(caps[name]),
    }));
  } catch (error_: any) {
    error.value = error_?.message ?? '能力探测失败';
    rows.value = [];
    ElMessage.error(error.value);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <el-card shadow="never">
    <template #header>
      <div class="head">
        <span>集群能力</span>
        <span class="meta">
          集群版本：{{ version || '-' }} ／ 能力项：{{ rows.length }}
        </span>
        <el-button :loading="loading" size="small" @click="load">
          重新探测
        </el-button>
      </div>
    </template>

    <el-alert v-if="error" :closable="false" :title="error" type="error" />

    <el-table v-loading="loading" :data="rows" border size="small">
      <el-table-column label="能力" min-width="220" prop="name" />
      <el-table-column label="判定值" min-width="200">
        <template #default="{ row }">
          <el-tag
            :type="row.value === 'true' ? 'success' : 'info'"
            size="small"
          >
            {{ row.value }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="判定说明" min-width="260">
        <template #default="{ row }">
          <span class="log">{{ row.log || '-' }}</span>
        </template>
      </el-table-column>
    </el-table>
  </el-card>
</template>

<style scoped>
.head {
  display: flex;
  gap: 12px;
  align-items: center;
}

.meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.log {
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
}
</style>
