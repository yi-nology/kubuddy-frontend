/**
 * 节点详情页的派生数据（对齐原版 30895 实测 DOM，2026-12-18）。
 *
 * 原版结构（Node 详情，`ubuntu-2404-k3s-worker02`）：
 *   1. 头部状态条 `node-status-strip`：已就绪 / 可调度 + 操作系统镜像 / 内核 / 容器引擎 / 体系结构；
 *   2. 「节点状态」卡：6 个条件标签 + 「异常详情」+ 「全部条件 (6)」；
 *   3. 「标签与污点」卡；
 *   4. 「资源与指标」卡：容量条（内存 / 短暂存储 / 容器组数量）+ 六个圆形指标
 *      （CPU 使用 / 内存使用 / CPU 请求 / CPU 限制 / 内存请求 / 内存限制）；
 *   5. 「容器组 CIDR & 内网 IP」卡。
 *
 * 口径：比例的分母是**可分配量**（allocatable）；请求 / 限制来自节点上活跃容器组
 * （init 容器取最大值、不与主容器累加）。空闲没有 metrics-server 数据时「实际占用」留空。
 */
import { parseQuantity } from './quantity';

export interface NodeConditionItem {
  detail: string;
  label: string;
  reason: string;
  status: string;
  time: string;
  tone: 'danger' | 'primary' | 'success' | 'warning';
  type: string;
  variant: 'dark' | 'light';
  abnormal: boolean;
}

const CONDITION_LABELS: Record<string, string> = {
  DiskPressure: '磁盘压力',
  MemoryPressure: '内存压力',
  NetworkUnavailable: '网络不可用',
  PIDPressure: '进程数压力',
  Ready: '节点就绪',
};

/** 压力的「正常态」是 False（没有压力）。 */
const PRESSURE_TYPES = new Set([
  'DiskPressure',
  'MemoryPressure',
  'NetworkUnavailable',
  'PIDPressure',
]);

/** 节点条件标签（原版顺序：Ready → DiskPressure → MemoryPressure → NetworkUnavailable → PIDPressure → 其它）。 */
export function nodeConditions(node: any): NodeConditionItem[] {
  const list: any[] = node?.status?.conditions ?? [];
  const order = [
    'Ready',
    'DiskPressure',
    'MemoryPressure',
    'NetworkUnavailable',
    'PIDPressure',
  ];
  const rank = (t: string) => (order.includes(t) ? order.indexOf(t) : 99);
  return list
    .map((c) => {
      const type = String(c?.type ?? '');
      const status = String(c?.status ?? '');
      const label = CONDITION_LABELS[type] ?? type;
      const isReady = type === 'Ready';
      const isPressure = PRESSURE_TYPES.has(type);
      const tone: NodeConditionItem['tone'] = isReady
        ? status === 'True'
          ? 'success'
          : 'danger'
        : status === 'True'
          ? 'warning'
          : 'success';
      const variant: NodeConditionItem['variant'] = isReady ? 'dark' : 'light';
      const abnormal = isReady
        ? status !== 'True'
        : isPressure
          ? status === 'True'
          : true;
      return {
        abnormal,
        detail: [
          type,
          status,
          String(c?.reason ?? ''),
          String(c?.message ?? ''),
        ]
          .filter(Boolean)
          .join(' · '),
        label,
        reason: String(c?.reason ?? ''),
        status,
        time: String(c?.lastTransitionTime ?? ''),
        tone,
        type,
        variant,
      };
    })
    .toSorted((a, b) => rank(a.type) - rank(b.type));
}

/** 节点是否已就绪（Ready=True）。 */
export function nodeReady(node: any): boolean {
  return (node?.status?.conditions ?? []).some(
    (c: any) => c?.type === 'Ready' && c?.status === 'True',
  );
}

/** 节点是否可调度（spec.unschedulable !== true）。 */
export function nodeSchedulable(node: any): boolean {
  return node?.spec?.unschedulable !== true;
}

/** 头部状态条的元信息（原版顺序：操作系统镜像 → 操作系统内核 → 容器引擎 → 体系结构）。 */
export function nodeInfoItems(node: any): { label: string; value: string }[] {
  const info = node?.status?.nodeInfo ?? {};
  return [
    { label: '操作系统镜像', value: String(info.osImage ?? '-') },
    { label: '操作系统内核', value: String(info.kernelVersion ?? '-') },
    { label: '容器引擎', value: String(info.containerRuntimeVersion ?? '-') },
    { label: '体系结构', value: String(info.architecture ?? '-') },
  ];
}

/** 字节 ⇒ GiB 数值（不带单位，原版「23.61/31.27 GiB」的左半）。 */
export function gibNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return (value / 1024 ** 3).toFixed(2);
}

/** 字节 ⇒ GiB（两位小数）。 */
export function gib(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 GiB';
  return `${(value / 1024 ** 3).toFixed(2)} GiB`;
}

/** 核数 ⇒ 一位小数。 */
export function cores(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return String(Math.round(value * 10) / 10);
}

export interface CapacityItem {
  bar: boolean;
  label: string;
  percent: number;
  allocatable: string;
  total: string;
  used: string;
}

/** 容器组有效资源声明（对容器求和，对 init 容器取最大值）。 */
function podEffective(pod: any): {
  cpu: number;
  cpuLimit: number;
  mem: number;
  memLimit: number;
} {
  const containers: any[] = pod?.spec?.containers ?? [];
  const inits: any[] = pod?.spec?.initContainers ?? [];
  let cpu = 0;
  let mem = 0;
  let cpuLimit = 0;
  let memLimit = 0;
  let initCpu = 0;
  let initMem = 0;
  let initCpuLimit = 0;
  let initMemLimit = 0;
  for (const c of containers) {
    cpu += parseQuantity(c?.resources?.requests?.cpu);
    mem += parseQuantity(c?.resources?.requests?.memory);
    cpuLimit += parseQuantity(c?.resources?.limits?.cpu);
    memLimit += parseQuantity(c?.resources?.limits?.memory);
  }
  for (const c of inits) {
    initCpu = Math.max(initCpu, parseQuantity(c?.resources?.requests?.cpu));
    initMem = Math.max(initMem, parseQuantity(c?.resources?.requests?.memory));
    initCpuLimit = Math.max(
      initCpuLimit,
      parseQuantity(c?.resources?.limits?.cpu),
    );
    initMemLimit = Math.max(
      initMemLimit,
      parseQuantity(c?.resources?.limits?.memory),
    );
  }
  return {
    cpu: Math.max(cpu, initCpu),
    cpuLimit: Math.max(cpuLimit, initCpuLimit),
    mem: Math.max(mem, initMem),
    memLimit: Math.max(memLimit, initMemLimit),
  };
}

/** 活跃容器组（不含已结束的 Job 容器组）。 */
function activePods(pods: any[]): any[] {
  return (pods ?? []).filter((p) => {
    const phase = String(p?.status?.phase ?? '');
    return phase !== 'Succeeded' && phase !== 'Failed';
  });
}

export interface NodeUsage {
  cpuUsage: null | number;
  memUsage: null | number;
}

/** 节点资源与指标的派生数据。 */
export function nodeCapacity(
  node: any,
  usage: NodeUsage,
  pods: any[],
  podCount: null | number,
) {
  const alloc = node?.status?.allocatable ?? {};
  const cap = node?.status?.capacity ?? {};
  const allocCpu = parseQuantity(alloc.cpu);
  const allocMem = parseQuantity(alloc.memory);
  const capMem = parseQuantity(cap.memory);
  const allocStorage = parseQuantity(alloc['ephemeral-storage']);
  const capStorage = parseQuantity(cap['ephemeral-storage']);
  const allocPods = Number(alloc.pods ?? 0);
  const capPods = Number(cap.pods ?? 0);
  const pct = (a: number, b: number) =>
    b > 0 ? Math.min(100, (a / b) * 100) : 0;

  const memory: CapacityItem = {
    allocatable: gib(allocMem),
    bar: usage.memUsage !== null,
    label: '内存',
    percent: usage.memUsage === null ? 0 : pct(usage.memUsage, allocMem),
    total: gib(capMem),
    used: usage.memUsage === null ? '' : gib(usage.memUsage),
  };
  const storage: CapacityItem = {
    allocatable: gib(allocStorage),
    bar: false,
    label: '短暂存储',
    percent: 0,
    total: gib(capStorage),
    used: '',
  };
  const podCountItem: CapacityItem = {
    allocatable: String(allocPods),
    bar: podCount !== null,
    label: '容器组数量',
    percent: podCount === null ? 0 : pct(podCount, allocPods),
    total: String(capPods),
    used: podCount === null ? '' : String(podCount),
  };

  let reqCpu = 0;
  let reqMem = 0;
  let limCpu = 0;
  let limMem = 0;
  for (const p of activePods(pods)) {
    const e = podEffective(p);
    reqCpu += e.cpu;
    reqMem += e.mem;
    limCpu += e.cpuLimit;
    limMem += e.memLimit;
  }

  const circles = [
    {
      label: 'CPU 使用',
      percent: usage.cpuUsage === null ? 0 : pct(usage.cpuUsage, allocCpu),
      usage: usage.cpuUsage === null ? '-' : cores(usage.cpuUsage),
      total: `${cores(allocCpu)} 核`,
    },
    {
      label: '内存使用',
      percent: usage.memUsage === null ? 0 : pct(usage.memUsage, allocMem),
      usage: usage.memUsage === null ? '-' : gibNumber(usage.memUsage),
      total: gib(allocMem),
    },
    {
      label: 'CPU 请求',
      percent: pct(reqCpu, allocCpu),
      usage: cores(reqCpu),
      total: `${cores(allocCpu)} 核`,
    },
    {
      label: 'CPU 限制',
      percent: pct(limCpu, allocCpu),
      usage: cores(limCpu),
      total: `${cores(allocCpu)} 核`,
    },
    {
      label: '内存请求',
      percent: pct(reqMem, allocMem),
      usage: gibNumber(reqMem),
      total: gib(allocMem),
    },
    {
      label: '内存限制',
      percent: pct(limMem, allocMem),
      usage: gibNumber(limMem),
      total: gib(allocMem),
    },
  ];

  return { circles, items: [memory, storage, podCountItem] };
}

/** 容器组 CIDR & 内网 IP 卡的四项。 */
export function nodeNetworkRows(node: any): { label: string; value: string }[] {
  const spec = node?.spec ?? {};
  const annotations = node?.metadata?.annotations ?? {};
  const addresses: any[] = node?.status?.addresses ?? [];
  const internal =
    addresses.find((a) => a?.type === 'InternalIP')?.address ?? '-';
  const hostname =
    addresses.find((a) => a?.type === 'Hostname')?.address ??
    node?.metadata?.name ??
    '-';
  const capMem = parseQuantity(node?.status?.capacity?.memory);
  return [
    { label: '容器组 CIDR', value: String(spec.podCIDR ?? '-') },
    {
      label: 'IPIP 隧道地址',
      value: String(annotations['projectcalico.org/IPv4IPIPTunnelAddr'] ?? '-'),
    },
    { label: '总量', value: gib(capMem) },
    { label: '内网 IP', value: String(internal) },
    { label: '主机名', value: String(hostname) },
  ];
}
