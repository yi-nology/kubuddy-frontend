<script setup lang="ts">
import type { AuthColumn } from './auth-column';

/**
 * auth 三类列表页（用户 / 用户组 / 角色）的共用壳。
 *
 * 原版版式（实测 DOM，见 kuboard-web/src/views/auth/*）：
 *   过滤卡：若干筛选项 + 查询 / 重置 / 展开（**筛选区默认响应式收起**，20 环境原版）
 *   工具栏：新增X / 批量删除X / 列设置
 *   表格：多列 + 行内操作（编辑 / 删除 / …）
 *   常驻详情面板：选中行的概览 + 更新时间 + 编辑 / 删除
 *   列设置抽屉：勾选列（清空 / 确定）
 *
 * ⚠️ 列名对齐原版表头（语义对拍门按标签比对）⇒ 改列名要同步原版语义。
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';

import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { pickAdaptiveColumns } from '#/components/auth-adaptive-columns';
import AuthIcon from '#/components/AuthIcon.vue';
import { collapsedItemCount, viewportWidth } from '#/utils/searchCollapse';
import { patchVxeA11y, watchSortStates } from '#/utils/vxe-a11y';
import { AUTH_PAGE_SIZE_DEFAULT, AUTH_PAGE_SIZES } from '#/views/auth/query';

const props = defineProps<{
  /** 「操作」列宽度（原版各页不同：用户 320 / 用户组 330 / 角色 240）。 */
  actionWidth?: number;
  /** 「新增」按钮文案。 */
  addText: string;
  /** 「批量删除」按钮文案。 */
  batchDeleteText: string;
  /**
   * 列首两列是否「勾选 70 → 展开 48」。
   *
   * 30895 实测：/auth/roles、/auth/groups 是 `[70, 48, 140, …]`；
   * /auth/users 是 `[48, 70, 120, 140, …]` ⇒ 只有用户页反过来。
   */
  checkboxFirst?: boolean;
  /** 全部可选列（含默认隐藏的）。 */
  columns: AuthColumn[];
  /** 表格数据。 */
  data: any[];
  loading?: boolean;
  /** 当前页（服务端分页，由页面持有）。 */
  pageNum?: number;
  /** 每页条数（服务端分页，由页面持有）。 */
  pageSize?: number;
  /**
   * 可排序列的 field 列表（ISSUE-138）。
   *
   * 原版 auth 三页各只有 5 列可排（用户：用户名/姓名/邮箱/用户状态/创建时间；
   * 组：名称/描述/状态/创建时间/更新时间；角色：名称/描述/作用域类型/创建时间/更新时间），
   * 且是**服务端排序**（点表头发 sortBy/sortOrder）。没传 ⇒ 全表不可排。
   */
  sortableFields?: string[];
  /** 记录总数。 */
  total?: number;
}>();

const emit = defineEmits([
  'add',
  'batchDelete',
  'delete',
  'edit',
  'pageChange',
  'pageSizeChange',
  'refresh',
  'reset',
  'select',
  // 服务端排序事件：emit('sortChange', { field, dir })，dir 为空串表示取消排序。
  // （数组式 defineEmits 只收字符串 ⇒ payload 类型由调用点自行约束。）
  'sortChange',
]);

/** 当前生效的列（默认隐藏列不展示）。 */
const visibleFields = ref<string[]>(
  props.columns.filter((c) => !c.hidden).map((c) => c.field),
);
/** 列设置抽屉里的勾选项。 */
const checkedFields = ref<string[]>([...visibleFields.value]);
const drawerOpen = ref(false);
/**
 * 筛选区**响应式收起**（原版 SearchForm collapsed 语义，与集群列表同一套断点口径）。
 *
 * 20 环境活体原版（r9 全量对拍 + 双视口探针）：**默认收起**，按筛选卡宽度裁可见项 ——
 *   1440 视口（卡宽≈1166 → lg）收起 2 项；1920（卡宽≈1640 → xl）收起 3 项；
 *   按钮 收起态=「展开」/ 展开态=「合并」。
 *   r9 基线：users=[编号,用户名]、groups=[名称,状态]、roles=[名称,作用域类型]，按钮=展开。
 *
 * ⚠️ 此前按 43 原版实测定成默认展开（776cc98「以43为准」）；本轮按用户指令与
 *    报告 6.5.10 第 2 项改回 20 环境口径。43 与 20 两环境的原版在此项上行为不同，
 *    记录见报告 6.5.12。
 *
 * 实现：筛选项由页面经 slot 提供 ⇒ 这里用 **DOM 直控**（按文档顺序对 .el-form-item
 * 逐个显隐），页面无需感知收起态；filter-extra 表单常驻渲染，超出 N 的项被隐藏。
 */
const filterCollapsed = ref(true);
const filterCardRef = ref<HTMLElement | null>(null);
/** 视口宽（原版 Grid 量 window.innerWidth；断点 xl=1920，见 utils/searchCollapse）。 */
const viewport = ref(viewportWidth());

/**
 * 收起态可见的**格数**（原版 ProTable searchCol 网格：cols − 1，操作区占最后一格）。
 *
 * ⚠️ 是「格」不是「项」：原版的日期区间搜索项在列定义里是 `search:{el:"date-picker",span:2}`
 * ⇒ **占 2 格**（产物：index-BsoWGqav.js 的 `search:{el:"date-picker",span:2,...}`）。
 * 实测（2026-12-14 现网原版四页×四视口）：
 *   · /auth/roles（搜索项 = 名称 + 作用域类型 + 日期区间）：1280/1600/1920 均只显示**2 项**（日期区间藏在「展开」后）；
 *   · /auth/users（编号 + 用户名 + 用户状态 + 日期区间）：1920 显 3 项（1600/1280 显 2 项）；
 *   · /cluster/clusters（6 项）：1920 显 3 项（1600/1280 显 2 项）。
 * ⇒ 上述全部与「前 N 项的累计 span ≤ cols − 1」完全自洽。
 */
const collapsedCells = computed(() => collapsedItemCount(viewport.value, 2));

function onViewportResize() {
  viewport.value = viewportWidth();
}

/**
 * 按 first-N 显隐筛选项（文档顺序 = 基础项 → 高级项，与原版视觉顺序一致）。
 *
 * 算法 = **span 感知的前缀**：可见格数 = collapsedCells（cols − 1），
 * 每个项的占格数 = `data-kb-span`（默认 1；原版 `search.span:2` 的日期区间 = 2）；
 * 第一个放不下的项之后全部隐藏（原版网格一旦换行，后续项都在下一行 ⇒ 收起）。
 */
function applyFilterCollapse() {
  const card = filterCardRef.value;
  if (!card) return;
  const items = [...card.querySelectorAll('.el-form-item')];
  const budget = filterCollapsed.value
    ? collapsedCells.value
    : Number.POSITIVE_INFINITY;
  let used = 0;
  let stopped = false;
  items.forEach((el) => {
    const span = Number((el as HTMLElement).dataset.kbSpan ?? '1') || 1;
    if (stopped || used + span > budget) {
      (el as HTMLElement).style.display = 'none';
      stopped = true;
      return;
    }
    used += span;
    (el as HTMLElement).style.display = '';
  });
}

watch(
  [filterCollapsed, collapsedCells],
  () => {
    void nextTick(applyFilterCollapse);
  },
  { flush: 'post' },
);

onMounted(() => {
  applyFilterCollapse();
  window.addEventListener('resize', onViewportResize);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', onViewportResize);
});
/** 搜索面板可见性（原版工具栏的放大镜按钮就是切它）。 */
const searchVisible = ref(true);
/** 除 action 外，列上声明的行内插槽名（状态 / MFA 等）。 */
const columnSlotNames = computed(() =>
  props.columns
    .map((c) => c.slot)
    .filter((s): s is string => Boolean(s) && s !== 'action'),
);
const selectedRow = ref<any>(null);
/** 表格容器（a11y 补丁的搜索根：只扫表格，不扫整页）。 */
const tableRoot = ref<HTMLElement | null>(null);
/** 表格可用宽度（ResizeObserver 量 vxe 表格容器；驱动自适应列）。 */
const tableWidth = ref(0);
let tableResizeObserver: null | ResizeObserver = null;

/** 固定列宽：selection 70 + expand 48（原版列定义）；操作列按页面传入。 */
const FIXED_LEADING_WIDTH = 70 + 48;
const actionColumnWidth = computed(() => props.actionWidth ?? 220);

function measureTableWidth() {
  const el = tableRoot.value;
  if (!el) {
    tableWidth.value = 0;
    return;
  }
  const table = el.querySelector('.vxe-table');
  tableWidth.value = table ? table.clientWidth : el.clientWidth;
}

/**
 * 表格可访问性补丁（差异 C1 行展开 aria-label + C2 表头排序 aria-label）。
 *
 * 时机：数据写完 / 列变化（表头重建）/ 展开收起后。
 * 展开态的判定（`span.vxe-table--expanded.is--active`）与文案翻转都在
 * `#/utils/vxe-a11y` 里，这里只负责挑时机。
 */
function syncTableA11y() {
  void nextTick(() => {
    const root = tableRoot.value;
    if (root) patchVxeA11y(root);
  });
}

/**
 * 当前显示的列：列设置可见的各列，自适应列还需宽度预算容得下。
 * 原版 useAdaptiveColumns 口径：baseMinWidth（非可选列宽之和，含固定列与操作列）
 * + 可选列宽 <= 表格可用宽度。
 */
const visibleColumns = computed(() => {
  const available = tableWidth.value;
  const fitted = new Set(
    pickAdaptiveColumns(
      props.columns,
      available,
      FIXED_LEADING_WIDTH + actionColumnWidth.value,
    ),
  );
  return props.columns.filter(
    (c) =>
      visibleFields.value.includes(c.field) &&
      (!c.adaptive || fitted.has(c.field)),
  );
});

function gridColumns() {
  const cols: any[] = [
    // 原版 auth 三页列首：勾选列 70 + 展开列 48（el-table type=expand，点开是详情块）。
    // ⚠️ 顺序按原版实测：/auth/users 是「展开 48 → 勾选 70」
    //    （30895 th 宽度序列 [48,70,120,140,…]）；/auth/roles、/auth/groups 是「勾选 70 → 展开 48」
    //    （[70,48,140,…]）。本节按 props 决定先后。
    ...(props.checkboxFirst
      ? [
          { type: 'checkbox', width: 70 },
          {
            slots: { content: 'expand' },
            title: '',
            type: 'expand',
            width: 48,
          },
        ]
      : [
          {
            slots: { content: 'expand' },
            title: '',
            type: 'expand',
            width: 48,
          },
          { type: 'checkbox', width: 70 },
        ]),
  ];
  for (const c of visibleColumns.value) {
    cols.push({
      field: c.field,
      ...(c.slot ? { slots: { default: c.slot } } : {}),
      ...(props.sortableFields?.includes(c.field) ? { sortable: true } : {}),
      ...(c.flexMinWidth ? { minWidth: c.flexMinWidth } : {}),
      title: c.title,
      ...(c.width ? { width: c.width } : {}),
    });
  }
  cols.push({
    field: 'action',
    slots: { default: 'action' },
    title: '操作',
    width: actionColumnWidth.value,
  });
  return cols;
}

/**
 * 分页 —— 对齐原版的 `el-pagination`，但**页码与取数由页面持有**。
 *
 * 取证（原版活体 :30895，/auth/roles）：分页器是 `div.card.table-main > div.el-pagination.is-background`，
 * 文案形如「共 6 条 20条/页 1 前往 页」；vxe 自带分页器的 DOM 与文案都对不上
 * （复刻此前显示的是「共 6 条记录 1」）⇒ 关掉 vxe 分页器，模板里自渲染 el-pagination。
 *
 * ⚠️ 这里是**服务端分页**：本组件只渲染服务端返回的这一页，翻页只发事件、由页面
 * 重新取数。此前是「一次拉 pageSize=100 再客户端切片」——记录数 > 100 时第 6 页
 * 之后全是空页（页数却按服务端 total 算出来）。
 */
/**
 * 排序三态（asc → desc → 取消）。
 *
 * ⚠️ vxe 的 `trigger:'cell'` 每次只给 asc、不循环（43 实测连点三次都是 asc）
 * ⇒ 状态由这里自己维护，回写 grid.sort 只为同步箭头。
 */
const sortField = ref('');
const sortDir = ref<'' | 'asc' | 'desc'>('');
let applyingSort = false;

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridEvents: {
    // 行展开/收起 ⇒ 展开按钮的 aria-label 要在「展开当前行 / 收起当前行」间切换。
    toggleRowExpand: () => syncTableA11y(),
    sortChange: (params: any) => {
      const field = params?.field ?? params?.property;
      if (applyingSort || !field) return;
      // 三态循环 asc → desc → 取消（原版口径）。写成查表而不是嵌套三元：
      // oxfmt 会把嵌套三元压平、eslint 又要求加括号，两边口径打架。
      const nextDir: Record<string, '' | 'asc' | 'desc'> = {
        asc: 'desc',
        desc: '',
      };
      // 换列 ⇒ 从 asc 重新开始（不能把上一列的 desc 当成本列的「下一步取消」）。
      const next =
        field === sortField.value ? (nextDir[sortDir.value] ?? 'asc') : 'asc';
      sortField.value = next ? field : '';
      sortDir.value = next;
      applyingSort = true;
      const grid: any = (gridApi as any).grid;
      if (next) grid?.sort?.(params.column, next);
      else grid?.clearSort?.();
      applyingSort = false;
      emit('sortChange', { dir: next, field });
    },
  },
  gridOptions: {
    columns: gridColumns(),
    data: [],
    expandConfig: { padding: true },
    height: 'auto',
    keepSource: true,
    // 服务端分页 ⇒ 排序必须回源；trigger:'cell' = 原版「点表头任意位置排序」。
    sortConfig: { remote: true, trigger: 'cell' },
    pagerConfig: {
      // 分页器换成 el-pagination（原版就是 el-pagination）⇒ 关掉 vxe 自带分页。
      enabled: false,
    },
  },
});

// 表格只承载「服务端返回的这一页」；页码越界由页面用 clampAuthPage 收敛。
watch(
  () => props.data,
  (rows) => {
    gridApi.setGridOptions({ data: rows ?? [] });
    syncTableA11y();
  },
  { immediate: true },
);

watch(visibleColumns, () => {
  gridApi.setGridOptions({ columns: gridColumns() });
  // 列设置变更 ⇒ 表头整块重建（排序控件跟着换新节点），补丁要重打。
  syncTableA11y();
});

/** 点行 ⇒ 选中（详情面板跟随）。 */
onMounted(() => {
  (gridApi.grid as any)?.on?.('cellClick', ({ row }: any) => {
    selectedRow.value = row;
    emit('select', row);
  });
  // 首帧（空格子 + 表头）也要带上 aria-label。
  syncTableA11y();
  // 注册排序态来源 ⇒ 排序控件换成原版同构的 button.caret-wrapper，并按三态刷新高亮。
  watchSortStates(() => sortStates(), tableRoot.value);
  // 自适应列：量表格宽度（首帧 + 容器尺寸变化）。
  measureTableWidth();
  if (typeof ResizeObserver !== 'undefined' && tableRoot.value) {
    tableResizeObserver = new ResizeObserver(() => measureTableWidth());
    tableResizeObserver.observe(tableRoot.value);
  }
});

onBeforeUnmount(() => {
  tableResizeObserver?.disconnect();
  tableResizeObserver = null;
});

/** 当前排序态（列标题 + 方向），供排序控件高亮与 aria-sort 用。 */
function sortStates() {
  if (!sortField.value) return [];
  const title =
    props.columns.find((c) => c.field === sortField.value)?.title ?? '';
  if (!title) return [];
  return [
    {
      order:
        sortDir.value === 'asc'
          ? ('ascending' as const)
          : sortDir.value === 'desc'
            ? ('descending' as const)
            : ('none' as const),
      title,
    },
  ];
}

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
  <div ref="tableRoot" class="auth-list">
    <div ref="filterCardRef" v-show="searchVisible" class="filter-card">
      <!-- 过滤项用 el-form-item（原版 TableSearch 就是这个结构，标签落在 .el-form-item__label 上）。 -->
      <el-form :inline="true" class="filter-row" @submit.prevent>
        <slot name="filters" />
        <div class="filter-actions">
          <el-button size="small" type="primary" @click="emit('refresh')">
            查询
          </el-button>
          <el-button size="small" @click="emit('reset')">重置</el-button>
          <!--
            原版文案：收起态「展开」/ 展开态「合并」（20 环境实测，r9 探针）。
            控制的是**筛选项 first-N 收起**（不是整卡显隐，那是右侧放大镜圆钮）。
          -->
          <el-button
            size="small"
            link
            @click="filterCollapsed = !filterCollapsed"
          >
            {{ filterCollapsed ? '展开' : '合并' }}
          </el-button>
        </div>
      </el-form>
      <!-- 高级项常驻渲染，收起时由 applyFilterCollapse 按 first-N 隐藏（原版同语义） -->
      <el-form :inline="true" class="filter-row filter-extra" @submit.prevent>
        <slot name="filters-extra" />
      </el-form>
    </div>

    <div class="content">
      <div class="table-side">
        <!--
          表格卡片的**顶部条**：原版 /auth/users 实测，新增用户 / 批量删除用户在
          `.card.table-main > .table-header > .header-button-lf` 里（即**表格卡片内部**
          的头部条），右侧是三个圆形图标按钮；复刻此前把它们放在表格卡片**外面**
          的独立一行（.toolbar）⇒ 入口位置与原版不一致，本批移进卡片内。
        -->
        <div class="toolbar">
          <el-button size="small" type="primary" @click="emit('add')">
            {{ addText }}
          </el-button>
          <el-button size="small" type="danger" @click="onBatchDelete">
            {{ batchDeleteText }}
          </el-button>
          <!-- 额外动作插槽（如「+ 预创建 OIDC 用户」）：紧跟新增/批量删除之后 -->
          <slot name="toolbar-extra" />
          <div class="toolbar-spacer"></div>
          <!--
        工具栏右侧三个圆形图标按钮，对齐原版 ProTable 的 toolButton：
          刷新（ElIconRefresh）/ 列设置（ElIconOperation）/ 搜索面板开关（ElIconSearch）。
        原版这三个**没有文案也没有 tooltip**，所以这里同样不加 title。
      -->
          <el-button circle size="small" @click="emit('refresh')">
            <AuthIcon name="refresh" />
          </el-button>
          <el-button circle size="small" @click="drawerOpen = true">
            <AuthIcon name="operation" />
          </el-button>
          <el-button
            circle
            data-testid="kb-table-search-toggle"
            size="small"
            @click="searchVisible = !searchVisible"
          >
            <AuthIcon name="search" />
          </el-button>
        </div>

        <Grid v-loading="loading">
          <!-- 展开列内容：页面没给 #expand 时退回 #detail（两处展示同一份详情）。 -->
          <template #expand="{ row }">
            <slot name="expand" :row="row">
              <div class="expand-detail">
                <slot name="detail" :row="row" />
              </div>
            </slot>
          </template>
          <template #action="{ row }">
            <slot name="action" :row="row" />
          </template>
          <!-- 其余列的行内插槽（status / mfa …）原样透传给 vxe-grid。 -->
          <template v-for="name in columnSlotNames" :key="name" #[name]="scope">
            <slot :name="name" v-bind="scope" />
          </template>
        </Grid>
        <!-- 分页器：原版是表格下方的 el-pagination，文案「共 N 条 N条/页 … 前往 页」 -->
        <div class="table-pager">
          <el-pagination
            :current-page="pageNum ?? 1"
            :page-size="pageSize ?? AUTH_PAGE_SIZE_DEFAULT"
            :page-sizes="[...AUTH_PAGE_SIZES]"
            :total="total ?? 0"
            background
            layout="total, sizes, prev, pager, next, jumper"
            @current-change="(next: number) => emit('pageChange', next)"
            @size-change="(size: number) => emit('pageSizeChange', size)"
          />
        </div>
      </div>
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
/*
 * 内边距 16px：原版 auth 页面无右侧常驻详情面板，表格可用宽度随视口线性变化
 * （1440→1147 / 1600→1307 / 1920→1627）。复刻若用 12px，1440 时表格宽 1163，
 * 会越过角色页「更新时间」列的预算阈值 1158 而多显示一列。
 */
.auth-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  padding: 16px;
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

  :deep(.el-form-item) {
    margin: 0 12px 0 0;
  }

  :deep(.el-form-item__label) {
    margin-right: 8px;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }
}

.expand-detail {
  padding: 4px 12px;
}

.filter-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}

.toolbar-spacer {
  flex: 1;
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

/* 卡片内的子项也要允许收缩（否则表格固有宽度顶开容器）。 */
.content > * {
  min-width: 0;
}

.table-side {
  display: flex;
  flex: 1;
  flex-direction: column;

  /* ⚠️ flex 子项默认 min-width:auto ⇒ 表格的固有宽度会把卡片撑破，
     右侧的三个圆形按钮（刷新 / 列设置 / 搜索）与常驻详情面板被挤出视口。
     原版这三个按钮始终可见 ⇒ 这里让表格在自己的卡片内横向滚动。 */
  min-width: 0;
  min-height: 0;
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;

  /* 表头与行高：原版 auth 三页用的是 el-table，但设计令牌落在 vxe 上要自己给。
     30895 实测（浅色 / 深色）：
       th   背景 rgb(249,250,251) / rgb(14,18,25) = --kb-color-bg-subtle
       th   文字 rgb(75,85,99)   / rgb(182,187,198) = --kb-color-text-regular
       th   字号 13px、字重 600
       行   背景 rgb(255,255,255) / rgb(17,21,29) = --kb-color-bg-elevated，行高 44px
     复刻此前表头透明（露卡片底）、文字 rgba(0,0,0,.7) / rgba(255,255,255,.6) 12px 700、
     行高 40px、行透明 —— 与 `.kb-list` 那套规则写在 list.css 里但只挂在 `.kb-list` 下，
     auth 页根节点是 `.auth-list` ⇒ 命中不到。 */
  :deep(.vxe-table) {
    color: var(--kb-color-text-primary);
  }

  :deep(.vxe-table .vxe-header--column) {
    padding: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--kb-color-text-regular);
    background-color: var(--kb-color-bg-subtle);
  }

  :deep(.vxe-table .vxe-header--column .vxe-cell) {
    font-size: 13px;
    font-weight: 600;
    color: var(--kb-color-text-regular);
  }

  :deep(.vxe-table .vxe-table--header-wrapper),
  :deep(.vxe-table .vxe-table--header-inner-wrapper) {
    background-color: var(--kb-color-bg-subtle);
  }

  :deep(.vxe-table .vxe-body--row) {
    height: 44px !important;
    min-height: 44px !important;
    font-size: 14px;
    color: var(--kb-color-text-primary);
    background-color: var(--kb-color-bg-elevated);
  }
}
</style>
