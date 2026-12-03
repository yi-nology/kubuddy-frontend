<script setup lang="ts">
/**
 * 集群 / 名称空间多选树 —— 对齐上游 `kbCachedList` 里的 `Ve`（Tree 组件）用法：
 * `multiple` + `label="name"` + `default-value={clusterIdNamespaces}`，标题随
 * `namespaced` 取「集群/名称空间」或「集群」。
 *
 * 勾选语义（与上游一致）：
 *   - 勾整个集群 ⇒ 产出 `{cid}/*`（整集群）；
 *   - 勾具体名称空间 ⇒ 产出 `{cid}/{ns}`；
 *   - 同一集群同时存在 `{cid}/*` 与 `{cid}/{ns}` 时，丢弃后者（`*` 已覆盖）。
 *
 * 名称空间按需加载：展开集群节点时才取一次 `k8sNamespaces(cid)`（不预拉全量）。
 */
import { ref, watch } from 'vue';

import { k8sNamespaces } from '#/api/core/k8s';

interface ClusterOption {
  id: string;
  name: string;
}

interface TreeNode {
  children?: TreeNode[];
  disabled?: boolean;
  isLeaf?: boolean;
  key: string;
  label: string;
  loaded?: boolean;
}

const props = withDefaults(
  defineProps<{
    clusters?: ClusterOption[];
    modelValue?: string[];
    namespaced?: boolean;
  }>(),
  { clusters: () => [], modelValue: () => [], namespaced: true },
);

const emit = defineEmits<{ 'update:modelValue': [string[]] }>();

const treeRef = ref<any>(null);
const nodes = ref<TreeNode[]>([]);
const built = new Set<string>();

/** 重建集群层（名称空间层保留已加载的）。 */
function rebuild() {
  const previous = new Map(nodes.value.map((n) => [n.key, n.children ?? []]));
  nodes.value = props.clusters.map((c) => ({
    children: previous.get(c.id) ?? undefined,
    key: c.id,
    label: c.name,
    loaded: previous.has(c.id),
  }));
  // 回填已选（default-value 语义）
  const checked = props.modelValue;
  if (checked.length > 0 && treeRef.value) {
    const keys = checked.filter((k) => !k.endsWith('/*'));
    treeRef.value.setCheckedKeys(keys);
  }
}

/** 展开集群 ⇒ 懒加载名称空间。 */
async function onExpand(node: TreeNode) {
  if (!node?.key || node.key.includes('/') || node.loaded) return;
  const target = nodes.value.find((n) => n.key === node.key);
  if (target?.loaded) return;
  let namespaces: string[] = [];
  try {
    const res: any = await k8sNamespaces(node.key);
    namespaces = (res?.items ?? []).map(
      (it: any) => String(it?.metadata?.name ?? ''),
    );
  } catch {
    namespaces = [];
  }
  if (target) {
    target.children = namespaces
      .filter(Boolean)
      .map((ns) => ({
        isLeaf: true,
        key: node.key + '/' + ns,
        label: ns,
        loaded: true,
      }));
    target.loaded = true;
  }
  built.add(node.key);
}

/** 勾选变化 ⇒ 上抛 clusterIdNamespaces。 */
function onCheck() {
  const checkedKeys: string[] = treeRef.value?.getCheckedKeys?.() ?? [];
  const clusterKeys = new Set<string>();
  const nsKeys: string[] = [];
  for (const key of checkedKeys) {
    if (key.includes('/')) {
      nsKeys.push(key);
    } else {
      clusterKeys.add(key);
    }
  }
  // 勾了集群但只想选其中几个名称空间：上游 el-tree 父子联动下，父节点会
  // 处于半选 ⇒ getCheckedKeys 不含父节点，这里无需额外处理；真勾满父节点时
  // 视为整集群。
  const out = [...clusterKeys].map((cid) => cid + '/*');
  for (const key of nsKeys) {
    const cid = key.slice(0, key.indexOf('/'));
    if (clusterKeys.has(cid)) continue;
    out.push(key);
  }
  emit('update:modelValue', out);
}

/** 集群列表是异步加载的 ⇒ 变化就重建树（保持已加载的名称空间）。 */
watch(() => props.clusters, rebuild, { deep: true, immediate: true });

/** 手动触发重建（父组件在集群列表变化后调用）。 */
defineExpose({ rebuild, treeRef });
</script>

<template>
  <div class="kb-scope-tree">
    <div class="kb-scope-tree__title">
      {{ namespaced ? '集群/名称空间' : '集群' }}
    </div>
    <el-tree
      ref="treeRef"
      :data="nodes"
      label="label"
      node-key="key"
      show-checkbox
      :props="{ children: 'children', label: 'label' }"
      @check="onCheck"
      @node-expand="onExpand"
    />
    <div v-if="clusters.length === 0" class="kb-scope-tree__empty">
      暂无集群
    </div>
  </div>
</template>
