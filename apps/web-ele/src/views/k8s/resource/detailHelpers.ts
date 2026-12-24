/**
 * 资源详情页的纯函数层：路由解析 / 页签 / YAML / 结构化区块 / 删除参数。
 *
 * 原版口径（kuboard v4.3.7.1 前端 bundle 实证，非推测）：
 *  · 页签集合 = ['detail','yaml','relation']，网络类资源另有 'network'
 *    （K8sPageFormView-CPmXjxrf.js：
 *     `const o = ["detail","yaml","relation"]; ea(apiGroup,resource) && o.push("network")`）；
 *  · 页签落在 URL 参数 **kb-tab-name** 上，切换走 router.replace
 *    （同文件 `watch(() => route.query['kb-tab-name'], …)`）；
 *  · 文案布局 = layout.objectViewTabs = {detail:'详情', network:'网络', yaml:'YAML', relation:'关联资源'}
 *    （index-BKoGh5c-.js 语言包；en 侧 = {detail:'Detail', yaml:'YAML', relation:'Related'}）；
 *  · YAML 视图 = `js-yaml.dump(object,{indent:2})` 的**只读**编辑器
 *    （CodeEditor modelValue language="yaml" readonly height="calc(100vh - 360px)"）；
 *  · 删除弹窗把 GracePeriod / 波及策略放在 **query 参数**上：
 *    `{...params, propagationPolicy, gracePeriodSeconds}`（HandleDeleteDialog 的 ok()）。
 */
import { parse, stringify } from 'yaml';

/**
 * 详情页页签集合（原版同序）。
 *
 * ⚠️ 原版是**动态**的：K8sPageFormView-CPmXjxrf.js 里
 *   const o = ["detail","yaml","relation"]; ea(apiGroup,resource) && o.push("network")
 * ⇒ **网络页签插在 YAML 之前**（渲染顺序：详情 / 网络 / YAML / 关联资源），
 * 而不是排在最后。
 *
 * 原版 ea() 的判定（networkRelations-Dd_Y-wb-.js 逐字）：
 *   apiGroup === "apps" && ["deployments","statefulsets","daemonsets"].includes(resource)
 * ⇒ 只有 Deployment / StatefulSet / DaemonSet 三种工作负载有网络页签。
 *
 * 本仓把三态页签抽成常量后，network 页签按原版顺序插在 yaml 之前。
 */
export const DETAIL_TABS = ['detail', 'network', 'yaml', 'relation'] as const;

export type DetailTab = (typeof DETAIL_TABS)[number];

/** 页签文案（原版 layout.objectViewTabs 的 zh 值）。 */
export const DETAIL_TAB_LABELS: Record<DetailTab, string> = {
  detail: '详情',
  network: '网络',
  relation: '关联资源',
  yaml: 'YAML',
};

/** 原版 network 页签适用的资源（原版 networkRelations.js 的 w 数组）。 */
const NETWORK_TAB_RESOURCES = new Set([
  'daemonsets',
  'deployments',
  'statefulsets',
]);

/**
 * 该对象是否有「网络」页签（原版 ea() 的逐字判定）。
 *
 * 原版逐字：apiGroup 必须是 'apps'，resource 必须是三种工作负载之一。
 */
export function hasNetworkTab(apiGroup: string, resource: string): boolean {
  if (apiGroup !== 'apps') return false;
  return NETWORK_TAB_RESOURCES.has(resource);
}

/**
 * 该对象的页签列表（按原版顺序，network 插在 yaml 前）。
 *
 * @param apiGroup 资源组（空串 = core 组 /api/v1）。
 * @param resource 资源复数名。
 */
export function detailTabsOf(apiGroup: string, resource: string): DetailTab[] {
  const tabs: DetailTab[] = ['detail'];
  if (hasNetworkTab(apiGroup, resource)) tabs.push('network');
  tabs.push('yaml', 'relation');
  return tabs;
}

/** 删除时可选的波及策略（原版 PropagationPolicyEnumWrapper 的三个值）。 */
export const PROPAGATION_POLICIES = [
  'Background',
  'Foreground',
  'Orphan',
] as const;

export type PropagationPolicy = (typeof PROPAGATION_POLICIES)[number];

/** 路由解析结果。 */
export interface DetailTarget {
  /** 空串 = core 组（/api/v1）。 */
  apiGroup: string;
  clusterId: string;
  /** 对象名（/edit 结尾的路由已剥掉）。 */
  name: string;
  /** 集群级资源为空串。 */
  namespace: string;
  resource: string;
  version: string;
}

/**
 * 把 URL 里的页签值收敛成三态之一。
 *
 * 原版只认 ['detail','yaml','relation']（+ network），其余一律回落到 detail；
 * 同样忽略未知值，避免 `?kb-tab-name=xxx` 把页面渲染成空白。
 */
export function resolveDetailTab(raw: unknown): DetailTab {
  const text = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw ?? '');
  return (DETAIL_TABS as readonly string[]).includes(text)
    ? (text as DetailTab)
    : 'detail';
}

/**
 * 从路由反解对象定位信息。
 *
 * 路径形态（后端菜单动态生成，biz/service/menu.go）：
 *   /k8s/:clusterId/{api|apiGroup}/:version[/namespaces/:namespace]/:resource/:name[/edit]
 *
 * `params` 优先（vue-router 已解析的不再重复拆字符串），缺失时按路径段兜底。
 */
export function parseDetailTarget(
  path: string,
  params: Record<string, string> = {},
): DetailTarget {
  const segs = path.split('/').filter(Boolean);
  const rest = segs[0] === 'k8s' ? segs.slice(1) : segs;
  const clusterId = params.clusterId || rest[0] || '';
  const groupSeg = params.group || rest[1] || 'api';
  const apiGroup = groupSeg === 'api' ? '' : groupSeg;
  const version = params.version || rest[2] || 'v1';
  let tail = rest.slice(3);
  let namespace = params.namespace || '';
  if (tail[0] === 'namespaces') {
    if (!namespace) namespace = tail[1] ?? '';
    tail = tail.slice(2);
  }
  // /edit 后缀不是对象名的一部分。
  if (tail.at(-1) === 'edit') tail = tail.slice(0, -1);
  const resource = params.resource || tail[0] || '';
  const name = params.name || tail[1] || '';
  return { apiGroup, clusterId, name, namespace, resource, version };
}

/** 对象在 apiserver 里的路径（不含 /k8s-api 前缀），GET / DELETE 共用。 */
export function objectApiPath(target: DetailTarget): string {
  const { apiGroup, name, namespace, resource, version } = target;
  if (!resource || !name) return '';
  const base = apiGroup
    ? `/apis/${apiGroup}/${version || 'v1'}`
    : `/api/${version || 'v1'}`;
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `${base}${ns}/${resource}/${encodeURIComponent(name)}`;
}

/** 对象的 apiVersion（core 组是纯版本号）。 */
export function apiVersionOf(target: DetailTarget): string {
  return target.apiGroup
    ? `${target.apiGroup}/${target.version}`
    : target.version;
}

/**
 * 对象 ⇒ YAML 文本（详情页 YAML 页签 / 编辑 YAML 弹窗 / 副本集 YAML 共用）。
 *
 * 原版口径（2026-12-17 43 双侧实测，Deployment kubuddy-service / Pod kb-chartrepo）：
 *  - 先剔除顶层 status 与 metadata.managedFields，再 dump（只保留 kind/apiVersion/metadata/spec 等可编辑面）；
 *  - dump 风格 = yaml 库 stringify(obj, { indent: 2, lineWidth: 0 })，与原版逐字节一致。
 * 不修改传入对象（浅拷贝顶层与 metadata 后再删）。
 */
export function objectYaml(obj: unknown): string {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return '';
  try {
    const source = obj as Record<string, any>;
    const cleaned: Record<string, any> = { ...source };
    delete cleaned.status;
    if (
      cleaned.metadata &&
      typeof cleaned.metadata === 'object' &&
      !Array.isArray(cleaned.metadata)
    ) {
      cleaned.metadata = { ...cleaned.metadata };
      delete cleaned.metadata.managedFields;
    }
    return stringify(cleaned, { indent: 2, lineWidth: 0 });
  } catch {
    try {
      return JSON.stringify(obj, null, 2);
    } catch {
      return '';
    }
  }
}

/**
 * YAML 文本 ⇒ 对象（编辑 YAML 后回写 apiserver 用）。
 *
 * 解析失败返回 null（调用方提示「YAML 解析失败」，不写回）。
 */
export function parseYamlObject(text: string): any | null {
  try {
    const parsed = parse(text);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 元信息的「更多细节」行（原版 K8sMetadata 的 tech-grid）。
 *
 * 原版逐字：uid / resourceVersion / generation 三项；
 * 本仓额外保留 API 版本（原版的类型行只展示 kind + resource）。
 */
export function metaTechRows(obj: any): { label: string; value: string }[] {
  const meta = obj?.metadata ?? {};
  const rows: { label: string; value: string }[] = [];
  if (meta.uid) {
    rows.push({ label: 'UID', value: String(meta.uid) });
  }
  if (meta.resourceVersion) {
    rows.push({ label: '资源版本', value: String(meta.resourceVersion) });
  }
  if (meta.generation !== undefined) {
    rows.push({ label: '代数', value: String(meta.generation) });
  }
  if (obj?.apiVersion) {
    rows.push({ label: 'API 版本', value: String(obj.apiVersion) });
  }
  return rows;
}

/**
 * 标签 / 注解的键值对（原版 K8sMetadata 的 kv 块）。
 *
 * 原版默认只显示前 3 条，超过时给「展开全部 N 项」。
 */
export function metaKvEntries(
  obj: any,
  field: 'annotations' | 'labels',
): { key: string; value: string }[] {
  const source = obj?.metadata?.[field] ?? {};
  return Object.entries(source).map(([key, value]) => ({
    key,
    value: String(value ?? ''),
  }));
}

/**
 * finalizers（原版 K8sMetadata 的 finalizers 标签组）。
 *
 * 只有非空时才渲染（原版 `metadata.finalizers?.length` 判定）。
 */
export function metaFinalizers(obj: any): string[] {
  const list = obj?.metadata?.finalizers;
  return Array.isArray(list) ? list.map(String) : [];
}

/** 容器行（spec.containers + initContainers + ephemeralContainers）。 */
export interface ContainerRow {
  /** 名称。 */
  name: string;
  /** 镜像。 */
  image: string;
  /** 类别：主容器 / 初始化容器 / 临时容器。 */
  category: string;
  /** 端口（已格式化成 80/TCP,443/TCP）。 */
  ports: string;
  /** 就绪：主容器取 status.containerStatuses，其余取 *Statuses 同理，未知给 -。 */
  ready: string;
  /** 重启次数。 */
  restartCount: number;
}

/** 从状态列表里按容器名取就绪与重启次数。 */
function statusOf(
  statuses: any[] | undefined,
  name: string,
): { ready: string; restartCount: number } {
  const hit = (statuses ?? []).find((s) => s?.name === name);
  if (!hit) return { ready: '-', restartCount: 0 };
  return {
    ready: readyTextOf(hit.ready),
    restartCount: Number(hit.restartCount ?? 0),
  };
}

/** 就绪文案：未上报 ⇒ '-'，上报为真 ⇒ '是'，上报为假 ⇒ '否'。
 *
 * 注：不写成嵌套三元 —— oxfmt 会抹掉括号，而 eslint 的 unicorn/no-nested-ternary
 * 又要求括号 ⇒ 两个工具互相打架，只能拆成函数。
 */
function readyTextOf(ready: unknown): string {
  if (ready === undefined) return '-';
  return ready ? '是' : '否';
}

/** 结构化区块：容器表。 */
export function containerRows(obj: any): ContainerRow[] {
  const spec = obj?.spec ?? {};
  const status = obj?.status ?? {};
  const groups: [string, any[] | undefined, any[] | undefined][] = [
    ['主容器', spec.containers, status.containerStatuses],
    ['初始化容器', spec.initContainers, status.initContainerStatuses],
    ['临时容器', spec.ephemeralContainers, status.ephemeralContainerStatuses],
  ];
  const out: ContainerRow[] = [];
  for (const [category, list, statuses] of groups) {
    for (const c of list ?? []) {
      const ports = (c?.ports ?? [])
        .map((p: any) =>
          p?.containerPort === undefined
            ? ''
            : `${p.containerPort}${p.protocol ? `/${p.protocol}` : ''}`,
        )
        .filter(Boolean)
        .join(',');
      const st = statusOf(statuses, String(c?.name ?? ''));
      out.push({
        category,
        image: String(c?.image ?? ''),
        name: String(c?.name ?? ''),
        ports,
        ready: st.ready,
        restartCount: st.restartCount,
      });
    }
  }
  return out;
}

/** 状态条件行。 */
export interface ConditionRow {
  lastTransitionTime: string;
  message: string;
  reason: string;
  status: string;
  type: string;
}

/** 结构化区块：状态条件表（status.conditions）。 */
export function conditionRows(obj: any): ConditionRow[] {
  return (obj?.status?.conditions ?? []).map((c: any) => ({
    lastTransitionTime: String(c?.lastTransitionTime ?? ''),
    message: String(c?.message ?? ''),
    reason: String(c?.reason ?? ''),
    status: String(c?.status ?? ''),
    type: String(c?.type ?? ''),
  }));
}

/** 卷行（spec.volumes：名称 + 类型）。 */
export function volumeRows(obj: any): { name: string; type: string }[] {
  return (obj?.spec?.volumes ?? []).map((v: any) => {
    const key = Object.keys(v ?? {}).find((k) => k !== 'name');
    return { name: String(v?.name ?? ''), type: key ?? '' };
  });
}

/** 归属引用（metadata.ownerReferences，原版只展示首个 controller）。 */
export interface OwnerRef {
  apiVersion: string;
  controller?: boolean;
  kind: string;
  name: string;
  uid: string;
}

/** 取 ownerReferences；controller=true 的排在最前（原版「查看归属的」取它）。 */
export function ownerRefs(obj: any): OwnerRef[] {
  const list: OwnerRef[] = (obj?.metadata?.ownerReferences ?? []).map(
    (o: any) => ({
      apiVersion: String(o?.apiVersion ?? ''),
      controller: o?.controller === true,
      kind: String(o?.kind ?? ''),
      name: String(o?.name ?? ''),
      uid: String(o?.uid ?? ''),
    }),
  );
  return [...list].toSorted(
    (a, b) => Number(b.controller === true) - Number(a.controller === true),
  );
}

/**
 * kind ⇒ 复数 resource 名（apiserver 路由用）。
 *
 * 规则按英文复数词形覆盖 K8s 内置 kind：
 *  · 辅音 + y 结尾 ⇒ y 变 ies（NetworkPolicy→networkpolicies、
 *    PodSecurityPolicy→podsecuritypolicies、CSIStorageCapacity→csistoragecapacities）；
 *    元音 + y（Gateway）仍 +s ⇒ gateways；
 *  · 以 s/x/ch/sh 结尾 ⇒ +es（Ingress→ingresses、Class→classes）；
 *  · 其余 ⇒ +s（ReplicaSet→replicasets、Job→jobs）。
 * Endpoints 本身已是复数，原样返回。
 */
export function kindToResource(kind: string): string {
  const k = kind ?? '';
  if (!k) return '';
  if (k === 'Endpoints') return 'endpoints';
  // cspell:ignore aeiou
  if (/[^aeiou]y$/i.test(k)) return `${k.toLowerCase().slice(0, -1)}ies`;
  if (/(ch|sh|ss|x|s)$/i.test(k)) return `${k.toLowerCase()}es`;
  return `${k.toLowerCase()}s`;
}

/**
 * 归属对象的 apiserver 路径（不含 /k8s-api 前缀）。
 *
 * namespace 由调用方给：归属链只在同命名空间内常见（Pod → ReplicaSet → Deployment），
 * 集群级归属（如被 Node 引用）拿不到命名空间时传空串。
 */
export function ownerApiPath(owner: OwnerRef, namespace: string): string {
  const [group = '', version = 'v1'] = owner.apiVersion.split('/', 2);
  const apiGroup = owner.apiVersion.includes('/') ? group : '';
  const ver = owner.apiVersion.includes('/') ? version : group || 'v1';
  const resource = kindToResource(owner.kind);
  if (!resource || !owner.name) return '';
  const base = apiGroup ? `/apis/${apiGroup}/${ver}` : `/api/${ver}`;
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `${base}${ns}/${resource}/${owner.name}`;
}

/**
 * 归属对象的路由（族 B 形态；信息不全返回 null）。
 *
 * 后端 menu.go 对 namespaced 资源的详情路由固定带 `/namespaces/:namespace` 段
 * （`/k8s/:clusterId/:group/:version/namespaces/:namespace/:resource/:name`）；
 * 调用方需把当前对象所在 namespace 传进来（集群级资源传空串）。
 */
export function ownerDetailRoute(
  clusterId: string,
  owner: OwnerRef,
  namespace = '',
): null | string {
  const [group = '', version = 'v1'] = owner.apiVersion.split('/', 2);
  const apiGroup = owner.apiVersion.includes('/') ? group : '';
  const ver = owner.apiVersion.includes('/') ? version : group || 'v1';
  const resource = kindToResource(owner.kind);
  if (!clusterId || !resource || !owner.name) return null;
  const groupSeg = apiGroup || 'api';
  const ns = namespace ? `/namespaces/${encodeURIComponent(namespace)}` : '';
  return `/k8s/${clusterId}/${groupSeg}/${ver}${ns}/${resource}/${owner.name}`;
}

/**
 * 事件查询路径（列表 + fieldSelector）。
 *
 * 原版详情页头部用 regarding-uid/regarding-name 拉事件；这里等价地按
 * involvedObject.uid 精确命中，只有对象没有 uid 时才退回 name+kind。
 */
export function eventsPath(target: DetailTarget, obj: any): string {
  const ns = target.namespace
    ? `/api/v1/namespaces/${target.namespace}/events`
    : '/api/v1/events';
  const uid = String(obj?.metadata?.uid ?? '');
  const name = String(obj?.metadata?.name ?? target.name);
  const kind = String(obj?.kind ?? '');
  const selector = uid
    ? `involvedObject.uid=${uid}`
    : [`involvedObject.name=${name}`, kind && `involvedObject.kind=${kind}`]
        .filter(Boolean)
        .join(',');
  return `${ns}?fieldSelector=${encodeURIComponent(selector)}`;
}

/** 事件表行。 */
export interface EventRow {
  count: number;
  lastSeen: string;
  message: string;
  reason: string;
  source: string;
  type: string;
}

/**
 * 事件列表 ⇒ 表格行（按最近发生时间倒序，与原版事件列表一致）。
 */
export function eventRows(events: any[]): EventRow[] {
  const rows: EventRow[] = (events ?? []).map((e: any) => ({
    count: Number(e?.count ?? 1),
    lastSeen: String(
      e?.lastTimestamp ??
        e?.eventTime ??
        e?.metadata?.creationTimestamp ??
        e?.firstTimestamp ??
        '',
    ),
    message: String(e?.message ?? ''),
    reason: String(e?.reason ?? ''),
    source: String(
      e?.reportingComponent ||
        e?.source?.component ||
        e?.source?.host ||
        e?.reportingInstance ||
        '',
    ),
    type: String(e?.type ?? ''),
  }));
  return rows.toSorted((a, b) => (a.lastSeen < b.lastSeen ? 1 : -1));
}

/** 删除参数（原版只把非默认值放进 query）。 */
export function deleteOptionsQuery(options: {
  gracePeriodSeconds?: number;
  propagationPolicy?: string;
}): Record<string, string> {
  const query: Record<string, string> = {};
  const grace = Number(options.gracePeriodSeconds ?? 0);
  if (Number.isFinite(grace) && grace > 0) {
    query.gracePeriodSeconds = String(Math.trunc(grace));
  }
  const policy = String(options.propagationPolicy ?? '');
  if ((PROPAGATION_POLICIES as readonly string[]).includes(policy)) {
    query.propagationPolicy = policy;
  }
  return query;
}
