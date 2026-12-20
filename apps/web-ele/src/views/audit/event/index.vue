<script setup lang="ts">
/**
 * 审计事件页（按事件 / 按会话 两种视图）。
 *
 * 对齐上游 v4.3.7.1（/tmp/kb_audit/index-C9K6LUez.pretty.js）：
 *   - 顶部视图切换「按事件 / 按会话」，会话视图下多一行提示；
 *   - 会话视图请求 session-summary，clientKind **固定 mcp**（上游强制）；
 *   - 点会话行 ⇒ 把 sessionId 填进筛选条件并切回「按事件」视图重新查询（上游下钻）；
 *   - 点事件行 ⇒ 打开审计详情对话框（metadata.uid + spec.reqTime）。
 *
 * ⚠️ 后端返回的是 **KuBuddy CRD 形态**（metadata/spec/status），不是扁平字段：
 *      spec.reqTime / spec.userName / spec.remoteIp / spec.scopeType /
 *      spec.apiGroup / spec.resource / spec.verb / spec.duration
 *      status.status
 *   按扁平字段取值会让整张表全是空单元格（行数对、内容全空 ⇒ 假绿）。
 *
 * 分页：后端 pageSize 上限 100，且真实 total 可能远大于单页能装下的行数
 *   ⇒ 必须服务端分页（total 取后端 total，翻页重新查询），对齐原版。
 *
 * 时间窗口：后端 audit-event **必填 startTime**，且按 startTime 所在月份查分表
 *   （kb_audit_event_YYYYMM）⇒ 默认窗口对齐原版「今天 00:00–23:59」；
 *   跨月时提示「只会命中起始月份的表」（上游 crossMonth）。
 */
import type { AuditEvent, AuditSessionSummary } from '#/api/core/audit';

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';

import dayjs from 'dayjs';

import { ElMessage } from '#/adapter/element-plus';
import { listAuditEvents, listAuditSessionSummary } from '#/api/core/audit';
import AuthIcon from '#/components/AuthIcon.vue';
import { collapsedItemCount, viewportWidth } from '#/utils/searchCollapse';

import AuditEventDialog from './components/AuditEventDialog.vue';

defineOptions({ name: 'AuditEvent' });

type ViewMode = 'event' | 'session';

const viewMode = ref<ViewMode>('event');

const sessionId = ref('');
const userId = ref('');
const loading = ref(false);

/**
 * 高级过滤（ISSUE-137）。
 *
 * 原版 /audit/event 过滤区共 15 项：发起时间 / 会话 ID / 用户 ID / 客户端类型 / 状态码 /
 * 客户端 / 关联 Plan / 访问密钥 ID / 作用域 / 集群 / 名称空间 / 资源分组 / 资源类型 /
 * ID·名称 / 操作，另有「展开」。复刻此前只有 4 项。
 *
 * 后端 `listAuditEvent` 的 applyAuditFilters 已经支持全部对应入参
 * （biz/service/audit.go:312 起：clientKind/clientName/status/planId/accessKeyId/
 * scopeType/scopeCluster/scopeNamespace/apiGroup/resource/name/verb），
 * 所以本轮只补前端，不动契约。
 */
/**
 * 服务端排序（ISSUE-138）。原版 5 列可排，抓包口径 sortBy =
 * reqTime / userName / verb / status / duration（+ sortOrder=asc|desc）。
 */
const sortBy = ref('');
const sortDir = ref<'' | 'asc' | 'desc'>('');
const SORT_KEYS: Record<string, string> = {
  duration: 'duration',
  reqTime: 'reqTime',
  status: 'status',
  userName: 'userName',
  verb: 'verb',
};

function onSortChange({ order, prop }: { order: null | string; prop: string }) {
  sortBy.value = order ? (SORT_KEYS[prop] ?? '') : '';
  sortDir.value = order ? (order === 'descending' ? 'desc' : 'asc') : '';
  pageNum.value = 1;
  load();
}

/**
 * 筛选区**响应式收起**（原版 SearchForm collapsed 语义；断点见 utils/searchCollapse）。
 *
 * r9 基线（20 环境原版）：1440 收起态 = [发起时间, 会话 ID] +「展开」；1920 = 3 项；
 * 展开态 = 全部 15 项 +「合并」（探针 kb_probe_audit_fields / kb_probe_audit_types 实测）。
 *
 * ⚠️ 15 项结构是本轮补齐的：此前用户 ID 是裸输入、12 项藏在无标签的 advanced 块里、
 *    顺序与原版不同、且多一个原版没有的「本页过滤」关键字输入（已移除 ——
 *    「ID/名称」字段已走服务端 name 参数）。
 */
const filterCollapsed = ref(true);
const filterCardRef = ref<HTMLElement | null>(null);
const viewport = ref(viewportWidth());

/** 收起时可见项数（cols − 1，至少 1）。 */
const collapsedCount = computed(() => collapsedItemCount(viewport.value, 2));

function onViewportResize() {
  viewport.value = viewportWidth();
}

/** 按 first-N 显隐筛选项（文档顺序 = 原版顺序）。 */
function applyFilterCollapse() {
  const card = filterCardRef.value;
  if (!card) return;
  const items = [...card.querySelectorAll('.el-form-item')];
  const n = filterCollapsed.value ? collapsedCount.value : Infinity;
  items.forEach((el, i) => {
    (el as HTMLElement).style.display = i < n ? '' : 'none';
  });
}

watch(
  [filterCollapsed, collapsedCount],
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
const accessKeyId = ref('');
const apiGroup = ref('');
const clientKind = ref('');
const clientName = ref('');
const name = ref('');
const planId = ref('');
const resource = ref('');
const scopeCluster = ref('');
const scopeNamespace = ref('');
const scopeType = ref('');
const status = ref('');
const verb = ref('');

const eventRows = ref<AuditEvent[]>([]);
const sessionRows = ref<AuditSessionSummary[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(20);

const range = ref<[Date, Date]>([
  dayjs().startOf('day').toDate(),
  dayjs().endOf('day').toDate(),
]);

/** 枚举文案对齐原版。 */
const verbText: Record<string, string> = {
  create: '创建',
  delete: '删除',
  get: '查看',
  list: '列表',
  update: '修改',
};
const scopeText: Record<string, string> = {
  cluster: '集群',
  // 后端 scopeType 仍是上游口径 `kuboard`（品牌差异，展示处归一为 KuBuddy）
  kuboard: 'KuBuddy',
  kubuddy: 'KuBuddy',
  namespace: '名称空间',
};

const dash = (v: any) =>
  v === undefined || v === null || v === '' ? '--' : String(v);

/** 原版「发起时间」带时区偏移（实测 `2026-12-04 20:16:58+00:00`）⇒ 用 Z 输出 +00:00。 */
const dateTime = (v?: string) =>
  v ? dayjs(v).format('YYYY-MM-DD HH:mm:ssZ') : '--';

/** 状态码色阶（上游：<200 primary、200–299 success、300–399 warning、其余 danger）。 */
function statusType(
  code?: number,
): 'danger' | 'primary' | 'success' | 'warning' {
  if (code === undefined || code === null) return 'danger';
  if (code < 200) return 'primary';
  if (code < 300) return 'success';
  if (code < 400) return 'warning';
  return 'danger';
}

const sessionClient = (row: AuditSessionSummary) =>
  `${row.clientName || '?'}/${row.clientVersion || '?'}`;

/** 事件行：CRD ⇒ 展示行（保留 __raw 供行点击打开详情）。 */
function toRow(e: AuditEvent) {
  const spec = e?.spec ?? {};
  const status = e?.status ?? {};
  return {
    __raw: e,
    client: dash(spec.clientName),
    cluster: dash(spec.clusterId),
    duration:
      spec.duration === null || spec.duration === undefined
        ? '--'
        : `${spec.duration}ms`,
    instance: dash(spec.instance),
    namespace: dash(spec.namespace),
    // ⚠️ 「操作人」「操作对象」在原版里**不是数据列，而是分组表头**（实测原版 thead：
    //    操作人 colspan=3 → 用户 ID/用户名/客户端 IP；
    //    操作对象 colspan=6 → 作用域/集群/名称空间/资源分组/资源类型/ID/名称；
    //    操作 colspan=3 → 操作/状态码/耗时）。所以这里不再有 operator/target 两个字段。
    clientKind: spec.clientKind ?? '',
    // 原版「列设置」里的 4 个默认隐藏列的取值来源（2026-12-13 现网实测列名与顺序）：
    clientType: dash(spec.clientKind ?? spec.clientName ?? ''),
    sessionId: dash(spec.sessionId ?? ''),
    planId: dash(spec.planId ?? ''),
    accessKeyId: dash(spec.accessKeyId ?? ''),
    clientName: dash(spec.clientName),
    clientVersion: spec.clientVersion ?? '',
    remoteIp: dash(spec.remoteIp),
    reqTime: dateTime(spec.reqTime),
    // 原版「请求编号」列虽然 prop 是 spec.requestId，但 render 用的是 metadata.uid
    requestId: dash(e?.metadata?.uid),
    resourceGroup: spec.apiGroup === '' ? 'api' : dash(spec.apiGroup),
    resourceType: dash(spec.resource),
    scope: scopeText[spec.scopeType ?? ''] ?? dash(spec.scopeType),
    status: status.status,
    uid: dash(e?.metadata?.uid),
    userId: dash(spec.userId),
    userName: dash(spec.userName),
    verb: verbText[spec.verb ?? ''] ?? dash(spec.verb),
  };
}

const eventView = computed(() => eventRows.value.map((e) => toRow(e)));

/**
 * 列设置（原版 /audit/event 的「列设置」抽屉，2026-12-13 现网 v4.3.7.1 活体实测）：
 *
 *   · 抽屉 450px（direction rtl）、标题「列设置」、**无底部按钮**；
 *   · 表头三列：**列名 / 显示 / 排序**，逐行两个 el-switch；
 *   · 「显示」开关 22 行全部可用；「排序」开关**只有服务端支持排序的 5 列可用**
 *     （用户名 / 操作 / 状态码 / 耗时 / 发起时间 —— 原版其余 17 列的排序开关是禁用态）；
 *   · 22 行列名与顺序（原版逐字）：
 *     客户端 / 客户端类型 / 会话 ID / 关联 Plan / 访问密钥 ID / 请求编号 /
 *     操作人 / 用户 ID / 用户名 / 客户端 IP / 操作对象 / 作用域 / 集群 / 名称空间 /
 *     资源分组 / 资源类型 / ID-名称 / 操作 / 操作 / 状态码 / 耗时 / 发起时间；
 *   · 默认态：18 列显示（其中 4 列默认隐藏：客户端类型 / 会话 ID / 关联 Plan / 访问密钥 ID），
 *     5 列可排序。
 */
interface AuditColumnOption {
  /** 列键（表格列的 v-if / sortable 都按它取）。 */
  key: string;
  /** 列名（原版逐字）。 */
  label: string;
  /** 服务端排序键（可排序列才填）。 */
  sortableKey?: string;
  /** 默认显示。 */
  show: boolean;
  /** 默认可排序（仅服务端支持的列为 true）。 */
  sort: boolean;
}

const AUDIT_COLUMN_OPTIONS: AuditColumnOption[] = [
  { key: 'client', label: '客户端', show: true, sort: false },
  { key: 'clientType', label: '客户端类型', show: false, sort: false },
  { key: 'sessionId', label: '会话 ID', show: false, sort: false },
  { key: 'planId', label: '关联 Plan', show: false, sort: false },
  { key: 'accessKeyId', label: '访问密钥 ID', show: false, sort: false },
  { key: 'requestId', label: '请求编号', show: true, sort: false },
  { key: 'groupActor', label: '操作人', show: true, sort: false },
  { key: 'userId', label: '用户 ID', show: true, sort: false },
  {
    key: 'userName',
    label: '用户名',
    show: true,
    sort: true,
    sortableKey: 'userName',
  },
  { key: 'remoteIp', label: '客户端 IP', show: true, sort: false },
  { key: 'groupTarget', label: '操作对象', show: true, sort: false },
  { key: 'scope', label: '作用域', show: true, sort: false },
  { key: 'cluster', label: '集群', show: true, sort: false },
  { key: 'namespace', label: '名称空间', show: true, sort: false },
  { key: 'resourceGroup', label: '资源分组', show: true, sort: false },
  { key: 'resourceType', label: '资源类型', show: true, sort: false },
  { key: 'instance', label: 'ID/名称', show: true, sort: false },
  { key: 'groupOperation', label: '操作', show: true, sort: false },
  {
    key: 'verb',
    label: '操作',
    show: true,
    sort: true,
    sortableKey: 'verb',
  },
  {
    key: 'status',
    label: '状态码',
    show: true,
    sort: true,
    sortableKey: 'status',
  },
  {
    key: 'duration',
    label: '耗时',
    show: true,
    sort: true,
    sortableKey: 'duration',
  },
  {
    key: 'reqTime',
    label: '发起时间',
    show: true,
    sort: true,
    sortableKey: 'reqTime',
  },
];

/** 列设置抽屉的行（v-model 直接改这两列）。 */
const columnRows = reactive(
  AUDIT_COLUMN_OPTIONS.map((o) => ({
    ...o,
    show: o.show,
    sort: o.sort,
  })),
);

/** 列设置抽屉是否打开。 */
const columnDrawerOpen = ref(false);

/** 列是否显示。 */
function colVisible(key: string): boolean {
  const row = columnRows.find((o) => o.key === key);
  return row ? row.show : true;
}

/** 列是否可排序（原版：只有服务端支持的 5 列可开排序开关）。 */
function colSortable(key: string): boolean {
  const row = columnRows.find((o) => o.key === key);
  return row ? row.sort && Boolean(row.sortableKey) : false;
}

/** 时间窗（清空日期选择器时回落到「今天 00:00–23:59」，后端必填 startTime）。 */
function bounds(): [Date, Date] {
  const [start, end] = range.value ?? [];
  return [
    start ?? dayjs().startOf('day').toDate(),
    end ?? dayjs().endOf('day').toDate(),
  ];
}

/** 跨月提示（上游 crossMonth）：一次查询只会命中起始月份的分表。 */
function checkCrossMonth() {
  const [start, end] = bounds();
  const s = dayjs(start);
  const e = dayjs(end);
  if (s.year() !== e.year() || s.month() !== e.month()) {
    ElMessage({
      message: `审计日志按月份分表，跨月查询只会命中起始月份（${s.format('YYYY-MM')}）的表`,
      type: 'error',
      duration: 5000,
      showClose: true,
    });
  }
}

/** 事件视图与会话视图共用的筛选条件（会话视图再固定 clientKind=mcp）。 */
/** 客户端类型固定枚举（原版下拉实测：browser / mcp / helm / cli / internal）。 */
const CLIENT_KINDS = ['browser', 'mcp', 'helm', 'cli', 'internal'];

/**
 * 操作固定枚举（原版下拉实测：查看 / 列表 / 创建 / 修改 / 删除）。
 * 标签用中文、值用后端 verb（get / list / create / update / delete）。
 */
const VERB_OPTIONS = [
  { label: '查看', value: 'get' },
  { label: '列表', value: 'list' },
  { label: '创建', value: 'create' },
  { label: '修改', value: 'update' },
  { label: '删除', value: 'delete' },
];

/**
 * 数据驱动下拉的选项：从当前视图**已加载的行**里取去重值（原版同为数据驱动 /
 * 懒加载；选项随当前页数据变化）。空值与 '--' 占位排除。
 */
const optionSets = computed(() => {
  const rows = (
    viewMode.value === 'session' ? sessionRows.value : eventRows.value
  ) as any[];
  const pick = (get: (r: any) => unknown) =>
    [
      ...new Set(
        rows
          .map((r) => String(get(r) ?? '').trim())
          .filter((v) => v && v !== '--'),
      ),
    ].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    userId: pick((r) => r?.spec?.userId),
    cluster: pick((r) => r?.spec?.clusterId),
    namespace: pick((r) => r?.spec?.namespace),
    resourceType: pick((r) => r?.spec?.resource),
  };
});

/**
 * 资源分组选项：核心组在行上记为 'api'，但查询入参 apiGroup 需要空串
 * （baseParams 的 text('') → 省略该参数），所以 'api' 的 value 映射成 ''。
 */
const groupOptions = computed(() => {
  const rows = (
    viewMode.value === 'session' ? sessionRows.value : eventRows.value
  ) as any[];
  const groups = [
    ...new Set(
      rows
        .map((r) => {
          const g = r?.spec?.apiGroup;
          return g === '' ? 'api' : String(g ?? '').trim();
        })
        .filter((v) => v && v !== '--'),
    ),
  ].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return groups.map((g) => ({ label: g, value: g === 'api' ? '' : g }));
});

function baseParams() {
  const [start, end] = bounds();
  const text = (v: string) => v.trim() || undefined;
  return {
    accessKeyId: text(accessKeyId.value),
    apiGroup: text(apiGroup.value),
    clientKind: text(clientKind.value),
    clientName: text(clientName.value),
    endTime: end.toISOString(),
    name: text(name.value),
    planId: text(planId.value),
    resource: text(resource.value),
    scopeCluster: text(scopeCluster.value),
    scopeNamespace: text(scopeNamespace.value),
    scopeType: text(scopeType.value),
    sessionId: text(sessionId.value),
    sortBy: sortBy.value || undefined,
    sortOrder: sortDir.value || undefined,
    startTime: start.toISOString(),
    // 状态码是数字型入参；空串不能传，否则后端按 0 过滤
    status: status.value.trim() ? Number(status.value.trim()) : undefined,
    userId: text(userId.value),
    verb: text(verb.value),
  };
}

async function load() {
  checkCrossMonth();
  loading.value = true;
  try {
    if (viewMode.value === 'session') {
      const res = await listAuditSessionSummary({
        ...baseParams(),
        // 上游会话视图固定只聚合 MCP 操作
        clientKind: 'mcp',
        pageNum: pageNum.value,
        pageSize: pageSize.value,
      });
      sessionRows.value = res?.list ?? [];
      total.value = res?.total ?? 0;
    } else {
      const res = await listAuditEvents({
        ...baseParams(),
        pageNum: pageNum.value,
        pageSize: pageSize.value,
      });
      eventRows.value = res?.list ?? [];
      total.value = res?.total ?? 0;
    }
  } catch {
    if (viewMode.value === 'session') sessionRows.value = [];
    else eventRows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

/** 视图切换：回到第 1 页重新查询（上游 ProTable 换 requestApi 的等价语义）。 */
function onViewChange() {
  pageNum.value = 1;
  load();
}

function onSearch() {
  pageNum.value = 1;
  load();
}

function onReset() {
  sessionId.value = '';
  userId.value = '';
  accessKeyId.value = '';
  apiGroup.value = '';
  clientKind.value = '';
  clientName.value = '';
  name.value = '';
  planId.value = '';
  resource.value = '';
  scopeCluster.value = '';
  scopeNamespace.value = '';
  scopeType.value = '';
  status.value = '';
  verb.value = '';
  sortBy.value = '';
  sortDir.value = '';
  range.value = [
    dayjs().startOf('day').toDate(),
    dayjs().endOf('day').toDate(),
  ];
  pageNum.value = 1;
  load();
}

function onSizeChange() {
  pageNum.value = 1;
  load();
}

/** 事件详情对话框（列表与修订历史共用同一组件）。 */
const detailRef = ref<InstanceType<typeof AuditEventDialog>>();

/** 点事件行 ⇒ 打开详情（metadata.uid + spec.reqTime）。 */
function onEventRowClick(row: { __raw: AuditEvent }) {
  const e = row.__raw;
  detailRef.value?.show(e.metadata?.uid ?? '', e.spec?.reqTime ?? '');
}

/** 点会话行 ⇒ 把 sessionId 填进筛选条件并切回「按事件」视图（上游下钻）。 */
function onSessionRowClick(row: AuditSessionSummary) {
  sessionId.value = row.sessionId ?? '';
  viewMode.value = 'event';
  pageNum.value = 1;
  load();
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <!--
      filterCardRef：收起时按 first-N 隐藏 .el-form-item（原版 SearchForm collapsed 语义，
      断点见 utils/searchCollapse：1440→2 项、1920→3 项）。
    -->
    <div ref="filterCardRef" class="toolbar">
      <!--
        筛选区结构对齐原版 15 项（顺序 / 类型 / 占位逐项对齐，探针 kb_probe_audit_fields 实测）：
        发起时间(date) · 会话 ID · 用户 ID(select) · 客户端类型(select) · 状态码 · 客户端 ·
        关联 Plan · 访问密钥 ID · 作用域(select) · 集群(select) · 名称空间(select) ·
        资源分组(select) · 资源类型(select) · ID/名称 · 操作(select)。
        此前：用户 ID 是裸输入、12 项藏在无标签 advanced 块、顺序不同、多一个原版没有的「本页过滤」。
      -->
      <el-form class="event-filter" :inline="true" @submit.prevent>
        <el-form-item label="发起时间">
          <el-date-picker
            v-model="range"
            class="w-96"
            end-placeholder="结束时间"
            range-separator="至"
            start-placeholder="开始时间"
            type="datetimerange"
            @change="onSearch"
          />
        </el-form-item>
        <el-form-item label="会话 ID">
          <el-input
            v-model="sessionId"
            class="w-48"
            clearable
            placeholder="会话 ID"
            @keyup.enter="onSearch"
          />
        </el-form-item>
        <el-form-item label="用户 ID">
          <el-select
            v-model="userId"
            class="w-48"
            clearable
            filterable
            placeholder="请选择用户 ID"
          >
            <el-option
              v-for="v in optionSets.userId"
              :key="v"
              :label="v"
              :value="v"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="客户端类型">
          <el-select
            v-model="clientKind"
            class="w-48"
            clearable
            placeholder="请选择客户端类型"
          >
            <el-option
              v-for="v in CLIENT_KINDS"
              :key="v"
              :label="v"
              :value="v"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="状态码">
          <el-input
            v-model="status"
            class="w-48"
            clearable
            placeholder="请输入状态码"
            @keyup.enter="onSearch"
          />
        </el-form-item>
        <el-form-item label="客户端">
          <el-input
            v-model="clientName"
            class="w-48"
            clearable
            placeholder="客户端"
            @keyup.enter="onSearch"
          />
        </el-form-item>
        <el-form-item label="关联 Plan">
          <el-input
            v-model="planId"
            class="w-48"
            clearable
            placeholder="关联 Plan"
            @keyup.enter="onSearch"
          />
        </el-form-item>
        <el-form-item label="访问密钥 ID">
          <el-input
            v-model="accessKeyId"
            class="w-48"
            clearable
            placeholder="访问密钥 ID"
            @keyup.enter="onSearch"
          />
        </el-form-item>
        <el-form-item label="作用域">
          <el-select
            v-model="scopeType"
            class="w-48"
            clearable
            placeholder="请选择作用域"
          >
            <el-option label="KuBuddy" value="kuboard" />
            <el-option label="集群" value="cluster" />
            <el-option label="名称空间" value="namespace" />
          </el-select>
        </el-form-item>
        <el-form-item label="集群">
          <el-select
            v-model="scopeCluster"
            class="w-48"
            clearable
            filterable
            placeholder="请选择集群"
          >
            <el-option
              v-for="v in optionSets.cluster"
              :key="v"
              :label="v"
              :value="v"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="名称空间">
          <el-select
            v-model="scopeNamespace"
            class="w-48"
            clearable
            filterable
            placeholder="请选择名称空间"
          >
            <el-option
              v-for="v in optionSets.namespace"
              :key="v"
              :label="v"
              :value="v"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="资源分组">
          <el-select
            v-model="apiGroup"
            class="w-48"
            clearable
            filterable
            placeholder="请选择资源分组"
          >
            <el-option
              v-for="g in groupOptions"
              :key="g.label"
              :label="g.label"
              :value="g.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="资源类型">
          <el-select
            v-model="resource"
            class="w-48"
            clearable
            filterable
            placeholder="请选择资源类型"
          >
            <el-option
              v-for="v in optionSets.resourceType"
              :key="v"
              :label="v"
              :value="v"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="ID/名称">
          <el-input
            v-model="name"
            class="w-48"
            clearable
            placeholder="请输入ID/名称"
            @keyup.enter="onSearch"
          />
        </el-form-item>
        <el-form-item label="操作">
          <el-select
            v-model="verb"
            class="w-48"
            clearable
            placeholder="请选择操作"
          >
            <el-option
              v-for="o in VERB_OPTIONS"
              :key="o.value"
              :label="o.label"
              :value="o.value"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <el-button type="primary" @click="onSearch">查询</el-button>
      <el-button @click="onReset">重置</el-button>
      <!-- 原版文案：收起态「展开」/ 展开态「合并」（20 环境 r9 探针） -->
      <el-button @click="filterCollapsed = !filterCollapsed">
        {{ filterCollapsed ? '展开' : '合并' }}
      </el-button>

      <div class="view-switch">
        <el-radio-group v-model="viewMode" size="small" @change="onViewChange">
          <el-radio-button value="event">按事件</el-radio-button>
          <el-radio-button value="session">按会话</el-radio-button>
        </el-radio-group>
      </div>
    </div>

    <div v-if="viewMode === 'session'" class="view-hint">
      按会话聚合查看 MCP 操作，点击会话行下钻查看该会话的事件明细
    </div>

    <!--
      表格头部右侧三个**圆形图标按钮**（原版 /audit/event 实测：刷新 / 列设置 / 搜索面板开关），
      与集群列表 / 账号列表同款形态（原版这三个按钮无文案、无 tooltip）。
    -->
    <div class="toolbar">
      <div class="toolbar-spacer"></div>
      <el-button circle size="small" @click="load">
        <AuthIcon name="refresh" />
      </el-button>
      <el-button circle size="small" @click="columnDrawerOpen = true">
        <AuthIcon name="operation" />
      </el-button>
      <el-button
        circle
        data-testid="kb-table-search-toggle"
        size="small"
        @click="filterCollapsed = !filterCollapsed"
      >
        <AuthIcon name="search" />
      </el-button>
    </div>

    <!--
      列设置抽屉（原版 450px / rtl / 标题「列设置」/ 表头「列名 显示 排序」/ 无底部按钮）
    -->
    <el-drawer
      v-model="columnDrawerOpen"
      direction="rtl"
      size="450px"
      title="列设置"
    >
      <el-table :data="columnRows" class="column-picker" size="small">
        <el-table-column label="列名" prop="label" />
        <el-table-column label="显示" width="80">
          <template #default="{ row }">
            <el-switch v-model="row.show" />
          </template>
        </el-table-column>
        <el-table-column label="排序" width="80">
          <template #default="{ row }">
            <el-switch v-model="row.sort" :disabled="!row.sortableKey" />
          </template>
        </el-table-column>
      </el-table>
    </el-drawer>

    <!-- 按事件 -->
    <el-table
      v-if="viewMode === 'event'"
      class="clickable"
      :data="eventView"
      empty-text="暂无审计事件"
      :sort-orders="['ascending', 'descending', null]"
      @row-click="onEventRowClick"
      @sort-change="onSortChange"
    >
      <!--
        表头结构逐字对齐原版（实测原版 /audit/event 的 thead 两行）：
          第一行：客户端(1,rowspan2) 请求编号(1,rowspan2) 操作人(colspan3)
                  操作对象(colspan6) 操作(colspan3) 发起时间(1,rowspan2)
          第二行：用户 ID 用户名 客户端 IP | 作用域 集群 名称空间 资源分组 资源类型 ID/名称 |
                  操作 状态码 耗时
        ⚠️ 必须用 el-table-column 嵌套表达分组，否则表头少两行合并、列名对不上。
      -->
      <el-table-column
        v-if="colVisible('client')"
        label="客户端"
        prop="client"
        width="120"
      >
        <template #default="{ row }">
          <el-tag
            v-if="row.clientKind === 'mcp'"
            effect="light"
            round
            type="success"
          >
            {{ row.clientName || '?' }}/{{ row.clientVersion || '?' }}
          </el-tag>
          <span v-else>{{ row.clientName || '--' }}</span>
        </template>
      </el-table-column>
      <!--
        原版「列设置」里默认隐藏的 4 列（2026-12-13 现网实测：客户端类型 / 会话 ID /
        关联 Plan / 访问密钥 ID，紧跟在「客户端」之后）。
      -->
      <el-table-column
        v-if="colVisible('clientType')"
        label="客户端类型"
        prop="clientType"
        width="110"
      />
      <el-table-column
        v-if="colVisible('sessionId')"
        label="会话 ID"
        prop="sessionId"
        width="150"
      />
      <el-table-column
        v-if="colVisible('planId')"
        label="关联 Plan"
        prop="planId"
        width="140"
      />
      <el-table-column
        v-if="colVisible('accessKeyId')"
        label="访问密钥 ID"
        prop="accessKeyId"
        width="150"
      />
      <!--
        原版口径（产物 `index-DnZxYhtB.js` 反查）：
        `{prop:"spec.requestId", label:r("requestId"), width:100,
           render:e=>l(J,{textContent:e.row.metadata.uid, type:"primary"})}`
        ⇒ **el-link（primary 样式）**，不是 el-tag；且取值是 `metadata.uid`（已对齐）。
        原版这个 el-link **没有 onClick**（点不动，只是链接外观）⇒ 复刻同样不挂跳转。
      -->
      <el-table-column
        v-if="colVisible('requestId')"
        label="请求编号"
        width="120"
      >
        <template #default="{ row }">
          <el-link type="primary">{{ row.requestId }}</el-link>
        </template>
      </el-table-column>
      <el-table-column v-if="colVisible('groupActor')" label="操作人">
        <el-table-column
          v-if="colVisible('userId')"
          label="用户 ID"
          prop="userId"
          width="100"
        />
        <el-table-column
          v-if="colVisible('userName')"
          label="用户名"
          prop="userName"
          :sortable="colSortable('userName') ? 'custom' : false"
          min-width="110"
        />
        <el-table-column
          v-if="colVisible('remoteIp')"
          label="客户端 IP"
          prop="remoteIp"
          width="120"
        />
      </el-table-column>
      <el-table-column v-if="colVisible('groupTarget')" label="操作对象">
        <el-table-column
          v-if="colVisible('scope')"
          label="作用域"
          prop="scope"
          width="90"
        />
        <el-table-column
          v-if="colVisible('cluster')"
          label="集群"
          prop="cluster"
          min-width="140"
        />
        <el-table-column
          v-if="colVisible('namespace')"
          label="名称空间"
          prop="namespace"
          width="130"
        />
        <el-table-column
          v-if="colVisible('resourceGroup')"
          label="资源分组"
          prop="resourceGroup"
          min-width="140"
        />
        <el-table-column
          v-if="colVisible('resourceType')"
          label="资源类型"
          prop="resourceType"
          min-width="130"
        />
        <el-table-column
          v-if="colVisible('instance')"
          label="ID/名称"
          prop="instance"
          min-width="150"
        />
      </el-table-column>
      <el-table-column v-if="colVisible('groupOperation')" label="操作">
        <el-table-column
          v-if="colVisible('verb')"
          label="操作"
          prop="verb"
          :sortable="colSortable('verb') ? 'custom' : false"
          width="90"
        />
        <el-table-column
          v-if="colVisible('status')"
          label="状态码"
          prop="status"
          :sortable="colSortable('status') ? 'custom' : false"
          width="90"
        >
          <template #default="{ row }">
            <el-tag
              v-if="row.status !== undefined && row.status !== null"
              :type="statusType(row.status)"
              effect="dark"
              round
              size="small"
            >
              {{ row.status }}
            </el-tag>
            <span v-else>--</span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="colVisible('duration')"
          label="耗时"
          prop="duration"
          :sortable="colSortable('duration') ? 'custom' : false"
          width="90"
        />
      </el-table-column>
      <el-table-column
        v-if="colVisible('reqTime')"
        label="发起时间"
        prop="reqTime"
        :sortable="colSortable('reqTime') ? 'custom' : false"
        width="200"
      />
    </el-table>

    <!-- 按会话 -->
    <el-table
      v-else
      class="clickable"
      :data="sessionRows"
      empty-text="暂无会话记录"
      @row-click="onSessionRowClick"
    >
      <el-table-column label="客户端" min-width="130">
        <template #default="{ row }">
          <el-tag type="success" effect="light" round>
            {{ sessionClient(row) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="会话 ID" min-width="220">
        <template #default="{ row }">
          <span class="text-mono">{{ row.sessionId ?? '--' }}</span>
          <el-tag
            v-if="row.sessionIdOrigin === 'header'"
            class="origin-tag"
            size="small"
            type="success"
            effect="plain"
          >
            agent
          </el-tag>
          <el-tag
            v-else-if="row.sessionIdOrigin === 'fallback'"
            class="origin-tag"
            size="small"
            type="info"
            effect="plain"
          >
            fb
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="用户" prop="userName" min-width="110" />
      <el-table-column label="会话时间" min-width="330">
        <template #default="{ row }">
          <span class="text-mono">
            {{ dateTime(row.startTime) }}
            <span class="text-muted">~</span>
            {{ dateTime(row.endTime) }}
          </span>
        </template>
      </el-table-column>
      <el-table-column align="right" label="操作数" width="80">
        <template #default="{ row }">
          <span class="text-mono">{{ row.opCount ?? 0 }}</span>
        </template>
      </el-table-column>
      <el-table-column align="right" label="成功" width="80">
        <template #default="{ row }">
          <span class="text-mono success">{{ row.successCount ?? 0 }}</span>
        </template>
      </el-table-column>
      <el-table-column align="right" label="失败" width="80">
        <template #default="{ row }">
          <span class="text-mono" :class="{ danger: (row.failCount ?? 0) > 0 }">
            {{ row.failCount ?? 0 }}
          </span>
        </template>
      </el-table-column>
      <el-table-column align="right" label="Plan 数" width="90">
        <template #default="{ row }">
          <span class="text-mono">{{ row.planCount ?? 0 }}</span>
        </template>
      </el-table-column>
      <el-table-column align="right" label="集群数" width="90">
        <template #default="{ row }">
          <span class="text-mono">{{ row.clusterCount ?? 0 }}</span>
        </template>
      </el-table-column>
    </el-table>

    <div class="pager">
      <el-pagination
        v-model:current-page="pageNum"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50, 100]"
        :total="total"
        layout="total, sizes, prev, pager, next, jumper"
        @current-change="load"
        @size-change="onSizeChange"
      />
    </div>

    <AuditEventDialog ref="detailRef" />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.event-filter :deep(.el-form-item) {
  margin-bottom: 0;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

/* 圆形图标按钮推到右侧（原版表格头部右侧三枚）。 */
.toolbar-spacer {
  flex: 1 1 auto;
}

/* 列设置抽屉里的三列（列名 / 显示 / 排序）。 */
.column-picker :deep(.el-table__cell) {
  padding: 2px 0;
}

.advanced-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

.view-switch {
  margin-left: auto;
}

.view-hint {
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.w-48 {
  width: 190px;
}

.w-64 {
  width: 260px;
}

.clickable :deep(.el-table__row) {
  cursor: pointer;
}

.origin-tag {
  margin-left: 6px;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.text-muted {
  color: var(--el-text-color-secondary);
}

.success {
  color: var(--el-color-success);
}

.danger {
  color: var(--el-color-danger);
}
</style>
