<script setup lang="ts">
/**
 * 「选择标签」对话框 —— 逐字移植上游 `NodeSelectionMatchLabels-r5xL1ERU.js`。
 *
 * 上游语义：
 *   · 标题「选择标签」；宽 80%；`top: 10vh`；`close-on-click-modal: false`；内容区 `min-height: 60vh`；
 *   · 打开时调 `listNodes({clusterId, namespace, resource: kind.toLowerCase() + 's', resourceName})`，
 *     并把**当前已有 nodeSelector** 里能在节点上找到的键值对预勾选（`toggleRowSelection`）；
 *   · 左表 = 所有节点 `metadata.labels` 的**去重键值对**（**排除 `kubernetes.io/hostname`**），
 *     带勾选列；右表 = 「当前匹配的节点 <数量>」＋ 匹配到的节点（名称 240 / 污点 / IP 地址）；
 *     两张表最大高度都是 `window.innerHeight * 0.6`；
 *   · 确定在「匹配节点数为 0」时禁用；确定后把选中对拼成 **map**（`{key: value}`）回写
 *     （上游写表单字段 `nodeSelector`）。
 *
 * 本仓宿主不同：写到 YAML 的 Pod 模板 `nodeSelector` 上，且取**合并**语义（偏差见
 * `nodeScheduling.ts` 文件头注记）。
 */
import type { K8sNodeItem } from '#/api/core/k8s-ops';

import { computed, nextTick, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { listNodes } from '#/api/core/k8s-ops';

interface LabelPair {
  key: string;
  value: string;
}

defineOptions({ name: 'MatchLabelsDialog' });

const props = defineProps<{
  clusterId: string;
  /** 当前已有的 nodeSelector（打开时预勾选）。 */
  current?: Record<string, string>;
  modelValue: boolean;
  namespace?: string;
  resource?: string;
  resourceName?: string;
}>();

const emit = defineEmits<{
  confirm: [selector: Record<string, string>];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

/** 上游排除的键（每个节点都有的主机名标签）。 */
const EXCLUDED_KEYS = new Set(['kubernetes.io/hostname']);

const loading = ref(false);
const nodes = ref<K8sNodeItem[]>([]);
const selected = ref<LabelPair[]>([]);
const pairsTableRef = ref<any>(null);
/** 两张表的最大高度（上游 `window.innerHeight * 0.6`）。 */
const tableHeight = ref(0);

/** 所有节点标签的去重键值对（上游 `I` computed）。 */
const pairs = computed<LabelPair[]>(() => {
  const out: LabelPair[] = [];
  const seen = new Set<string>();
  for (const node of nodes.value) {
    const labels = node.metadata?.labels ?? {};
    for (const [key, value] of Object.entries(labels)) {
      if (EXCLUDED_KEYS.has(key)) {
        continue;
      }
      const value_ = String(value);
      const id = `${key}\u0000${value_}`;
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      out.push({ key, value: value_ });
    }
  }
  return out;
});

/** 当前匹配的节点（上游 `w` computed）：必须命中**全部**已选键值对。 */
const matched = computed<K8sNodeItem[]>(() => {
  if (selected.value.length === 0) {
    return [];
  }
  return nodes.value.filter((node) =>
    selected.value.every(
      (pair) => node.metadata?.labels?.[pair.key] === pair.value,
    ),
  );
});

function onSelectionChange(rows: LabelPair[]) {
  selected.value = rows;
}

function internalIp(row: K8sNodeItem): string {
  return (row.status?.addresses ?? [])
    .filter((item) => item?.type === 'InternalIP')
    .map((item) => item.address)
    .join(' ');
}

async function load() {
  loading.value = true;
  try {
    const body = await listNodes({
      clusterId: props.clusterId,
      namespace: props.namespace || undefined,
      resource: props.resource || undefined,
      resourceName: props.resourceName || undefined,
    });
    nodes.value = body?.items ?? [];
    const preset = props.current ?? {};
    const picked: LabelPair[] = [];
    for (const pair of pairs.value) {
      if (preset[pair.key] === pair.value) {
        picked.push(pair);
      }
    }
    selected.value = picked;
    await nextTick();
    for (const pair of picked) {
      pairsTableRef.value?.toggleRowSelection?.(pair, true);
    }
  } catch (error: any) {
    nodes.value = [];
    ElMessage.error(error?.message ?? '加载节点标签失败');
  } finally {
    loading.value = false;
  }
}

watch(visible, async (open) => {
  if (!open) {
    return;
  }
  selected.value = [];
  tableHeight.value = Math.round(window.innerHeight * 0.6);
  await load();
});

function submit() {
  if (matched.value.length === 0) {
    return;
  }
  const selector: Record<string, string> = {};
  for (const pair of selected.value) {
    selector[pair.key] = pair.value;
  }
  emit('confirm', selector);
  visible.value = false;
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    title="选择标签"
    top="10vh"
    width="80%"
  >
    <div v-loading="loading" class="label-select-body">
      <el-row :gutter="10">
        <el-col :span="8">
          <div class="section-title">选择标签</div>
          <el-table
            ref="pairsTableRef"
            :data="pairs"
            :max-height="tableHeight"
            highlight-current-row
            style="width: 100%"
            @selection-change="onSelectionChange"
          >
            <el-table-column type="selection" width="55" />
            <el-table-column label="标签" prop="key">
              <template #default="{ row }">
                <div class="text-mono">{{ row.key }}</div>
              </template>
            </el-table-column>
            <el-table-column label="取值" min-width="40px">
              <template #default="{ row }">
                <div class="text-mono">{{ row.value }}</div>
              </template>
            </el-table-column>
          </el-table>
        </el-col>
        <el-col :span="16">
          <div class="section-title">
            当前匹配的节点 <span class="count">{{ matched.length }}</span>
          </div>
          <el-table
            :data="matched"
            :max-height="tableHeight"
            style="width: 100%"
          >
            <el-table-column label="名称" prop="metadata.name" width="240">
              <template #default="{ row }">
                <div class="text-mono">{{ row.metadata?.name }}</div>
              </template>
            </el-table-column>
            <el-table-column label="污点">
              <template #default="{ row }">
                <span
                  v-for="taint in row.spec?.taints ?? []"
                  :key="taint.key"
                  class="taint-item"
                >
                  <el-tag>{{ taint.key }}</el-tag>
                  <el-tag effect="plain">{{
                    taint.effect ? taint.effect : ' '
                  }}</el-tag>
                </span>
              </template>
            </el-table-column>
            <el-table-column label="IP 地址" width="180">
              <template #default="{ row }">
                <div class="text-mono">{{ internalIp(row) }}</div>
              </template>
            </el-table-column>
          </el-table>
        </el-col>
      </el-row>
    </div>
    <template #footer>
      <span class="dialog-footer">
        <el-button @click="visible = false">取消</el-button>
        <el-button
          :disabled="matched.length === 0"
          type="primary"
          @click="submit"
        >
          确定
        </el-button>
      </span>
    </template>
  </el-dialog>
</template>

<style scoped>
.label-select-body {
  min-height: 60vh;
}

.section-title {
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
}

.count {
  margin-left: 4px;
  color: var(--el-color-primary);
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.taint-item {
  margin-right: 10px;
  margin-bottom: 10px;
}

.dialog-footer {
  display: inline-flex;
  gap: 8px;
}
</style>
