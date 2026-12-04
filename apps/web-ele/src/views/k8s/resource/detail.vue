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

import DebugContainerDialog from './components/DebugContainerDialog.vue';
import MetricsPanel from './components/MetricsPanel.vue';
import PodFilesDialog from './components/PodFilesDialog.vue';
import ResourceHistory from './components/ResourceHistory.vue';
import RestartWorkloadDialog from './components/RestartWorkloadDialog.vue';
import ServiceProxyDialog from './components/ServiceProxyDialog.vue';
import UpdateImageTagDialog from './components/UpdateImageTagDialog.vue';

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

// ---------------------------------------------------------------------------
// 运维动作（上游 cd.kuboard.cn + 调试容器）
// ---------------------------------------------------------------------------

/** 工作负载类型 ⇒ 可重启 / 可改镜像 tag（kind 取上游枚举值）。 */
const WORKLOAD_KINDS = new Set(['daemonsets', 'deployments', 'statefulsets']);

const workloadKind = computed(() => {
  const r = parsed.value.resource;
  return WORKLOAD_KINDS.has(r) ? r : '';
});

/** Pod ⇒ 可注入调试容器 / 容器文件。 */
const isPod = computed(() => parsed.value.resource === 'pods');

/** Service ⇒ 可做端口代理（Pod 也可以，走 podIP）。 */
const isService = computed(() => parsed.value.resource === 'services');

/** 端口代理支持的对象类型（后端 proxy-discover 只认这两个）。 */
const proxyResource = computed(() => {
  if (isPod.value) return 'pods';
  if (isService.value) return 'services';
  return '';
});

/** Pod 里的容器名（文件上传/下载要能选容器）。 */
const containers = computed<string[]>(() =>
  ((detail.value?.spec?.containers ?? []) as any[])
    .map((c) => String(c?.name ?? ''))
    .filter(Boolean),
);

const restartVisible = ref(false);
const imageTagVisible = ref(false);
const debugVisible = ref(false);
/** 容器文件（下载/上传）。 */
const filesVisible = ref(false);
/** 端口代理。 */
const proxyVisible = ref(false);
/** 变更历史（上游 K8sHistory：按月加载审计修订记录）。 */
const historyVisible = ref(false);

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
    <!-- 变更历史对所有资源可用；工作负载 / Pod 另有专属运维按钮 -->
    <div v-if="detail" class="ops">
      <el-button size="small" @click="historyVisible = true">
        变更历史
      </el-button>
      <el-button
        v-if="workloadKind"
        size="small"
        @click="restartVisible = true"
      >
        重启工作负载
      </el-button>
      <el-button
        v-if="workloadKind"
        size="small"
        @click="imageTagVisible = true"
      >
        修改镜像 tag
      </el-button>
      <el-button v-if="isPod" size="small" @click="debugVisible = true">
        注入调试容器
      </el-button>
      <el-button
        v-if="isPod"
        data-testid="btn-pod-files"
        size="small"
        @click="filesVisible = true"
      >
        容器文件
      </el-button>
      <el-button
        v-if="proxyResource"
        data-testid="btn-port-proxy"
        size="small"
        @click="proxyVisible = true"
      >
        端口代理
      </el-button>
    </div>
    <!-- 监控面板只对 Pod / Node 渲染（原版 MetricsPanel 的 targetType 收敛） -->
    <MetricsPanel
      v-if="parsed.resource === 'pods'"
      :cluster-id="parsed.cid"
      :target-name="parsed.name"
      :target-namespace="parsed.namespace"
      target-type="pod"
    />
    <MetricsPanel
      v-else-if="parsed.resource === 'nodes'"
      :cluster-id="parsed.cid"
      :target-name="parsed.name"
      :target-namespace="parsed.namespace"
      target-type="node"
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

    <ResourceHistory
      v-model="historyVisible"
      :api-group="parsed.apiGroup"
      :cluster-id="parsed.cid"
      :name="parsed.name"
      :namespace="parsed.namespace"
      :namespaced="!!parsed.namespace"
      :resource="parsed.resource"
    />
    <RestartWorkloadDialog
      v-model="restartVisible"
      :api-version="detail?.apiVersion"
      :cluster="parsed.cid"
      :kind="workloadKind"
      :name="parsed.name"
      :namespace="parsed.namespace"
      :object-kind="detail?.kind"
    />
    <UpdateImageTagDialog
      v-model="imageTagVisible"
      :cluster="parsed.cid"
      :kind="workloadKind"
      :name="parsed.name"
      :namespace="parsed.namespace"
      :workload="detail"
    />
    <DebugContainerDialog
      v-model="debugVisible"
      :cluster-id="parsed.cid"
      :namespace="parsed.namespace"
      :pod-name="parsed.name"
    />
    <PodFilesDialog
      v-model="filesVisible"
      :cluster-id="parsed.cid"
      :containers="containers"
      :namespace="parsed.namespace"
      :pod-name="parsed.name"
    />
    <ServiceProxyDialog
      v-model="proxyVisible"
      :cluster-id="parsed.cid"
      :name="parsed.name"
      :namespace="parsed.namespace"
      :resource="proxyResource"
    />
  </div>
</template>

<style scoped>
.resource-detail {
  padding: 12px;
}

.mb-4 {
  margin-bottom: 16px;
}

.ops {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.raw {
  margin: 0;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}
</style>
