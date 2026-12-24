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
    // 初始不选中：表格复选框初始都是未勾选态，selectedKeys 必须与表格勾选态一致
    // （否则「不勾也导出全部、勾一个反而丢其余」）。selectedKeys 只由 selection-change 驱动。
    selectedKeys.value = [];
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
  // ⚠️ 原版**不预选**集群/名称空间（实测两处下拉文案都是「请选择」）⇒ 只加载列表
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 100 });
    clusters.value = unwrapList(res);
  } catch {
    clusters.value = [];
  }
});
</script>

<template>
  <!--
    页头与页内容按原版运行时 DOM 还原（实测原版 /cluster/export）：
      .width-full.kb-page
      ├─ .kb-page__title-row（i.kb-page-title-icon 上传图标 + span.kb-page__title「导出 K8S 对象」
      │    + 空 .kb-page__pre-buttons + .el-button-group.kb-page__buttons）
      └─ .kb-page__content[gap 12px] > el-card.is-never-shadow > .el-card__body
           ├─ .mb20.kb-title「请选择集群和名称空间」
           └─ form.el-form--label-right（label 宽 180px，select 占满 full-width text-mono）
    ⚠️ 原版这一页**没有步骤条**（实测 .el-step 数量 = 0），步骤感由 .kb-title 文案表达。
  -->
  <div v-loading="exporting" class="width-full kb-page">
    <div class="kb-page__title-row width-full flx-justify-between">
      <div class="kb-page__title-left">
        <i class="el-icon kb-page-title-icon">
          <svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
            <path
              d="M160 832h704a32 32 0 1 1 0 64H160a32 32 0 1 1 0-64m384-578.304V704h-64V247.296L237.248 490.048 192 444.8 508.8 128l316.8 316.8-45.312 45.248z"
              fill="currentColor"
            />
          </svg>
        </i>
        <span class="kb-page__title">导出 K8S 对象</span>
      </div>
      <div class="kb-page__pre-buttons"></div>
      <div class="kb-page__buttons">
        <div class="el-button-group kb-page__buttons">
          <el-button v-if="step > 1" @click="prev">上一步</el-button>
          <el-button v-if="step === 1 && canNext" type="primary" @click="next">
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
    </div>

    <div class="kb-page__content">
      <el-card v-if="step === 1" class="kb-page-main" shadow="never">
        <div class="mb20 kb-title">请选择集群和名称空间</div>
        <el-form label-position="right" label-width="180px">
          <el-form-item label="集群：">
            <el-select
              v-model="clusterId"
              class="full-width text-mono"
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
          <!--
            原版（index-KvIxkXxy.js）：namespace 标签的文案本身以「， 」开头
            （i18n key `namespace` = "， 名称空间："）⇒ 逗号在**标签前**，不在
            集群选择器之后。复刻此前把逗号做成集群选择器后的 <span class="sep">
            ⇒ 采集到的标签文本是「名称空间：」，与原版不一致。此处照抄原版口径。
            ⚠️ 2026-12-14 补（r15 冻结口径采集）：原版两个标签**都带全角冒号**（「集群：」/「， 名称空间：」），
            复制侧两个都少了冒号 ⇒ 采集报「集群」/「， 名称空间」与原版「集群：」/「， 名称空间：」不一致。
          -->
          <el-form-item label="， 名称空间：">
            <el-select
              v-model="namespace"
              class="full-width text-mono"
              placeholder="请选择"
            >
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

      <el-card v-else class="kb-page-main" shadow="never">
        <div class="mb20 kb-title">选择要导出的对象</div>
        <el-checkbox-group v-model="activeCategories" class="mb-4">
          <el-checkbox
            v-for="cat in CATEGORIES"
            :key="cat.key"
            :label="cat.key"
          >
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
    </div>
  </div>
</template>

<style scoped>
/* 页头/页内容（原版 .kb-page 结构，度量取自原版运行时实测） */
.kb-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0 12px;
}

.kb-page__title-row {
  display: flex;
  align-items: center;
  padding: 12px 0;
}

.flx-justify-between {
  justify-content: space-between;
}

.kb-page__title-left {
  display: flex;
  gap: 6px;
  align-items: center;
}

.kb-page-title-icon {
  font-size: 16px;
  color: var(--el-text-color-regular);
}

.kb-page__title {
  font-size: 20px;
  font-weight: 600;
  color: var(--el-color-primary);
}

.kb-page__pre-buttons {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-right: 12px;
  margin-left: auto;
}

.kb-page__buttons {
  display: flex;
  align-items: center;
}

.kb-page__content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.kb-page-main {
  padding: 12px;
  overflow: auto;
}

.kb-title {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.mb20 {
  margin-bottom: 20px;
}

/* 原版把「， 」放在 namespace 标签文案开头（见上方注释）⇒ 此处不再需要分隔符样式。 */
.sep {
  margin-left: 4px;
  color: var(--el-text-color-secondary);
}

.full-width {
  width: 100%;
}

.text-mono {
  font-family: 'JetBrains Mono', Menlo, Consolas, monospace;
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
