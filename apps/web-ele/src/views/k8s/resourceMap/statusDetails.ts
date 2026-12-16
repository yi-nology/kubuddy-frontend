/**
 * 资源全景图 —— 抽屉「状态」页的 Kind 专属摘要。
 *
 * 对齐原版 `components/status/*`（16 个小组件）：每个 Kind 只挑 3–8 个能直接
 * 判断健康的读数，而不是把 YAML 复读一遍。原版这些组件全是**纯展示**、只吃
 * `node.kubeObject`、不额外发请求 —— 本模块沿用同一约束（好测、无副作用）。
 *
 * 两条硬规则：
 *   1. **对象缺字段不能抛**：集群里什么畸形对象都有，缺 status 是常态 ⇒ 一律降级成「—」。
 *   2. **Secret 只出 key 与长度**：原版明确脱敏；value 只能在 YAML 页看（那里有权限控制）。
 */

/** 一行摘要。 */
export interface StatusRow {
  /** 字段名。 */
  label: string;
  /** 值（多行用 \n）。 */
  value: string;
}

const EMPTY = '—';

/** 安全取数字。 */
function num(value: unknown, fallback = 0): number {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? n : fallback;
}

/** 取字符串，空值统一成占位符。 */
function str(value: unknown): string {
  const s = String(value ?? '').trim();
  return s || EMPTY;
}

/** 数组 → 多行文本（空数组给占位符）。 */
function lines(items: string[]): string {
  const clean = items.filter(Boolean);
  return clean.length > 0 ? clean.join('\n') : EMPTY;
}

/** 时间戳 → 本地可读（缺失给占位符）。 */
function time(value: unknown): string {
  if (!value) return EMPTY;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return str(value);
  return d.toLocaleString('zh-CN', { hour12: false });
}

/** 容器列表（名称 + 镜像）。 */
function containers(spec: any): string[] {
  return [
    ...(Array.isArray(spec?.containers) ? spec.containers : []),
    ...(Array.isArray(spec?.initContainers) ? spec.initContainers : []),
  ].map((c: any) => `${c?.name ?? '?'}  ${c?.image ?? ''}`);
}

/** Pod。 */
function podRows(obj: any): StatusRow[] {
  const status = obj?.status ?? {};
  const statuses: any[] = Array.isArray(status?.containerStatuses)
    ? status.containerStatuses
    : [];
  const restarts = statuses.map(
    (cs: any) => `${cs?.name ?? '?'}: ${num(cs?.restartCount)}`,
  );
  return [
    { label: '阶段', value: str(status?.phase) },
    { label: '所在节点', value: str(obj?.spec?.nodeName) },
    { label: '容器', value: lines(containers(obj?.spec)) },
    { label: '重启次数', value: lines(restarts) },
  ];
}

/** 工作负载（Deployment / StatefulSet / DaemonSet / ReplicaSet）。 */
function workloadRows(kind: string, obj: any): StatusRow[] {
  const status = obj?.status ?? {};
  const spec = obj?.spec ?? {};
  if (kind === 'DaemonSet') {
    return [
      { label: '期望调度', value: str(status?.desiredNumberScheduled) },
      { label: '就绪副本', value: str(status?.numberReady) },
      { label: '可用副本', value: str(status?.numberAvailable) },
      { label: '已更新副本', value: str(status?.updatedNumberScheduled) },
    ];
  }
  const desired = spec?.replicas === undefined ? 1 : num(spec.replicas);
  return [
    { label: '期望副本', value: String(desired) },
    { label: '就绪副本', value: str(status?.readyReplicas ?? 0) },
    { label: '可用副本', value: str(status?.availableReplicas ?? 0) },
    { label: '已更新副本', value: str(status?.updatedReplicas ?? 0) },
  ];
}

/** Job。 */
function jobRows(obj: any): StatusRow[] {
  const status = obj?.status ?? {};
  const spec = obj?.spec ?? {};
  return [
    { label: '开始时间', value: time(status?.startTime) },
    { label: '完成时间', value: time(status?.completionTime) },
    { label: '并行度', value: str(spec?.parallelism ?? 1) },
    {
      label: '成功 / 失败',
      value: `${num(status?.succeeded)} / ${num(status?.failed)}`,
    },
  ];
}

/** CronJob。 */
function cronJobRows(obj: any): StatusRow[] {
  const spec = obj?.spec ?? {};
  const status = obj?.status ?? {};
  const active: any[] = Array.isArray(status?.active) ? status.active : [];
  return [
    { label: '调度', value: str(spec?.schedule) },
    { label: '时区', value: str(spec?.timeZone) },
    { label: '暂停', value: spec?.suspend === true ? '已暂停' : '运行中' },
    { label: '并发策略', value: str(spec?.concurrencyPolicy) },
    {
      label: '最近调度',
      value: status?.lastScheduleTime
        ? time(status.lastScheduleTime)
        : '尚未调度',
    },
    { label: '上次完成', value: time(status?.lastSuccessfulTime) },
    {
      label: '活动 Job',
      value:
        active.length > 0
          ? active.map((a: any) => str(a?.name)).join('\n')
          : EMPTY,
    },
  ];
}

/** Node。 */
function nodeRows(obj: any): StatusRow[] {
  const labels = obj?.metadata?.labels ?? {};
  const roles = Object.keys(labels)
    .filter((k) => k.startsWith('node-role.kubernetes.io/'))
    .map((k) => k.slice('node-role.kubernetes.io/'.length))
    .filter(Boolean);
  const addresses: any[] = Array.isArray(obj?.status?.addresses)
    ? obj.status.addresses
    : [];
  return [
    { label: '角色', value: lines(roles) },
    {
      label: '节点地址',
      value: lines(
        addresses.map((a: any) => `${a?.type ?? ''}: ${a?.address ?? ''}`),
      ),
    },
    {
      label: '容器运行时',
      value: str(obj?.status?.nodeInfo?.containerRuntimeVersion),
    },
    { label: '内核', value: str(obj?.status?.nodeInfo?.kernelVersion) },
  ];
}

/** Service / Endpoints / EndpointSlice。 */
function serviceRows(kind: string, obj: any): StatusRow[] {
  if (kind === 'Endpoints') {
    const subsets: any[] = Array.isArray(obj?.subsets) ? obj.subsets : [];
    const addrs = subsets.flatMap((s: any) =>
      (Array.isArray(s?.addresses) ? s.addresses : []).map(
        (a: any) =>
          `${a?.ip ?? ''}:${(s?.ports ?? []).map((p: any) => p?.port).join(',')}`,
      ),
    );
    return [
      { label: '端点子集', value: String(subsets.length) },
      { label: '端点地址', value: lines(addrs) },
    ];
  }
  if (kind === 'EndpointSlice') {
    const endpoints: any[] = Array.isArray(obj?.endpoints) ? obj.endpoints : [];
    return [
      { label: '端点数量', value: String(endpoints.length) },
      {
        label: '端点地址',
        value: lines(
          endpoints.flatMap((e: any) =>
            Array.isArray(e?.addresses) ? e.addresses : [],
          ),
        ),
      },
    ];
  }
  const spec = obj?.spec ?? {};
  const ports: any[] = Array.isArray(spec?.ports) ? spec.ports : [];
  const lb: any[] = Array.isArray(obj?.status?.loadBalancer?.ingress)
    ? obj.status.loadBalancer.ingress
    : [];
  return [
    {
      label: '端口',
      value: lines(
        ports.map((p: any) => {
          const target = p?.targetPort ?? p?.port;
          const proto = p?.protocol ?? 'TCP';
          return `${p?.port} → ${target}/${proto}`;
        }),
      ),
    },
    { label: '类型', value: str(spec?.type ?? 'ClusterIP') },
    {
      label: 'ClusterIP',
      value: spec?.clusterIP === 'None' ? 'Headless' : str(spec?.clusterIP),
    },
    {
      label: '外部地址',
      value: lines(lb.map((i: any) => str(i?.ip ?? i?.hostname))),
    },
  ];
}

/** PVC。 */
function pvcRows(obj: any): StatusRow[] {
  const spec = obj?.spec ?? {};
  const status = obj?.status ?? {};
  return [
    { label: '状态', value: str(status?.phase) },
    {
      label: '访问模式',
      value: lines((spec?.accessModes ?? []).map(String)),
    },
    { label: '请求容量', value: str(spec?.resources?.requests?.storage) },
    { label: '实际容量', value: str(status?.capacity?.storage) },
    { label: '存储类', value: str(spec?.storageClassName) },
  ];
}

/** Ingress。 */
function ingressRows(obj: any): StatusRow[] {
  const lb: any[] = Array.isArray(obj?.status?.loadBalancer?.ingress)
    ? obj.status.loadBalancer.ingress
    : [];
  const hosts: string[] = [
    ...(Array.isArray(obj?.spec?.rules) ? obj.spec.rules : []).map(
      (r: any) => r?.host,
    ),
    ...(Array.isArray(obj?.spec?.tls) ? obj.spec.tls : []).flatMap(
      (t: any) => t?.hosts ?? [],
    ),
  ].filter(Boolean);
  return [
    {
      label: '访问入口',
      value:
        lb.length > 0
          ? lines(lb.map((i: any) => str(i?.ip ?? i?.hostname)))
          : '尚未分配',
    },
    { label: '主机', value: lines(hosts) },
    { label: 'IngressClass', value: str(obj?.spec?.ingressClassName) },
  ];
}

/** HPA。 */
function hpaRows(obj: any): StatusRow[] {
  const spec = obj?.spec ?? {};
  const status = obj?.status ?? {};
  const metrics: any[] = Array.isArray(spec?.metrics) ? spec.metrics : [];
  return [
    { label: '最小副本', value: str(spec?.minReplicas ?? 1) },
    { label: '最大副本', value: str(spec?.maxReplicas) },
    { label: '当前副本', value: str(status?.currentReplicas ?? 0) },
    {
      label: '目标',
      value: `${str(spec?.scaleTargetRef?.kind)} / ${str(spec?.scaleTargetRef?.name)}`,
    },
    {
      label: '指标',
      value: lines(
        metrics.map((m: any) => {
          const type = m?.type ?? '';
          const src = m?.resource ?? m?.pods ?? m?.object ?? m?.external ?? {};
          const name =
            src?.name ?? src?.metric?.name ?? src?.describedObject?.name ?? '';
          const target =
            src?.target?.averageUtilization ?? src?.target?.value ?? '';
          return `${type} ${name} 目标 ${target}`;
        }),
      ),
    },
  ];
}

/** Gateway API 家族。 */
function gatewayRows(kind: string, obj: any): StatusRow[] {
  const spec = obj?.spec ?? {};
  const status = obj?.status ?? {};
  if (kind === 'GatewayClass') {
    return [
      { label: '控制器', value: str(spec?.controllerName) },
      { label: '接受状态', value: str(status?.conditions?.[0]?.status) },
    ];
  }
  if (kind === 'Gateway') {
    const listeners: any[] = Array.isArray(spec?.listeners)
      ? spec.listeners
      : [];
    const addrs: any[] = Array.isArray(status?.addresses)
      ? status.addresses
      : [];
    return [
      { label: 'GatewayClass', value: str(spec?.gatewayClassName) },
      { label: '监听器', value: String(listeners.length) },
      { label: '地址', value: lines(addrs.map((a: any) => str(a?.value))) },
    ];
  }
  // HTTPRoute / GRPCRoute / TCPRoute…
  const parents: any[] = Array.isArray(spec?.parentRefs) ? spec.parentRefs : [];
  const hosts: string[] = Array.isArray(spec?.hostnames) ? spec.hostnames : [];
  return [
    {
      label: '父网关',
      value: lines(
        parents.map((p: any) => `${p?.kind ?? 'Gateway'}/${p?.name ?? ''}`),
      ),
    },
    { label: '主机', value: lines(hosts) },
  ];
}

/** Role / RoleBinding / ClusterRole / ClusterRoleBinding。 */
function roleRows(kind: string, obj: any): StatusRow[] {
  if (kind === 'RoleBinding' || kind === 'ClusterRoleBinding') {
    const subjects: any[] = Array.isArray(obj?.subjects) ? obj.subjects : [];
    return [
      {
        label: '角色',
        value: `${str(obj?.roleRef?.kind)} / ${str(obj?.roleRef?.name)}`,
      },
      {
        label: 'Subjects',
        value: lines(
          subjects.map(
            (s: any) =>
              `${s?.kind ?? ''} ${s?.namespace ? `${s.namespace}/` : ''}${s?.name ?? ''}`,
          ),
        ),
      },
    ];
  }
  const rules: any[] = Array.isArray(obj?.rules) ? obj.rules : [];
  return [
    { label: '规则数', value: String(rules.length) },
    {
      label: '授权',
      value: lines(
        rules.slice(0, 12).map((r: any) => {
          const verbs = (r?.verbs ?? []).join(',');
          const res = (r?.resources ?? ['*']).join(',');
          return `${verbs} · ${res}`;
        }),
      ),
    },
  ];
}

/** ResourceQuota。 */
function quotaRows(obj: any): StatusRow[] {
  const hard = obj?.status?.hard ?? obj?.spec?.hard ?? {};
  const used = obj?.status?.used ?? {};
  const keys = Object.keys(hard);
  return [
    {
      label: '资源（已用 / 上限）',
      value: lines(
        keys.map((k) => `${k}: ${used?.[k] ?? '0'} / ${hard?.[k] ?? '—'}`),
      ),
    },
  ];
}

/** ConfigMap / Secret（Secret 只出长度，绝不出值）。 */
function configRows(kind: string, obj: any): StatusRow[] {
  const data = obj?.data ?? {};
  const binary = obj?.binaryData ?? {};
  const keys = Object.keys(data);
  const binaryKeys = Object.keys(binary);
  const lengthRows = keys.map(
    (k) => `${k}（${String(data[k] ?? '').length} 字符）`,
  );
  const rows: StatusRow[] = [
    {
      label: kind === 'Secret' ? '数据项（已脱敏，仅长度）' : '数据项',
      value: lines([...lengthRows, ...binaryKeys.map((k) => `${k}（二进制）`)]),
    },
  ];
  if (kind === 'Secret') {
    rows.push({ label: '类型', value: str(obj?.type) });
  }
  return rows;
}

/**
 * Kind → 摘要行。
 *
 * 未知 Kind 返回空数组：由调用方渲染「该资源类型暂未提供专属摘要，请查看 YAML」
 * （对齐原版 GenericStatus 的口径，不留白也不假装有内容）。
 */
export function statusDetails(kind: string, obj: any): StatusRow[] {
  switch (kind) {
    case 'ClusterRole':
    case 'ClusterRoleBinding':
    case 'Role':
    case 'RoleBinding': {
      return roleRows(kind, obj);
    }
    case 'ConfigMap':
    case 'Secret': {
      return configRows(kind, obj);
    }
    case 'CronJob': {
      return cronJobRows(obj);
    }
    case 'DaemonSet':
    case 'Deployment':
    case 'ReplicaSet':
    case 'StatefulSet': {
      return workloadRows(kind, obj);
    }
    case 'Endpoints':
    case 'EndpointSlice':
    case 'Service': {
      return serviceRows(kind, obj);
    }
    case 'Gateway':
    case 'GatewayClass':
    case 'GRPCRoute':
    case 'HTTPRoute': {
      return gatewayRows(kind, obj);
    }
    case 'HorizontalPodAutoscaler': {
      return hpaRows(obj);
    }
    case 'Ingress': {
      return ingressRows(obj);
    }
    case 'Job': {
      return jobRows(obj);
    }
    case 'Node': {
      return nodeRows(obj);
    }
    case 'PersistentVolumeClaim': {
      return pvcRows(obj);
    }
    case 'Pod': {
      return podRows(obj);
    }
    case 'ResourceQuota': {
      return quotaRows(obj);
    }
    default: {
      return [];
    }
  }
}

/** 无专属摘要时的统一提示（对齐原版 GenericStatus）。 */
export const GENERIC_HINT = '该资源类型暂未提供专属摘要，请查看 YAML';
