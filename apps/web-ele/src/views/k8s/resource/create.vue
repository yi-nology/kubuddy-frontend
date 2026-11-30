<script setup lang="ts">
/**
 * 通用 K8s 资源「新建」页（YAML 方式）。
 *
 * 路由（后端菜单动态生成）：/k8s/:clusterId/{api|apiGroup}/:version[/namespaces/:namespace]/{resource}
 * ⇒ apiserver 端点是 POST /k8s-api/:clusterId/{api|apis}/:version[/namespaces/:ns]/{resource}
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { parse, stringify } from 'yaml';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';
import { useClusterStore } from '#/store/cluster';

import { resolveResourceContext } from './helpers';

defineOptions({ name: 'K8sResourceCreate' });

const route = useRoute();
const router = useRouter();
const clusterStore = useClusterStore();

const yamlText = ref('');
const saving = ref(false);
const objectName = ref('');

/**
 * 资源定位信息（族 A / 族 B 通用，见 helpers.ts）。
 *
 * 族 A（/k8s/api/{resource}/create）没有 clusterId ⇒ 取集群选择器当前值。
 */
const info = computed(() => {
  const ctx = resolveResourceContext(route);
  return {
    apiGroup: ctx.apiGroup,
    clusterId: ctx.clusterId || clusterStore.currentId,
    namespace: ctx.namespace,
    resource: ctx.resource,
    version: ctx.version,
  };
});

/** 集合端点（POST 用）。 */
const collectionPath = computed(() => {
  const { apiGroup, clusterId, namespace, resource, version } = info.value;
  if (!clusterId || !resource) return '';
  const base = apiGroup ? `/apis/${apiGroup}/${version}` : `/api/${version}`;
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s-api/${clusterId}${base}${ns}/${resource}`;
});

/** kind 猜测（仅作模板提示，用户可改）。 */
function guessKind(resource: string): string {
  if (!resource) return '';
  return resource
    .split(/[-_]/)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('');
}

function template() {
  const { apiGroup, namespace, resource, version } = info.value;
  const apiVersion = apiGroup ? `${apiGroup}/${version}` : version;
  const meta: Record<string, unknown> = { name: '' };
  if (namespace) meta.namespace = namespace;
  return stringify(
    {
      apiVersion,
      kind: guessKind(resource),
      metadata: meta,
    },
    { lineWidth: 120 },
  );
}

async function submit() {
  if (!collectionPath.value) {
    ElMessage.warning('无法从路由解析出资源定位信息');
    return;
  }
  let payload: any;
  try {
    payload = parse(yamlText.value);
  } catch (error: any) {
    ElMessage.error(`YAML 解析失败：${error?.message ?? error}`);
    return;
  }
  if (!payload?.metadata?.name) {
    ElMessage.warning('请在 YAML 的 metadata.name 里填写对象名称');
    return;
  }
  saving.value = true;
  try {
    await requestClient.post<any>(collectionPath.value, payload);
    ElMessage.success('创建成功');
    router.back();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '创建失败');
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  yamlText.value = template();
});
</script>

<template>
  <div class="resource-create">
    <el-alert
      :closable="false"
      class="mb-4"
      show-icon
      title="通用新建页：以 YAML 提交到 apiserver（kind 仅为猜测值，请按实际资源类型修正）"
      type="info"
    />

    <el-descriptions :column="4" border size="small">
      <el-descriptions-item label="集群">
        {{ info.clusterId }}
      </el-descriptions-item>
      <el-descriptions-item label="资源分组">
        {{ info.apiGroup || '（核心组）' }}
      </el-descriptions-item>
      <el-descriptions-item label="资源">
        {{ info.resource }}
      </el-descriptions-item>
      <el-descriptions-item label="命名空间">
        {{ info.namespace || '（集群级）' }}
      </el-descriptions-item>
      <el-descriptions-item label="API 路径" :span="4">
        {{ collectionPath }}
      </el-descriptions-item>
    </el-descriptions>

    <div class="toolbar">
      <el-input
        v-model="objectName"
        class="w-64"
        placeholder="对象名称（写入 metadata.name）"
      />
      <el-button type="primary" :loading="saving" @click="submit">
        创建
      </el-button>
      <el-button @click="yamlText = template()">重置模板</el-button>
      <el-button @click="router.back()">返回</el-button>
    </div>

    <el-input v-model="yamlText" :rows="26" type="textarea" />
  </div>
</template>

<style scoped>
.resource-create {
  padding: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 12px 0;
}

.mb-4 {
  margin-bottom: 16px;
}
</style>
