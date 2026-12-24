<script setup lang="ts">
/**
 * 集群 / 名称空间多选树 —— 对齐上游 `TreeFilter`（useInflight-CHkosOoA.js 里的 `I` 组件）
 * 在 `kbCachedList` 里的用法：`multiple` + `label="name"` + `default-checked-keys`
 * + 标题行（`filter__title-row`）+ 关键字过滤输入框（`输入关键字进行过滤`）。
 *
 * 勾选语义（与上游一致）：
 *   - 勾整个集群 ⇒ 产出 `{cid}/*`（整集群）；
 *   - 勾具体名称空间 ⇒ 产出 `{cid}/{ns}`；
 *   - `{cid}/*` 已覆盖的名称空间不再重复产出（见 scope.ts 的 normalizeScopes）。
 *
 * 与上游的两点差别（都在 DOM 内部、不影响对外行为）：
 *   1. 上游 tree 的节点 id 是「集群 id / 裸名称空间名」混用，勾选结果直接当范围用；
 *      这里统一成规范键（`cid` / `cid/ns`），出树时再由父组件归一。
 *   2. 上游把所有集群的全部名称空间一次性铺好（`default-expand-all`）；
 *      这里同样预载（否则「输入关键字过滤」搜不到未展开的名称空间），
 *      但保留了展开时懒加载的兜底路径。
 */
import { ref, watch } from 'vue';

import { k8sNamespaces } from '#/api/core/k8s';

import { shouldPrefetchNamespaces } from '../scope-prefetch';

interface ClusterOption {
  id: string;
  /**
   * 该集群能否答名称空间请求（导入失败 ⇒ false）。
   *
   * 导入失败的集群（凭据坏掉）连 apiserver 都进不去，预载必然 401 —— 直接不请求，
   * 免得每次打开列表页都让控制台多一条网络错误。缺省（undefined）按可用处理。
   */
  importable?: boolean;
  name: string;
  /**
   * 已导入成功但健康状态为 error（凭据失效 / apiserver 不可达）。
   *
   * 这类集群预载名称空间必然 401（43 环境两个集群），白打请求还刷控制台错误；
   * 但仍留在树里可点选（点选后能看到 apiserver 的真实报错）。判定收在
   * `scope-prefetch.ts` 的 `shouldPrefetchNamespaces`，便于回归测试。
   */
  unhealthy?: boolean;
}

interface TreeNode {
  children?: TreeNode[];
  isLeaf?: boolean;
  key: string;
  label: string;
}

const props = withDefaults(
  defineProps<{
    /** 集群/名称空间树是否允许勾选（直连族只看集群，不带勾选框）。 */
    checkable?: boolean;
    clusters?: ClusterOption[];
    modelValue?: string[];
    namespaced?: boolean;
    /** 「范围 · N」的数字（上游 titleExtra 里的 scopeCount）。 */
    scopeCount?: number;
    title?: string;
  }>(),
  {
    checkable: true,
    clusters: () => [],
    modelValue: () => [],
    namespaced: true,
    scopeCount: 0,
    title: '集群/名称空间',
  },
);

const emit = defineEmits<{
  namespacesLoaded: [Record<string, string[]>];
  'update:modelValue': [string[]];
}>();

const treeRef = ref<any>(null);
const filterRef = ref<any>(null);
const nodes = ref<TreeNode[]>([]);
/**
 * 正在程序化回填勾选。
 *
 * ⚠️ el-tree 的 `setCheckedKeys` 会**触发 check 事件**，而 check 又会 emit 给父组件、
 * 父组件写回 modelValue、再触发这里的回填 —— 实测自激 3 轮，等于每次选范围多打 3 份列表请求。
 * 回填期间必须吞掉 check。
 */
let applying = false;
const filterText = ref('');
/** 每个集群的名称空间（预载后常驻，供过滤与「新增」落点复用）。 */
const nsByCluster = ref<Record<string, string[]>>({});
/** 已发起过名称空间请求的集群（避免重复打）。 */
const requested = new Set<string>();

/*
 * 预载失败过的集群（凭据失效 401 / 无权限 403）。
 *
 * 这类集群取不到名称空间是**预期内**的：范围树里它就是没有子节点（原版同样如此），
 * 页面其他地方也已降级为空列表。若不记住，每个列表页打开都会再打一次（浏览器还会
 * 把 4xx 记为控制台错误）⇒ 用户看到的是刷屏的红色报错。
 * 记住后同一会话只试一次；凭据修好后重开标签页即恢复。
 *
 * 存 sessionStorage 而不是内存：跨页跳转（每次都是新组件实例）也要生效，
 * 关掉标签页即失效，不会把「曾经失败」永久固化。
 */
const FAILED_NS_KEY = 'kubuddy-scope-tree-ns-failed';
const failedClusters = (() => {
  try {
    const raw = globalThis.sessionStorage?.getItem(FAILED_NS_KEY);
    return new Set<string>(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set<string>();
  }
})();

/** 把失败集合落盘（会话级：关标签页即失效）。 */
function persistFailed() {
  try {
    globalThis.sessionStorage?.setItem(
      FAILED_NS_KEY,
      JSON.stringify([...failedClusters]),
    );
  } catch {
    // 隐私模式：仅内存生效
  }
}

/** 记下预载失败的集群（会话内不再自动重试）。 */
function markPrefetchFailed(clusterId: string) {
  failedClusters.add(clusterId);
  persistFailed();
}

/** 集群键 ⇒ 树里要回显的勾选键（`cid/*` ⇒ `cid`）。 */
function toCheckedKeys(scopes: string[]): string[] {
  return scopes.map((key) => (key.endsWith('/*') ? key.slice(0, -2) : key));
}

/** 树里的勾选键 ⇒ 范围键（`cid` ⇒ `cid/*`）。 */
function toScopeKeys(keys: string[]): string[] {
  return keys.map((key) => (key.includes('/') ? key : `${key}/*`));
}

/**
 * 重建树：集群层按 props 顺序，名称空间层用已预载的缓存。
 *
 * ⚠️ **只有一个集群时不渲染它的父节点**（台账差异 6 的树结构项，2026-12-13 现网双侧实测）：
 *    原版 `/k8s/api/pods` 的 `cluster-namespace-tree` 数据虽含父层
 *    `{id: <cid>, name: home-k8s, children: [19 个命名空间]}`，但**树 DOM 只渲染 19 个
 *    命名空间节点**（实测 `el-tree-node` 计数 = 19 = 命名空间数）；
 *    复刻渲染成 20 个（多一个 home-k8s 集群节点）⇒ 与原版不一致。
 *    多集群时保留集群节点（原版多集群形态本环境只有一个集群、未取证 ⇒ 记档待验）。
 *
 * 语义影响：单集群时树里**没有「整个集群」节点可勾** ⇒ 多范围只能勾具体命名空间；
 *    这与原版一致（原版单范围模式的 `KbSelectNamespace` 带 `can-select-star`
 *    才是选 `*` 整集群的入口；空态「使用当前集群」按钮也仍走 `cid/*`）。
 */
function rebuild() {
  const list = props.clusters.map((cluster) => {
    const namespaces = props.namespaced
      ? nsByCluster.value[cluster.id]
      : undefined;
    return {
      children: namespaces?.length
        ? namespaces.map((ns) => ({
            isLeaf: true,
            key: `${cluster.id}/${ns}`,
            label: ns,
          }))
        : undefined,
      key: cluster.id,
      label: cluster.name,
    };
  });
  const single = list.length === 1 ? list[0] : undefined;
  nodes.value = single?.children?.length ? single.children : list;
  applyChecked();
}

/** 回填勾选（`default-checked-keys` 语义）与当前节点（非勾选模式的单选回显）。 */
function applyChecked() {
  const keys = toCheckedKeys(props.modelValue);
  // el-tree 在数据重建后需要等一帧才能 setCheckedKeys
  requestAnimationFrame(() => {
    applying = true;
    try {
      treeRef.value?.setCheckedKeys?.(keys);
      // 非勾选模式（直连族）：当前节点就是选中的范围，回显高亮
      if (!props.checkable) treeRef.value?.setCurrentKey?.(keys[0] ?? null);
    } finally {
      // 事件派发是同步的，setCheckedKeys 返回后即可解除
      applying = false;
    }
  });
}

/**
 * 非勾选模式（直连族，`checkable=false`）的节点点击 ⇒ 单选该节点对应的范围。
 *
 * ⚠️ el-tree 没有 @check（无复选框）也不会触发 update:modelValue；
 *    此前直连族列表页默认多范围模式下点树毫无反应 ⇒ 空范围不取数、列表永远空。
 *    节点键沿用树内规范键（集群 `cid` / 名称空间 `cid/ns`），出树时补成范围键
 *    （`cid/*` / `cid/ns`），与勾选模式同一套口径。
 */
function onNodeClick(data: TreeNode) {
  if (props.checkable) return;
  const key = data?.key;
  if (!key) return;
  const scopeKey = key.includes('/') ? key : `${key}/*`;
  if (props.modelValue.length === 1 && props.modelValue[0] === scopeKey) return;
  emit('update:modelValue', [scopeKey]);
}

/** 打一个集群的名称空间（结果进缓存，并回抛给父组件）。 */
async function loadNamespaces(clusterId: string) {
  if (!clusterId || requested.has(clusterId)) return;
  // 已知失败的集群不再自动重试（手动展开会先清掉记录，见 onExpand）。
  if (failedClusters.has(clusterId)) {
    nsByCluster.value = { ...nsByCluster.value, [clusterId]: [] };
    rebuild();
    return;
  }
  requested.add(clusterId);
  try {
    const res: any = await k8sNamespaces(clusterId);
    const list = (res?.items ?? [])
      .map((it: any) => String(it?.metadata?.name ?? ''))
      .filter(Boolean);
    nsByCluster.value = { ...nsByCluster.value, [clusterId]: list };
    emit('namespacesLoaded', { ...nsByCluster.value });
    rebuild();
  } catch {
    // 静默降级：记下失败、给空列表，不再自动重试（控制台也不再报错）。
    markPrefetchFailed(clusterId);
    requested.delete(clusterId);
    nsByCluster.value = { ...nsByCluster.value, [clusterId]: [] };
    emit('namespacesLoaded', { ...nsByCluster.value });
    rebuild();
  }
}

/**
 * 展开集群（预载成功时子节点已在，这里只兜底）。
 *
 * ⚠️ 预载**失败**的集群在树里就是叶子（`children` 为空 ⇒ el-tree 画成叶子），
 * 用户根本没有「展开」这个动作可点 ⇒ 不能把重试寄托在 node-expand 上。
 * 这类集群按原版语义保持「没有名称空间」，会话内也不再自动重试
 * （见 failedClusters 的注释）；凭据修好后重开标签页即可恢复。
 */
function onExpand(node: TreeNode) {
  if (!node?.key || node.key.includes('/')) return;
  if (nsByCluster.value[node.key]) return;
  if (failedClusters.has(node.key)) return;
  void loadNamespaces(node.key);
}

/** 勾选变化 ⇒ 上抛范围键。 */
function onCheck() {
  if (applying) return;
  const checked: string[] = treeRef.value?.getCheckedKeys?.() ?? [];
  const next = toScopeKeys(checked);
  // 结果与当前值相同 ⇒ 不往上抛。
  // 这是**结构性**防自激：即使 el-tree 的回填事件异步迟到（applying 已复位），
  // 值没变就不会再触发父组件 → 不会再多打一份列表请求。
  const before = new Set(props.modelValue);
  if (next.length === before.size && next.every((key) => before.has(key)))
    return;
  emit('update:modelValue', next);
}

/** 上游 filter-node-method：命中自身或任一子节点即保留。 */
function filterNode(value: string, data: TreeNode): boolean {
  if (!value) return true;
  if (String(data.label).includes(value)) return true;
  return (data.children ?? []).some((child) =>
    String(child.label).includes(value),
  );
}

watch(filterText, (value) => {
  treeRef.value?.filter?.(value);
});

watch(
  () => [props.clusters, props.namespaced] as const,
  ([list, namespaced]) => {
    rebuild();
    if (!namespaced) return;
    for (const cluster of list ?? []) {
      // 导入失败、以及「导入成功但已失联」的集群都不预载：必然 401，
      // 白打一次请求还刷一条控制台错误（43 环境实测两个集群如此）。
      if (!shouldPrefetchNamespaces(cluster)) continue;
      void loadNamespaces(cluster.id);
    }
  },
  { deep: true, immediate: true },
);

watch(
  () => props.modelValue,
  () => applyChecked(),
  { deep: true },
);

/**
 * 把焦点送到树的过滤框。
 *
 * 用途：空态里的「选择范围 / 切换范围」必须**产生可感知的效果** —— 左侧树是常驻的，
 * 光切模式用户看不出任何变化（等于摆了控件不生效）。聚焦过滤框既给了落点，
 * 也把键盘焦点放进范围控件，用户可以直接打字过滤或按方向键选集群。
 */
function focusFilter() {
  filterRef.value?.focus?.();
}

defineExpose({ focusFilter });
</script>

<template>
  <div class="kb-scope-tree">
    <div class="filter__title-row mb10 text-color-secondary">
      <span class="filter__title" :title="title">{{ title }}</span>
      <!-- 上游把「范围 · N」放在树的 titleExtra 里（kbCachedList 的 titleExtra 插槽） -->
      <span
        v-if="scopeCount > 0"
        class="kb-scope-chip"
        data-testid="kb-scope-summary"
        >范围 · {{ scopeCount }}</span
      >
    </div>
    <!-- 上游 TreeFilter 的关键字过滤框：不填就是全部 -->
    <el-input
      ref="filterRef"
      v-model="filterText"
      class="kb-scope-tree__filter"
      clearable
      placeholder="输入关键字进行过滤"
    />
    <el-tree
      ref="treeRef"
      :check-on-click-node="checkable"
      :data="nodes"
      default-expand-all
      :expand-on-click-node="false"
      :filter-node-method="filterNode"
      :highlight-current="!checkable"
      :indent="12"
      label="label"
      node-key="key"
      :show-checkbox="checkable"
      :props="{ children: 'children', label: 'label' }"
      @check="onCheck"
      @node-click="onNodeClick"
      @node-expand="onExpand"
    />
    <div v-if="clusters.length === 0" class="kb-scope-tree__empty">
      暂无集群
    </div>
  </div>
</template>

<style scoped>
.kb-scope-tree__filter {
  width: 100%;
  padding: 0;
  margin-bottom: 15px;
}

.kb-scope-tree :deep(.el-input__inner) {
  height: 30px;
  font-size: 14px;
}

.kb-scope-tree :deep(.el-tree) {
  flex: 1;
  min-height: 0;
  overflow: auto;
  font-size: 14px;
  color: var(--kb-color-text-regular);
}

.kb-scope-tree :deep(.el-tree-node__content) {
  height: 33px;
  font-size: 14px;
}

.kb-scope-tree :deep(.el-tree-node__label) {
  font-size: 14px;
}

/* 标题行：标题在左、「范围 · N」在右（上游 filter__title-row + titleExtra） */
.kb-scope-tree .filter__title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>
