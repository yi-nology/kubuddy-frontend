<script setup lang="ts">
/**
 * 通用 K8s 资源详情页。
 *
 * 路由形如 /k8s/:clusterId/{api|group}/:version[/namespaces/:ns]/:resource/:name
 * ⇒ 从路径反解 (apiGroup, resource, namespace, name, version)。
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { requestClient } from '#/api/request';

defineOptions({ name: 'K8sResourceDetail' });

const route = useRoute();

const loading = ref(false);
const error = ref('');
const detail = ref<any>(null);

/** 从详情页路径反解资源信息。 */
const parsed = computed(() => {
  const segs = route.path.split('/').filter(Boolean); // ['k8s', cid, group, version, ...]
  const cid = segs[1] ?? '';
  const group = segs[2] ?? '';
  const version = segs[3] ?? 'v1';
  const rest = segs.slice(4);
  let namespace = '';
  if (rest[0] === 'namespaces') {
    namespace = rest[1] ?? '';
    rest.splice(0, 2);
  }
  const resource = rest[0] ?? '';
  const name = rest[1] ?? '';
  const apiGroup = group === 'api' ? '' : group;
  return { apiGroup, cid, name, namespace, resource, version };
});

/** 拉取对象。 */
async function load() {
  const { apiGroup, cid, name, namespace, resource, version } = parsed.value;
  if (!cid || !resource || !name) {
    error.value = '路由参数不完整';
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const base = apiGroup ? `/apis/${apiGroup}/${version}` : `/api/${version}`;
    const ns = namespace ? `/namespaces/${namespace}` : '';
    detail.value = await requestClient.get<any>(
      `/k8s-api/${cid}${base}${ns}/${resource}/${encodeURIComponent(name)}`,
    );
  } catch (error_: any) {
    error.value = error_?.message ?? '加载失败';
    detail.value = null;
  } finally {
    loading.value = false;
  }
}

/** 扁平化对象，供 el-descriptions 展示。 */
const rows = computed(() => {
  const obj = detail.value;
  if (!obj) return [];
  const meta = obj.metadata ?? {};
  const out: { label: string; value: string }[] = [
    { label: '名称', value: meta.name ?? '' },
    { label: '命名空间', value: meta.namespace ?? '-' },
    { label: '类型', value: obj.kind ?? '' },
    { label: 'API 版本', value: obj.apiVersion ?? '' },
    { label: '创建时间', value: meta.creationTimestamp ?? '' },
    { label: '标签', value: JSON.stringify(meta.labels ?? {}) },
    { label: '注解', value: JSON.stringify(meta.annotations ?? {}) },
  ];
  if (obj.status) {
    out.push({ label: '状态', value: JSON.stringify(obj.status) });
  }
  if (obj.spec) {
    out.push({ label: '规格', value: JSON.stringify(obj.spec) });
  }
  return out;
});

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="resource-detail">
    <el-alert
      v-if="error"
      class="mb-4"
      :closable="false"
      :title="error"
      type="error"
    />
    <el-descriptions v-if="detail" :column="2" border>
      <el-descriptions-item
        v-for="row in rows"
        :key="row.label"
        :label="row.label"
      >
        <pre class="raw">{{ row.value }}</pre>
      </el-descriptions-item>
    </el-descriptions>
    <el-empty v-else-if="!loading && !error" description="暂无数据" />
  </div>
</template>

<style scoped>
.resource-detail {
  padding: 12px;
}

.mb-4 {
  margin-bottom: 16px;
}

.raw {
  margin: 0;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}
</style>
