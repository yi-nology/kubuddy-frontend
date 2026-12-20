/**
 * Service 详情页的派生数据（原版 ServiceOverviewCard / ServiceDetails /
 * ServiceBackendsTable 三块的口径）。
 *
 * 全部取自 43 双侧实测（2026-12-17，原版 30895 的 DOM）：
 *   · 概览卡：类型徽标（ClusterIP=primary / NodePort=success /
 *     LoadBalancer=warning / ExternalName=info）+ 一句描述 + 就绪徽标
 *     （`{ready} / {total} 就绪`；0 条地址时是 neutral 的「暂无后端地址」）
 *     + 集群 IP / 外部名称 / 集群内 DNS / 选择器 + 提示语 + 「高级配置」折叠。
 *   · 端口表：名称 / 协议 / 服务端口 / 目标端口（命名端口解析出数字时
 *     追加「 → N」并在 tooltip 里说明）/ [节点端口] / [访问：代理 + 访问提示]。
 *   · 后端地址：状态 / 容器组 / IP / 节点 / 端口；全部 / 就绪 / 未就绪三档筛选。
 *
 * 这里只放纯函数（不碰 DOM / 网络），方便单测。
 */

/** Service 类型。 */
export type ServiceType =
  | 'ClusterIP'
  | 'ExternalName'
  | 'LoadBalancer'
  | 'NodePort';

/** 概览卡的类型徽标与描述（原版实测逐字）。 */
const TYPE_META: Record<ServiceType, { desc: string; tone: string }> = {
  ClusterIP: { desc: '仅在集群内部暴露服务', tone: 'primary' },
  ExternalName: { desc: '将服务映射到外部 DNS 名称', tone: 'info' },
  LoadBalancer: { desc: '创建云提供商的负载均衡器', tone: 'warning' },
  NodePort: { desc: '在每个节点上的固定端口暴露服务', tone: 'success' },
};

/** 归一 Service 类型（未知值按 ClusterIP 处理，apiserver 默认值）。 */
export function serviceTypeOf(svc: any): ServiceType {
  const type = String(svc?.spec?.type ?? 'ClusterIP');
  return (type in TYPE_META ? type : 'ClusterIP') as ServiceType;
}

/** 是否 Headless（clusterIP: None）。 */
export function isHeadless(svc: any): boolean {
  return String(svc?.spec?.clusterIP ?? '') === 'None';
}

/** 集群内 DNS：`{name}.{ns}.svc.cluster.local`。 */
export function serviceDnsName(svc: any): string {
  const name = String(svc?.metadata?.name ?? '');
  const ns = String(svc?.metadata?.namespace ?? '');
  if (!name || !ns) return '';
  return `${name}.${ns}.svc.cluster.local`;
}

/** 选择器键值对（按 key 字典序，原版 chip 顺序）。 */
export function selectorEntries(svc: any): { key: string; text: string }[] {
  const selector = svc?.spec?.selector ?? {};
  return Object.keys(selector)
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => ({ key, text: `${key}=${selector[key]}` }));
}

/**
 * 后端地址（原版 ServiceBackendsTable 的行）。
 *
 * 口径取自 endpoints 的 subsets：addresses → 就绪，notReadyAddresses →
 * 未就绪；端口列把该 subset 的端口拼成 `name:port/protocol`（名字为空时只
 * 写 `port/protocol`），多端口用 ` · ` 连接。
 */
export interface ServiceBackendRow {
  /** 该地址所属 subset 的端口串（`http:8080/TCP · ...`）。 */
  ports: string;
  /** 容器组（targetRef.name；没有则空串）。 */
  pod: string;
  /** 容器组跳转用的命名空间（targetRef.namespace）。 */
  podNamespace: string;
  /** 是否就绪。 */
  ready: boolean;
  /** IP。 */
  ip: string;
  /** 所在节点（nodeName）。 */
  node: string;
  /** 状态文案（就绪 / 未就绪）。 */
  statusText: string;
  /** 状态色（kb-status-pill 的 tone）。 */
  tone: string;
}

/** 端口串（`name:port/PROTOCOL`，无名端口省掉前缀）。 */
function portLabel(port: any): string {
  const name = String(port?.name ?? '');
  const num = port?.port ?? '';
  const proto = String(port?.protocol ?? 'TCP');
  return name ? `${name}:${num}/${proto}` : `${num}/${proto}`;
}

/** 后端地址行（就绪在前，未就绪在后；各按 subsets 原序）。 */
export function serviceBackendRows(endpoints: any): ServiceBackendRow[] {
  const subsets = endpoints?.subsets ?? [];
  return subsets.flatMap((subset: any) => {
    const ports = (subset?.ports ?? [])
      .map((one: any) => portLabel(one))
      .join(' · ');
    const ready = (subset?.addresses ?? []).map((addr: any) =>
      backendRow(addr, ports, true),
    );
    const notReady = (subset?.notReadyAddresses ?? []).map((addr: any) =>
      backendRow(addr, ports, false),
    );
    return [...ready, ...notReady];
  });
}

/** 一条后端地址行。 */
function backendRow(
  addr: any,
  ports: string,
  ready: boolean,
): ServiceBackendRow {
  return {
    ip: String(addr?.ip ?? ''),
    node: String(addr?.nodeName ?? ''),
    // 只有 targetRef.kind === Pod 才是容器组（kubelet 之类指向 Node 的显示「-」）。
    pod:
      addr?.targetRef?.kind === 'Pod' ? String(addr.targetRef.name ?? '') : '',
    podNamespace:
      addr?.targetRef?.kind === 'Pod'
        ? String(addr.targetRef.namespace ?? '')
        : '',
    ports,
    ready,
    statusText: ready ? '就绪' : '未就绪',
    tone: ready ? 'success' : 'warning',
  };
}

/** 后端地址三档计数（原版筛选按钮：全部 / 就绪 / 未就绪）。 */
export function backendCounts(rows: ServiceBackendRow[]): {
  all: number;
  notReady: number;
  ready: number;
} {
  const ready = rows.filter((r) => r.ready).length;
  return { all: rows.length, ready, notReady: rows.length - ready };
}

/** 概览卡的端点徽标（原版：0 条地址 ⇒ neutral「暂无后端地址」）。 */
export function endpointBadge(rows: ServiceBackendRow[]): {
  text: string;
  tone: string;
} {
  if (rows.length === 0) return { text: '暂无后端地址', tone: 'neutral' };
  const ready = rows.filter((r) => r.ready).length;
  return {
    text: `${ready} / ${rows.length} 就绪`,
    tone: ready === rows.length ? 'success' : 'warning',
  };
}

/** 概览卡顶部的类型徽标。 */
export function serviceTypeMeta(svc: any): { desc: string; tone: string } {
  return TYPE_META[serviceTypeOf(svc)];
}

/** 概览卡「高级配置」里的 [标签, 值] 序列（按原版顺序，2 列排布）。 */
export function advancedEntries(
  svc: any,
): { label: string; mono?: boolean; value: string }[] {
  const spec = svc?.spec ?? {};
  const type = serviceTypeOf(svc);
  const out: { label: string; mono?: boolean; value: string }[] = [
    { label: '会话亲和', value: String(spec.sessionAffinity ?? 'None') },
  ];
  if (type !== 'ExternalName') {
    out.push({
      label: '内部流量策略',
      value: String(spec.internalTrafficPolicy ?? 'Cluster'),
    });
  }
  if (type === 'NodePort' || type === 'LoadBalancer') {
    out.push({
      label: '外部流量策略',
      value: String(spec.externalTrafficPolicy ?? 'Cluster'),
    });
  }
  if (type !== 'ExternalName') {
    out.push(
      {
        label: 'IP 协议族策略',
        value: String(spec.ipFamilyPolicy ?? 'SingleStack'),
      },
      {
        label: 'IP 协议族',
        value: (spec.ipFamilies ?? []).join(', '),
      },
    );
  }
  if (type === 'LoadBalancer') {
    const externalIPs = (spec.externalIPs ?? []).join(', ');
    const ingress = (svc?.status?.loadBalancer?.ingress ?? [])
      .map((one: any) => one?.ip || one?.hostname || '')
      .filter(Boolean)
      .join(', ');
    out.push(
      {
        label: '分配 NodePort',
        value:
          spec.allocateLoadBalancerNodePorts === false ? '未启用' : '已启用',
      },
      { label: '外部 IP', mono: true, value: externalIPs },
      { label: '负载均衡器入口', mono: true, value: ingress },
    );
  }
  return out;
}

/**
 * 端口表的一行。
 *
 * targetPort 是命名端口时，从 endpoints 的 ports 里按名字解析出数字，
 * 显示成 `http → 8080`，tooltip 文案「命名端口 http 已根据端点解析为 8080」。
 */
export interface ServicePortRow {
  name: string;
  /** 节点端口（没有则 null）。 */
  nodePort: null | number;
  port: number;
  protocol: string;
  /** 目标端口（原始写法，命名端口即名字）。 */
  targetPort: string;
  /** 命名端口解析出的数字（没有则 null）。 */
  targetPortResolved: null | number;
  /** 目标端口的提示（仅命名端口有）。 */
  targetTooltip: string;
  /** 是否展示「节点端口」列（NodePort / LoadBalancer）。 */
  withNodePort: boolean;
}

/** 端点里按端口名解析到的服务端口（targetPort 同名）。 */
function resolveTargetPort(endpoints: any, name: string): null | number {
  if (!name) return null;
  for (const subset of endpoints?.subsets ?? []) {
    for (const port of subset?.ports ?? []) {
      if (String(port?.name ?? '') === name) return Number(port?.port) || null;
    }
  }
  return null;
}

/** 端口表行（原版顺序 = spec.ports 原序）。 */
export function servicePortRows(svc: any, endpoints: any): ServicePortRow[] {
  const type = serviceTypeOf(svc);
  const withNodePort = type === 'NodePort' || type === 'LoadBalancer';
  return (svc?.spec?.ports ?? []).map((port: any) => {
    const rawTarget = port?.targetPort ?? port?.port;
    const isNamed = typeof rawTarget === 'string' && !/^\d+$/.test(rawTarget);
    const resolved = isNamed ? resolveTargetPort(endpoints, rawTarget) : null;
    const targetPort =
      resolved === null || rawTarget === null
        ? String(rawTarget ?? '')
        : String(rawTarget);
    return {
      name: String(port?.name ?? ''),
      protocol: String(port?.protocol ?? 'TCP'),
      port: Number(port?.port ?? 0),
      targetPort,
      targetPortResolved: resolved,
      targetTooltip:
        isNamed && resolved !== null
          ? `命名端口 ${rawTarget} 已根据端点解析为 ${resolved}`
          : '',
      nodePort:
        port?.nodePort === null || port?.nodePort === undefined
          ? null
          : Number(port.nodePort),
      withNodePort,
    };
  });
}

/** 「访问提示」弹层的一行。 */
export interface AccessHintRow {
  /** 标签（如「集群内访问」）。 */
  label: string;
  /** 值（如 `10.43.115.97:80`）。 */
  value: string;
}

/**
 * 「访问提示」弹层的行（原版实测逐字）。
 *
 * 四项按顺序条件出现：
 *   1. 集群内访问：`{clusterIP}:{port}`（Headless 用 `{dns}:{port}`）；
 *   2. `名称空间 {ns} 内的容器组访问`：`{name}:{port}`；
 *   3. 其他名称空间内的容器组访问：`{dns}:{port}`；
 *   4. 从任意节点访问（NodePort / LoadBalancer 且有 nodePort）：
 *      `<任意节点IP>:{nodePort}`。
 */
export function accessHintRows(
  svc: any,
  port: ServicePortRow,
): AccessHintRow[] {
  const name = String(svc?.metadata?.name ?? '');
  const ns = String(svc?.metadata?.namespace ?? '');
  const dns = serviceDnsName(svc);
  const type = serviceTypeOf(svc);
  const headless = isHeadless(svc);
  const clusterIP = String(svc?.spec?.clusterIP ?? '');
  const rows: AccessHintRow[] = [];
  if (type !== 'ExternalName') {
    rows.push(
      {
        label: '集群内访问',
        value: `${headless ? dns : clusterIP}:${port.port}`,
      },
      {
        label: `名称空间 ${ns} 内的容器组访问`,
        value: `${name}:${port.port}`,
      },
      {
        label: '其他名称空间内的容器组访问',
        value: `${dns}:${port.port}`,
      },
    );
  }
  if (
    (type === 'NodePort' || type === 'LoadBalancer') &&
    port.nodePort !== null
  ) {
    rows.push({
      label: '从任意节点访问',
      value: `<任意节点IP>:${port.nodePort}`,
    });
  }
  return rows;
}

/** 选择器为空时的占位文案（原版逐字）。 */
export const NO_SELECTOR_TEXT = '无选择器 —— 后端地址需要手动维护';

/** 无后端地址时的空态文案（原版逐字）。 */
export const NO_BACKEND_TEXT =
  '选择器没有匹配到任何后端，请检查目标容器组的标签与服务选择器。';
