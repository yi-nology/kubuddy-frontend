<script setup lang="ts">
/**
 * 「选择节点」对话框 —— 逐字移植上游 `NodeSelectionNode-TJdWifnb.js`。
 *
 * 上游语义：
 *   · 标题「选择节点」；宽 80%；`close-on-click-modal: false`；内容区 `min-height: 45vh`；
 *   · 打开时调 `listNodes({clusterId, namespace, resource: kind.toLowerCase() + 's', resourceName})`，
 *     并把 `metadata.name === 当前值` 的节点**预选中**（`setCurrentRow`）；
 *   · 表格 `highlight-current-row`，当前行 class = `nodeSelectorRow current text-mono`；
 *     最大高度 `window.innerHeight * 0.45`；
 *   · 列：名称（240）/ 污点（每条污点两枚 tag：key + effect）/ IP 地址（180，只取 InternalIP）；
 *   · 确定在未选节点时禁用；确定后把 **`metadata.name`** 回写（上游写 `spec.nodeName`）。
 *
 * 本仓宿主不同：本仓资源新建/编辑是 YAML 编辑，没有原版那张表单 ⇒ 由
 * `nodeScheduling.ts` 写到 YAML 的 Pod 模板 spec 上（偏差见该文件头注记）。
 */
import type { K8sNodeItem } from '#/api/core/k8s-ops';

import { computed, nextTick, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { listNodes } from '#/api/core/k8s-ops';

defineOptions({ name: 'NodeSelectionDialog' });

const props = defineProps<{
  clusterId: string;
  /** 当前已选的节点名（打开时预选，对齐上游 `modelValue`）。 */
  current?: string;
  modelValue: boolean;
  namespace?: string;
  /** 路由上权威的复数 resource（上游传 `kind.toLowerCase() + 's'`，见 nodeScheduling.ts 偏差 ②）。 */
  resource?: string;
  resourceName?: string;
}>();

const emit = defineEmits<{
  confirm: [nodeName: string];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const loading = ref(false);
const nodes = ref<K8sNodeItem[]>([]);
const selectedName = ref('');
const tableRef = ref<any>(null);
/** 表格最大高度（上游 `window.innerHeight * 0.45`）。 */
const tableHeight = ref(0);

/** 当前行高亮 class（上游 `A({row})`）。 */
function rowClassName({ row }: { row: K8sNodeItem }) {
  if (!selectedName.value) {
    return 'node-select-row text-mono';
  }
  return selectedName.value === row.metadata.name
    ? 'node-select-row current text-mono'
    : 'node-select-row text-mono';
}

function onCurrentChange(row: K8sNodeItem | null) {
  selectedName.value = row?.metadata?.name ?? '';
}

function internalIp(row: K8sNodeItem): string {
  return (row.status?.addresses ?? [])
    .filter((item) => item?.type === 'InternalIP')
    .map((item) => item.address)
    .join(' ');
}

async function loadNodes() {
  loading.value = true;
  try {
    const body = await listNodes({
      clusterId: props.clusterId,
      namespace: props.namespace || undefined,
      resource: props.resource || undefined,
      resourceName: props.resourceName || undefined,
    });
    nodes.value = body?.items ?? [];
    const preset = nodes.value.find(
      (item) => item.metadata?.name === (props.current ?? ''),
    );
    selectedName.value = preset?.metadata?.name ?? '';
    await nextTick();
    if (preset) {
      tableRef.value?.setCurrentRow?.(preset);
    }
  } catch (error: any) {
    nodes.value = [];
    ElMessage.error(error?.message ?? '加载节点失败');
  } finally {
    loading.value = false;
  }
}

watch(visible, async (open) => {
  if (!open) {
    return;
  }
  selectedName.value = props.current ?? '';
  tableHeight.value = Math.round(window.innerHeight * 0.45);
  await loadNodes();
});

function submit() {
  if (!selectedName.value) {
    return;
  }
  emit('confirm', selectedName.value);
  visible.value = false;
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    title="选择节点"
    width="80%"
  >
    <div v-loading="loading" class="node-select-body">
      <el-table
        ref="tableRef"
        :data="nodes"
        :max-height="tableHeight"
        highlight-current-row
        :row-class-name="rowClassName"
        style="width: 100%"
        @current-change="onCurrentChange"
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
    </div>
    <template #footer>
      <span class="dialog-footer">
        <el-button @click="visible = false">取消</el-button>
        <el-button :disabled="!selectedName" type="primary" @click="submit">
          确定
        </el-button>
      </span>
    </template>
  </el-dialog>
</template>

<style scoped>
.node-select-body {
  min-height: 45vh;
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

:deep(.node-select-row) {
  cursor: pointer;
}
</style>
