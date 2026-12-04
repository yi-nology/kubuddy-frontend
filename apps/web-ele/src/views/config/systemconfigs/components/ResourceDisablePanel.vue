<script setup lang="ts">
import type { ResourceMenuNode } from '#/api/core/k8s-resources';

import { computed, onMounted, ref, watch } from 'vue';

/**
 * 「禁用 K8s 资源」面板（系统设置 · K8s 资源）。
 *
 * 覆盖上游 3 条端点（原版 chunk ConfigResourceDisable-D20yMS_c.js）：
 *   GET /api/system-config.../k8s-resources/menu-tree   —— 菜单树 + 禁用状态（主数据源）
 *   PUT /api/system-config.../k8s-resources/disabled    —— 全量保存禁用清单
 *   GET /api/system-config.../k8s-resources/disableable —— 可禁用/核心资源对账数据
 *
 * 为什么三张表都要：原版页面只用了 menu-tree + PUT，但 disableable 是唯一能给出
 * 「总资源数 / 可禁用数 / 核心资源清单」这三项口径的端点 —— 页头那行对账信息
 * 就靠它，否则只能靠树自己数，数不出核心资源（核心资源在树里没有 resourceKey
 * 之外的信息，且部分核心资源根本不进菜单）。
 *
 * 语义：勾选 = 启用，取消勾选 = 禁用；resourceKey 形如 "<apiGroup>/<resource>"
 * （core 组 apiGroup 为空串，所以是 "/pods" 这种）。保存是全量替换。
 */
import { ElMessage } from '#/adapter/element-plus';
import {
  getDisableableResources,
  getResourceMenuTree,
  updateDisabledResources,
} from '#/api/core/k8s-resources';

defineOptions({ name: 'ResourceDisablePanel' });

const loading = ref(false);
const saving = ref(false);
const error = ref('');
const keyword = ref('');
const tree = ref<ResourceMenuNode[]>([]);
const expanded = ref<string[]>([]);
/** 当前禁用集合（resourceKey）。 */
const disabledSet = ref<Set<string>>(new Set());
/** 载入时的原始快照（重置用）。 */
const originSet = ref<Set<string>>(new Set());

const totals = ref<{
  core: number;
  disableable: number;
  total: number;
}>({ core: 0, disableable: 0, total: 0 });

const dirty = computed(() => {
  if (disabledSet.value.size !== originSet.value.size) {
    return true;
  }
  for (const k of disabledSet.value) {
    if (!originSet.value.has(k)) {
      return true;
    }
  }
  return false;
});

/** 拍平树（收集 resourceKey 与默认展开键）。 */
function flatten(nodes: ResourceMenuNode[], out: ResourceMenuNode[]) {
  for (const n of nodes) {
    out.push(n);
    if (n.children?.length) {
      flatten(n.children, out);
    }
  }
  return out;
}

/** 过滤：标题/英文标题/路径/资源键任一命中即保留（el-tree 的 filter 语义）。 */
function filterNode(value: string, data: ResourceMenuNode) {
  if (!value) {
    return true;
  }
  const v = value.toLowerCase();
  return [data.title, data.titleEn, data.path, data.resourceKey]
    .filter(Boolean)
    .some((t) => String(t).toLowerCase().includes(v));
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const nodes = await getResourceMenuTree();
    tree.value = nodes ?? [];
    const all = flatten(tree.value, []);
    // 默认展开到第 2 层（与原版 m(t,0,expanded) 的上限 t>=2 一致）
    expanded.value = all
      .filter((n) => (n.level ?? 0) < 2 && n.children?.length)
      .map((n) => n.path);
    const disabled = all
      .filter((n) => n.resourceKey && n.disabled)
      .map((n) => String(n.resourceKey));
    disabledSet.value = new Set(disabled);
    originSet.value = new Set(disabled);
  } catch (error_: any) {
    error.value = error_?.message ?? '读取菜单树失败';
    tree.value = [];
  } finally {
    loading.value = false;
  }
}

/** 对账数据（失败不阻塞主流程：原版页面也没用它）。 */
async function loadTotals() {
  try {
    const res = await getDisableableResources();
    totals.value = {
      core: res?.coreResources?.length ?? 0,
      disableable: res?.disableableTotal ?? 0,
      total: res?.total ?? 0,
    };
  } catch {
    totals.value = { core: 0, disableable: 0, total: 0 };
  }
}

function toggle(node: ResourceMenuNode) {
  const key = node.resourceKey;
  if (!key) {
    return;
  }
  const next = new Set(disabledSet.value);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  disabledSet.value = next;
}

function reset() {
  disabledSet.value = new Set(originSet.value);
}

async function save() {
  saving.value = true;
  try {
    await updateDisabledResources([...disabledSet.value]);
    originSet.value = new Set(disabledSet.value);
    ElMessage.success('保存成功（重新登录或刷新菜单后生效）');
  } catch (error_: any) {
    ElMessage.error(`保存失败：${error_?.message ?? '未知错误'}`);
  } finally {
    saving.value = false;
  }
}

/** 树实例（只用它的 filter，用于关键字高亮/过滤）。 */
const treeRef = ref<any>(null);

watch(keyword, (v) => {
  treeRef.value?.filter?.(v);
});

onMounted(() => {
  void load();
  void loadTotals();
});
</script>

<template>
  <div v-loading="loading" class="panel">
    <el-alert
      v-if="error"
      :closable="false"
      :title="error"
      class="mb-3"
      type="error"
    />

    <div class="head">
      <el-input
        v-model="keyword"
        clearable
        data-testid="input-resource-filter"
        placeholder="搜索资源名称 / 路径"
        style="width: 260px"
      />
      <span class="meta">
        资源 {{ totals.total }} 项 ／ 可禁用 {{ totals.disableable }} 项 ／ 核心
        {{ totals.core }} 项
      </span>
      <div class="grow"></div>
      <el-button :disabled="!dirty" @click="reset">重置</el-button>
      <el-button
        :disabled="!dirty"
        :loading="saving"
        data-testid="btn-save-disabled"
        type="primary"
        @click="save"
      >
        保存
      </el-button>
    </div>

    <el-tree
      :data="tree"
      :default-expanded-keys="expanded"
      :expand-on-click-node="false"
      :filter-node-method="filterNode"
      :props="{ children: 'children', label: 'title' }"
      class="tree"
      highlight-current
      node-key="path"
      ref="treeRef"
    >
      <template #default="{ data }">
        <div class="node" :data-testid="`node-${data.path}`">
          <span class="title">{{
            data.title || data.titleEn || data.path
          }}</span>
          <el-tag v-if="data.coreResource" size="small" type="warning">
            核心
          </el-tag>
          <el-tag
            v-else-if="data.category === 'NON_K8S' && !data.disableable"
            size="small"
            type="info"
          >
            不可禁用
          </el-tag>
          <el-checkbox
            v-if="data.disableable && data.resourceKey"
            :data-testid="`checkbox-${data.resourceKey}`"
            :model-value="!disabledSet.has(data.resourceKey)"
            @change="toggle(data)"
          >
            启用
          </el-checkbox>
        </div>
      </template>
    </el-tree>
  </div>
</template>

<style scoped>
.panel {
  min-height: 320px;
}

.head {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

.grow {
  flex: 1;
}

.meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.node {
  display: flex;
  gap: 8px;
  align-items: center;
}

.title {
  font-size: 13px;
}

.mb-3 {
  margin-bottom: 12px;
}

.tree {
  max-height: 520px;
  overflow: auto;
}
</style>
