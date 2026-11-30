<script setup lang="ts">
import type { DataSource, GraphEdge, GraphNode } from './graph';

/**
 * 资源全景图（K8s 资源关系视图）。
 *
 * 取数：GET /api/cluster.kuboard.cn/v4/cluster-cache
 *   ?pageNum&pageSize&apiGroup&resource&namespaced&clusterId&aliveType=alive&orderBy=name,asc
 *   （缓存项的 K8s 对象在 data 字段里；缓存为空时用 /cluster-cache/direct 直连兜底）
 *
 * 渲染：左侧命名空间分组树（el-tree，可折叠、带 Kind×N 摘要）
 *      + 右侧原生 SVG 关系画布（节点 = SVG rect/text，关系 = 贝塞尔曲线 + 标签）
 *      + 右侧抽屉展示对象关键字段与 YAML。
 */
import { computed, onMounted, ref, watch } from 'vue';

import { refDebounced } from '@vueuse/core';

import {
  listClusterCache,
  listClusters,
  listK8sObjectDirectly,
  unwrapList,
} from '#/api/core/cluster';
import DetailPanel from '#/views/_shared/DetailPanel.vue';

import {
  buildEdges,
  collectExpandedByDefault,
  countLeaves,
  DATA_SOURCES,
  dedupeNodes,
  defaultSourceIds,
  groupByNamespace,
  kindSummary,
  layoutGraph,
  selectRenderSubset,
  toNode,
  toYaml,
  truncate,
} from './graph';
import {
  DEFAULT_RELATION_CATEGORIES,
  RELATION_CATEGORIES,
  RELATION_RULES,
} from './relations';

defineOptions({ name: 'KubernetesResourceMap' });

/** 画布最多渲染的节点数（超出按关联度裁剪，并如实回报裁掉的数量）。 */
const MAX_RENDER_NODES = 1200;

/** 关系数超过该阈值时，边标签只显示与选中对象相关的那些。 */
const EDGE_LABEL_LIMIT = 60;

/** 集群选项（标识用 metadata.uid）。 */
interface ClusterOpt {
  /** 集群 uid。 */
  uid: string;
  /** 集群名。 */
  name: string;
}

/** 左侧树的行数据。 */
interface TreeRow {
  /** Kind×N 摘要。 */
  chips: Array<{ count: number; kind: string }>;
  /** 组内对象数量。 */
  count: number;
  /** 树节点 id。 */
  id: string;
  /** 是否是分组节点。 */
  isGroup: boolean;
  /** 副标题。 */
  kindText: string;
  /** 显示名。 */
  label: string;
  /** 命名空间。 */
  namespace: string;
  /** 真实对象节点 id（分组节点为空串）。 */
  nodeId: string;
  /** 子节点。 */
  children?: TreeRow[];
}

/* ------------------------------------------------------------------ */
/* 状态                                                                */
/* ------------------------------------------------------------------ */

const clusters = ref<ClusterOpt[]>([]);
const clusterId = ref('');
const selectedSources = ref<string[]>(defaultSourceIds());
const enabledCategories = ref<string[]>([...DEFAULT_RELATION_CATEGORIES]);
const namespaces = ref<string[]>([]);
const keyword = ref('');
/** 去抖后的名称过滤（避免大图上每敲一个字符就重建整棵树）。 */
const keywordDebounced = refDebounced(keyword, 250);
const namespaceFilter = ref<string[]>([]);
const showEdgeLabels = ref(true);

/** 取数序号：响应乱序时只认最后一次（防过期覆盖）。 */
let loadSeq = 0;

const loading = ref(false);
const errorMsg = ref('');
const rawNodes = ref<GraphNode[]>([]);
const selectedId = ref('');
const drawerVisible = ref(false);
const detailTab = ref('overview');
/** 树数据版本号（重新取数后强制重建 el-tree，让默认展开状态生效）。 */
const treeKey = ref(0);

/* ------------------------------------------------------------------ */
/* 取数                                                                */
/* ------------------------------------------------------------------ */

/** 拉集群列表。 */
async function loadClusters() {
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 200 });
    const opts: ClusterOpt[] = [];
    for (const c of unwrapList(res) as any[]) {
      const uid = c?.metadata?.uid ?? '';
      if (!uid) continue;
      opts.push({ name: c?.metadata?.name ?? uid, uid });
    }
    clusters.value = opts;
    const first = opts[0];
    if (!clusterId.value && first) clusterId.value = first.uid;
  } catch {
    clusters.value = [];
  }
}

/** 走集群缓存分页拉某一种资源的全部对象。 */
async function fetchFromCache(src: DataSource, cid: string): Promise<any[]> {
  const out: any[] = [];
  const pageSize = 200;
  let page = 1;
  while (page <= 50) {
    const res: any = await listClusterCache({
      aliveType: 'alive',
      apiGroup: src.apiGroup,
      clusterId: cid,
      namespaced: src.namespaced ? 'true' : 'false',
      orderBy: 'name,asc',
      pageNum: page,
      pageSize,
      resource: src.resource,
    });
    out.push(...unwrapList(res));
    const total = Number(res?.total ?? 0);
    page += 1;
    if (out.length >= total) break;
  }
  return out;
}

/** 直连 apiserver 兜底（namespace='*' 表示全部命名空间）。 */
async function fetchDirect(src: DataSource, cid: string): Promise<any[]> {
  const res: any = await listK8sObjectDirectly({
    apiVersion: src.apiVersion,
    clusterId: cid,
    namespace: src.namespaced ? '*' : '',
    resource: src.resource,
  });
  return res?.list ?? [];
}

/** 按已勾选的数据源取数 → 节点列表。 */
async function load() {
  const cid = clusterId.value;
  if (!cid) {
    rawNodes.value = [];
    return;
  }
  const seq = ++loadSeq;
  loading.value = true;
  errorMsg.value = '';
  try {
    const sources = DATA_SOURCES.filter((s) =>
      selectedSources.value.includes(s.resource),
    );
    const results = await Promise.all(
      sources.map(async (src) => {
        const cached = await fetchFromCache(src, cid).catch(() => []);
        const items =
          cached.length > 0
            ? cached
            : await fetchDirect(src, cid).catch(() => []);
        return { items, src };
      }),
    );

    const nodes: GraphNode[] = [];
    const nsSet = new Set<string>();
    for (const { items, src } of results) {
      for (const item of items) {
        const node = toNode(item, src.resource, cid);
        if (!node) continue;
        nodes.push(node);
        if (node.namespace) nsSet.add(node.namespace);
      }
    }
    if (seq !== loadSeq) return;
    rawNodes.value = dedupeNodes(nodes);
    namespaces.value = [...nsSet].toSorted();
    selectedId.value = '';
    drawerVisible.value = false;
    treeKey.value += 1;
  } catch (error) {
    if (seq !== loadSeq) return;
    errorMsg.value = `加载资源失败：${String(error)}`;
    rawNodes.value = [];
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

/* ------------------------------------------------------------------ */
/* 图谱计算                                                            */
/* ------------------------------------------------------------------ */

/** 当前启用的关系规则。 */
const activeRules = computed(() =>
  RELATION_RULES.filter((r) => enabledCategories.value.includes(r.category)),
);

/** 名称 / 命名空间过滤后的节点。 */
const visibleNodes = computed(() => {
  const kw = keywordDebounced.value.trim();
  const ns = namespaceFilter.value;
  return rawNodes.value.filter((n) => {
    if (ns.length > 0 && !ns.includes(n.namespace)) return false;
    if (kw && !n.label.includes(kw)) return false;
    return true;
  });
});

/**
 * 全量关系边。
 *
 * 只在「节点集合」或「启用的关系类别」变化时重算 ⇒ 名称/命名空间过滤
 * 时不再重复跑谓词（打字不卡）。
 */
const allEdges = computed<GraphEdge[]>(() =>
  buildEdges(rawNodes.value, activeRules.value),
);

/** 当前视图的关系边（两端都在视图内）。 */
const visibleEdges = computed<GraphEdge[]>(() => {
  const ids = new Set(visibleNodes.value.map((n) => n.id));
  return allEdges.value.filter((e) => ids.has(e.source) && ids.has(e.target));
});

/** 命名空间分组树。 */
const groups = computed(() =>
  groupByNamespace(visibleNodes.value, visibleEdges.value),
);

/** 参与渲染的节点子集（大图保护）。 */
const renderSet = computed(() =>
  selectRenderSubset(
    visibleNodes.value,
    visibleEdges.value,
    MAX_RENDER_NODES,
    selectedId.value,
  ),
);

/** SVG 画布布局。 */
const layout = computed(() =>
  layoutGraph(renderSet.value.nodes, renderSet.value.edges),
);

/** 被裁掉、未渲染的节点数。 */
const omittedCount = computed(() => renderSet.value.omitted);

/** 默认展开的树节点。 */
const expandedKeys = computed(() => collectExpandedByDefault(groups.value));

/** 分组节点 → 树行。 */
function toTreeRow(n: GraphNode): TreeRow {
  const isGroup = (n.nodes?.length ?? 0) > 0;
  const row: TreeRow = {
    chips: isGroup ? kindSummary(n) : [],
    count: countLeaves(n),
    id: n.id,
    isGroup,
    kindText: n.groupSubtitle ?? n.subtitle,
    label: n.label,
    namespace: n.namespace,
    nodeId: isGroup ? '' : n.id,
  };
  const children = (n.nodes ?? []).map((c) => toTreeRow(c));
  if (children.length > 0) row.children = children;
  return row;
}

/** 树数据。 */
const treeData = computed<TreeRow[]>(() =>
  groups.value.map((n) => toTreeRow(n)),
);

/** 选中对象的相关节点 id（用于画布高亮）。 */
const relatedIds = computed(() => {
  const set = new Set<string>();
  const id = selectedId.value;
  if (!id) return set;
  for (const e of visibleEdges.value) {
    if (e.source === id) set.add(e.target);
    if (e.target === id) set.add(e.source);
  }
  return set;
});

/** 选中对象。 */
const selectedNode = computed(
  () => visibleNodes.value.find((n) => n.id === selectedId.value) ?? null,
);

/** 选中对象的详情行。 */
const detailRows = computed(() => {
  const n = selectedNode.value;
  if (!n) return [];
  const meta = n.kubeObject?.metadata ?? {};
  const labels = meta?.labels ?? {};
  const labelText = Object.entries(labels)
    .map(([k, v]) => `${k}=${v}`)
    .join('  ');
  return [
    { label: 'Kind', value: n.kind },
    { label: '名称', value: n.label },
    { label: '命名空间', value: n.namespace || '（集群级）' },
    { label: 'UID', value: n.id },
    { label: '创建时间', value: meta?.creationTimestamp ?? '' },
    { label: '标签', value: labelText || '（无）' },
  ];
});

/** 选中对象的关联关系。 */
const selectedRelations = computed(() => {
  const id = selectedId.value;
  if (!id) return [];
  const byId = new Map(visibleNodes.value.map((n) => [n.id, n]));
  return visibleEdges.value
    .filter((e) => e.source === id || e.target === id)
    .map((e) => {
      const outbound = e.source === id;
      const otherId = outbound ? e.target : e.source;
      const other = byId.get(otherId);
      return {
        category: e.category,
        key: `${outbound ? 'out' : 'in'}-${otherId}-${e.label}`,
        label: e.label,
        name: other?.label ?? otherId,
        outbound,
        otherId,
        sub: other?.subtitle ?? '',
      };
    });
});

/** 选中对象的 YAML。 */
const selectedYaml = computed(() =>
  selectedNode.value ? toYaml(selectedNode.value.kubeObject) : '',
);

/* ------------------------------------------------------------------ */
/* 交互                                                                */
/* ------------------------------------------------------------------ */

/** 选中一个对象（打开详情抽屉）。 */
function selectNode(id: string) {
  selectedId.value = id;
  detailTab.value = 'overview';
  drawerVisible.value = true;
}

/** 树项点击。 */
function onTreeClick(data: TreeRow) {
  if (!data.nodeId) return;
  selectNode(data.nodeId);
  focusNode(data.nodeId);
}

/** 把画布视图对准某个节点（树 → 画布联动）。 */
function focusNode(id: string) {
  const target = layout.value.nodes.find((x) => x.id === id);
  const el = svgRef.value;
  if (!target || !el) return;
  const rect = el.getBoundingClientRect();
  const w = rect.width || 800;
  const h = rect.height || 600;
  pan.value = {
    x: w / 2 - (target.x + target.w / 2) * zoom.value,
    y: h / 2 - (target.y + target.h / 2) * zoom.value,
  };
}

/** 画布节点点击。 */
function onCanvasClick(node: GraphNode) {
  if (dragMoved) return;
  selectNode(node.id);
}

/** 边是否与选中对象相关。 */
function isEdgeActive(e: GraphEdge): boolean {
  if (!selectedId.value) return false;
  return e.source === selectedId.value || e.target === selectedId.value;
}

/** 是否显示该边的标签（关系数多时只显示与选中对象相关的）。 */
function shouldShowLabel(e: GraphEdge): boolean {
  if (!showEdgeLabels.value) return false;
  if (visibleEdges.value.length <= EDGE_LABEL_LIMIT) return true;
  return isEdgeActive(e);
}

/** 节点是否淡化（选中后，与选中对象无关的节点淡化）。 */
function isNodeDim(id: string): boolean {
  if (!selectedId.value) return false;
  if (id === selectedId.value) return false;
  return !relatedIds.value.has(id);
}

/* --- 画布缩放 / 平移 --- */

const svgRef = ref<null | SVGSVGElement>(null);
const zoom = ref(0.8);
const pan = ref({ x: 0, y: 0 });
/** 画布变换。 */
const canvasTransform = computed(
  () => `translate(${pan.value.x},${pan.value.y}) scale(${zoom.value})`,
);

function zoomBy(factor: number) {
  zoom.value = Math.min(3, Math.max(0.15, zoom.value * factor));
}

function resetView() {
  zoom.value = 0.8;
  pan.value = { x: 0, y: 0 };
}

function onWheel(ev: WheelEvent) {
  const el = svgRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const mx = ev.clientX - rect.left;
  const my = ev.clientY - rect.top;
  const next = Math.min(
    3,
    Math.max(0.15, zoom.value * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)),
  );
  const k = next / zoom.value;
  pan.value = {
    x: mx - (mx - pan.value.x) * k,
    y: my - (my - pan.value.y) * k,
  };
  zoom.value = next;
}

let dragStart: null | { x: number; y: number } = null;
let dragMoved = false;

function onPointerDown(ev: PointerEvent) {
  dragStart = { x: ev.clientX, y: ev.clientY };
  dragMoved = false;
}

function onPointerMove(ev: PointerEvent) {
  if (!dragStart) return;
  const dx = ev.clientX - dragStart.x;
  const dy = ev.clientY - dragStart.y;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
  if (!dragMoved) return;
  pan.value = { x: pan.value.x + dx, y: pan.value.y + dy };
  dragStart = { x: ev.clientX, y: ev.clientY };
}

function onPointerUp() {
  dragStart = null;
}

watch(clusterId, () => {
  load();
});

watch(selectedSources, () => {
  load();
});

onMounted(async () => {
  await loadClusters();
});
</script>

<template>
  <div class="resource-map">
    <!-- 工具条 -->
    <div class="rm-toolbar">
      <el-select v-model="clusterId" class="rm-cluster" placeholder="选择集群">
        <el-option
          v-for="c in clusters"
          :key="c.uid"
          :label="c.name"
          :value="c.uid"
        />
      </el-select>

      <el-select
        v-model="selectedSources"
        class="rm-sources"
        collapse-tags
        collapse-tags-tooltip
        multiple
        placeholder="数据源"
      >
        <el-option
          v-for="s in DATA_SOURCES"
          :key="s.resource"
          :label="s.label"
          :value="s.resource"
        />
      </el-select>

      <el-select
        v-model="enabledCategories"
        class="rm-categories"
        collapse-tags
        collapse-tags-tooltip
        multiple
        placeholder="关系类别"
      >
        <el-option
          v-for="c in RELATION_CATEGORIES"
          :key="c.id"
          :label="c.label"
          :value="c.id"
        >
          <span>{{ c.label }}</span>
          <span class="opt-hint">{{ c.hint }}</span>
        </el-option>
      </el-select>

      <el-select
        v-model="namespaceFilter"
        class="rm-namespaces"
        collapse-tags
        collapse-tags-tooltip
        multiple
        placeholder="命名空间"
      >
        <el-option v-for="ns in namespaces" :key="ns" :label="ns" :value="ns" />
      </el-select>

      <el-input
        v-model="keyword"
        class="rm-keyword"
        clearable
        placeholder="按名称过滤"
      />

      <el-checkbox v-model="showEdgeLabels" class="rm-toggle">
        边标签
      </el-checkbox>

      <el-button type="primary" :loading="loading" @click="load">
        刷新
      </el-button>

      <span class="rm-stats">
        对象 {{ visibleNodes.length }} · 关系 {{ visibleEdges.length }} · 渲染
        {{ layout.nodes.length
        }}<template v-if="omittedCount > 0">
          （已裁剪 {{ omittedCount }}）</template
        >
      </span>
    </div>

    <el-alert
      v-if="errorMsg"
      class="rm-error"
      :closable="false"
      :title="errorMsg"
      show-icon
      type="error"
    />

    <div class="rm-body">
      <!-- 左：命名空间分组树 -->
      <aside class="rm-tree-pane">
        <div class="pane-title">
          资源分组
          <span class="pane-hint">按命名空间</span>
        </div>
        <el-tree
          :key="treeKey"
          class="rm-tree"
          :data="treeData"
          :default-expanded-keys="expandedKeys"
          :expand-on-click-node="false"
          node-key="id"
          @node-click="onTreeClick"
        >
          <template #default="{ data }">
            <div class="tree-row">
              <span class="tree-label" :class="{ 'is-group': data.isGroup }">
                {{ data.label }}
              </span>
              <span class="tree-count">{{ data.count }}</span>
            </div>
            <div v-if="data.isGroup" class="tree-sub">{{ data.kindText }}</div>
            <div
              v-if="data.isGroup && data.chips.length > 0"
              class="tree-chips"
            >
              <span v-for="c in data.chips" :key="c.kind" class="tree-chip">
                {{ c.kind }} ×{{ c.count }}
              </span>
            </div>
          </template>
        </el-tree>
        <div v-if="!loading && treeData.length === 0" class="rm-empty">
          暂无资源数据
        </div>
      </aside>

      <!-- 右：SVG 关系画布 -->
      <section v-loading="loading" class="rm-canvas-pane">
        <svg
          ref="svgRef"
          class="rm-svg"
          @pointerdown="onPointerDown"
          @pointerleave="onPointerUp"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @wheel.prevent="onWheel"
        >
          <g :transform="canvasTransform">
            <g
              v-for="e in layout.edges"
              :key="e.id"
              class="rm-edge"
              :class="[e.category, { 'is-active': isEdgeActive(e) }]"
            >
              <path class="edge-path" :d="e.d" />
              <text
                v-if="shouldShowLabel(e)"
                class="edge-label"
                :x="e.labelX"
                :y="e.labelY - 3"
              >
                {{ truncate(e.label, 14) }}
              </text>
            </g>

            <g
              v-for="n in layout.nodes"
              :key="n.id"
              class="rm-node"
              :class="[
                n.tone,
                {
                  'is-dim': isNodeDim(n.id),
                  'is-selected': n.id === selectedId,
                },
              ]"
              @click.stop="onCanvasClick(n.node)"
            >
              <title>{{ n.node.kind }} / {{ n.node.label }}</title>
              <rect
                class="node-box"
                :height="n.h"
                rx="6"
                :width="n.w"
                :x="n.x"
                :y="n.y"
              />
              <text class="node-kind" :x="n.x + 10" :y="n.y + 17">
                {{ n.node.kind }}
              </text>
              <text class="node-name" :x="n.x + 10" :y="n.y + 34">
                {{ truncate(n.node.label, 22) }}
              </text>
            </g>
          </g>
        </svg>

        <div v-if="omittedCount > 0" class="rm-omitted">
          对象较多，画布只渲染关联度最高的 {{ layout.nodes.length }} 个（另有
          {{ omittedCount }} 个未渲染）；可用名称过滤或减少数据源缩小范围。
        </div>

        <div class="rm-legend">
          <span class="legend-item"><i class="dot workload"></i>工作负载</span>
          <span class="legend-item"><i class="dot pod"></i>Pod</span>
          <span class="legend-item"><i class="dot service"></i>服务</span>
          <span class="legend-item"><i class="dot config"></i>配置</span>
          <span class="legend-item"><i class="dot storage"></i>存储</span>
          <span class="legend-item"><i class="dot other"></i>其他</span>
          <span
            v-if="visibleEdges.length > EDGE_LABEL_LIMIT"
            class="legend-hint"
          >
            关系较多，标签只显示选中对象相关项
          </span>
        </div>

        <div class="rm-zoom">
          <el-button size="small" @click="zoomBy(1.2)">放大</el-button>
          <el-button size="small" @click="zoomBy(1 / 1.2)">缩小</el-button>
          <el-button size="small" @click="resetView">重置</el-button>
          <span class="zoom-value">{{ Math.round(zoom * 100) }}%</span>
        </div>

        <div
          v-if="!loading && layout.nodes.length === 0"
          class="rm-empty rm-empty-canvas"
        >
          暂无资源数据
        </div>
      </section>
    </div>

    <!-- 对象详情抽屉 -->
    <el-drawer
      v-model="drawerVisible"
      :size="560"
      destroy-on-close
      title="对象详情"
    >
      <div v-if="selectedNode" class="rm-detail">
        <div class="detail-head">
          <span class="detail-kind">{{ selectedNode.kind }}</span>
          <span class="detail-name">{{ selectedNode.label }}</span>
          <span class="detail-ns">{{
            selectedNode.namespace || '集群级'
          }}</span>
        </div>

        <el-tabs v-model="detailTab">
          <el-tab-pane label="概览" name="overview">
            <DetailPanel :rows="detailRows" />
            <div class="rel-title">
              关联关系（{{ selectedRelations.length }}）
            </div>
            <div v-if="selectedRelations.length === 0" class="rel-empty">
              无关联关系
            </div>
            <ul v-else class="rel-list">
              <li
                v-for="r in selectedRelations"
                :key="r.key"
                class="rel-item"
                @click="selectNode(r.otherId)"
              >
                <span class="rel-dir">{{ r.outbound ? '→' : '←' }}</span>
                <span class="rel-label">{{ r.label }}</span>
                <span class="rel-name">{{ r.name }}</span>
                <span class="rel-sub">{{ r.sub }}</span>
              </li>
            </ul>
          </el-tab-pane>
          <el-tab-pane label="YAML" name="yaml">
            <pre class="rm-yaml">{{ selectedYaml }}</pre>
          </el-tab-pane>
        </el-tabs>
      </div>
    </el-drawer>
  </div>
</template>

<style scoped lang="scss">
.resource-map {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.rm-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 10px 12px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-light);
}

.rm-cluster {
  width: 200px;
}

.rm-sources {
  width: 260px;
}

.rm-categories {
  width: 220px;
}

.rm-namespaces {
  width: 200px;
}

.rm-keyword {
  width: 180px;
}

.rm-stats {
  margin-left: auto;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.rm-error {
  margin: 8px 12px;
}

.rm-body {
  display: flex;
  flex: 1;
  gap: 8px;
  min-height: 0;
  padding: 8px;
}

.rm-tree-pane {
  display: flex;
  flex-direction: column;
  width: 340px;
  min-width: 260px;
  padding: 10px;
  overflow: auto;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.pane-title {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 8px;
  font-weight: 600;
}

.pane-hint {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.rm-tree {
  background: transparent;
}

.tree-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.tree-label {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13px;
  white-space: nowrap;
}

.tree-label.is-group {
  font-weight: 600;
}

.tree-count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.tree-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.tree-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 2px 0 4px;
}

.tree-chip {
  padding: 1px 6px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border-radius: 3px;
}

.rm-canvas-pane {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.rm-svg {
  width: 100%;
  height: 100%;
  cursor: grab;
  user-select: none;
}

.rm-svg:active {
  cursor: grabbing;
}

/* --- 边 --- */
.edge-path {
  fill: none;
  stroke: var(--el-border-color-dark);
  stroke-width: 1.2;
}

.rm-edge.owner .edge-path {
  stroke: var(--el-color-primary);
}

.rm-edge.selector .edge-path {
  stroke: var(--el-color-success);
}

.rm-edge.reference .edge-path {
  stroke: var(--el-color-warning);
}

.rm-edge.rbac .edge-path {
  stroke: var(--el-color-danger);
}

.rm-edge.gateway .edge-path {
  stroke: var(--el-color-info);
}

.rm-edge.storage .edge-path {
  stroke: #9254de;
}

.rm-edge.config .edge-path {
  stroke: #13c2c2;
}

.rm-edge.webhook .edge-path {
  stroke: var(--el-color-danger);
}

.rm-edge.is-active .edge-path {
  stroke-width: 2.6;
}

.edge-label {
  font-size: 10px;
  text-anchor: middle;
  fill: var(--el-text-color-secondary);
  stroke: var(--el-bg-color);
  stroke-width: 3px;
  paint-order: stroke fill;
}

/* --- 节点 --- */
.node-box {
  fill: var(--el-fill-color-light);
  stroke: var(--el-border-color);
  stroke-width: 1;
}

.rm-node.workload .node-box {
  fill: var(--el-color-primary-light-9);
  stroke: var(--el-color-primary);
}

.rm-node.pod .node-box {
  fill: var(--el-color-success-light-9);
  stroke: var(--el-color-success);
}

.rm-node.service .node-box {
  fill: var(--el-color-info-light-9);
  stroke: var(--el-color-info);
}

.rm-node.config .node-box {
  fill: var(--el-color-warning-light-9);
  stroke: var(--el-color-warning);
}

.rm-node.storage .node-box {
  fill: var(--el-color-danger-light-9);
  stroke: var(--el-color-danger);
}

.rm-node {
  cursor: pointer;
}

.rm-node.is-selected .node-box {
  stroke-width: 2.4;
}

.rm-node.is-dim {
  opacity: 0.25;
}

.node-kind {
  font-size: 10px;
  fill: var(--el-text-color-secondary);
}

.node-name {
  font-size: 12px;
  fill: var(--el-text-color-primary);
}

/* --- 画布浮层 --- */
.rm-legend {
  position: absolute;
  bottom: 10px;
  left: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 6px 10px;
  font-size: 12px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.legend-item {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}

.dot {
  width: 10px;
  height: 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 2px;
}

.dot.workload {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary);
}

.dot.pod {
  background: var(--el-color-success-light-9);
  border-color: var(--el-color-success);
}

.dot.service {
  background: var(--el-color-info-light-9);
  border-color: var(--el-color-info);
}

.dot.config {
  background: var(--el-color-warning-light-9);
  border-color: var(--el-color-warning);
}

.dot.storage {
  background: var(--el-color-danger-light-9);
  border-color: var(--el-color-danger);
}

.rm-zoom {
  position: absolute;
  top: 10px;
  right: 10px;
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 6px 8px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.zoom-value {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rm-omitted {
  position: absolute;
  top: 10px;
  left: 10px;
  max-width: 46%;
  padding: 6px 10px;
  font-size: 12px;
  color: var(--el-color-warning-dark-2);
  background: var(--el-color-warning-light-9);
  border: 1px solid var(--el-color-warning-light-7);
  border-radius: 6px;
}

.legend-hint {
  color: var(--el-text-color-secondary);
}

.rm-empty {
  padding: 24px 0;
  color: var(--el-text-color-secondary);
  text-align: center;
}

.rm-empty-canvas {
  position: absolute;
  top: 50%;
  left: 0;
  width: 100%;
}

/* --- 详情抽屉 --- */
.rm-detail {
  padding: 0 4px;
}

.detail-head {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 8px;
}

.detail-kind {
  padding: 1px 8px;
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: 4px;
}

.detail-name {
  font-size: 15px;
  font-weight: 600;
}

.detail-ns {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rel-title {
  margin: 16px 0 8px;
  font-weight: 600;
}

.rel-empty {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.rel-list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.rel-item {
  display: flex;
  gap: 8px;
  align-items: baseline;
  padding: 6px 8px;
  font-size: 13px;
  cursor: pointer;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.rel-item:hover {
  background: var(--el-fill-color-light);
}

.rel-dir {
  font-weight: 600;
  color: var(--el-color-primary);
}

.rel-label {
  color: var(--el-text-color-regular);
}

.rel-name {
  font-weight: 600;
}

.rel-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rm-yaml {
  max-height: 60vh;
  padding: 12px;
  overflow: auto;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-lighter);
  border-radius: 6px;
}

.opt-hint {
  margin-left: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
