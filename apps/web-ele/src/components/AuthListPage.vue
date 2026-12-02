<script setup lang="ts">
import type { AuthColumn } from './auth-column';

/**
 * auth 三类列表页（用户 / 用户组 / 角色）的共用壳。
 *
 * 原版版式（实测 DOM，见 kuboard-web/src/views/auth/*）：
 *   过滤卡：若干筛选项 + 查询 / 重置 / 展开（筛选区默认折叠）
 *   工具栏：新增X / 批量删除X / 列设置
 *   表格：多列 + 行内操作（编辑 / 删除 / …）
 *   常驻详情面板：选中行的概览 + 更新时间 + 编辑 / 删除
 *   列设置抽屉：勾选列（清空 / 确定）
 *
 * ⚠️ 列名对齐原版表头（语义对拍门按标签比对）⇒ 改列名要同步原版语义。
 */
import { computed, onMounted, ref, watch } from 'vue';

import { useVbenVxeGrid } from '#/adapter/vxe-table';

const props = defineProps<{
  /** 「新增」按钮文案。 */
  addText: string;
  /** 「批量删除」按钮文案。 */
  batchDeleteText: string;
  /** 全部可选列（含默认隐藏的）。 */
  columns: AuthColumn[];
  /** 表格数据。 */
  data: any[];
  /** 详情面板标题（不传则不渲染详情面板）。 */
  detailTitle?: string;
  loading?: boolean;
  /** 记录总数。 */
  total?: number;
}>();

const emit = defineEmits([
  'add',
  'batchDelete',
  'delete',
  'edit',
  'refresh',
  'reset',
  'select',
]);

/** 当前生效的列（默认隐藏列不展示）。 */
const visibleFields = ref<string[]>(
  props.columns.filter((c) => !c.hidden).map((c) => c.field),
);
/** 列设置抽屉里的勾选项。 */
const checkedFields = ref<string[]>([...visibleFields.value]);
const drawerOpen = ref(false);
const filterExpanded = ref(false);
const selectedRow = ref<any>(null);

const visibleColumns = computed(() =>
  props.columns.filter((c) => visibleFields.value.includes(c.field)),
);

function gridColumns() {
  const cols: any[] = [{ type: 'checkbox', width: 48 }];
  for (const c of visibleColumns.value) {
    cols.push({
      field: c.field,
      ...(c.slot ? { slots: { default: c.slot } } : {}),
      title: c.title,
      width: c.width,
    });
  }
  cols.push({
    field: 'action',
    slots: { default: 'action' },
    title: '操作',
    width: 220,
  });
  return cols;
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: gridColumns(),
    data: [],
    height: 'auto',
    keepSource: true,
    pagerConfig: {
      pageSize: 20,
      pageSizes: [10, 20, 50, 100],
    },
  },
});

watch(
  () => props.data,
  (rows) => {
    gridApi.setGridOptions({ data: rows ?? [] });
  },
  { immediate: true },
);

watch(visibleColumns, () => {
  gridApi.setGridOptions({ columns: gridColumns() });
});

/** 点行 ⇒ 选中（详情面板跟随）。 */
onMounted(() => {
  (gridApi.grid as any)?.on?.('cellClick', ({ row }: any) => {
    selectedRow.value = row;
    emit('select', row);
  });
});

/** 「确定」⇒ 应用列设置。 */
function applyColumns() {
  visibleFields.value = [...checkedFields.value];
  drawerOpen.value = false;
}

/** 「清空」⇒ 清空勾选（原版同名按钮语义）。 */
function clearColumns() {
  checkedFields.value = [];
}

/** 批量删除：取勾选行。 */
function onBatchDelete() {
  const records = gridApi.grid?.getCheckboxRecords?.() ?? [];
  emit('batchDelete', records);
}
</script>

<template>
  <div class="auth-list">
    <div class="filter-card">
      <div class="filter-row">
        <slot name="filters"></slot>
        <el-button size="small" type="primary" @click="emit('refresh')">
          查询
        </el-button>
        <el-button size="small" @click="emit('reset')">重置</el-button>
        <el-button size="small" link @click="filterExpanded = !filterExpanded">
          {{ filterExpanded ? '收起' : '展开' }}
        </el-button>
      </div>
      <div v-if="filterExpanded" class="filter-row filter-extra">
        <slot name="filters-extra"></slot>
      </div>
    </div>

    <div class="toolbar">
      <el-button size="small" type="primary" @click="emit('add')">
        {{ addText }}
      </el-button>
      <el-button size="small" type="danger" @click="onBatchDelete">
        {{ batchDeleteText }}
      </el-button>
      <!-- 额外动作插槽（如「+ 预创建 OIDC 用户」）：紧跟新增/批量删除之后 -->
      <slot name="toolbar-extra"></slot>
      <el-button size="small" @click="drawerOpen = true">列设置</el-button>
      <span class="hint">共 {{ total ?? 0 }} 条</span>
    </div>

    <div class="content">
      <div class="table-side">
        <Grid v-loading="loading">
          <template #action="{ row }">
            <slot name="action" :row="row"></slot>
          </template>
        </Grid>
      </div>
      <aside v-if="detailTitle" class="detail-side">
        <div class="detail-title">{{ detailTitle }}</div>
        <slot name="detail" :row="selectedRow"></slot>
      </aside>
    </div>

    <el-drawer v-model="drawerOpen" size="320px" title="列设置">
      <el-checkbox-group v-model="checkedFields">
        <el-checkbox v-for="c in columns" :key="c.field" :value="c.field">
          {{ c.title }}
        </el-checkbox>
      </el-checkbox-group>
      <template #footer>
        <el-button @click="clearColumns">清空</el-button>
        <el-button type="primary" @click="applyColumns">确定</el-button>
      </template>
    </el-drawer>
  </div>
</template>

<style scoped lang="scss">
.auth-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  padding: 12px;
}

.filter-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.filter-extra {
  padding-top: 8px;
  border-top: 1px dashed var(--el-border-color-light);
}

.toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
}

.hint {
  margin-left: auto;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.content {
  display: flex;
  flex: 1;
  gap: 12px;
  min-height: 0;
}

.table-side {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.detail-side {
  width: 320px;
  padding: 12px;
  overflow: auto;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
}

.detail-title {
  margin-bottom: 8px;
  font-weight: 600;
}
</style>
