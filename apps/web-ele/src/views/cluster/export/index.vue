<script setup lang="ts">
/**
 * 导出 K8S 对象。
 *
 * ⚠️ 这一页之前**放错了内容**：vben 化时把「导出 K8S 对象」做成了「集群配置快照」
 *   （GET /api/config.kubuddy.cn/v4/backup 打 JSON）⇒ 与原版语义完全不同。
 *   原版这一页（/src/views/cluster/export/index.vue + Workloads / Services /
 *   ConfigMaps / Secrets / Ingresses / AnyKind 子组件）的流程是：
 *     选集群 + 名称空间 → 选对象类别（工作负载/服务/配置/应用路由/Secrets/其他对象）
 *     → 勾选具体对象 → 导出 YAML（可选「导出精简的 YAML」，不含 metadata 等字段）。
 *   现在按原版语义重做。
 */
import { computed, onMounted, ref, watch } from 'vue';

import { stringify } from 'yaml';

import { ElMessage } from '#/adapter/element-plus';
import { listClusters, unwrapList } from '#/api/core/cluster';
import { k8sGetPath, k8sList } from '#/api/core/k8s';

defineOptions({ name: 'ClusterExportK8sObjects' });

interface ResourceDef {
  apiGroup: string;
  kind: string;
  resource: string;
}

interface ExportItem {
  key: string;
  kind: string;
  name: string;
  namespace: string;
  obj: any;
}

const clusters = ref<any[]>([]);
const clusterId = ref('');
const namespace = ref('');
const namespaces = ref<string[]>([]);
const step = ref(1);
const loading = ref(false);
const exporting = ref(false);
const slim = ref(false);
const items = ref<ExportItem[]>([]);
const selectedKeys = ref<string[]>([]);

/** 六大类（原版页面上的六个入口）。 */
const CATEGORIES: { defs: ResourceDef[]; key: string; label: string }[] = [
  {
    defs: [
      { apiGroup: 'apps', kind: 'Deployment', resource: 'deployments' },
      { apiGroup: 'apps', kind: 'StatefulSet', resource: 'statefulsets' },
      { apiGroup: 'apps', kind: 'DaemonSet', resource: 'daemonsets' },
    ],
    key: 'workload',
    label: '选择工作负载',
  },
  {
    defs: [{ apiGroup: '', kind: 'Service', resource: 'services' }],
    key: 'service',
    label: '选择服务',
  },
  {
    defs: [{ apiGroup: '', kind: 'ConfigMap', resource: 'configmaps' }],
    key: 'configmap',
    label: '选择配置',
  },
  {
    defs: [
      { apiGroup: 'networking.k8s.io', kind: 'Ingress', resource: 'ingresses' },
    ],
    key: 'ingress',
    label: '选择应用路由',
  },
  {
    defs: [{ apiGroup: '', kind: 'Secret', resource: 'secrets' }],
    key: 'secret',
    label: '选择Secrets',
  },
  {
    defs: [
      { apiGroup: '', kind: 'ServiceAccount', resource: 'serviceaccounts' },
      {
        apiGroup: '',
        kind: 'PersistentVolumeClaim',
        resource: 'persistentvolumeclaims',
      },
      {
        apiGroup: 'networking.k8s.io',
        kind: 'NetworkPolicy',
        resource: 'networkpolicies',
      },
      { apiGroup: 'batch', kind: 'CronJob', resource: 'cronjobs' },
      { apiGroup: 'batch', kind: 'Job', resource: 'jobs' },
    ],
    key: 'other',
    label: '选择其他对象',
  },
];

const activeCategories = ref<string[]>([]);

const selectedItems = computed(() =>
  items.value.filter((i) => selectedKeys.value.includes(i.key)),
);

/**
 * 第 1 步能否进入第 2 步。
 *
 * ⚠️ 只要求「集群 + 名称空间」：**对象类别是在第 2 步勾的**
 *   （原版也是选完集群/名称空间后才出现对象类别）。
 *   ⚠️ 曾误把 activeCategories 也写进这里 ⇒ 第 2 步的类别还没机会勾，
 *   ⇒ 第 1 步的「下一步」永远 disabled ⇒ **导出页不可用**。
 *   （语义对拍探针只看得见第 1 步、看不出按钮 disabled ⇒ 由功能门 kb_import_export_check.mjs 抓。）
 */
const canNext = computed(
  () => clusterId.value.length > 0 && namespace.value.length > 0,
);

async function loadNamespaces() {
  namespaces.value = [];
  if (!clusterId.value) return;
  try {
    const res: any = await k8sGetPath(clusterId.value, '/api/v1/namespaces');
    const list = res?.items ?? [];
    namespaces.value = list
      .map((n: any) => n?.metadata?.name)
      .filter((n: unknown): n is string => typeof n === 'string');
    const first = namespaces.value[0];
    if (first && !namespaces.value.includes(namespace.value)) {
      namespace.value = first;
    }
  } catch {
    namespaces.value = [];
  }
}

async function loadItems() {
  loading.value = true;
  items.value = [];
  selectedKeys.value = [];
  try {
    const collected: ExportItem[] = [];
    for (const cat of CATEGORIES) {
      if (!activeCategories.value.includes(cat.key)) continue;
      for (const def of cat.defs) {
        try {
          const res: any = await k8sList(
            clusterId.value,
            def.apiGroup,
            def.resource,
            namespace.value,
          );
          const list = res?.items ?? [];
          list.forEach((o: any) => {
            collected.push({
              key: `${def.kind}/${o?.metadata?.name ?? ''}/${
                o?.metadata?.namespace ?? namespace.value
              }`,
              kind: def.kind,
              name: o?.metadata?.name ?? '',
              namespace: o?.metadata?.namespace ?? namespace.value,
              obj: o,
            });
          });
        } catch {
          /* 该资源不存在/无权限 ⇒ 跳过 */
        }
      }
    }
    items.value = collected;
    selectedKeys.value = collected.map((i) => i.key);
  } finally {
    loading.value = false;
  }
}

/** 精简导出：去掉 metadata / status 等「只属于源集群」的字段。 */
function slimObject(obj: any): any {
  const out: any = {};
  Object.keys(obj ?? {}).forEach((k) => {
    if (k === 'metadata' || k === 'status') return;
    out[k] = obj[k];
  });
  return out;
}

async function doExport() {
  if (exporting.value) return;
  if (selectedItems.value.length === 0) {
    ElMessage.warning('请先选择要导出的对象');
    return;
  }
  exporting.value = true;
  try {
    const docs = selectedItems.value.map((i) =>
      slim.value ? slimObject(i.obj) : i.obj,
    );
    const text = docs.map((d) => stringify(d)).join('---\n');
    const blob = new Blob([text], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kuboard-export-${namespace.value}.yaml`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    ElMessage.success('导出成功');
  } catch (error: any) {
    ElMessage.error(`导出失败: ${error?.message ?? String(error)}`);
  } finally {
    exporting.value = false;
  }
}

function next() {
  if (step.value < 2) {
    step.value = 2;
    void loadItems();
  }
}

/**
 * 勾选对象类别 ⇒ 重新拉清单。
 *
 * ⚠️ **必需**：进入第 2 步时 §loadItems()§ 跑一次，那时**一个类别都没勾**
 *   ⇒ 清单必然是空 ⇒ 勾完类别也不刷新 ⇒ 页面恒显「共 0 个待导出的对象」
 *   （实测：集群里有 3 个 Deployment，页面列出 0 行）。
 *   ⇒ 类别变化必须触发重载。
 */
watch(activeCategories, () => {
  if (step.value === 2) void loadItems();
});

function prev() {
  if (step.value > 1) step.value = 1;
}

onMounted(async () => {
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 100 });
    clusters.value = unwrapList(res);
    if (clusters.value.length > 0) {
      clusterId.value = clusters.value[0]?.metadata?.uid ?? '';
      await loadNamespaces();
    }
  } catch {
    clusters.value = [];
  }
});
</script>

<template>
  <div v-loading="exporting" class="page">
    <el-steps :active="step" align-center class="mb-4" finish-status="success">
      <el-step title="请选择集群和名称空间" />
      <el-step title="选择要导出的对象" />
    </el-steps>

    <el-card v-if="step === 1" shadow="never">
      <template #header>请选择集群和名称空间</template>
      <el-form inline>
        <el-form-item label="集群：">
          <el-select
            v-model="clusterId"
            class="w-64"
            placeholder="请选择"
            @change="loadNamespaces"
          >
            <el-option
              v-for="c in clusters"
              :key="c?.metadata?.uid"
              :label="c?.metadata?.name"
              :value="c?.metadata?.uid"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="名称空间：">
          <el-select v-model="namespace" class="w-64" placeholder="请选择">
            <el-option
              v-for="ns in namespaces"
              :key="ns"
              :label="ns"
              :value="ns"
            />
          </el-select>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card v-else shadow="never">
      <template #header>选择要导出的对象</template>
      <el-checkbox-group v-model="activeCategories" class="mb-4">
        <el-checkbox v-for="cat in CATEGORIES" :key="cat.key" :label="cat.key">
          {{ cat.label }}
        </el-checkbox>
      </el-checkbox-group>
      <el-table
        v-loading="loading"
        :data="items"
        :selectable="() => true"
        size="small"
        @selection-change="
          (rows: any[]) => (selectedKeys = rows.map((r: any) => r.key))
        "
      >
        <el-table-column type="selection" width="50" />
        <el-table-column label="类型" prop="kind" width="200" />
        <el-table-column label="名称" prop="name" />
        <el-table-column label="名称空间" prop="namespace" width="160" />
      </el-table>
      <div class="mt-4">共 {{ selectedItems.length }} 个待导出的对象</div>
      <el-checkbox v-model="slim" class="mt-2">
        导出精简的 YAML（不包含 metadata 等字段）
      </el-checkbox>
    </el-card>

    <div class="actions">
      <el-button v-if="step > 1" @click="prev">上一步</el-button>
      <el-button
        v-if="step === 1"
        :disabled="!canNext"
        type="primary"
        @click="next"
      >
        下一步
      </el-button>
      <el-button
        v-if="step === 2"
        :loading="exporting"
        type="primary"
        @click="doExport"
      >
        导出
      </el-button>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.mb-4 {
  margin-bottom: 16px;
}

.mt-2 {
  margin-top: 8px;
}

.mt-4 {
  margin-top: 16px;
}

.w-64 {
  width: 260px;
}

.actions {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}
</style>
