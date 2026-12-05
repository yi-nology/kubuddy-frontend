<script setup lang="ts">
/**
 * 对象关联资源关系图（详情页「关联资源」页签）。
 *
 * 原版对应物：`KbResourceRelationPanel` —— 关系图 + 深度 1–5 + 关系类别开关，
 * 数据来自后端的 relations 接口。本仓后端没有该接口（`router/` 下无 relation 路由），
 * 因此改成**前端自算**：
 *
 *   1. 按命名空间直连 apiserver 取一组关系规则会用到的对象（16 类，见 KINDS）；
 *   2. 复用资源全景图已有的 `toNode` / `buildEdges`（relations.ts 的 8 类规则）；
 *   3. `subgraphAround` 以本对象为圆心取 depth 跳子图；
 *   4. `layoutWithElk` 分层布局（ELK 不可用时退回 `layoutGraph` 手写分层）。
 *
 * 明确的口径：这是**命名空间内**的关系，跨命名空间只保留 ownerReferences 链
 * （规则里 owner 类本就跨命名空间索引）。
 */
import type { GraphEdge, GraphNode } from '../../resourceMap/graph';

import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { listK8sObjectDirectly } from '#/api/core/cluster';

import {
  buildEdges,
  dedupeNodes,
  layoutGraph,
  toNode,
} from '../../resourceMap/graph';
import { layoutWithElk } from '../../resourceMap/layout-elk';
import {
  DEFAULT_RELATION_CATEGORIES,
  RELATION_CATEGORIES,
} from '../../resourceMap/relations';
import { kindToResource } from '../detailHelpers';
import {
  filterByCategories,
  RELATION_DEPTHS,
  subgraphAround,
} from '../relationGraph';

defineOptions({ name: 'RelationGraph' });

const props = defineProps<{
  apiVersion: string;
  clusterId: string;
  /** 圆心对象名（用于缺 uid 时兜底匹配）。 */
  focusName: string;
  /** 圆心对象 uid。 */
  focusUid: string;
  /** 圆心对象 kind（'Pod'）。 */
  kind: string;
  namespace: string;
}>();

const router = useRouter();

/**
 * 参与建边的资源类型（apiVersion + 复数 resource）。
 *
 * 选型口径：覆盖 relations.ts 里 8 类规则的两端 kind（owner / selector /
 * reference / rbac / storage / config），不取全量 48 个数据源，避免一次打开
 * 页签就打十几个全量列表。
 */
const KINDS: { apiVersion: string; resource: string }[] = [
  { apiVersion: 'v1', resource: 'pods' },
  { apiVersion: 'v1', resource: 'services' },
  { apiVersion: 'v1', resource: 'configmaps' },
  { apiVersion: 'v1', resource: 'secrets' },
  { apiVersion: 'v1', resource: 'persistentvolumeclaims' },
  { apiVersion: 'v1', resource: 'serviceaccounts' },
  { apiVersion: 'apps/v1', resource: 'deployments' },
  { apiVersion: 'apps/v1', resource: 'replicasets' },
  { apiVersion: 'apps/v1', resource: 'statefulsets' },
  { apiVersion: 'apps/v1', resource: 'daemonsets' },
  { apiVersion: 'batch/v1', resource: 'jobs' },
  { apiVersion: 'batch/v1', resource: 'cronjobs' },
  { apiVersion: 'networking.k8s.io/v1', resource: 'ingresses' },
  { apiVersion: 'autoscaling/v2', resource: 'horizontalpodautoscalers' },
  { apiVersion: 'rbac.authorization.k8s.io/v1', resource: 'roles' },
  { apiVersion: 'rbac.authorization.k8s.io/v1', resource: 'rolebindings' },
];

/** 深度（原版面板 1–5，默认 2：一层归属 + 一层被引用）。 */
const depth = ref(2);
/** 启用的关系类别。 */
const enabledCategories = ref<string[]>([...DEFAULT_RELATION_CATEGORIES]);

const loading = ref(false);
const error = ref('');
/** 取数失败的资源类型（如实回报，不静默）。 */
const failedKinds = ref<string[]>([]);

/** 全部节点 / 边（未按深度裁剪）。 */
const allNodes = ref<GraphNode[]>([]);
const allEdges = ref<GraphEdge[]>([]);

/** 布局结果（ELK 或手写分层）。 */
const layout = ref<null | {
  edges: {
    category: string;
    d: string;
    id: string;
    label: string;
    labelX: number;
    labelY: number;
  }[];
  height: number;
  nodes: {
    h: number;
    id: string;
    label: string;
    kind: string;
    namespace: string;
    tone: string;
    w: number;
    x: number;
    y: number;
  }[];
  width: number;
}>(null);

/** 圆心节点的 id（uid 优先，其次按 kind+name 兜底）。 */
const focusId = computed(() => {
  if (props.focusUid) return props.focusUid;
  const hit = allNodes.value.find(
    (n) => n.kind === props.kind && n.label === props.focusName,
  );
  return hit?.id ?? '';
});

/** 当前子图规模（用于提示）。 */
const subsetSize = computed(() => layout.value?.nodes.length ?? 0);

/** 实际用的布局算法（elk / fallback），用于如实回报。 */
const layoutMode = ref<'' | 'elk' | 'fallback'>('');

/** 取到的各类对象数量（诊断用：哪一类没取到一眼可见）。 */
const kindCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const node of allNodes.value) {
    counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, count]) => `${kind} ${count}`)
    .join(' · ');
});

/** 圆心是否落在取数结果里。 */
const focusFound = computed(
  () => !!focusId.value && allNodes.value.some((n) => n.id === focusId.value),
);

/** 关系类别开关。 */
function toggleCategory(id: string) {
  const set = new Set(enabledCategories.value);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  enabledCategories.value = [...set];
}

/** 取一组资源（失败只记录，不打断）。 */
async function fetchKind(item: { apiVersion: string; resource: string }) {
  const res: any = await listK8sObjectDirectly({
    apiVersion: item.apiVersion,
    clusterId: props.clusterId,
    namespace: props.namespace,
    resource: item.resource,
  });
  return (res?.list ?? []) as any[];
}

/** 拉全量对象 → 建节点/边。只在首次进入页签或换对象时跑。 */
async function load() {
  if (!props.clusterId || !props.namespace) {
    error.value = '集群级对象暂不支持关系图（关系图按命名空间取数）';
    return;
  }
  loading.value = true;
  error.value = '';
  failedKinds.value = [];
  try {
    const results = await Promise.allSettled(
      KINDS.map((item) => fetchKind(item)),
    );
    const nodes: GraphNode[] = [];
    results.forEach((result, index) => {
      const kind = KINDS[index]!;
      if (result.status === 'rejected') {
        failedKinds.value.push(kind.resource);
        return;
      }
      for (const object of result.value) {
        // 直连接口返回的是**包装对象** `{id, clusterId, data: <k8s 对象>}`
        // （backend: cluster_cache2.go listK8sObjectDirectly 的 out=Put("list", …)），
        // toNode 正是按 `item.data ?? item` 取对象 ⇒ 直接传包装对象，别再包一层。
        const node = toNode(object, kind.resource, props.clusterId);
        if (node) nodes.push(node);
      }
    });
    allNodes.value = dedupeNodes(nodes);
    allEdges.value = buildEdges(allNodes.value);
    await relayout();
  } catch (error_: any) {
    error.value = error_?.message ?? '关系图加载失败';
  } finally {
    loading.value = false;
  }
}

/** 按深度 / 类别裁剪并重新布局。 */
async function relayout() {
  const subset = subgraphAround(
    allNodes.value,
    filterByCategories(allEdges.value, enabledCategories.value),
    focusId.value,
    depth.value,
  );
  if (subset.nodes.length === 0) {
    layout.value = null;
    return;
  }
  try {
    const elk = await layoutWithElk(subset.nodes, subset.edges, []);
    // 不变量：交给 ELK 的每个节点都必须带着坐标回来。少一个就说明摊平层漏了
    // 节点（曾经就是「顶层散节点被静默丢弃」导致整图为空），此时宁可退回手写
    // 分层并如实标注，也不能把一张有节点却画不出来的空画布交给用户。
    if (elk.nodes.length !== subset.nodes.length) {
      throw new Error(
        `elk 只回了 ${elk.nodes.length}/${subset.nodes.length} 个节点`,
      );
    }
    layoutMode.value = 'elk';
    layout.value = {
      edges: elk.edges.map((e) => ({
        category: e.category,
        d: e.d,
        id: e.id,
        label: e.label,
        labelX: e.labelX,
        labelY: e.labelY,
      })),
      height: elk.height,
      nodes: elk.nodes.map((n) => ({
        h: n.h,
        id: n.id,
        kind: n.node.kind,
        label: n.node.label,
        namespace: n.node.namespace,
        tone: n.tone,
        w: n.w,
        x: n.x,
        y: n.y,
      })),
      width: elk.width,
    };
  } catch {
    // ELK 不可用或产出不完整 ⇒ 退回手写分层，画布不能空着。
    layoutMode.value = 'fallback';
    const fallback = layoutGraph(subset.nodes, subset.edges);
    layout.value = {
      edges: fallback.edges.map((e) => ({
        category: e.category,
        d: e.d,
        id: e.id,
        label: e.label,
        labelX: e.labelX,
        labelY: e.labelY,
      })),
      height: fallback.height,
      nodes: fallback.nodes.map((n) => ({
        h: n.h,
        id: n.id,
        kind: n.node.kind,
        label: n.node.label,
        namespace: n.node.namespace,
        tone: n.tone,
        w: n.w,
        x: n.x,
        y: n.y,
      })),
      width: fallback.width,
    };
  }
}

/** 节点点击 ⇒ 跳到该对象的详情页。 */
function openNode(id: string) {
  const node = allNodes.value.find((n) => n.id === id);
  if (!node) return;
  const object = node.kubeObject ?? {};
  const [group = '', version = 'v1'] = String(object.apiVersion ?? '').split(
    '/',
  );
  const apiGroup = String(object.apiVersion ?? '').includes('/') ? group : '';
  const ver = String(object.apiVersion ?? '').includes('/')
    ? version
    : group || 'v1';
  const resource = kindToResource(node.kind);
  const ns = node.namespace ? `/namespaces/${node.namespace}` : '';
  const href = `/k8s/${props.clusterId}/${apiGroup || 'api'}/${ver}${ns}/${resource}/${node.label}`;
  router.push(href);
}

/** 圆心高亮。 */
const isFocus = (id: string) => id === focusId.value;

onMounted(load);
watch(() => [props.clusterId, props.namespace, props.focusUid], load);
watch([depth, enabledCategories], relayout, { deep: true });
</script>

<template>
  <section class="relation">
    <div class="relation__bar">
      <span class="relation__label">深度</span>
      <el-button-group>
        <el-button
          v-for="level in RELATION_DEPTHS"
          :key="level"
          :type="depth === level ? 'primary' : 'default'"
          :plain="depth !== level"
          size="small"
          @click="depth = level"
        >
          {{ level }}
        </el-button>
      </el-button-group>
      <el-button :loading="loading" size="small" @click="load">刷新</el-button>
      <!-- 如实回报规模：取到多少对象 / 建了多少关系 / 当前深度下显示多少 -->
      <span class="relation__hint">
        取到 {{ allNodes.length }} 个对象 · {{ allEdges.length }} 条关系 ·
        圆心{{ focusFound ? '已命中' : '未命中' }} · 当前显示
        {{ subsetSize }} 个<span v-if="layoutMode"
          >（布局：{{ layoutMode }}）</span
        >
      </span>
    </div>
    <div v-if="allNodes.length > 0" class="relation__kinds">
      {{ kindCounts }}
    </div>

    <div class="relation__cats">
      <el-checkbox
        v-for="category in RELATION_CATEGORIES"
        :key="category.id"
        :model-value="enabledCategories.includes(category.id)"
        size="small"
        @change="toggleCategory(category.id)"
      >
        {{ category.label }}
      </el-checkbox>
    </div>

    <el-alert
      v-if="error"
      :closable="false"
      :title="error"
      class="mb-3"
      type="info"
    />
    <el-alert
      v-else-if="failedKinds.length > 0"
      :closable="false"
      :title="`以下类型的对象未取到，关系可能不完整：${failedKinds.join(' / ')}`"
      class="mb-3"
      type="warning"
    />

    <div v-loading="loading" class="relation__canvas">
      <svg
        v-if="layout && layout.nodes.length > 0"
        :viewBox="`0 0 ${layout.width} ${layout.height}`"
        class="relation__svg"
        preserveAspectRatio="xMidYMid meet"
      >
        <g class="edges">
          <path
            v-for="edge in layout.edges"
            :key="edge.id"
            :d="edge.d"
            :class="`edge edge--${edge.category}`"
          >
            <title>{{ edge.label }}</title>
          </path>
        </g>
        <g class="nodes">
          <g
            v-for="node in layout.nodes"
            :key="node.id"
            :class="[
              'node',
              `node--${node.tone}`,
              { 'node--focus': isFocus(node.id) },
            ]"
            role="button"
            tabindex="0"
            @click="openNode(node.id)"
            @keydown.enter="openNode(node.id)"
          >
            <rect
              :height="node.h"
              :width="node.w"
              :x="node.x"
              :y="node.y"
              rx="6"
            />
            <text :x="node.x + 10" :y="node.y + 19" class="node__kind">
              {{ node.kind }}
            </text>
            <text :x="node.x + 10" :y="node.y + 35" class="node__label">
              {{ node.label }}
            </text>
          </g>
        </g>
      </svg>
      <el-empty
        v-else-if="!loading && !error && allNodes.length > 0"
        :description="`本对象（uid=${focusId || '未知'}）不在取数范围内，或当前深度 / 类别下没有关联对象`"
        :image-size="60"
      />
      <el-empty
        v-else-if="!loading && !error"
        description="没有取到任何对象（检查该命名空间是否同步、账号是否有读取权限）"
        :image-size="60"
      />
    </div>
  </section>
</template>

<style scoped>
.relation {
  margin-top: 16px;
}

.relation__bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.relation__label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.relation__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.relation__kinds {
  margin: 2px 0 8px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.relation__cats {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin: 8px 0;
}

.relation__canvas {
  min-height: 320px;
  overflow: auto;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}

.relation__svg {
  width: 100%;
  height: 60vh;
  min-height: 320px;
}

.edge {
  fill: none;
  stroke: var(--el-border-color-darker);
  stroke-width: 1.2;
}

.edge--owner {
  stroke: #7c9cbf;
}

.edge--selector {
  stroke: #68a06c;
}

.edge--storage {
  stroke: #b0895a;
}

.node rect {
  fill: var(--el-bg-color);
  stroke: var(--el-border-color);
  stroke-width: 1.2;
  cursor: pointer;
}

.node--focus rect {
  stroke: var(--el-color-primary);
  stroke-width: 2.4;
}

.node__kind {
  font-size: 10px;
  fill: var(--el-text-color-secondary);
}

.node__label {
  font-size: 12px;
  fill: var(--el-text-color-primary);
}

.mb-3 {
  margin-bottom: 12px;
}
</style>
