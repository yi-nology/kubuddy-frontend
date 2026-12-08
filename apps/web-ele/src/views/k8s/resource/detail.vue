<script setup lang="ts">
import type { OwnerRef } from './detailHelpers';

/**
 * 通用 K8s 资源详情页。
 *
 * 结构对齐原版（kuboard v4.3.7.1 前端 bundle，K8sPageFormView-CPmXjxrf.js）：
 *   面包屑 → 对象身份（名称 + 集群/名称空间 + 归属链接）→ 顶部动作（删除）
 *   → 三态页签 详情 / YAML / 关联资源（URL 参数 kb-tab-name）
 *   → 详情底部「K8S事件 (N)」。
 *
 * 路由形如 /k8s/:clusterId/{api|group}/:version[/namespaces/:ns]/:resource/:name
 * ⇒ 从路径反解 (apiGroup, resource, namespace, name, version)。
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { getCluster } from '#/api/core/cluster';
import { k8sGetPath } from '#/api/core/k8s';
import { formatRelativeTime } from '#/utils/diagnostics-format';

import DebugContainerDialog from './components/DebugContainerDialog.vue';
import DeleteK8sObjectDialog from './components/DeleteK8sObjectDialog.vue';
import MetricsPanel from './components/MetricsPanel.vue';
import PodFilesDialog from './components/PodFilesDialog.vue';
import RelationGraph from './components/RelationGraph.vue';
import ResourceHistory from './components/ResourceHistory.vue';
import RestartWorkloadDialog from './components/RestartWorkloadDialog.vue';
import ServiceProxyDialog from './components/ServiceProxyDialog.vue';
import UpdateImageTagDialog from './components/UpdateImageTagDialog.vue';
import YamlViewer from './components/YamlViewer.vue';
import {
  conditionRows,
  containerRows,
  DETAIL_TAB_LABELS,
  DETAIL_TABS,
  eventRows,
  eventsPath,
  kindToResource,
  objectApiPath,
  objectYaml,
  ownerApiPath,
  ownerDetailRoute,
  ownerRefs,
  parseDetailTarget,
  resolveDetailTab,
  volumeRows,
} from './detailHelpers';
import { kindLabel } from './kindNames';

defineOptions({ name: 'K8sResourceDetail' });

const route = useRoute();
const router = useRouter();

const loading = ref(false);
const error = ref('');
const detail = ref<any>(null);
/** 集群显示名（原版头部「Cluster Name」取响应头 kb-cluster-name，这里取集群登记名）。 */
const clusterName = ref('');

/** 对象定位信息（params 优先，路径兜底）。 */
const target = computed(() =>
  parseDetailTarget(route.path, route.params as Record<string, string>),
);

/** 对象的 apiserver 路径（不含 /k8s-api 前缀）。 */
const objectPath = computed(() => objectApiPath(target.value));

/** 列表页路径（面包屑与删除后的回跳目标）。 */
const listPath = computed(() => {
  const { apiGroup, clusterId, namespace, resource, version } = target.value;
  if (!clusterId || !resource) return '';
  const groupSeg = apiGroup || 'api';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s/${clusterId}/${groupSeg}/${version}${ns}/${resource}`;
});

/** 资源中文名（i18n 词典缺键时回落键名，与原版一致）。 */
const resourceLabel = computed(() =>
  kindLabel(target.value.apiGroup, target.value.resource),
);

/** 当前页签（URL 参数 kb-tab-name，非法值回落 detail）。 */
const tab = computed(() => resolveDetailTab(route.query['kb-tab-name']));

const tabs = DETAIL_TABS.map((name) => ({
  label: DETAIL_TAB_LABELS[name],
  name,
}));

/** 拉取对象，然后拉事件。 */
async function load() {
  const { clusterId, name, resource } = target.value;
  if (!clusterId || !resource || !name) {
    error.value = '路由参数不完整';
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    detail.value = await k8sGetPath(clusterId, objectPath.value);
    await Promise.all([loadClusterName(), loadEvents(), loadOwnerChain()]);
  } catch (error_: any) {
    error.value = error_?.message ?? '加载失败';
    detail.value = null;
  } finally {
    loading.value = false;
  }
}

/** 集群名称（失败不影响主流程，头部退化为 id）。 */
async function loadClusterName() {
  if (clusterName.value) return;
  try {
    const cluster: any = await getCluster(target.value.clusterId);
    const body = cluster?.data ?? cluster;
    clusterName.value = String(
      body?.clusterName ?? body?.name ?? body?.metadata?.name ?? '',
    );
  } catch {
    clusterName.value = '';
  }
}

// ---------------------------------------------------------------------------
// 基础字段（原版详情页的身份块）
// ---------------------------------------------------------------------------

/**
 * 身份块字段。
 *
 * 原版实测（prod-home，Pod 详情页的 `el-descriptions__table` 首行文本）：
 * `集群 home-k8s · 名称空间 bianque · 名称 <name> · 创建时间 4 小时前 · 类型 Pod / pods`
 * ⇒ 本仓按同一顺序与同一组标签渲染（创建时间保留原始时间戳，未做相对时间换算）。
 */
const rows = computed(() => {
  const obj = detail.value;
  if (!obj) return [];
  const meta = obj.metadata ?? {};
  return [
    { label: '集群', value: clusterName.value || target.value.clusterId },
    { label: '名称空间', value: meta.namespace || '-' },
    { label: '名称', value: meta.name ?? '' },
    {
      label: '创建时间',
      value: meta.creationTimestamp
        ? formatRelativeTime(meta.creationTimestamp)
        : '',
    },
    {
      label: '类型',
      value: `${obj.kind ?? ''} / ${target.value.resource}`,
    },
  ] as { label: string; value: string }[];
});

/** 更多细节（原版收在「更多细节」里；本仓直接平铺，信息不丢）。 */
const extraRows = computed(() => {
  const obj = detail.value;
  if (!obj) return [];
  const meta = obj.metadata ?? {};
  return [
    { label: 'API 版本', value: obj.apiVersion ?? '' },
    { label: '标签', value: JSON.stringify(meta.labels ?? {}) },
    { label: '注解', value: JSON.stringify(meta.annotations ?? {}) },
  ] as { label: string; value: string }[];
});

// ---------------------------------------------------------------------------
// 结构化区块（容器 / 条件 / 卷）
// ---------------------------------------------------------------------------

const containers = computed(() => containerRows(detail.value));
const conditions = computed(() => conditionRows(detail.value));
const volumes = computed(() => volumeRows(detail.value));

// ---------------------------------------------------------------------------
// 页签：详情 / YAML / 关联资源
// ---------------------------------------------------------------------------

/** YAML 文本（只读视图，原版 dump 缩进 2）。 */
const yamlText = computed(() => objectYaml(detail.value));

/** 切换页签：写回 URL（原版 router.replace + kb-tab-name）。 */
function switchTab(name: number | string) {
  const next = String(name);
  if (next === tab.value) return;
  router.replace({
    query: {
      ...route.query,
      'kb-tab-name': next,
    },
  });
}

// ---- 关联资源 ----

/** 归属链（ownerReferences，controller 优先）。 */
const owners = computed(() =>
  ownerRefs(detail.value).map((owner) => ({
    ...owner,
    route: ownerDetailRoute(target.value.clusterId, owner),
  })),
);

/**
 * 归属链（逐层上溯，最多 4 跳）。
 *
 * 原版头部展示的是**最顶层**归属：Pod 详情页实测文案是
 * 「查看归属的 deployments kuboard-go」（而不是它的直接 owner replicasets）。
 */
const ownerChain = ref<OwnerRef[]>([]);

/** 头部展示的归属 = 链尾（最顶层）；链为空则退回直接 owner。 */
const primaryOwner = computed(
  () => ownerChain.value.at(-1) ?? owners.value[0] ?? null,
);

/** 头部归属链接的文案：原版模板是 `查看归属的 {kind} {name}`，kind 传的是复数 resource。 */
const primaryOwnerText = computed(() => {
  const owner = primaryOwner.value;
  if (!owner) return '';
  return `查看归属的 ${kindToResource(owner.kind)} ${owner.name}`;
});

/** 头部归属链接的目标路由。 */
const primaryOwnerRoute = computed(() =>
  primaryOwner.value
    ? ownerDetailRoute(target.value.clusterId, primaryOwner.value)
    : null,
);

/** 归属链的展示（由近及远）。 */
const ownerChainRoutes = computed(() =>
  ownerChain.value.map((owner) => ({
    ...owner,
    route: ownerDetailRoute(target.value.clusterId, owner),
  })),
);

/** 逐层取归属对象（失败即止，不影响主流程）。 */
async function loadOwnerChain() {
  const chain: OwnerRef[] = [];
  let current = detail.value;
  for (let hop = 0; hop < 4; hop++) {
    const [owner] = ownerRefs(current);
    if (!owner) break;
    chain.push(owner);
    const apiPath = ownerApiPath(owner, target.value.namespace);
    if (!apiPath) break;
    try {
      current = await k8sGetPath(target.value.clusterId, apiPath);
    } catch {
      break;
    }
  }
  ownerChain.value = chain;
}

/** 派生对象（工作负载 ⇒ 标签选择器命中的容器组）。 */
const derivedPods = ref<any[]>([]);
const derivedLoading = ref(false);

/** 工作负载的标签选择器（Deployment/ReplicaSet/StatefulSet/DaemonSet/Job）。 */
const podSelector = computed<null | string>(() => {
  const selector = detail.value?.spec?.selector;
  const labels: Record<string, string> = selector?.matchLabels ?? {};
  const keys = Object.keys(labels);
  if (keys.length === 0) return null;
  return keys.map((k) => `${k}=${labels[k]}`).join(',');
});

/** 关联页签里可点击的派生对象查询（按需加载，避免每次进页面都多打一次列表）。 */
async function loadDerivedPods() {
  if (derivedLoading.value || !podSelector.value) return;
  const { clusterId, namespace } = target.value;
  if (!clusterId || !namespace) return;
  derivedLoading.value = true;
  try {
    const res: any = await k8sGetPath(
      clusterId,
      `/api/v1/namespaces/${namespace}/pods?labelSelector=${encodeURIComponent(
        podSelector.value,
      )}`,
    );
    derivedPods.value = res?.items ?? [];
  } catch {
    derivedPods.value = [];
  } finally {
    derivedLoading.value = false;
  }
}

/** 节点关联（容器组 ⇒ 所在节点）。 */
const podNodeName = computed(() => String(detail.value?.spec?.nodeName ?? ''));

/**
 * 容器组专属字段块（原版第二个 `el-descriptions` 的首行文本实测：
 * `所在节点 rpi5-022 (10.10.10.22) · 容器组IP 10.44.1.151 · 状态 Running · 重启策略 Always`）。
 */
const podRows = computed(() => {
  const obj = detail.value;
  if (!obj || target.value.resource !== 'pods') return [];
  const status = obj.status ?? {};
  return [
    { label: '所在节点', value: podNodeName.value || '-' },
    { label: '容器组IP', value: String(status.podIP ?? '-') },
    { label: '状态', value: String(status.phase ?? '-') },
    { label: '重启策略', value: String(obj.spec?.restartPolicy ?? '-') },
  ] as { label: string; value: string }[];
});

// ---------------------------------------------------------------------------
// 事件（原版底部「K8S事件 (N)」）
// ---------------------------------------------------------------------------

const events = ref<any[]>([]);
const eventsLoading = ref(false);

async function loadEvents() {
  const { clusterId } = target.value;
  if (!clusterId || !detail.value) return;
  eventsLoading.value = true;
  try {
    const res: any = await k8sGetPath(
      clusterId,
      eventsPath(target.value, detail.value),
    );
    events.value = res?.items ?? [];
  } catch {
    events.value = [];
  } finally {
    eventsLoading.value = false;
  }
}

const eventList = computed(() => eventRows(events.value));

// ---------------------------------------------------------------------------
// 运维动作（上游 cd.kuboard.cn + 调试容器）
// ---------------------------------------------------------------------------

/** 工作负载类型 ⇒ 可重启 / 可改镜像 tag（kind 取上游枚举值）。 */
const WORKLOAD_KINDS = new Set(['daemonsets', 'deployments', 'statefulsets']);

const workloadKind = computed(() => {
  const r = target.value.resource;
  return WORKLOAD_KINDS.has(r) ? r : '';
});

/** Pod ⇒ 可注入调试容器 / 容器文件。 */
const isPod = computed(() => target.value.resource === 'pods');

/** Service ⇒ 可做端口代理（Pod 也可以，走 podIP）。 */
const isService = computed(() => target.value.resource === 'services');

/** 端口代理支持的对象类型（后端 proxy-discover 只认这两个）。 */
const proxyResource = computed(() => {
  if (isPod.value) return 'pods';
  if (isService.value) return 'services';
  return '';
});

/** Pod 里的容器名（文件上传/下载要能选容器）。 */
const containerNames = computed<string[]>(() =>
  containers.value.map((c) => c.name).filter(Boolean),
);

/**
 * 单个容器的「日志」入口（容器行右侧）。
 *
 * 上游口径（v4.3.7.1 `ContainerDetails-*.js` 的 Q()）：容器详情里的「日志」
 * 一律跳 `/k8s/{cid}/api/v1/namespaces/{ns}/pods/{pod}/log?container={name}`，
 * 也就是**容器由调用方带 query 指定**——原版日志页本身没有容器下拉。
 * 因此多容器 Pod 在这里点哪个容器，日志页就只看哪个容器。
 */
function openContainerLogs(row: any) {
  const container = String(row?.name ?? '');
  const t = target.value;
  if (!container || !isPod.value || !t.name) return;
  void router
    .push({
      path: `/k8s/${encodeURIComponent(t.clusterId)}/api/v1/namespaces/${encodeURIComponent(
        t.namespace,
      )}/pods/${encodeURIComponent(t.name)}/log`,
      query: { container },
    })
    .catch(() => undefined);
}

const restartVisible = ref(false);
const imageTagVisible = ref(false);
const debugVisible = ref(false);
/** 容器文件（下载/上传）。 */
const filesVisible = ref(false);
/** 端口代理。 */
const proxyVisible = ref(false);
/** 变更历史（上游 K8sHistory：按月加载审计修订记录）。 */
const historyVisible = ref(false);
/** 删除对象（原版 HandleDeleteDialog）。 */
const deleteVisible = ref(false);

/**
 * 删除成功后回列表页（原版 oe() 回列表并带 autoRefresh=true）。
 *
 * 成功提示由弹窗自己发（实测弹了两次：弹窗 + 这里），所以这里不再提示。
 */
function onDeleted() {
  if (!listPath.value) return;
  router.push({ path: listPath.value, query: { autoRefresh: 'true' } });
}

onMounted(load);

// 同一个路由复用（同名对象之间跳转）时重新取数。
watch(
  () => [target.value.clusterId, target.value.namespace, target.value.name],
  (next, prev) => {
    if (!prev) return;
    if (next.join('/') === prev.join('/')) return;
    derivedPods.value = [];
    load();
  },
);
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

    <template v-if="detail">
      <!-- 面包屑：原版是「<Kind> / <Kind> Details」 -->
      <el-breadcrumb class="crumbs" separator="/">
        <el-breadcrumb-item :to="listPath ? { path: listPath } : undefined">
          {{ resourceLabel }}
        </el-breadcrumb-item>
        <el-breadcrumb-item>{{ resourceLabel }}详情</el-breadcrumb-item>
      </el-breadcrumb>

      <div class="head">
        <div class="head__main">
          <h2 class="head__name">{{ target.name }}</h2>
          <div class="head__tags">
            <el-tag type="info">
              集群 {{ clusterName || target.clusterId }}
            </el-tag>
            <el-tag v-if="target.namespace" type="info">
              名称空间 {{ target.namespace }}
            </el-tag>
            <span v-if="primaryOwnerRoute" class="head__owner">
              <el-link
                type="primary"
                :href="primaryOwnerRoute"
                @click.prevent="router.push(primaryOwnerRoute)"
              >
                {{ primaryOwnerText }}
              </el-link>
            </span>
          </div>
        </div>
        <div class="head__actions">
          <el-button
            data-testid="btn-delete-object"
            type="danger"
            plain
            @click="deleteVisible = true"
          >
            删除
          </el-button>
        </div>
      </div>

      <!--
        三态切换是**按钮组**不是 el-tabs：原版实测（2026-12-05，prod-home）
        激活项 = `el-button el-button--primary el-button--small`，
        未激活 = `el-button el-button--default el-button--small is-plain`。
      -->
      <div class="view-switch">
        <el-button
          v-for="item in tabs"
          :key="item.name"
          :data-testid="`view-tab-${item.name}`"
          :plain="tab !== item.name"
          :type="tab === item.name ? 'primary' : 'default'"
          size="small"
          @click="switchTab(item.name)"
        >
          {{ item.label }}
        </el-button>
      </div>

      <!-- 详情 -->
      <template v-if="tab === 'detail'">
        <el-descriptions :column="2" border>
          <el-descriptions-item
            v-for="row in rows"
            :key="row.label"
            :label="row.label"
          >
            <pre class="raw">{{ row.value }}</pre>
          </el-descriptions-item>
        </el-descriptions>

        <el-descriptions
          v-if="podRows.length > 0"
          class="mt-3"
          :column="2"
          border
        >
          <el-descriptions-item
            v-for="row in podRows"
            :key="row.label"
            :label="row.label"
          >
            <pre class="raw">{{ row.value }}</pre>
          </el-descriptions-item>
        </el-descriptions>

        <el-descriptions class="mt-3" :column="2" border title="更多细节">
          <el-descriptions-item
            v-for="row in extraRows"
            :key="row.label"
            :label="row.label"
          >
            <pre class="raw">{{ row.value }}</pre>
          </el-descriptions-item>
        </el-descriptions>

        <!--
          关联事件：原版把这块放在**头部身份块下方**（不是页面底部的页签），
          四列表头依次是「原因 / 时间 / 次数 / 信息」，无事件时的文案是
          「没有与 <对象名> 关联的事件」（prod-home 实测 2026-12-05）。
          页面底部那对「K8S事件 (N) / 待办 (M)」属于**全局通知浮层**
          （本仓已有 components/KubuddyNotice.vue），不是本页的页签。
        -->
        <section class="block events">
          <h3 class="block__title">事件</h3>
          <el-table
            v-loading="eventsLoading"
            :data="eventList"
            border
            size="small"
          >
            <el-table-column label="原因" prop="reason" width="200">
              <template #default="{ row }">
                <el-tag
                  :type="row.type === 'Warning' ? 'warning' : 'success'"
                  size="small"
                >
                  {{ row.reason }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="时间" prop="lastSeen" width="220" />
            <el-table-column label="次数" prop="count" width="80" />
            <el-table-column
              label="信息"
              prop="message"
              show-overflow-tooltip
            />
            <template #empty>
              <el-empty
                :description="`没有与 ${target.name} 关联的事件`"
                :image-size="60"
              />
            </template>
          </el-table>
        </section>

        <section v-if="containers.length > 0" class="block">
          <h3 class="block__title">容器</h3>
          <el-table :data="containers" border size="small">
            <el-table-column label="名称" prop="name" width="200" />
            <el-table-column label="类别" prop="category" width="110" />
            <el-table-column label="镜像" prop="image" show-overflow-tooltip />
            <el-table-column label="端口" prop="ports" width="140" />
            <el-table-column label="就绪" prop="ready" width="80" />
            <el-table-column label="重启次数" prop="restartCount" width="100" />
            <el-table-column v-if="isPod" label="操作" width="90">
              <template #default="{ row }">
                <el-button
                  text
                  size="small"
                  type="primary"
                  @click="openContainerLogs(row)"
                >
                  日志
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </section>

        <section v-if="conditions.length > 0" class="block">
          <h3 class="block__title">状态条件</h3>
          <el-table :data="conditions" border size="small">
            <el-table-column label="类型" prop="type" width="160" />
            <el-table-column label="状态" prop="status" width="90" />
            <el-table-column label="原因" prop="reason" width="180" />
            <el-table-column
              label="消息"
              prop="message"
              show-overflow-tooltip
            />
            <el-table-column
              label="变更时间"
              prop="lastTransitionTime"
              width="200"
            />
          </el-table>
        </section>

        <section v-if="volumes.length > 0" class="block">
          <h3 class="block__title">存储卷</h3>
          <el-table :data="volumes" border size="small">
            <el-table-column label="名称" prop="name" width="240" />
            <el-table-column label="类型" prop="type" />
          </el-table>
        </section>

        <!-- 运维动作 -->
        <div class="ops">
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
          v-if="target.resource === 'pods'"
          :cluster-id="target.clusterId"
          :target-name="target.name"
          :target-namespace="target.namespace"
          target-type="pod"
        />
        <MetricsPanel
          v-else-if="target.resource === 'nodes'"
          :cluster-id="target.clusterId"
          :target-name="target.name"
          :target-namespace="target.namespace"
          target-type="node"
        />
      </template>

      <!-- YAML（只读编辑器，原版 CodeEditor language=yaml readonly） -->
      <YamlViewer v-else-if="tab === 'yaml'" :value="yamlText" />

      <!-- 关联资源 -->
      <section v-else class="block relation">
        <!-- 关系图：前端按关系规则自算（原版是后端 relations 接口） -->
        <RelationGraph
          :api-version="detail.apiVersion"
          :cluster-id="target.clusterId"
          :focus-name="target.name"
          :focus-uid="detail.metadata?.uid ?? ''"
          :kind="detail.kind ?? ''"
          :namespace="target.namespace"
        />

        <h3 class="block__title mt-4">归属链（由近及远）</h3>
        <el-empty
          v-if="ownerChainRoutes.length === 0"
          description="该对象没有归属对象"
          :image-size="60"
        />
        <ul v-else class="owners">
          <li v-for="owner in ownerChainRoutes" :key="owner.uid">
            <el-link
              v-if="owner.route"
              type="primary"
              @click="router.push(owner.route)"
            >
              {{ owner.kind }} / {{ owner.name }}
            </el-link>
            <span v-else>{{ owner.kind }} / {{ owner.name }}</span>
          </li>
        </ul>

        <template v-if="podSelector">
          <h3 class="block__title">由该工作负载管理的容器组</h3>
          <el-button
            :loading="derivedLoading"
            size="small"
            @click="loadDerivedPods"
          >
            按标签选择器查询（{{ podSelector }}）
          </el-button>
          <el-table
            v-if="derivedPods.length > 0"
            class="mt-3"
            :data="derivedPods"
            border
            size="small"
          >
            <el-table-column label="名称" width="280">
              <template #default="{ row }">
                {{ row?.metadata?.name }}
              </template>
            </el-table-column>
            <el-table-column label="阶段" width="110">
              <template #default="{ row }">
                {{ row?.status?.phase }}
              </template>
            </el-table-column>
            <el-table-column label="节点">
              <template #default="{ row }">
                {{ row?.spec?.nodeName }}
              </template>
            </el-table-column>
          </el-table>
        </template>

        <template v-if="isPod && podNodeName">
          <h3 class="block__title">所在节点</h3>
          <el-link
            type="primary"
            @click="
              router.push(
                `/k8s/${target.clusterId}/api/v1/nodes/${podNodeName}`,
              )
            "
          >
            {{ podNodeName }}
          </el-link>
        </template>
      </section>
    </template>

    <el-empty v-else-if="!loading && !error" description="暂无数据" />

    <DeleteK8sObjectDialog
      v-model="deleteVisible"
      :api-version="detail?.apiVersion ?? ''"
      :cluster-id="target.clusterId"
      :cluster-name="clusterName || target.clusterId"
      :namespace="target.namespace"
      :object-name="target.name"
      :object-path="objectPath"
      :resource="target.resource"
      @deleted="onDeleted"
    />

    <ResourceHistory
      v-model="historyVisible"
      :api-group="target.apiGroup"
      :cluster-id="target.clusterId"
      :name="target.name"
      :namespace="target.namespace"
      :namespaced="!!target.namespace"
      :resource="target.resource"
    />
    <RestartWorkloadDialog
      v-model="restartVisible"
      :api-version="detail?.apiVersion"
      :cluster="target.clusterId"
      :kind="workloadKind"
      :name="target.name"
      :namespace="target.namespace"
      :object-kind="detail?.kind"
    />
    <UpdateImageTagDialog
      v-model="imageTagVisible"
      :cluster="target.clusterId"
      :kind="workloadKind"
      :name="target.name"
      :namespace="target.namespace"
      :workload="detail"
    />
    <DebugContainerDialog
      v-model="debugVisible"
      :cluster-id="target.clusterId"
      :namespace="target.namespace"
      :pod-name="target.name"
    />
    <PodFilesDialog
      v-model="filesVisible"
      :cluster-id="target.clusterId"
      :containers="containerNames"
      :namespace="target.namespace"
      :pod-name="target.name"
    />
    <ServiceProxyDialog
      v-model="proxyVisible"
      :cluster-id="target.clusterId"
      :name="target.name"
      :namespace="target.namespace"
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

.crumbs {
  margin-bottom: 8px;
}

.head {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
}

.head__name {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.head__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 6px;
}

.head__owner {
  font-size: 13px;
}

.view-switch {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.block {
  margin-top: 16px;
}

.block__title {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}

.ops {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 16px 0 8px;
}

.owners {
  padding-left: 18px;
  margin: 0;
}

.mt-3 {
  margin-top: 12px;
}

.raw {
  margin: 0;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}

.mt-4 {
  margin-top: 16px;
}
</style>
