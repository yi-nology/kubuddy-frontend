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

/**
 * 分页 —— 对齐原版的 `el-pagination`。
 *
 * 取证（原版活体 :30895，/auth/roles）：分页器是 `div.card.table-main > div.el-pagination.is-background`，
 * 文案形如「共 6 条 20条/页 1 前往 页」；vxe 自带分页器的 DOM 与文案都对不上
 * （复刻此前显示的是「共 6 条记录 1」）⇒ 关掉 vxe 分页器，模板里自渲染 el-pagination。
 *
 * 数据是一次性拉全的（pageSize=100），切页在客户端切片 —— 与原版「服务端分页」的效果
 * 在总量 ≤ 单页时一致；总量更大时页数由 total 决定（total 来自服务端）。
 */
const pageNum = ref(1);
const pageSize = ref(20);
/** 分页档位（与原版 el-pagination 的下拉一致）。 */
const AUTH_PAGE_SIZES = [10, 20, 50, 100];

/** 当前页的行。 */
const pagedRows = computed(() => {
  const list = props.data ?? [];
  const start = (pageNum.value - 1) * pageSize.value;
  return list.slice(start, start + pageSize.value);
});

function onPageChange(next: number) {
  pageNum.value = Number(next) || 1;
}

function onPageSizeChange(size: number) {
  pageSize.value = Number(size) || 20;
  pageNum.value = 1;
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: gridColumns(),
    data: [],
    height: 'auto',
    keepSource: true,
    pagerConfig: {
      // 分页器换成 el-pagination（原版就是 el-pagination）⇒ 关掉 vxe 自带分页。
      enabled: false,
    },
  },
});

watch(
  pagedRows,
  (rows) => {
    gridApi.setGridOptions({ data: rows ?? [] });
  },
  { immediate: true },
);

// 数据变少时把页码收回有效范围（删完最后一页的最后一行）。
watch(
  () => props.data,
  (rows) => {
    const list = rows ?? [];
    const maxPage = Math.max(1, Math.ceil(list.length / pageSize.value));
    if (pageNum.value > maxPage) pageNum.value = maxPage;
  },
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
    </div>

    <div class="content">
      <div class="table-side">
        <Grid v-loading="loading">
          <template #action="{ row }">
            <slot name="action" :row="row"></slot>
          </template>
        </Grid>
        <!-- 分页器：原版是表格下方的 el-pagination，文案「共 N 条 N条/页 … 前往 页」 -->
        <div class="table-pager">
          <el-pagination
            :current-page="pageNum"
            :page-size="pageSize"
            :page-sizes="AUTH_PAGE_SIZES"
            :total="total ?? 0"
            background
            layout="total, sizes, prev, pager, next, jumper"
            @current-change="onPageChange"
            @size-change="onPageSizeChange"
          />
        </div>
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

/* 分页器：与 k8s 列表页同一口径（靠右、上留白）。 */
.table-pager {
  display: flex;
  justify-content: flex-end;
  padding-top: 12px;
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
