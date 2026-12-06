<script setup lang="ts">
/**
 * 通用 K8s 资源「新建」页（YAML 方式 + IngressClass 表单方式）。
 *
 * 路由（后端菜单动态生成）：/k8s/:clusterId/{api|apiGroup}/:version[/namespaces/:namespace]/{resource}
 * ⇒ apiserver 端点是 POST /k8s-api/:clusterId/{api|apis}/:version[/namespaces/:ns]/{resource}
 *
 * 上游真相源（原版 `create-BD50iNa1.js` 的新建对话框，逐字语义）：
 *
 *   ```
 *   async function B() {
 *     try {
 *       const t = await q.checkResourceAvailable({
 *         clusterId: form.clusterId, apiGroup: createRequest.apiGroup,
 *         resource: createRequest.resource });
 *       if (!t.data.available) { currentHint = t.data.hint; hintDialogVisible = true; return; }
 *     } catch { return; }
 *     const s = (await q.mapResourceNameToKind({apiGroup, resource, clusterId})).data.data;
 *     // yaml 方式：
 *     let t = { apiVersion: s.apiVersion, kind: s.kind,
 *               metadata: { namespace: form.namespace, name: '' } };
 *     createRequest.namespaced || delete t.metadata.namespace;
 *   }
 *   ```
 *
 * ⇒ 两条要点（本页照做）：
 *   ① 先查可用性：不可用 ⇒ 显示安装提示（componentName / installCommand /
 *      installDocUrl）并**禁止提交**（上游是弹窗后 return，效果等同）；
 *   ② kind 与 apiVersion **不再猜**：用 resource-name-to-kind 的权威结果
 *      （旧实现对 `ingressclasses` 会把 kind 猜成 `Ingressclasses`，
 *       且 apiVersion 恒取路由默认 'v1'）。
 *   ③ IngressClass 额外给「从表单创建」（上游专用 IngressClassForm 页，
 *      字段/校验/默认类注解见 components/IngressClassForm.vue）。
 *
 * 与上游的**有意偏差**：上游 availability 检查抛异常时 `catch { return }`
 * （点了确定什么都不发生，且无任何提示）；复刻端不静默阻断 —— 提示
 * 「可用性检查失败」并允许继续（提交失败时由后端给出真实错误）。
 */
import type {
  ClusterKindInfo,
  ResourceAvailability,
} from '#/api/core/cluster-cache-ext';

import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { parse, stringify } from 'yaml';

import { ElMessage } from '#/adapter/element-plus';
import { checkResourceAvailable } from '#/api/core/cluster-cache-ext';
import { requestClient } from '#/api/request';
import { useClusterStore } from '#/store/cluster';

import ConfigMapCreateForm from './components/ConfigMapCreateForm.vue';
import IngressClassForm from './components/IngressClassForm.vue';
import MatchLabelsDialog from './components/MatchLabelsDialog.vue';
import NodeSelectionDialog from './components/NodeSelectionDialog.vue';
import ServiceCreateForm from './components/ServiceCreateForm.vue';
import WorkloadCreateForm from './components/WorkloadCreateForm.vue';
import {
  fullApiVersion,
  resolveKindInfo,
  resolveResourceContext,
  versionOnly,
} from './helpers';
import {
  currentNodeName,
  currentNodeSelector,
  insertNodeName,
  insertNodeSelector,
  parseResourceYaml,
} from './nodeScheduling';

defineOptions({ name: 'K8sResourceCreate' });

const route = useRoute();
const router = useRouter();
const clusterStore = useClusterStore();

const yamlText = ref('');
const saving = ref(false);
const objectName = ref('');

/** 后端权威的 kind/apiVersion/namespaced（resource-name-to-kind）。 */
const kindInfo = ref<ClusterKindInfo | null>(null);
/** 可用性检查结果（check-resource-available）。 */
const availability = ref<null | ResourceAvailability>(null);
/** 可用性检查进行中。 */
const checking = ref(false);
/** 可用性检查本身失败（网络/参数错误），与「资源不可用」要分开说。 */
const checkFailed = ref(false);
/** 创建方式：仅 IngressClass 支持表单。 */
const approach = ref<'form' | 'yaml'>('yaml');
/** IngressClass 表单组件句柄。 */
const ingressClassRef = ref();

/**
 * 节点调度（ISSUE-127 ②）：两个对话框写回 YAML 的 Pod 模板 spec。
 *
 * 上游把这两件事做成「创建应用向导」里的表单控件（`NodeSelectionNode` /
 * `NodeSelectionMatchLabels`），调用 `k8s/list-nodes`；本仓是 YAML 编辑 ⇒
 * 以对话框形式提供同样的选择能力，结果写进 YAML（见 nodeScheduling.ts）。
 */
const nodeDialogOpen = ref(false);
const labelDialogOpen = ref(false);
const podNodeName = ref('');
const podNodeSelector = ref<Record<string, string>>({});

/**
 * 资源定位信息（族 A / 族 B 通用，见 helpers.ts）。
 *
 * 族 A（/k8s/api/{resource}/create）没有 clusterId ⇒ 取集群选择器当前值。
 */
const info = computed(() => {
  const query = route.query;
  const qResource = typeof query.resource === 'string' ? query.resource : '';
  const qCluster = typeof query.clusterId === 'string' ? query.clusterId : '';
  const qNamespace = typeof query.namespace === 'string' ? query.namespace : '';
  const qGroup = typeof query.apiGroup === 'string' ? query.apiGroup : '';
  const qApiVersion =
    typeof query.apiVersion === 'string' ? query.apiVersion : '';

  // 唯一入口：/k8s/resource/create?apiGroup=&apiVersion=&clusterId=&namespace=&resource=
  // （「新增」弹窗选「从表单创建」时跳这里；上下文全在 query 上）
  if (qResource) {
    return {
      apiGroup: qGroup,
      clusterId: qCluster || clusterStore.currentId,
      namespace: qNamespace,
      resource: qResource,
      version: versionOnly(qApiVersion) || 'v1',
    };
  }

  const ctx = resolveResourceContext(route);
  return {
    apiGroup: ctx.apiGroup,
    clusterId: ctx.clusterId || clusterStore.currentId,
    namespace: ctx.namespace,
    resource: ctx.resource,
    version: ctx.version,
  };
});

/** 是否 IngressClass（唯一有专用表单的资源）。 */
const isIngressClass = computed(() => info.value.resource === 'ingressclasses');

/**
 * 「从表单创建」分流。
 *
 * 原版对每种资源都有专用表单页；本仓已落地：
 *   · 五类工作负载（Deployments / StatefulSet / DaemonSet / Job / CronJob）→ WorkloadCreateForm
 *   · Service → ServiceCreateForm
 *   · ConfigMap → ConfigMapCreateForm
 * 其余 kind 仍走通用 YAML 创建页（差额登记在报告 §5.1）。
 */
const WORKLOAD_RESOURCES = new Set([
  'cronjobs',
  'daemonsets',
  'deployments',
  'jobs',
  'statefulsets',
]);
const workloadFormEnabled = computed(() =>
  WORKLOAD_RESOURCES.has(info.value.resource),
);
const serviceFormEnabled = computed(() => info.value.resource === 'services');
const configMapFormEnabled = computed(
  () => info.value.resource === 'configmaps',
);

/** 有效 apiVersion 全形态（'apps/v1' / 'v1'）：优先后端 preferredVersion。 */
const effectiveApiVersion = computed(() =>
  fullApiVersion(kindInfo.value, info.value.apiGroup, info.value.version),
);

/** 有效版本号（拼 apiserver 路径用）。 */
const effectiveVersion = computed(() => versionOnly(effectiveApiVersion.value));

/** 是否命名空间级：后端说了算；查不到时退回「路由里有命名空间」。 */
const namespaced = computed(() => {
  if (kindInfo.value) return kindInfo.value.namespaced;
  return Boolean(info.value.namespace);
});

/** 该资源在当前集群是否不可用（false ⇒ 禁止提交）。 */
const unavailable = computed(() => availability.value?.available === false);

/** 集合端点（POST 用）。 */
const collectionPath = computed(() => {
  const { apiGroup, clusterId, namespace, resource } = info.value;
  const version = effectiveVersion.value;
  if (!clusterId || !resource) return '';
  const base = apiGroup ? `/apis/${apiGroup}/${version}` : `/api/${version}`;
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s-api/${clusterId}${base}${ns}/${resource}`;
});

/** kind 猜测（仅在权威解析失败时兜底，用户可改）。 */
function guessKind(resource: string): string {
  if (!resource) return '';
  return resource
    .split(/[-_]/)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('');
}

/** YAML 模板（apiVersion / kind / namespace 都取权威值）。 */
function template() {
  const { namespace } = info.value;
  const kind = kindInfo.value?.kind || guessKind(info.value.resource);
  const meta: Record<string, unknown> = { name: '' };
  if (namespaced.value && namespace) meta.namespace = namespace;
  return stringify(
    {
      apiVersion: effectiveApiVersion.value,
      kind,
      metadata: meta,
    },
    { lineWidth: 120 },
  );
}

/**
 * 可用性预检 + 权威 kind 解析（对齐上游 B() 的前两步）。
 *
 * 顺序与上游一致：先 checkResourceAvailable，再 mapResourceNameToKind。
 */
async function preflight() {
  const { apiGroup, clusterId, resource } = info.value;
  if (!clusterId || !resource) return;
  checking.value = true;
  checkFailed.value = false;
  availability.value = null;
  try {
    const res = await checkResourceAvailable({
      apiGroup,
      clusterId,
      resource,
    });
    availability.value = res ?? null;
  } catch {
    // 与上游「catch 里直接 return」不同：这里如实标记检查失败，不静默阻断。
    checkFailed.value = true;
  } finally {
    checking.value = false;
  }
  kindInfo.value = await resolveKindInfo(clusterId, apiGroup, resource);
  yamlText.value = template();
}

/** 把顶部「对象名称」写进 YAML 的 metadata.name（失焦/回车时同步）。 */
function applyObjectName() {
  const name = objectName.value.trim();
  if (!name) return;
  try {
    const payload = parse(yamlText.value);
    payload.metadata = { ...payload.metadata, name };
    yamlText.value = stringify(payload, { lineWidth: 120 });
  } catch {
    // YAML 还没成形时忽略：用户继续编辑，提交时再校验
  }
}

/** 切换创建方式（切到表单时同步一次权威 apiVersion 已由组件自己取）。 */
function switchApproach(value: 'form' | 'yaml') {
  approach.value = value;
}

async function submit() {
  if (unavailable.value) {
    ElMessage.warning('当前集群上该资源不可用，请先安装对应组件');
    return;
  }
  if (!collectionPath.value) {
    ElMessage.warning('无法从路由解析出资源定位信息');
    return;
  }
  if (approach.value === 'form' && isIngressClass.value) {
    await submitIngressClass();
    return;
  }
  await submitYaml();
}

/** 从 YAML 提交（原路径）。 */
async function submitYaml() {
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
  await post(payload);
}

/** 从 IngressClass 表单提交（上游 IngressClassForm + 通用新建的组合）。 */
async function submitIngressClass() {
  const formComponent = ingressClassRef.value;
  if (!formComponent) {
    ElMessage.warning('表单尚未就绪');
    return;
  }
  const ok = await formComponent.validate();
  if (!ok) return;
  await post(formComponent.getObject());
}

/** 统一 POST + 成功后的收尾。 */
async function post(payload: Record<string, any>) {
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

/**
 * 节点调度对话框的上文（对齐上游 listNodes 的四个必填参数）。
 *
 * 后端对 `clusterId / namespace / resource / resourceName` **逐个判 missing**
 * （空串也算缺失 ⇒ 400 `Required parameter 'x' is not present.`）⇒ 缺一项就不发请求，
 * 先在界面上说清楚要补什么。
 */
const schedulingCtx = ref<null | {
  clusterId: string;
  namespace: string;
  resource: string;
  resourceName: string;
}>(null);

/** 当前 YAML 里的 metadata.name（对话框要用它做 resourceName）。 */
function yamlObjectName(): string {
  try {
    return String(parseResourceYaml(yamlText.value)?.metadata?.name ?? '');
  } catch {
    return '';
  }
}

function resolveSchedulingCtx(): boolean {
  const resourceName = yamlObjectName() || objectName.value;
  if (
    !info.value.clusterId ||
    !info.value.resource ||
    !info.value.namespace ||
    !resourceName
  ) {
    ElMessage.warning(
      '先在 YAML 里写好 metadata.name（命名空间级资源还需要命名空间），再选择节点',
    );
    return false;
  }
  schedulingCtx.value = {
    clusterId: info.value.clusterId,
    namespace: info.value.namespace,
    resource: info.value.resource,
    resourceName,
  };
  return true;
}

function openNodePicker() {
  if (!resolveSchedulingCtx()) {
    return;
  }
  podNodeName.value = currentNodeName(yamlText.value);
  nodeDialogOpen.value = true;
}

function openLabelPicker() {
  if (!resolveSchedulingCtx()) {
    return;
  }
  podNodeSelector.value = currentNodeSelector(yamlText.value);
  labelDialogOpen.value = true;
}

function applyNodeName(nodeName: string) {
  try {
    const { path, text } = insertNodeName(yamlText.value, nodeName);
    yamlText.value = text;
    ElMessage.success(`已写入 ${path} = ${nodeName}，请核对后再创建`);
  } catch (error: any) {
    ElMessage.error(error?.message ?? '写入失败');
  }
}

function applyNodeSelector(selector: Record<string, string>) {
  try {
    const { path, text } = insertNodeSelector(yamlText.value, selector);
    yamlText.value = text;
    ElMessage.success(
      `已合并写入 ${path}（${Object.keys(selector).length} 个标签），请核对后再创建`,
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '写入失败');
  }
}

onMounted(async () => {
  await clusterStore.ensureClusterId();
  await preflight();
});
</script>

<template>
  <WorkloadCreateForm v-if="workloadFormEnabled" :info="info" />
  <ServiceCreateForm v-else-if="serviceFormEnabled" :info="info" />
  <ConfigMapCreateForm v-else-if="configMapFormEnabled" :info="info" />
  <div v-else class="resource-create">
    <el-alert
      v-if="unavailable"
      :closable="false"
      class="mb-4"
      show-icon
      :title="availability?.hint?.componentName || info.resource"
      type="error"
    >
      <div class="hint-body">
        <div>
          当前集群上找不到该资源（{{
            availability?.reason === 'API_GROUP_NOT_FOUND'
              ? 'API 组不存在'
              : '资源不存在'
          }}），需要先安装对应组件后才能创建。
        </div>
        <div v-if="availability?.hint?.description">
          {{ availability?.hint?.description }}
        </div>
        <div v-if="availability?.hint?.installCommand" class="hint-command">
          <el-input
            :model-value="availability.hint.installCommand"
            class="mono"
            readonly
            size="small"
          />
        </div>
        <div v-if="availability?.hint?.installDocUrl" class="hint-doc">
          <a
            :href="availability.hint.installDocUrl"
            rel="noreferrer"
            target="_blank"
            >{{ availability.hint.installDocUrl }}</a
          >
        </div>
      </div>
    </el-alert>
    <el-alert
      v-else-if="checkFailed"
      :closable="false"
      class="mb-4"
      show-icon
      title="可用性检查失败：可以继续创建，接口会返回真实错误"
      type="warning"
    />

    <el-alert
      v-if="!isIngressClass"
      :closable="false"
      class="mb-4"
      show-icon
      :title="
        kindInfo
          ? `apiVersion / kind 取自集群实际资源（${kindInfo.kind}）`
          : '通用新建页：以 YAML 提交到 apiserver（kind 仅为猜测值，请按实际资源类型修正）'
      "
      type="info"
    />

    <el-radio-group
      v-if="isIngressClass"
      class="mb-4"
      :model-value="approach"
      @update:model-value="switchApproach"
    >
      <el-radio value="yaml">从 YAML 创建</el-radio>
      <el-radio value="form">从表单创建</el-radio>
    </el-radio-group>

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
      <el-descriptions-item label="Kind">
        {{ kindInfo?.kind || guessKind(info.resource) || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="API 版本">
        {{ effectiveVersion }}
      </el-descriptions-item>
      <el-descriptions-item label="命名空间级">
        {{ namespaced ? '是' : '否' }}
      </el-descriptions-item>
      <el-descriptions-item label="可用性">
        {{ checking ? '检查中…' : unavailable ? '不可用' : '可用' }}
      </el-descriptions-item>
      <el-descriptions-item label="API 路径" :span="4">
        {{ collectionPath }}
      </el-descriptions-item>
    </el-descriptions>

    <div class="toolbar">
      <el-button
        :disabled="unavailable"
        :loading="saving"
        type="primary"
        @click="submit"
      >
        创建
      </el-button>
      <el-button v-if="approach === 'yaml'" @click="yamlText = template()">
        重置模板
      </el-button>
      <el-button :loading="checking" @click="preflight">重新检查</el-button>
      <el-button @click="router.back()">返回</el-button>
    </div>

    <IngressClassForm
      v-if="isIngressClass && approach === 'form'"
      ref="ingressClassRef"
      :cluster-id="info.clusterId"
    />

    <template v-else>
      <div class="toolbar">
        <el-input
          v-model="objectName"
          class="w-64"
          placeholder="对象名称（写入 metadata.name）"
          @change="applyObjectName"
        />
        <el-button @click="openNodePicker">选择节点</el-button>
        <el-button @click="openLabelPicker">选择标签</el-button>
      </div>
      <el-input v-model="yamlText" :rows="26" type="textarea" />
    </template>

    <NodeSelectionDialog
      v-model="nodeDialogOpen"
      :cluster-id="schedulingCtx?.clusterId ?? ''"
      :current="podNodeName"
      :namespace="schedulingCtx?.namespace"
      :resource="schedulingCtx?.resource"
      :resource-name="schedulingCtx?.resourceName"
      @confirm="applyNodeName"
    />
    <MatchLabelsDialog
      v-model="labelDialogOpen"
      :cluster-id="schedulingCtx?.clusterId ?? ''"
      :current="podNodeSelector"
      :namespace="schedulingCtx?.namespace"
      :resource="schedulingCtx?.resource"
      :resource-name="schedulingCtx?.resourceName"
      @confirm="applyNodeSelector"
    />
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

.hint-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}

.hint-command,
.hint-doc,
.mono {
  font-family: monospace;
  word-break: break-all;
}
</style>
