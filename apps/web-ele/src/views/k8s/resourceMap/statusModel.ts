/**
 * 资源全景图 —— 详情抽屉「状态」页的数据模型。
 *
 * 逐项对照原版 v4.3.7.1 的 `components/status/*`（PodStatus / WorkloadStatus /
 * JobStatus / CronJobStatus / NodeStatus / ServiceStatus / PvcStatus /
 * IngressStatus / HpaStatus / GatewayStatus / RoleStatus / QuotaStatus /
 * ConfigStorageStatus / GenericStatus）：字段、枚举、表头全部与原版一致。
 *
 * 纯函数、零副作用、对畸形对象不抛（缺字段降级成占位符）。
 */

/** Element Plus 标签类型。 */
export type TagType = 'danger' | 'info' | 'primary' | 'success' | 'warning';

/** 描述项渲染方式。 */
export type DescKind = 'mono' | 'muted' | 'tag' | 'tags' | 'text';

/** 描述项。 */
export interface DescItem {
  kind?: DescKind;
  label: string;
  span?: number;
  tagType?: TagType;
  tags?: string[];
  value?: string;
}

/** 表格列渲染方式。 */
export type ColumnKind =
  | 'boolTag'
  | 'checkTag'
  | 'condStatus'
  | 'mono'
  | 'tag'
  | 'tags'
  | 'text'
  | 'truncate';

/** 表格列。 */
export interface TableColumn {
  isTooltip?: boolean;
  key: string;
  kind?: ColumnKind;
  label: string;
  minWidth?: string;
  tagType?: TagType;
  width?: string;
}

/** 状态页内容块。 */
export type StatusBlock =
  | { column: number; items: DescItem[]; kind: 'desc'; title?: string }
  | {
      columns: TableColumn[];
      kind: 'table';
      rows: Record<string, any>[];
      title?: string;
    }
  | { kind: 'alert'; text: string; type?: 'warning' }
  | { kind: 'empty'; text: string }
  | { kind: 'footer'; text: string }
  | { kind: 'heading'; text: string };

const EMPTY = '-';

function asObj(v: any): any {
  return v && typeof v === 'object' ? v : {};
}

function str(v: unknown): string {
  const s = String(v ?? '').trim();
  return s || EMPTY;
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v ?? fallback);
  return Number.isFinite(n) ? n : fallback;
}

function arr<T = any>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

/** 原版统一的 Conditions 表（四列）。 */
function conditionsTable(
  conditions: unknown,
  typeMinWidth = '160',
): null | StatusBlock {
  const rows = arr(conditions);
  if (rows.length === 0) return null;
  return {
    columns: [
      {
        key: 'type',
        label: 'Type',
        minWidth: typeMinWidth,
        isTooltip: false,
      },
      { key: 'status', kind: 'condStatus', label: 'Status', width: '100' },
      { key: 'reason', isTooltip: true, label: 'Reason', minWidth: '160' },
      { key: 'message', isTooltip: true, label: 'Message', minWidth: '220' },
    ],
    kind: 'table',
    rows: rows.map((c: any) => ({
      message: c?.message ?? '',
      reason: c?.reason ?? '',
      status: c?.status ?? '',
      type: c?.type ?? '',
    })),
    title: 'Conditions',
  };
}

/* ------------------------------ Pod ------------------------------ */

function podModel(obj: any): StatusBlock[] {
  const status = asObj(obj.status);
  const phase = String(status.phase || 'Unknown');
  const phaseKey = phase.toLowerCase();
  const phaseType: TagType = [
    'active',
    'available',
    'bound',
    'ready',
    'running',
  ].includes(phaseKey)
    ? 'success'
    : ['pending', 'terminating'].includes(phaseKey)
      ? 'warning'
      : ['error', 'failed', 'lost'].includes(phaseKey)
        ? 'danger'
        : 'info';
  const statuses = arr<any>(status.containerStatuses);
  const containers = statuses.map((t: any) => {
    const st = asObj(t?.state);
    const state = st.running
      ? `Running (started ${st.running.startedAt || '-'})`
      : st.waiting
        ? `Waiting (${st.waiting.reason || ''})`
        : st.terminated
          ? `Terminated (${st.terminated.reason || ''}, exit=${st.terminated.exitCode})`
          : 'Unknown';
    return {
      image: t?.image ?? '',
      name: t?.name ?? '',
      ready: t?.ready === true,
      restartCount: num(t?.restartCount),
      state,
    };
  });
  const restarts = statuses.reduce(
    (sum: number, t: any) => sum + num(t?.restartCount),
    0,
  );
  const blocks: StatusBlock[] = [
    {
      column: 2,
      items: [
        {
          kind: 'tag',
          label: 'Phase',
          tagType: phaseType,
          value: phase,
        },
        { label: 'Pod IP', value: str(status.podIP || EMPTY) },
        {
          kind: 'mono',
          label: '所在节点',
          span: 2,
          value: str(obj?.spec?.nodeName || EMPTY),
        },
        {
          kind: 'tag',
          label: 'QoS Class',
          tagType: 'info',
          value: str(status.qosClass || EMPTY),
        },
        { label: '重启次数', value: String(restarts) },
      ],
      kind: 'desc',
      title: 'Pod 状态',
    },
  ];
  if (containers.length > 0) {
    blocks.push({
      columns: [
        { key: 'name', label: 'Name' },
        { key: 'ready', kind: 'boolTag', label: 'Ready', width: '80' },
        { key: 'restartCount', label: 'Restarts', width: '80' },
        { isTooltip: true, key: 'image', label: 'Image' },
        { key: 'state', kind: 'mono', label: 'State', minWidth: '180' },
      ],
      kind: 'table',
      rows: containers,
      title: '容器',
    });
  }
  const cond = conditionsTable(status.conditions);
  if (cond) blocks.push(cond);
  return blocks;
}

/* --------------------------- Workload ---------------------------- */

function workloadModel(obj: any): StatusBlock[] {
  const spec = asObj(obj.spec);
  const status = asObj(obj.status);
  const desired =
    spec.replicas === undefined ? spec.desiredNumberScheduled : spec.replicas;
  const ready =
    status.readyReplicas === undefined
      ? status.numberReady
      : status.readyReplicas;
  const items: DescItem[] = [
    {
      label: '期望副本',
      value: desired === undefined ? EMPTY : String(desired),
    },
    { label: '就绪副本', value: ready === undefined ? EMPTY : String(ready) },
    {
      label: '可用副本',
      value:
        status.availableReplicas === undefined
          ? EMPTY
          : String(status.availableReplicas),
    },
  ];
  if (status.updatedReplicas !== undefined) {
    items.push({ label: '已更新副本', value: String(status.updatedReplicas) });
  }
  if (status.numberReady !== undefined) {
    items.push({ label: 'NumberReady', value: String(status.numberReady) });
  }
  if (status.desiredNumberScheduled !== undefined) {
    items.push({
      label: '期望调度',
      value: String(status.desiredNumberScheduled),
    });
  }
  const blocks: StatusBlock[] = [
    {
      column: 3,
      items,
      kind: 'desc',
      title: '工作负载副本',
    },
  ];
  const cond = conditionsTable(status.conditions);
  if (cond) blocks.push(cond);
  return blocks;
}

/* ------------------------- Job / CronJob ------------------------- */

function jobModel(obj: any): StatusBlock[] {
  const spec = asObj(obj.spec);
  const status = asObj(obj.status);
  const blocks: StatusBlock[] = [
    {
      column: 3,
      items: [
        { label: 'Active', value: String(status.active ?? 0) },
        { label: 'Succeeded', value: String(status.succeeded ?? 0) },
        { label: 'Failed', value: String(status.failed ?? 0) },
        {
          kind: 'mono',
          label: '开始时间',
          span: 2,
          value: status.startTime || EMPTY,
        },
        {
          kind: 'mono',
          label: '完成时间',
          value: status.completionTime || EMPTY,
        },
        {
          label: '并行度',
          span: 3,
          value:
            spec.parallelism === undefined ? EMPTY : String(spec.parallelism),
        },
      ],
      kind: 'desc',
      title: 'Job 状态',
    },
  ];
  const cond = conditionsTable(status.conditions);
  if (cond) blocks.push(cond);
  return blocks;
}

function cronJobModel(obj: any): StatusBlock[] {
  const spec = asObj(obj.spec);
  const status = asObj(obj.status);
  const suspended = spec.suspend === true;
  const active = arr<any>(status.active);
  const blocks: StatusBlock[] = [
    {
      column: 2,
      items: [
        { kind: 'mono', label: '调度', value: spec.schedule || EMPTY },
        { kind: 'mono', label: '时区', value: spec.timeZone || EMPTY },
        {
          kind: 'tag',
          label: '暂停',
          tagType: suspended ? 'warning' : 'success',
          value: suspended ? '已暂停' : '运行中',
        },
        {
          label: '并发策略',
          value: spec.concurrencyPolicy || 'Allow',
        },
        {
          kind: 'mono',
          label: '最近调度',
          span: 2,
          value: status.lastScheduleTime || '尚未调度',
        },
        {
          kind: 'mono',
          label: '上次完成',
          span: 2,
          value: status.lastSuccessfulTime || EMPTY,
        },
      ],
      kind: 'desc',
      title: 'CronJob 状态',
    },
  ];
  if (active.length > 0) {
    blocks.push({
      column: 1,
      items: active.map((a: any, i: number) => ({
        kind: 'mono',
        label: `Job ${i + 1}`,
        value: typeof a === 'string' ? a : str(a?.name ?? a),
      })),
      kind: 'desc',
      title: '活动 Job',
    });
  }
  return blocks;
}

/* ------------------------------ Node ----------------------------- */

function nodeModel(obj: any): StatusBlock[] {
  const labels = asObj(obj?.metadata?.labels);
  const status = asObj(obj.status);
  const conditions = arr<any>(status.conditions);
  const readyCond = conditions.find((c: any) => c?.type === 'Ready') ?? null;
  const state = readyCond
    ? readyCond.status === 'True'
      ? 'Ready'
      : readyCond.status === 'Unknown'
        ? 'Unknown'
        : 'NotReady'
    : 'Unknown';
  const stateType: TagType =
    !readyCond || readyCond.status === 'Unknown'
      ? 'warning'
      : readyCond.status === 'True'
        ? 'success'
        : 'danger';
  const roles: string[] = [];
  if (
    labels['node-role.kubernetes.io/control-plane'] !== undefined ||
    labels['node-role.kubernetes.io/master'] !== undefined
  ) {
    roles.push('control-plane');
  }
  if (labels['node-role.kubernetes.io/worker'] !== undefined) {
    roles.push('worker');
  }
  const addresses = arr<any>(status.addresses);
  const internalIps = addresses
    .filter((a: any) => a?.type === 'InternalIP')
    .map((a: any) => String(a?.address ?? ''));
  const podCidr =
    obj?.spec?.podCIDR || arr<string>(obj?.spec?.podCIDRs).join(', ') || '';
  const blocks: StatusBlock[] = [
    {
      column: 2,
      items: [
        {
          kind: 'tag',
          label: '状态',
          tagType: stateType,
          value: state,
        },
        roles.length > 0
          ? {
              kind: 'tags',
              label: '角色',
              tags: roles,
              tagType: 'info',
            }
          : { kind: 'muted', label: '角色', value: '-' },
        {
          kind: 'mono',
          label: 'PodCIDR',
          span: 2,
          value: podCidr || EMPTY,
        },
        {
          kind: 'mono',
          label: 'Internal IP',
          span: 2,
          value: internalIps.length > 0 ? internalIps.join(' ') : EMPTY,
        },
        {
          kind: 'mono',
          label: 'OS',
          span: 2,
          value: str(status?.nodeInfo?.osImage || EMPTY),
        },
        {
          kind: 'mono',
          label: 'Kubelet',
          span: 2,
          value: str(status?.nodeInfo?.kubeletVersion || EMPTY),
        },
      ],
      kind: 'desc',
      title: 'Node 状态',
    },
  ];
  const cond = conditionsTable(conditions, '180');
  if (cond) blocks.push(cond);
  if (addresses.length > 0) {
    blocks.push({
      columns: [
        { key: 'type', label: 'Type', width: '140' },
        { key: 'address', kind: 'mono', label: 'Address', minWidth: '200' },
      ],
      kind: 'table',
      rows: addresses.map((a: any) => ({
        address: a?.address ?? '',
        type: a?.type ?? '',
      })),
      title: '节点地址',
    });
  }
  return blocks;
}

/* -------------------- Service / Endpoints / Slice ---------------- */

function serviceModel(kind: string, obj: any): StatusBlock[] {
  const k =
    kind === 'Service' || kind === 'Endpoints' || kind === 'EndpointSlice'
      ? kind
      : 'Service';
  const spec = asObj(obj.spec);
  const type = spec.type || 'ClusterIP';
  const clusterIp =
    spec.clusterIP || arr<string>(spec.clusterIPs).join(', ') || '';
  const affinity = spec.sessionAffinity || '-';
  const externalIps = arr<string>(spec.externalIPs);
  const items: DescItem[] = [
    {
      kind: 'tag',
      label: '类型',
      tagType: 'info',
      value: String(type),
    },
    { kind: 'mono', label: 'ClusterIP', value: clusterIp || EMPTY },
    { label: 'Session Affinity', span: 2, value: String(affinity) },
  ];
  if (externalIps.length > 0) {
    items.push({
      kind: 'mono',
      label: 'ExternalIPs',
      span: 2,
      value: externalIps.join(' '),
    });
  }
  const blocks: StatusBlock[] = [
    {
      column: 2,
      items,
      kind: 'desc',
      title: k,
    },
  ];
  const ports = arr<any>(spec.ports).map((p: any) => ({
    name: p?.name || '-',
    nodePort: p?.nodePort ?? '',
    port: p?.port ?? '',
    protocol: p?.protocol || 'TCP',
    targetPort: p?.targetPort ?? '-',
  }));
  if (ports.length > 0) {
    blocks.push({
      columns: [
        { key: 'name', label: 'Name', width: '140' },
        { key: 'protocol', label: 'Protocol', width: '100' },
        { key: 'port', kind: 'mono', label: 'Port', width: '100' },
        { key: 'targetPort', kind: 'mono', label: 'TargetPort', width: '100' },
        { key: 'nodePort', kind: 'mono', label: 'NodePort', width: '100' },
      ],
      kind: 'table',
      rows: ports.map((p: any) => ({
        ...p,
        nodePort: p.nodePort === '' ? '-' : String(p.nodePort),
      })),
      title: '端口',
    });
  }
  if (kind === 'Endpoints') {
    const subsets = arr<any>(obj.subsets);
    if (subsets.length > 0) {
      blocks.push({
        columns: [
          { key: 'label', label: '信息' },
          { key: 'value', kind: 'mono', label: '' },
        ],
        kind: 'table',
        rows: subsets.map((s: any, i: number) => ({
          label: `Subset ${i + 1}`,
          value: `${arr(s?.addresses).length} ready / ${arr(s?.notReadyAddresses).length} notReady`,
        })),
        title: '端点子集',
      });
    }
  }
  let endpoints: Array<Record<string, any>> = [];
  if (kind === 'Endpoints') {
    endpoints = arr<any>(obj.subsets).flatMap((s: any) => [
      ...arr<any>(s?.addresses).map((a: any) => ({
        ip: a?.ip ?? '',
        node: a?.nodeName || '-',
        ready: true,
        target: a?.targetRef ? `${a.targetRef.kind}/${a.targetRef.name}` : '-',
      })),
      ...arr<any>(s?.notReadyAddresses).map((a: any) => ({
        ip: a?.ip ?? '',
        node: a?.nodeName || '-',
        ready: false,
        target: a?.targetRef ? `${a.targetRef.kind}/${a.targetRef.name}` : '-',
      })),
    ]);
  } else if (kind === 'EndpointSlice') {
    endpoints = arr<any>(obj.endpoints).map((e: any) => ({
      ip: arr<string>(e?.addresses).join(', '),
      node: e?.nodeName || e?.nodename || '-',
      ready: e?.conditions?.ready === true,
      target: e?.targetRef ? `${e.targetRef.kind}/${e.targetRef.name}` : '-',
    }));
  }
  if (endpoints.length > 0) {
    blocks.push({
      columns: [
        { key: 'ip', kind: 'mono', label: 'IP' },
        { key: 'target', label: 'Target' },
        { key: 'node', label: 'Node' },
        { key: 'ready', kind: 'checkTag', label: 'Ready', width: '80' },
      ],
      kind: 'table',
      rows: endpoints,
      title: '端点地址',
    });
  }
  return blocks;
}

/* ------------------------------ PVC ------------------------------ */

function pvcModel(obj: any): StatusBlock[] {
  const spec = asObj(obj.spec);
  const status = asObj(obj.status);
  const phase = String(status.phase || 'Pending');
  const key = phase.toLowerCase();
  const phaseType: TagType =
    key === 'bound' || key === 'available'
      ? 'success'
      : key === 'pending'
        ? 'warning'
        : key === 'lost'
          ? 'danger'
          : 'info';
  const accessModes = arr<string>(spec.accessModes);
  const items: DescItem[] = [
    { kind: 'tag', label: 'Phase', tagType: phaseType, value: phase },
    {
      kind: 'mono',
      label: 'StorageClass',
      value: spec.storageClassName || EMPTY,
    },
    accessModes.length > 0
      ? {
          kind: 'tags',
          label: '访问模式',
          span: 2,
          tagType: 'info',
          tags: accessModes,
        }
      : { kind: 'muted', label: '访问模式', span: 2, value: '-' },
    {
      kind: 'mono',
      label: '请求容量',
      value: spec?.resources?.requests?.storage || EMPTY,
    },
    {
      kind: 'mono',
      label: '实际容量',
      value: status?.capacity?.storage || EMPTY,
    },
    {
      kind: 'mono',
      label: 'Volume',
      span: 2,
      value: spec.volumeName || EMPTY,
    },
    {
      label: 'Volume Mode',
      span: 2,
      value: spec.volumeMode || EMPTY,
    },
  ];
  const blocks: StatusBlock[] = [
    { column: 2, items, kind: 'desc', title: 'PVC 状态' },
  ];
  const cond = conditionsTable(status.conditions);
  if (cond && cond.kind === 'table') {
    blocks.push({ ...cond, title: 'Events & Conditions' });
  }
  return blocks;
}

/* ---------------------------- Ingress ---------------------------- */

function ingressModel(obj: any): StatusBlock[] {
  const spec = asObj(obj.spec);
  const status = asObj(obj.status);
  const lb = arr<any>(status?.loadBalancer?.ingress)
    .map((e: any) => e?.ip || e?.hostname)
    .filter(Boolean);
  const items: DescItem[] = [
    {
      kind: 'mono',
      label: 'Class',
      value: spec.ingressClassName || EMPTY,
    },
    {
      kind: 'tag',
      label: 'Default',
      tagType: spec.backend ? 'success' : 'info',
      value: spec.backend ? 'Yes' : 'No',
    },
    lb.length > 0
      ? {
          kind: 'tags',
          label: 'LoadBalancer',
          span: 2,
          tagType: 'info',
          tags: lb.map(String),
        }
      : { kind: 'muted', label: 'LoadBalancer', span: 2, value: '尚未分配' },
  ];
  const blocks: StatusBlock[] = [
    { column: 2, items, kind: 'desc', title: 'Ingress 状态' },
  ];
  const rules = arr<any>(spec.rules).map((r: any) => ({
    host: r?.host || '*',
    paths: arr<any>(r?.http?.paths).map((p: any) => {
      const svc =
        p?.backend?.service?.name ||
        p?.backend?.resource?.name ||
        p?.backend?.serviceName ||
        '?';
      const port =
        p?.backend?.service?.port?.number ||
        p?.backend?.service?.port?.name ||
        p?.backend?.servicePort ||
        '-';
      return `${p?.path || '/'} (${p?.pathType || 'Prefix'}) → ${svc}:${port}`;
    }),
  }));
  if (rules.length > 0) {
    blocks.push({
      columns: [
        {
          isTooltip: true,
          key: 'host',
          kind: 'mono',
          label: 'Host',
          minWidth: '180',
        },
        { key: 'paths', kind: 'tags', label: 'Paths' },
      ],
      kind: 'table',
      rows: rules,
      title: 'Rules',
    });
  }
  const tls = arr<any>(spec.tls).map((t: any) => ({
    hosts: arr<string>(t?.hosts),
    secretName: t?.secretName || '',
  }));
  if (tls.length > 0) {
    blocks.push({
      columns: [
        { key: 'hosts', kind: 'tags', label: 'Hosts', minWidth: '220' },
        { key: 'secretName', kind: 'mono', label: 'Secret', minWidth: '180' },
      ],
      kind: 'table',
      rows: tls,
      title: 'TLS',
    });
  }
  return blocks;
}

/* ------------------------------ HPA ------------------------------ */

function hpaModel(obj: any): StatusBlock[] {
  const spec = asObj(obj.spec);
  const status = asObj(obj.status);
  const min = spec.minReplicas ?? 1;
  const max = spec.maxReplicas ?? EMPTY;
  const targetKind = spec?.scaleTargetRef?.kind || '';
  const targetName = spec?.scaleTargetRef?.name || '';
  const metrics = arr<any>(spec.metrics).map((m: any) => {
    if (m?.type === 'Resource') {
      const t = asObj(m.resource);
      const target = asObj(t.target);
      return {
        name: target.name || target.type || '-',
        type: `Resource/${target.type ?? ''}`,
        value: `${target.type}: ${target.averageUtilization ?? target.averageValue ?? '-'} → ${spec.minReplicas ?? 1}~${spec.maxReplicas}`,
      };
    }
    return {
      name: '-',
      type: m?.type ?? '',
      value: JSON.stringify(m?.[m?.type] || {}),
    };
  });
  const blocks: StatusBlock[] = [
    {
      column: 3,
      items: [
        { label: '最小副本', value: String(min) },
        { label: '最大副本', value: String(max) },
        {
          label: '当前副本',
          value:
            status.currentReplicas === undefined
              ? EMPTY
              : String(status.currentReplicas),
        },
        {
          kind: 'mono',
          label: '目标',
          span: 3,
          value: `${targetKind}/${targetName}`,
        },
      ],
      kind: 'desc',
      title: 'HPA 配置',
    },
  ];
  if (metrics.length > 0) {
    blocks.push({
      columns: [
        { key: 'type', label: '类型', width: '160' },
        { key: 'name', label: '名称' },
        { key: 'value', kind: 'mono', label: '当前值 / 目标值', width: '200' },
      ],
      kind: 'table',
      rows: metrics,
      title: '指标',
    });
  }
  const cond = conditionsTable(status.conditions);
  if (cond) blocks.push(cond);
  return blocks;
}

/* ---------------------------- Gateway ---------------------------- */

function gatewayModel(kind: string, obj: any): StatusBlock[] {
  const spec = asObj(obj.spec);
  const status = asObj(obj.status);
  const isGwClass = kind === 'Gateway' || kind === 'GatewayClass';
  const blocks: StatusBlock[] = [];
  if (isGwClass) {
    const addresses = arr<any>(status.addresses)
      .map((a: any) => a?.value || a?.type)
      .filter(Boolean)
      .map(String);
    const items: DescItem[] = [
      {
        kind: 'mono',
        label: 'ClassName / Controller',
        value: spec.gatewayClassName || spec.controller || EMPTY,
      },
    ];
    if (kind === 'Gateway') {
      items.push({
        label: 'Listeners',
        value: String(arr(spec.listeners).length),
      });
    }
    items.push(
      addresses.length > 0
        ? {
            kind: 'tags',
            label: 'Addresses',
            span: 2,
            tagType: 'info',
            tags: addresses,
          }
        : { kind: 'muted', label: 'Addresses', span: 2, value: '-' },
    );
    blocks.push({
      column: 2,
      items,
      kind: 'desc',
      title: `${kind} 状态`,
    });
  } else {
    const hostnames = arr<string>(spec.hostnames);
    const parents = arr<any>(spec.parentRefs);
    const items: DescItem[] = [];
    if (hostnames.length > 0) {
      items.push({
        kind: 'tags',
        label: 'Hostnames',
        span: 2,
        tagType: 'info',
        tags: hostnames,
      });
    }
    items.push({
      kind: 'mono',
      label: 'ParentRefs',
      span: 2,
      value:
        parents.length === 0
          ? '-'
          : parents
              .map((p: any) => `${p?.kind || 'Gateway'}/${p?.name || ''}`)
              .join(', '),
    });
    blocks.push({
      column: 2,
      items,
      kind: 'desc',
      title: `${kind} 状态`,
    });
  }
  const conditions: any[] =
    kind === 'HTTPRoute' || kind === 'GRPCRoute'
      ? arr<any>(status.parents).flatMap((p: any) =>
          arr<any>(p?.conditions).map((c: any) => ({
            ...c,
            type: `${p?.controllerName || 'parent'}/${c?.type ?? ''}`,
          })),
        )
      : arr<any>(status.conditions);
  const cond = conditionsTable(conditions);
  if (cond) blocks.push(cond);
  return blocks;
}

/* --------------------------- Role / RBAC ------------------------- */

function roleModel(kind: string, obj: any): StatusBlock[] {
  const isBinding = kind === 'RoleBinding' || kind === 'ClusterRoleBinding';
  const scope =
    kind === 'ClusterRole' || kind === 'ClusterRoleBinding'
      ? 'Cluster'
      : 'Namespaced';
  const items: DescItem[] = [
    { kind: 'tag', label: 'Kind', tagType: 'info', value: kind },
    { label: 'Scope', value: scope },
  ];
  const blocks: StatusBlock[] = [];
  if (isBinding) {
    const subjects = arr<any>(obj.subjects).map((s: any) => ({
      kind: s?.kind ?? '',
      name: s?.name ?? '',
      namespace: s?.namespace || '-',
    }));
    items.push(
      {
        kind: 'mono',
        label: 'RoleRef',
        value: `${obj?.roleRef?.kind || ''}/${obj?.roleRef?.name || ''}`,
      },
      { label: 'Subjects', value: String(subjects.length) },
    );
    if (subjects.length > 0) {
      blocks.push({
        columns: [
          { key: 'kind', label: 'Kind', width: '160' },
          { key: 'name', label: 'Name' },
          { key: 'namespace', kind: 'mono', label: 'Namespace', width: '160' },
        ],
        kind: 'table',
        rows: subjects,
        title: 'Subjects 详情',
      });
    }
  } else {
    items.push({
      label: 'Rules',
      span: 2,
      value: String(arr(obj.rules).length),
    });
  }
  blocks.unshift({ column: 2, items, kind: 'desc' });
  return blocks;
}

/* ------------------ Quota / LimitRange / Priority --------------- */

function quotaModel(kind: string, obj: any): StatusBlock[] {
  const spec = asObj(obj.spec);
  const status = asObj(obj.status);
  if (kind === 'ResourceQuota') {
    const hard = Object.entries(asObj(spec.hard)).map(([resource, limit]) => ({
      limit: String(limit),
      resource,
    }));
    const used = Object.entries(asObj(status.used)).map(([resource, u]) => ({
      resource,
      used: String(u),
    }));
    const blocks: StatusBlock[] = [];
    if (hard.length > 0) {
      blocks.push({
        columns: [
          { key: 'resource', kind: 'mono', label: '资源', minWidth: '180' },
          { key: 'limit', kind: 'mono', label: '上限' },
        ],
        kind: 'table',
        rows: hard,
        title: 'Hard Quotas',
      });
    }
    if (used.length > 0) {
      blocks.push({
        columns: [
          { key: 'resource', kind: 'mono', label: '资源', minWidth: '180' },
          { key: 'used', kind: 'mono', label: '已用' },
        ],
        kind: 'table',
        rows: used,
        title: 'Used',
      });
    }
    return blocks;
  }
  if (kind === 'LimitRange') {
    const rows = arr<any>(spec.limits).map((l: any) => {
      const resource = asObj(l?.resource);
      const keys = Object.keys(resource).filter((k) => k !== 'name');
      return {
        default: str(resource.default),
        max: str(resource.max),
        min: str(resource.min),
        resource: keys.join(',') || '-',
        type: l?.type ?? '',
      };
    });
    return rows.length > 0
      ? [
          {
            columns: [
              { key: 'type', label: 'Type', width: '120' },
              { key: 'resource', label: 'Resource' },
              { key: 'min', kind: 'mono', label: 'Min', width: '100' },
              { key: 'max', kind: 'mono', label: 'Max', width: '100' },
              { key: 'default', kind: 'mono', label: 'Default', width: '100' },
            ],
            kind: 'table',
            rows,
            title: 'Limits',
          },
        ]
      : [];
  }
  if (kind === 'PriorityClass') {
    return [
      {
        column: 2,
        items: [
          { kind: 'mono', label: 'Value', value: str(obj.value) },
          {
            kind: 'tag',
            label: 'Global Default',
            tagType: obj.globalDefault === true ? 'success' : 'info',
            value: obj.globalDefault === true ? 'Yes' : 'No',
          },
          {
            label: 'Description',
            span: 2,
            value: obj.description || EMPTY,
          },
        ],
        kind: 'desc',
      },
    ];
  }
  if (kind === 'RuntimeClass') {
    return [
      {
        column: 1,
        items: [{ kind: 'mono', label: 'Handler', value: str(obj.handler) }],
        kind: 'desc',
      },
    ];
  }
  return [];
}

/* ------------------------ ConfigMap / Secret --------------------- */

function configStorageModel(kind: string, obj: any): StatusBlock[] {
  const data = asObj(obj.data ?? obj.binaryData);
  const rows = Object.entries(data).map(([key, value]) => ({
    key,
    length:
      typeof value === 'string' || Array.isArray(value)
        ? String(value).length
        : 0,
    value: typeof value === 'string' ? value : '(binary)',
  }));
  const blocks: StatusBlock[] = [];
  if (kind === 'ConfigMap') {
    blocks.push({
      columns: [
        { key: 'key', kind: 'mono', label: 'Key' },
        { key: 'value', kind: 'truncate', label: 'Value' },
        { key: 'length', kind: 'mono', label: '长度', width: '100' },
      ],
      kind: 'table',
      rows,
      title: 'ConfigMap 数据',
    });
    if (rows.length === 0) {
      blocks.push({ kind: 'empty', text: 'ConfigMap 中没有数据' });
    }
  } else {
    const secretType = obj.type || 'Opaque';
    blocks.push(
      { kind: 'heading', text: 'Secret 数据（脱敏展示）' },
      {
        kind: 'alert',
        text: 'Secret 中的 value 不会直接显示明文，请通过 YAML 查看完整内容',
        type: 'warning',
      },
      {
        columns: [
          { key: 'key', kind: 'mono', label: 'Key' },
          {
            key: 'secretType',
            kind: 'tag',
            label: '类型',
            tagType: 'info',
            width: '120',
          },
          { key: 'length', kind: 'mono', label: '长度', width: '100' },
        ],
        kind: 'table',
        rows: rows.map((r) => ({ key: r.key, length: r.length, secretType })),
      },
    );
    if (rows.length === 0) {
      blocks.push({ kind: 'empty', text: 'Secret 中没有数据' });
    }
  }
  blocks.push({
    kind: 'footer',
    text: obj?.metadata?.resourceVersion || EMPTY,
  });
  return blocks;
}

/* ----------------------------- Generic --------------------------- */

function genericModel(obj: any): StatusBlock[] {
  const blocks: StatusBlock[] = [
    {
      column: 2,
      items: [
        {
          kind: 'tag',
          label: '类型',
          tagType: 'info',
          value: str(obj.kind || EMPTY),
        },
        {
          label: '命名空间',
          value: str(obj?.metadata?.namespace || EMPTY),
        },
        {
          kind: 'mono',
          label: 'ResourceVersion',
          span: 2,
          value: obj?.metadata?.resourceVersion || EMPTY,
        },
      ],
      kind: 'desc',
    },
  ];
  const cond = conditionsTable(obj?.status?.conditions);
  if (cond) {
    blocks.push(cond);
  } else {
    blocks.push({
      kind: 'empty',
      text: '该资源类型暂未提供专属摘要，请查看 YAML',
    });
  }
  return blocks;
}

/**
 * Kind → 状态页内容块（字段口径对齐原版 components/status/*）。
 */
export function statusModel(kind: string, obj: any): StatusBlock[] {
  const o = asObj(obj);
  switch (kind) {
    case 'ClusterRole':
    case 'ClusterRoleBinding':
    case 'Role':
    case 'RoleBinding': {
      return roleModel(kind, o);
    }
    case 'ConfigMap':
    case 'Secret': {
      return configStorageModel(kind, o);
    }
    case 'CronJob': {
      return cronJobModel(o);
    }
    case 'DaemonSet':
    case 'Deployment':
    case 'ReplicaSet':
    case 'StatefulSet': {
      return workloadModel(o);
    }
    case 'Endpoints':
    case 'EndpointSlice':
    case 'Service': {
      return serviceModel(kind, o);
    }
    case 'Gateway':
    case 'GatewayClass':
    case 'GRPCRoute':
    case 'HTTPRoute': {
      return gatewayModel(kind, o);
    }
    case 'HorizontalPodAutoscaler': {
      return hpaModel(o);
    }
    case 'Ingress': {
      return ingressModel(o);
    }
    case 'Job': {
      return jobModel(o);
    }
    case 'LimitRange':
    case 'PriorityClass':
    case 'ResourceQuota':
    case 'RuntimeClass': {
      return quotaModel(kind, o);
    }
    case 'Node': {
      return nodeModel(o);
    }
    case 'PersistentVolumeClaim': {
      return pvcModel(o);
    }
    case 'Pod': {
      return podModel(o);
    }
    default: {
      return genericModel(o);
    }
  }
}

/** 无专属摘要时的统一提示（原版 GenericStatus el-empty）。 */
export const GENERIC_HINT = '该资源类型暂未提供专属摘要，请查看 YAML';
