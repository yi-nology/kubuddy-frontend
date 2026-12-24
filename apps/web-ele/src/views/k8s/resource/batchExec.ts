/**
 * 「批量执行」的目标解析（原版 resolvePods-4UQrjM5T.js 的逐字移植）。
 *
 * 原版口径（逐字）：
 *   · R()：取 ownerReferences 里 controller=true 的那条，没有则取第一条；
 *   · k()：标签对象 ⇒ 'k=v,k2=v2'（键排序，忽略空值）；
 *   · h()：owner 是 ReplicaSet 时，把容器组的 pod-template-hash 补进选择器
 *     （ReplicaSet 的选择器只有 app=xxx，不补会命中所有历史版本的容器组）；
 *   · w()：指定容器不存在时退回第一个主容器；
 *   · S()：容器组 ⇒ owner ⇒ owner 对象 ⇒ 选择器 ⇒ 列同选择器的容器组。
 *
 * 取数部分（apiserver 调用）放在本文件末尾的 resolveBatchScope()，
 * 纯函数部分单测直接覆盖。
 */
import { k8sGetPath } from '#/api/core/k8s';

import { ownerApiPath } from './detailHelpers';

/** owner 引用。 */
export interface BatchOwner {
  /** apiVersion（apps/v1 之类）。 */
  apiVersion: string;
  /** 是否 controller。 */
  controller?: boolean;
  /** kind。 */
  kind: string;
  /** 名称。 */
  name: string;
  /** uid。 */
  uid: string;
}

/** 批量执行的作用域（对应原版 resolvePods 的返回值）。 */
export interface BatchScope {
  /** controller 的 kind（无 owner 时空串）。 */
  controllerKind: string;
  /** 实际使用的容器名。 */
  containerName: string;
  /** 同工作负载的容器组列表（含当前容器组）。 */
  pods: any[];
  /** 工作负载名（ReplicaSet 的 owner 是 Deployment 时取 Deployment 名）。 */
  workloadName: string;
}

/** 批量执行的目标容器组。 */
export interface BatchTarget {
  /** 容器名。 */
  containerName: string;
  /** 是否就绪且在运行。 */
  ready: boolean;
  /** Pod 名。 */
  name: string;
  /** 命名空间。 */
  namespace: string;
  /** 容器组状态阶段。 */
  phase: string;
}

/** 取 controller owner（原版 R()）。 */
export function controllerOwner(
  ownerRefs: any[] | undefined,
): BatchOwner | undefined {
  const list = ownerRefs ?? [];
  return list.find((one: any) => one?.controller) ?? list[0];
}

/**
 * 标签对象 ⇒ 选择器串（原版 k()）。
 *
 * 键排序、空值跳过，多个用逗号连接。
 */
export function labelSelectorOf(
  labels: Record<string, any> | undefined,
): string {
  const source = labels ?? {};
  return Object.keys(source)
    .filter((key) => key && source[key] !== undefined && source[key] !== '')
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => `${key}=${source[key]}`)
    .join(',');
}

/**
 * 工作负载选择器（原版 h()）。
 *
 * owner 是 ReplicaSet 时补 pod-template-hash（取容器组自身的标签）。
 */
export function workloadSelector(
  ownerKind: string,
  podLabels: Record<string, any> | undefined,
  ownerSelector: Record<string, any> | undefined,
): Record<string, any> {
  const selector = { ...ownerSelector };
  const hash = (podLabels ?? {})['pod-template-hash'];
  if (ownerKind === 'ReplicaSet' && hash && !selector['pod-template-hash']) {
    selector['pod-template-hash'] = hash;
  }
  return selector;
}

/**
 * 终端「批量执行」的容器选择（#85）。
 *
 * 优先当前终端容器；目标 Pod 不含该容器（或当前未指定容器）时回退该 Pod 的第一个主容器。
 * 把空 container 传给 pods/exec 对多容器 Pod 会直接 400。
 */
export function batchContainerFor(pod: any, preferred?: string): string {
  const containers = (pod?.spec?.containers ?? [])
    .map((one: any) => String(one?.name ?? ''))
    .filter(Boolean);
  if (preferred && containers.includes(preferred)) {
    return preferred;
  }
  return containers[0] ?? preferred ?? '';
}

/** 容器名（原版 w()）：容器存在则用它，否则取第一个主容器。 */
export function containerNameOf(pod: any, containerName?: string): string {
  const containers = pod?.spec?.containers ?? [];
  if (
    containerName &&
    containers.some((one: any) => one?.name === containerName)
  ) {
    return containerName;
  }
  return containerName || containers[0]?.name || '';
}

/**
 * 容器组是否可执行（原版：Running + Ready 的应用容器才跑，初始化容器跳过）。
 */
export function isExecutable(pod: any, containerName: string): boolean {
  const statuses = pod?.status?.containerStatuses ?? [];
  const hit = statuses.find((one: any) => one?.name === containerName);
  if (!hit) return false;
  return hit.ready === true && hit.state?.running !== undefined;
}

/**
 * 拆出「可执行」与「跳过」的容器组。
 *
 * 跳过的原样保留，方便在弹窗里说明原因（原版 Skipped reasons）。
 */
export function splitBatchTargets(
  pods: any[],
  containerName: string,
): { skipped: BatchTarget[]; targets: BatchTarget[] } {
  const skipped: BatchTarget[] = [];
  const targets: BatchTarget[] = [];
  for (const pod of pods ?? []) {
    const target: BatchTarget = {
      containerName,
      name: String(pod?.metadata?.name ?? ''),
      namespace: String(pod?.metadata?.namespace ?? ''),
      phase: String(pod?.status?.phase ?? ''),
      ready: isExecutable(pod, containerName),
    };
    if (target.ready) {
      targets.push(target);
    } else {
      skipped.push(target);
    }
  }
  return { skipped, targets };
}

/**
 * 解析批量执行的作用域（原版 resolvePods 的 S()）。
 *
 * 依次取：容器组 → controller owner → owner 对象 → 选择器 → 同选择器的容器组。
 */
export async function resolveBatchScope(
  clusterId: string,
  namespace: string,
  podName: string,
  containerName: string,
): Promise<BatchScope> {
  const pod: any = await k8sGetPath(
    clusterId,
    `/api/v1/namespaces/${namespace}/pods/${encodeURIComponent(podName)}`,
  );
  const container = containerNameOf(pod, containerName);
  const owner = controllerOwner(pod?.metadata?.ownerReferences);
  if (!owner?.kind || !owner?.name) {
    return {
      controllerKind: '',
      containerName: container,
      pods: [pod],
      workloadName: podName,
    };
  }
  const ownerPath = ownerApiPath(owner, namespace);
  let ownerObj: any = null;
  if (ownerPath) {
    try {
      ownerObj = await k8sGetPath(clusterId, ownerPath);
    } catch {
      ownerObj = null;
    }
  }
  let workloadName = owner.name;
  if (owner.kind === 'ReplicaSet') {
    const grand = controllerOwner(ownerObj?.metadata?.ownerReferences);
    if (grand?.kind === 'Deployment' && grand.name) {
      workloadName = grand.name;
    }
  }
  const selector = workloadSelector(
    owner.kind,
    pod?.metadata?.labels,
    ownerObj?.spec?.selector?.matchLabels,
  );
  const selectorText = labelSelectorOf(selector);
  if (!selectorText) {
    return {
      controllerKind: owner.kind,
      containerName: container,
      pods: [pod],
      workloadName,
    };
  }
  let pods: any[];
  try {
    const list: any = await k8sGetPath(
      clusterId,
      `/api/v1/namespaces/${namespace}/pods?labelSelector=${encodeURIComponent(
        selectorText,
      )}`,
    );
    pods = list?.items ?? [];
  } catch {
    pods = [];
  }
  if (pods.every((one: any) => one?.metadata?.name !== podName)) {
    pods.unshift(pod);
  }
  return {
    controllerKind: owner.kind,
    containerName: container,
    pods,
    workloadName,
  };
}
