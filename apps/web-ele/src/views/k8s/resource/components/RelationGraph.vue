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
 *   4. `layoutRelation` 排节点——**对齐原版**：原版节点不用 ELK，而是「按跳数分列 +
 *      固定尺寸网格」（220×76、列距 300、行距 104、各列垂直居中、单列超 12 个转网格）；
 *      elkjs 在原版只参与画边（后端 relations 返回 edge.data.sections）。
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
  kindTone,
  toNode,
} from '../../resourceMap/graph';
import {
  DEFAULT_RELATION_CATEGORIES,
  RELATION_CATEGORIES,
} from '../../resourceMap/relations';
import { kindToResource } from '../detailHelpers';
import {
  markDepthTipSeen,
  readDepthTipSeen,
  readStoredRelationDepth,
  RELATION_DEEP_DEFAULT_DEPTH,
  resolveRelationDepth,
  writeStoredRelationDepth,
} from '../relationDepth';
import { collectRelationPool, sortBySourceOrder } from '../relationFetch';
import {
  filterByCategories,
  RELATION_DEPTHS,
  subgraphAroundAnchors,
} from '../relationGraph';
import { layoutRelation } from '../relationLayout';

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
 * 深度：范围 1–5，初始值按原版口径解析（`tn(stored, kind)`）——记住用户上次的选择；
 * 没记过就按 kind 取默认值（Deployment / StatefulSet / DaemonSet / Service / Ingress
 * 默认 4，其余 3）。
 */
const depth = ref(resolveRelationDepth(readStoredRelationDepth(), props.kind));

/** 深度提示条是否可见（原版：进面板时 depth ≥ 4 且没提示过，就提示一次）。 */
const depthTipVisible = ref(false);

/** 关掉深度提示条并记住已看过（原版 `ce()`）。 */
function dismissDepthTip(): void {
  depthTipVisible.value = false;
  markDepthTipSeen();
}
/** 启用的关系类别。 */
const enabledCategories = ref<string[]>([...DEFAULT_RELATION_CATEGORIES]);

const loading = ref(false);
const error = ref('');
/** 取数失败的资源类型（如实回报，不静默）。 */
const failedKinds = ref<string[]>([]);

/** 全部节点 / 边（未按深度裁剪）。 */
const allNodes = ref<GraphNode[]>([]);
const allEdges = ref<GraphEdge[]>([]);

/** 布局结果（跳数分列 + 固定网格，对齐原版 RelationGraphCanvas）。 */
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
    kind: string;
    label: string;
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

/**
 * 锚点集合：就是当前对象自己。
 *
 * 原版面板里有一个「Pod 连同控制器 owner 一起入锚点」的分支（`Y()`），但线上实测
 * （Pod 深度 2）的 7 个节点正好等于**单锚点无向 BFS 2 跳**：Pod 0 跳；RS/Service/SA/PVC
 * 1 跳；Deployment/EndpointSlice 2 跳。若把 RS 也算 0 跳，Deployment 会提前到 1 跳、
 * 列位与原版对不上，因此这里只传当前对象。
 */
const anchors = computed(() => (focusId.value ? [focusId.value] : []));

/** 当前子图规模（用于提示）。 */
const subsetSize = computed(() => layout.value?.nodes.length ?? 0);

/** 取到的各类对象数量（诊断用：哪一类没取到一眼可见）。 */
const kindCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const node of allNodes.value) {
    counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1);
  }
  return [...counts]
    .toSorted((a, b) => b[1] - a[1])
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

/** 按原版口径取数：以锚点为根按引用窄化（详见 relationFetch.ts）。 */
async function load() {
  if (!props.clusterId || !props.namespace) {
    error.value = '集群级对象暂不支持关系图（关系图按命名空间取数）';
    return;
  }
  loading.value = true;
  error.value = '';
  failedKinds.value = [];
  try {
    const { objects, failed } = await collectRelationPool(
      {
        apiVersion: props.apiVersion,
        clusterId: props.clusterId,
        kind: props.kind,
        name: props.focusName,
        namespace: props.namespace,
        resource: kindToResource(props.kind),
      },
      depth.value,
      (args) => listK8sObjectDirectly(args).then((res: any) => res?.list ?? []),
    );
    failedKinds.value = failed;
    const nodes: GraphNode[] = [];
    for (const object of objects) {
      // 直连接口返回的是**包装对象** `{id, clusterId, data: <k8s 对象>}`
      // （backend: cluster_cache2.go listK8sObjectDirectly 的 out=Put("list", …)），
      // toNode 正是按 `item.data ?? item` 取对象 ⇒ 直接传包装对象，别再包一层。
      const kind = String(object?.data?.kind ?? object?.kind ?? '');
      const node = toNode(object, kindToResource(kind), props.clusterId);
      if (node) nodes.push(node);
    }
    allNodes.value = dedupeNodes(nodes);
    allEdges.value = buildEdges(allNodes.value);
    relayout();
  } catch (error_: any) {
    error.value = error_?.message ?? '关系图加载失败';
  } finally {
    loading.value = false;
  }
}

/** 按深度 / 类别裁剪并按原版口径布局（跳数分列 + 固定网格）。 */
function relayout() {
  const subset = subgraphAroundAnchors(
    allNodes.value,
    filterByCategories(allEdges.value, enabledCategories.value),
    anchors.value,
    depth.value,
  );
  if (subset.nodes.length === 0) {
    layout.value = null;
    return;
  }
  // 列内行序与原版一致：节点按 `gt(锚点 kind)` 的 source 顺序排，而不是取数返回顺序。
  const ordered = sortBySourceOrder(
    subset.nodes,
    props.kind,
    kindToResource(props.kind),
  );
  const placed = layoutRelation(ordered, subset.edges, focusId.value);
  const nodeById = new Map(subset.nodes.map((node) => [node.id, node]));
  const cellById = new Map(placed.cells.map((cell) => [cell.id, cell]));
  const nodes: NonNullable<typeof layout.value>['nodes'] = [];
  for (const cell of placed.cells) {
    const node = nodeById.get(cell.id);
    if (!node) continue;
    nodes.push({
      h: cell.h,
      id: cell.id,
      kind: node.kind,
      label: node.label,
      namespace: node.namespace,
      tone: kindTone(node.kind),
      w: cell.w,
      x: cell.x,
      y: cell.y,
    });
  }
  // 原版的边由后端 relations 接口给出 `data.sections`（那就是它叫 ElkEdge 的原因），
  // 本仓没有该接口 ⇒ 退成两节点边缘之间的三次贝塞尔；反向边直接走直线。
  const edges: NonNullable<typeof layout.value>['edges'] = [];
  for (const edge of subset.edges) {
    const from = cellById.get(edge.source);
    const to = cellById.get(edge.target);
    if (!from || !to) continue;
    const x1 = from.x + from.w;
    const y1 = from.y + from.h / 2;
    const x2 = to.x;
    const y2 = to.y + to.h / 2;
    const midX = (x1 + x2) / 2;
    const d =
      x1 <= x2
        ? `M ${x1},${y1} C ${midX},${y1} ${midX},${y2} ${x2},${y2}`
        : `M ${x1},${y1} L ${x2},${y2}`;
    edges.push({
      category: edge.category,
      d,
      id: edge.id,
      label: edge.label,
      labelX: midX,
      labelY: (y1 + y2) / 2,
    });
  }
  layout.value = { edges, height: placed.height, nodes, width: placed.width };
}

/** 节点点击 ⇒ 跳到该对象的详情页。 */
function openNode(id: string) {
  const node = allNodes.value.find((n) => n.id === id);
  if (!node) return;
  const object = node.kubeObject ?? {};
  const [group = '', version = 'v1'] = String(object.apiVersion ?? '').split(
    '/',
    2,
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

onMounted(() => {
  // 原版 `Ze()`：depth ≥ 4 且提示没看过时弹一次提示条（只看一次，记在 localStorage）。
  if (depth.value >= RELATION_DEEP_DEFAULT_DEPTH && !readDepthTipSeen()) {
    depthTipVisible.value = true;
  }
  load();
});
watch(() => [props.clusterId, props.namespace, props.focusUid], load);
// 深度变了要重新按引用展开（取数本身就带深度，见 relationFetch.ts），并把选择记下来
// （原版同样的 localStorage 记忆）。类别开关只影响裁剪，不必重取。
watch(depth, (next) => {
  writeStoredRelationDepth(next);
  load();
});
watch(enabledCategories, relayout, { deep: true });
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
        候选 {{ allNodes.length }} 个对象 · {{ allEdges.length }} 条关系 ·
        圆心{{ focusFound ? '已命中' : '未命中' }} · 当前显示
        {{ subsetSize }} 个（布局：跳数网格）
      </span>
    </div>
    <div v-if="depthTipVisible" class="relation__depth-tip">
      <span>
        该类型对象默认展开到第 {{ depth }}
        层，可直接看到 Ingress；可点选「深度」继续调整
      </span>
      <el-button size="small" text type="primary" @click="dismissDepthTip">
        知道了
      </el-button>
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
            class="node"
            :class="[`node--${node.tone}`, { 'node--focus': isFocus(node.id) }]"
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
            <text :x="node.x + 12" :y="node.y + 26" class="node__kind">
              {{ node.kind }}
            </text>
            <text :x="node.x + 12" :y="node.y + 52" class="node__label">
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

.relation__depth-tip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 4px 10px;
  margin: 8px 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-color-primary-light-9);
  border-radius: 4px;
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
  cursor: pointer;
  fill: var(--el-bg-color);
  stroke: var(--el-border-color);
  stroke-width: 1.2;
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
