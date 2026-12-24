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
import { listUsers } from '#/api/core/auth';
import AuthIcon from '#/components/AuthIcon.vue';
import { USER_SOURCE_LABELS } from '#/constants/oidc';
import { useMenuStore } from '#/store/menu';
import { collapsedItemCount, viewportWidth } from '#/utils/searchCollapse';

import AuditEventDialog from './components/AuditEventDialog.vue';

defineOptions({ name: 'AuditEvent' });

type ViewMode = 'event' | 'session';

const viewMode = ref<ViewMode>('event');

const sessionId = ref('');
const userId = ref('');
const loading = ref(false);

const menuStore = useMenuStore();

/**
 * 会话视图「用户 ID」双下拉（对齐原版）：
 *   ① 用户来源（默认「内建用户库」dao；按全局开关追加 OIDC 登录 / Webhook 用户库）；
 *   ② 用户（展开时惰性加载 GET /auth users?pageSize=100&source=dao，选项显示名称 + 编号）。
 * 选定用户后以 userId=<uid> 参与查询（用户来源只用于拉取用户列表，不上送查询）。
 */
const userSource = ref<string>('dao');
const sessionUserOptions = ref<Array<{ name: string; uid: string }>>([]);
const sessionUserLoading = ref(false);
let loadedUserSource = '';

/** 用户来源选项（原版按 login-menu globalSettings 的开关过滤）。 */
const userSourceOptions = computed(() => {
  const list = [{ label: USER_SOURCE_LABELS.dao, value: 'dao' }];
  const settings = menuStore.globalSettings ?? {};
  if (settings.enableOidc === true) {
    list.push({ label: USER_SOURCE_LABELS.oidc, value: 'oidc' });
  }
  if (settings.enableUserRepositoryWebhook === true) {
    list.push({ label: USER_SOURCE_LABELS.webhook, value: 'webhook' });
  }
  return list;
});

/** 用户来源切换：清空已选用户与用户缓存（下次展开按新来源重新拉取）。 */
function onUserSourceChange() {
  userId.value = '';
  sessionUserOptions.value = [];
  loadedUserSource = '';
}

/** 用户下拉展开时惰性加载（原版：GET /auth users?pageSize=100&source=dao）。 */
async function onUserSelectVisible(visible: boolean) {
  if (!visible || sessionUserLoading.value) {
    return;
  }
  const source = userSource.value;
  if (loadedUserSource === source && sessionUserOptions.value.length > 0) {
    return;
  }
  sessionUserLoading.value = true;
  try {
    const res: any = await listUsers({ pageSize: 100, source });
    sessionUserOptions.value = (res?.list ?? []).map((u: any) => ({
      name: String(u?.metadata?.name ?? ''),
      uid: String(u?.metadata?.uid ?? ''),
    }));
    loadedUserSource = source;
  } catch {
    sessionUserOptions.value = [];
  } finally {
    sessionUserLoading.value = false;
  }
}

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
  [filterCollapsed, collapsedCount, viewMode],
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

/** 作用域标签色（原版：KuBuddy=危险色 / 集群=警告色 / 名称空间=成功色）。 */
function scopeTagType(scope: string): 'danger' | 'success' | 'warning' {
  if (scope === '集群') {
    return 'warning';
  }
  if (scope === '名称空间') {
    return 'success';
  }
  return 'danger';
}

/** 操作标签色（原版：查看/列表=成功色、创建/修改=警告色、删除=危险色）。 */
function verbTagType(verb: string): 'danger' | 'success' | 'warning' {
  if (verb === '创建' || verb === '修改') {
    return 'warning';
  }
  if (verb === '删除') {
    return 'danger';
  }
  return 'success';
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
  userSource.value = 'dao';
  sessionUserOptions.value = [];
  loadedUserSource = '';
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
  <div v-loading="loading" class="kb-page audit-page">
    <div class="kb-page__title-row width-full flx-justify-between">
      <div class="kb-page__title-left">
        <i class="el-icon kb-page-title-icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
            <path
              fill="currentColor"
              d="M192 128v768h640V128zm-32-64h704a32 32 0 0 1 32 32v832a32 32 0 0 1-32 32H160a32 32 0 0 1-32-32V96a32 32 0 0 1 32-32m160 448h384v64H320zm0-192h192v64H320zm0 384h384v64H320z"
            />
          </svg>
        </i>
        <span class="kb-page__title sle">操作审计</span>
      </div>
      <div class="kb-page__pre-buttons"></div>
      <div class="kb-page__buttons">
        <div class="audit-view-switch">
          <el-radio-group
            v-model="viewMode"
            size="small"
            @change="onViewChange"
          >
            <el-radio-button value="event">按事件</el-radio-button>
            <el-radio-button value="session">按会话</el-radio-button>
          </el-radio-group>
          <span v-if="viewMode === 'session'" class="audit-view-hint">
            按会话聚合查看 MCP 操作，点击会话行下钻查看该会话的事件明细
          </span>
        </div>
      </div>
    </div>

    <div class="kb-page__content">
      <div class="table-box audit-event-table">
        <!--
          filterCardRef：收起时按 first-N 隐藏 .el-form-item（原版 SearchForm collapsed 语义，
          断点见 utils/searchCollapse：1440→2 项、1920→3 项）。
        -->
        <div ref="filterCardRef" class="card table-search">
          <!--
            筛选区结构对齐原版：3 列网格（gap 0 20），末格为操作按钮（查询 / 重置 / 展开·合并）。
            事件视图 15 项：发起时间 · 会话 ID · 用户 ID · 客户端类型 · 状态码 · 客户端 ·
            关联 Plan · 访问密钥 ID · 作用域 · 集群 · 名称空间 · 资源分组 · 资源类型 · ID/名称 · 操作；
            会话视图 14 项：会话时间 · 用户 ID · 会话 ID · 状态码 · 客户端 · 关联 Plan ·
            访问密钥 ID · 作用域 · 集群 · 名称空间 · 资源分组 · 资源类型 · ID/名称 · 操作。
          -->
          <el-form @submit.prevent>
            <div class="search-grid">
              <el-form-item
                :label="viewMode === 'session' ? '会话时间' : '发起时间'"
              >
                <el-date-picker
                  v-model="range"
                  end-placeholder="结束时间"
                  range-separator="至"
                  start-placeholder="开始时间"
                  type="datetimerange"
                  @change="onSearch"
                />
              </el-form-item>
              <el-form-item v-if="viewMode === 'event'" label="会话 ID">
                <el-input
                  v-model="sessionId"
                  clearable
                  placeholder="会话 ID"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
              <el-form-item label="用户 ID">
                <!-- 会话视图：原版为双下拉（用户来源 + 用户）；事件视图为单个用户下拉 -->
                <div v-if="viewMode === 'session'" class="user-id-pair">
                  <el-select
                    v-model="userSource"
                    class="width-full"
                    filterable
                    style="width: 200px"
                    @change="onUserSourceChange"
                  >
                    <el-option
                      v-for="s in userSourceOptions"
                      :key="s.value"
                      :label="s.label"
                      :value="s.value"
                    />
                  </el-select>
                  <span class="user-id-colon">:</span>
                  <el-select
                    v-model="userId"
                    class="width-full"
                    clearable
                    filterable
                    :loading="sessionUserLoading"
                    placeholder="请选择"
                    style="flex-grow: 1"
                    @visible-change="onUserSelectVisible"
                  >
                    <el-option
                      v-for="u in sessionUserOptions"
                      :key="u.uid"
                      :label="u.name"
                      :value="u.uid"
                    >
                      <div class="user-option">
                        <span class="user-option__name">{{ u.name }}</span>
                        <span class="text-mono text-color-secondary">{{
                          u.uid
                        }}</span>
                      </div>
                    </el-option>
                  </el-select>
                </div>
                <el-select
                  v-else
                  v-model="userId"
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
              <el-form-item v-if="viewMode === 'event'" label="客户端类型">
                <el-select
                  v-model="clientKind"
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
              <el-form-item v-if="viewMode === 'session'" label="会话 ID">
                <el-input
                  v-model="sessionId"
                  clearable
                  placeholder="会话 ID"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
              <el-form-item label="状态码">
                <el-input
                  v-model="status"
                  clearable
                  placeholder="请输入状态码"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
              <el-form-item label="客户端">
                <el-input
                  v-model="clientName"
                  clearable
                  placeholder="客户端"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
              <el-form-item label="关联 Plan">
                <el-input
                  v-model="planId"
                  clearable
                  placeholder="关联 Plan"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
              <el-form-item label="访问密钥 ID">
                <el-input
                  v-model="accessKeyId"
                  clearable
                  placeholder="访问密钥 ID"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
              <el-form-item label="作用域">
                <el-select
                  v-model="scopeType"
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
                  clearable
                  placeholder="请输入ID/名称"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
              <el-form-item label="操作">
                <el-select v-model="verb" clearable placeholder="请选择操作">
                  <el-option
                    v-for="o in VERB_OPTIONS"
                    :key="o.value"
                    :label="o.label"
                    :value="o.value"
                  />
                </el-select>
              </el-form-item>
              <div class="search-actions">
                <el-button type="primary" @click="onSearch">
                  <template #icon>
                    <AuthIcon name="search" :size="14" />
                  </template>
                  查询
                </el-button>
                <el-button @click="onReset">
                  <template #icon>
                    <AuthIcon name="delete" :size="14" />
                  </template>
                  重置
                </el-button>
                <!-- 原版文案：收起态「展开」/ 展开态「合并」（链接样式 + 箭头图标） -->
                <el-button
                  class="search-isOpen"
                  link
                  type="primary"
                  @click="filterCollapsed = !filterCollapsed"
                >
                  {{ filterCollapsed ? '展开' : '合并' }}
                  <i class="el-icon el-icon--right">
                    <svg
                      v-if="filterCollapsed"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 1024 1024"
                    >
                      <path
                        fill="currentColor"
                        d="M831.872 340.864 512 652.672 192.128 340.864a30.59 30.59 0 0 0-42.752 0 29.12 29.12 0 0 0 0 41.6L489.664 714.24a32 32 0 0 0 44.672 0l340.288-331.712a29.12 29.12 0 0 0 0-41.728 30.59 30.59 0 0 0-42.752 0z"
                      />
                    </svg>
                    <svg
                      v-else
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 1024 1024"
                    >
                      <path
                        fill="currentColor"
                        d="m488.832 344.32-339.84 356.672a32 32 0 0 0 0 44.16l.384.384a29.44 29.44 0 0 0 42.688 0l320-335.872 319.872 335.872a29.44 29.44 0 0 0 42.688 0l.384-.384a32 32 0 0 0 0-44.16L535.168 344.32a32 32 0 0 0-46.336 0"
                      />
                    </svg>
                  </i>
                </el-button>
              </div>
            </div>
          </el-form>
        </div>

        <div class="card table-main">
          <!-- 表格头部右侧三个圆形图标按钮（原版：刷新 / 列设置 / 搜索面板开关，32px） -->
          <div class="table-header">
            <div class="header-button-lf"></div>
            <div class="header-button-ri">
              <el-button circle @click="load">
                <AuthIcon name="refresh" :size="14" />
              </el-button>
              <el-button circle @click="columnDrawerOpen = true">
                <AuthIcon name="operation" :size="14" />
              </el-button>
              <el-button
                circle
                data-testid="kb-table-search-toggle"
                @click="filterCollapsed = !filterCollapsed"
              >
                <AuthIcon name="search" :size="14" />
              </el-button>
            </div>
          </div>

          <!-- 按事件 -->
          <el-table
            v-if="viewMode === 'event'"
            border
            class="clickable"
            :data="eventView"
            height="100%"
            size="small"
            :sort-orders="['ascending', 'descending', null]"
            @row-click="onEventRowClick"
            @sort-change="onSortChange"
          >
            <template #empty>
              <div
                class="kb-empty kb-empty--neutral kb-empty--compact"
                data-testid="kb-empty-state"
                role="status"
              >
                <div aria-hidden="true" class="kb-empty__art">
                  <svg
                    aria-hidden="true"
                    class="kb-empty__glyph"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <path
                      d="M3.75 13.5h4l1.2 2.1h6.1l1.2-2.1h4"
                      stroke="currentColor"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="1.5"
                    />
                    <path
                      d="M5.6 13.5 7 6.2a1.8 1.8 0 0 1 1.77-1.45h6.46A1.8 1.8 0 0 1 17 6.2l1.4 7.3v4.05a1.7 1.7 0 0 1-1.7 1.7H7.3a1.7 1.7 0 0 1-1.7-1.7V13.5Z"
                      stroke="currentColor"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="1.5"
                    />
                    <path
                      d="M10 8.6h4"
                      opacity=".55"
                      stroke="currentColor"
                      stroke-linecap="round"
                      stroke-width="1.5"
                    />
                  </svg>
                </div>
                <p class="kb-empty__title">暂无数据</p>
              </div>
            </template>
            <!--
              表头结构逐字对齐原版（实测原版 /audit/event 的 thead 两行）：
                第一行：客户端(1,rowspan2) 请求编号(1,rowspan2) 操作人(colspan3)
                        操作对象(colspan6) 操作(colspan3) 发起时间(1,rowspan2)
                第二行：用户 ID 用户名 客户端 IP | 作用域 集群 名称空间 资源分组 资源类型 ID/名称 |
                        操作 状态码 耗时
              列宽与原版一致（可见列合计 1375 ⇒ 表格横向滚动）。
            -->
            <el-table-column
              v-if="colVisible('client')"
              align="center"
              label="客户端"
              prop="client"
              width="120"
            >
              <template #default="{ row }">
                <el-tag
                  v-if="row.clientKind === 'mcp'"
                  effect="light"
                  round
                  size="small"
                  type="success"
                >
                  {{ row.clientName || '?' }}/{{ row.clientVersion || '?' }}
                </el-tag>
                <span v-else>{{ row.clientName || '--' }}</span>
              </template>
            </el-table-column>
            <!-- 原版「列设置」里默认隐藏的 4 列（客户端类型 / 会话 ID / 关联 Plan / 访问密钥 ID） -->
            <el-table-column
              v-if="colVisible('clientType')"
              align="center"
              label="客户端类型"
              prop="clientType"
              width="110"
            />
            <el-table-column
              v-if="colVisible('sessionId')"
              align="center"
              label="会话 ID"
              prop="sessionId"
              width="150"
            />
            <el-table-column
              v-if="colVisible('planId')"
              align="center"
              label="关联 Plan"
              prop="planId"
              width="140"
            />
            <el-table-column
              v-if="colVisible('accessKeyId')"
              align="center"
              label="访问密钥 ID"
              prop="accessKeyId"
              width="150"
            />
            <el-table-column
              v-if="colVisible('requestId')"
              align="center"
              label="请求编号"
              width="100"
            >
              <template #default="{ row }">
                <el-link type="primary">{{ row.requestId }}</el-link>
              </template>
            </el-table-column>
            <el-table-column
              v-if="colVisible('groupActor')"
              align="center"
              label="操作人"
            >
              <el-table-column
                v-if="colVisible('userId')"
                align="center"
                label="用户 ID"
                prop="userId"
                width="100"
              />
              <el-table-column
                v-if="colVisible('userName')"
                align="center"
                label="用户名"
                prop="userName"
                :sortable="colSortable('userName') ? 'custom' : false"
                width="80"
              />
              <el-table-column
                v-if="colVisible('remoteIp')"
                align="center"
                label="客户端 IP"
                prop="remoteIp"
                width="120"
              />
            </el-table-column>
            <el-table-column
              v-if="colVisible('groupTarget')"
              align="center"
              label="操作对象"
            >
              <el-table-column
                v-if="colVisible('scope')"
                align="center"
                label="作用域"
                prop="scope"
                width="90"
              >
                <template #default="{ row }">
                  <el-tag
                    :type="scopeTagType(row.scope)"
                    class="tag-scope"
                    effect="light"
                    round
                    size="small"
                  >
                    {{ row.scope }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column
                v-if="colVisible('cluster')"
                align="center"
                label="集群"
                prop="cluster"
                width="80"
              >
                <template #default="{ row }">
                  <span class="text-mono">{{ row.cluster }}</span>
                </template>
              </el-table-column>
              <el-table-column
                v-if="colVisible('namespace')"
                align="center"
                label="名称空间"
                prop="namespace"
                width="80"
              />
              <el-table-column
                v-if="colVisible('resourceGroup')"
                align="center"
                label="资源分组"
                prop="resourceGroup"
                width="80"
              />
              <el-table-column
                v-if="colVisible('resourceType')"
                align="center"
                label="资源类型"
                prop="resourceType"
                width="80"
              />
              <el-table-column
                v-if="colVisible('instance')"
                align="center"
                label="ID/名称"
                prop="instance"
                width="80"
              />
            </el-table-column>
            <el-table-column
              v-if="colVisible('groupOperation')"
              align="center"
              label="操作"
            >
              <el-table-column
                v-if="colVisible('verb')"
                align="center"
                label="操作"
                prop="verb"
                :sortable="colSortable('verb') ? 'custom' : false"
                width="70"
              >
                <template #default="{ row }">
                  <el-tag
                    :type="verbTagType(row.verb)"
                    class="tag-verb"
                    effect="light"
                    round
                    size="small"
                  >
                    {{ row.verb }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column
                v-if="colVisible('status')"
                align="center"
                label="状态码"
                prop="status"
                :sortable="colSortable('status') ? 'custom' : false"
                width="55"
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
                align="center"
                label="耗时"
                prop="duration"
                :sortable="colSortable('duration') ? 'custom' : false"
                width="80"
              >
                <template #default="{ row }">
                  <div class="spec-duration">{{ row.duration }}</div>
                </template>
              </el-table-column>
            </el-table-column>
            <el-table-column
              v-if="colVisible('reqTime')"
              align="center"
              label="发起时间"
              prop="reqTime"
              :sortable="colSortable('reqTime') ? 'custom' : false"
              width="160"
            >
              <template #default="{ row }">
                <span class="text-mono text-color-secondary">{{
                  row.reqTime
                }}</span>
              </template>
            </el-table-column>
          </el-table>

          <!-- 按会话 -->
          <el-table
            v-else
            border
            class="clickable"
            :data="sessionRows"
            height="100%"
            size="small"
            @row-click="onSessionRowClick"
          >
            <template #empty>
              <div
                class="kb-empty kb-empty--neutral kb-empty--compact"
                data-testid="kb-empty-state"
                role="status"
              >
                <div aria-hidden="true" class="kb-empty__art">
                  <svg
                    aria-hidden="true"
                    class="kb-empty__glyph"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <path
                      d="M3.75 13.5h4l1.2 2.1h6.1l1.2-2.1h4"
                      stroke="currentColor"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="1.5"
                    />
                    <path
                      d="M5.6 13.5 7 6.2a1.8 1.8 0 0 1 1.77-1.45h6.46A1.8 1.8 0 0 1 17 6.2l1.4 7.3v4.05a1.7 1.7 0 0 1-1.7 1.7H7.3a1.7 1.7 0 0 1-1.7-1.7V13.5Z"
                      stroke="currentColor"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="1.5"
                    />
                    <path
                      d="M10 8.6h4"
                      opacity=".55"
                      stroke="currentColor"
                      stroke-linecap="round"
                      stroke-width="1.5"
                    />
                  </svg>
                </div>
                <p class="kb-empty__title">暂无数据</p>
              </div>
            </template>
            <el-table-column align="center" label="会话时间" width="261">
              <template #default="{ row }">
                <span class="text-mono">
                  {{ dateTime(row.startTime) }}
                  <span class="text-muted">~</span>
                  {{ dateTime(row.endTime) }}
                </span>
              </template>
            </el-table-column>
            <el-table-column align="center" label="客户端" width="167">
              <template #default="{ row }">
                <el-tag effect="light" round size="small" type="success">
                  {{ sessionClient(row) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column align="center" label="会话 ID" width="227">
              <template #default="{ row }">
                <span class="text-mono">{{ row.sessionId ?? '--' }}</span>
                <el-tag
                  v-if="row.sessionIdOrigin === 'header'"
                  class="origin-tag"
                  effect="plain"
                  size="small"
                  type="success"
                >
                  agent
                </el-tag>
                <el-tag
                  v-else-if="row.sessionIdOrigin === 'fallback'"
                  class="origin-tag"
                  effect="plain"
                  size="small"
                  type="info"
                >
                  fb
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column align="center" label="访问密钥 ID" width="151">
              <template #default="{ row }">
                <span class="text-mono">{{ dash(row.accessKeyId) }}</span>
              </template>
            </el-table-column>
            <el-table-column
              align="center"
              label="用户名"
              prop="userName"
              width="121"
            />
            <el-table-column label="操作数" width="70">
              <template #default="{ row }">
                <span class="text-mono">{{ row.opCount ?? 0 }}</span>
              </template>
            </el-table-column>
            <el-table-column label="成功" width="80">
              <template #default="{ row }">
                <span class="text-mono success">{{
                  row.successCount ?? 0
                }}</span>
              </template>
            </el-table-column>
            <el-table-column label="失败" width="70">
              <template #default="{ row }">
                <span
                  class="text-mono"
                  :class="{ danger: (row.failCount ?? 0) > 0 }"
                  >{{ row.failCount ?? 0 }}</span
                >
              </template>
            </el-table-column>
            <el-table-column label="Plan 数" width="80">
              <template #default="{ row }">
                <span class="text-mono">{{ row.planCount ?? 0 }}</span>
              </template>
            </el-table-column>
            <el-table-column label="集群数" width="80">
              <template #default="{ row }">
                <span class="text-mono">{{ row.clusterCount ?? 0 }}</span>
              </template>
            </el-table-column>
          </el-table>

          <el-pagination
            v-model:current-page="pageNum"
            v-model:page-size="pageSize"
            background
            class="table-pager"
            :page-sizes="[10, 20, 50, 100]"
            layout="total, sizes, prev, pager, next, jumper"
            :total="total"
            @current-change="load"
            @size-change="onSizeChange"
          />
        </div>
      </div>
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

    <AuditEventDialog ref="detailRef" />
  </div>
</template>

<style scoped>
.kb-page {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 24px 20px 8px;
}

.kb-page__title-row {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 25px;
  margin-bottom: 12px;
}

.kb-page__title-left {
  display: flex;
  align-items: center;
}

.kb-page-title-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-right: 8px;
  font-size: 16px;
  color: var(--kb-current-primary-text);
}

.kb-page__title {
  margin-right: 12px;
  font-size: 20px;
  font-weight: 600;
  line-height: 25px;
  color: var(--kb-current-primary-text);
}

.kb-page__pre-buttons {
  margin-left: auto;
}

.kb-page__buttons {
  display: flex;
  align-items: center;
}

.audit-view-switch {
  display: flex;
  align-items: center;
  margin-right: 8px;
}

.audit-view-hint {
  margin-left: 12px;
  font-size: 12px;
  color: var(--kb-color-text-secondary);
}

.kb-page__content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow: auto;
}

.table-box {
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.table-search,
.table-main {
  background-color: var(--kb-color-bg-elevated);
  border: 1px solid var(--kb-surface-raised-border);
  border-radius: 12px;
  box-shadow: var(--kb-shadow-raised), var(--kb-surface-raised-highlight);
}

.table-search {
  padding: 18px 18px 0;
  margin-bottom: 10px;
  overflow: hidden auto;
}

.search-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 20px;
}

.search-grid :deep(.el-form-item) {
  /* 不随网格行高（操作格 50px）拉伸，保持 32px（原版实测 32px） */
  align-self: start;
  margin-bottom: 16px;
}

.search-grid :deep(.el-form-item__content) {
  flex: 1;
  min-width: 0;
}

.search-grid :deep(.el-input),
.search-grid :deep(.el-select),
.search-grid :deep(.el-date-editor) {
  width: 100%;
}

.user-id-pair {
  display: flex;
  gap: 5px;
  align-items: center;
  width: 100%;
}

.user-id-colon {
  flex: none;
  line-height: 1;
  color: var(--kb-color-text-regular);
}

.user-option {
  display: flex;
  gap: var(--kb-space-2, 8px);
  align-items: center;
  width: 100%;
}

.user-option__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 700;
  white-space: nowrap;
}

.search-actions {
  display: flex;
  grid-column: 3;
  align-items: center;
  justify-content: flex-end;
  height: 32px;
  margin-bottom: 18px;
}

.search-actions .el-button + .el-button {
  margin-left: 12px;
}

.search-actions .search-isOpen {
  height: 20px;
  padding: 2px;
  font-weight: 400;
}

.table-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 20px;
  overflow: hidden;
}

.table-header {
  display: flex;
  flex: none;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
}

.header-button-lf {
  flex: 1;
  min-width: 0;
}

.header-button-ri {
  display: flex;
  flex: none;
}

.table-header .el-button {
  margin-bottom: 15px;
}

.header-button-ri .el-button + .el-button {
  margin-left: 12px;
}

.table-main :deep(.el-table) {
  flex: 1;
  min-height: 0;
  border-radius: 8px;
}

.table-main :deep(.el-table th.el-table__cell) {
  /* 全局 bootstrap.css 给 .el-table--small 表头锁了 height:36px !important
     （原版小号表头按内容自适应：分组行 30 / 子行 47）⇒ 还原为 auto。 */
  height: auto !important;
  padding: 6px 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--kb-color-text-regular);
  background: var(--kb-color-bg-subtle);
}

.table-main :deep(.el-link) {
  font-size: 12px;
}

.table-main :deep(.el-table th.el-table__cell > .cell) {
  padding: 0 4px;
  font-size: 12px;
  line-height: 1.4;
  white-space: normal;
}

.table-main :deep(.el-table td.el-table__cell) {
  padding: 4px 0;
  font-size: 13px;
}

.table-main :deep(.el-table td.el-table__cell > .cell) {
  padding: 0 4px;
  font-size: 12px;
  line-height: 23px;
  white-space: nowrap;
}

.table-main :deep(.el-table .el-table__row) {
  height: 36px;
}

.table-pager {
  flex: none;
  justify-content: flex-end;
  margin-top: 20px !important;
}

.tag-scope {
  justify-content: center;
  width: 70px;
}

.tag-verb {
  justify-content: center;
  width: 50px;
}

.spec-duration {
  font-family: var(--kb-font-family-mono, monospace);
  font-size: 12px;
  line-height: 23px;
}

.column-picker :deep(.el-table__cell) {
  padding: 2px 0;
}

.clickable :deep(.el-table__row) {
  cursor: pointer;
}

.origin-tag {
  margin-left: 6px;
}

.text-mono {
  font-family: var(--kb-font-family-mono, ui-monospace, monospace);
  font-size: 12px;
}

.text-muted {
  color: var(--el-text-color-secondary);
}

.text-color-secondary {
  color: var(--kb-color-text-secondary);
}

.success {
  color: var(--el-color-success);
}

.danger {
  color: var(--el-color-danger);
}

.kb-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  text-align: center;
}

.kb-empty--compact {
  min-height: 120px;
  padding: 16px;
}

.kb-empty__art {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  margin-bottom: 8px;
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
  border-radius: 9999px;
}

.kb-empty__glyph {
  width: 24px;
  height: 24px;
}

.kb-empty__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
  color: #1f2329;
}
</style>
