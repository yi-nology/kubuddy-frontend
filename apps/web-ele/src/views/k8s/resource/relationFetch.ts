/**
 * 关系图取数层（复刻原版 `KbResourceRelationPanel` 的取数口径）。
 *
 * 原版**不按命名空间全量列举**再筛关系，而是「以锚点为根按引用窄化取数」：
 *   · 初始 source 集由 `gt(锚点 kind)` 决定；
 *   · 对 configmap / secret / pvc / SA 这类"被名字引用"的资源，用 `xe(resource, 对象)`
 *     从锚点对象里抽出名字后**按名字取**（原版 `w.narrow`）；
 *   · 深度不够时由 `Se()/expandForDepth` 按需补取。
 *
 * 我们此前把 16 类对象按命名空间整列拉下来，于是 Service→所有 Pod、Deployment→所有 RS
 * 这种边把无关对象也拉进图里（同一 Pod 深度 2 得到 19 个节点，而原版是 7 个）。
 * 这里改成同口径：**身份类资源（Pod/RS/Deployment/PVC/ConfigMap/Secret/SA…）按名字取，
 * 只有「别人指向我」的小集合资源（Service/Endpoints/EndpointSlice）才列举，列举结果交给
 * BFS 过滤 —— 没有边的候补不会进图。**
 */
import { matchSelector } from '../resourceMap/relations';
import { kindToResource } from './detailHelpers';

/** 直连取数函数签名（与 `listK8sObjectDirectly` 对齐，便于单测注入假实现）。 */
export type DirectFetch = (args: {
  apiVersion: string;
  clusterId: string;
  name?: string;
  namespace?: string;
  ownerUid?: string;
  resource: string;
}) => Promise<any[]>;

/** 资源名 → apiVersion（关系规则表里的 fromSource / toSource 用的就是资源名）。 */
export const RESOURCE_API_VERSION: Record<string, string> = {
  configmaps: 'v1',
  endpoints: 'v1',
  endpointslices: 'discovery.k8s.io/v1',
  persistentvolumeclaims: 'v1',
  persistentvolumes: 'v1',
  pods: 'v1',
  secrets: 'v1',
  serviceaccounts: 'v1',
  services: 'v1',
  daemonsets: 'apps/v1',
  deployments: 'apps/v1',
  replicasets: 'apps/v1',
  statefulsets: 'apps/v1',
  cronjobs: 'batch/v1',
  jobs: 'batch/v1',
  horizontalpodautoscalers: 'autoscaling/v2',
  ingresses: 'networking.k8s.io/v1',
  networkpolicies: 'networking.k8s.io/v1',
  clusterrolebindings: 'rbac.authorization.k8s.io/v1',
  clusterroles: 'rbac.authorization.k8s.io/v1',
  rolebindings: 'rbac.authorization.k8s.io/v1',
  roles: 'rbac.authorization.k8s.io/v1',
};

/** 集群级资源（列举时不带 namespace）。 */
export const CLUSTER_SCOPED = new Set([
  'clusterrolebindings',
  'clusterroles',
  'persistentvolumes',
]);

/**
 * 「别人指向我」的资源：数量可控且必须列举才知道谁引用了我。
 *
 * 与身份类资源相反，这里列举不会制造多余边 —— 列举结果只是候补，
 * 没有一条边连到已取到的对象就不会进图（BFS 过滤）。
 *
 * **不含 `endpoints`**：原版 Pod 锚点三次实测都没有 Endpoints；Deployment 锚点两次实测
 * 都没有（有一次出现过，再测即消失，判为瞬态）；只有 Service 锚点有一次出现过。
 * 面板的 `gt()` 里任何分支也没有 endpoints。所以按「不取」处理。
 */
export const REVERSE_RESOURCES = ['services', 'endpointslices'];

/**
 * 原版某些锚点 kind 会「整列列举」某个 source —— 这些对象不在引用链上，是命名空间里的
 * 全部对象（含历史版本）。
 *
 * 实测：Service 锚点（默认深度 4）把命名空间全部 12 个 ReplicaSet 都画了出来（含 10 个
 * 历史版本），其中一个的位置在第 4 跳（Deployment 的下一层）；同一命名空间的 Deployment
 * 锚点却只画 1 个。原版自身不自洽，这里按实测逐 kind 记账，不追求形式统一。
 */
export const WHOLESALE_BY_KIND: Record<string, string[]> = {
  Service: ['replicasets'],
};

/**
 * 某对象「向下」选 Pod 用的 selector（原版向下只走 selector，**不按 ownerUid 枚举子对象**）。
 *
 * 口径来源是原版实测：Deployment 锚点（默认深度 4）只有 1 个 ReplicaSet + 1 个 Pod。
 * 若按 ownerUid 下钻，这个 Deployment 的 10 个历史 ReplicaSet 会全被拉进图
 * （Pod 锚点深度 3 时 7 → 17 个节点），与原版对不上。
 *
 * Service / NetworkPolicy 的 selector 在 spec.selector / spec.podSelector.matchLabels，
 * 工作负载在 spec.selector.matchLabels（matchExpressions 不做集合运算，直接放弃）。
 */
export function podSelectorOf(object: any): Record<string, any> | undefined {
  if (object?.kind === 'NetworkPolicy') {
    return object?.spec?.podSelector?.matchLabels;
  }
  if (object?.kind === 'Service') {
    return object?.spec?.selector;
  }
  const selector = object?.spec?.selector;
  if (!selector || selector.matchExpressions) return undefined;
  return selector.matchLabels;
}

/** 锚点（详情页当前对象）。 */
export interface RelationAnchor {
  apiVersion: string;
  clusterId: string;
  kind: string;
  name: string;
  namespace: string;
  resource: string;
}

/** 取 Pod 模板 spec：Pod 用自身 spec，工作负载用 template.spec，CronJob 用 jobTemplate。 */
export function podSpecOf(object: any): any {
  if (!object) return undefined;
  if (object.spec?.jobTemplate?.spec?.template?.spec) {
    return object.spec.jobTemplate.spec.template.spec;
  }
  if (object.spec?.template?.spec) return object.spec.template.spec;
  if (object.spec?.containers || object.spec?.volumes) return object.spec;
  return undefined;
}

/** spec 里按名字引用的 ConfigMap。 */
export function configMapNames(spec: any): string[] {
  const names: string[] = [];
  for (const volume of spec?.volumes ?? []) {
    if (volume?.configMap?.name) names.push(volume.configMap.name);
    for (const source of volume?.projected?.sources ?? []) {
      if (source?.configMap?.name) names.push(source.configMap.name);
    }
  }
  for (const container of [
    ...(spec?.containers ?? []),
    ...(spec?.initContainers ?? []),
  ]) {
    for (const from of container?.envFrom ?? []) {
      if (from?.configMapRef?.name) names.push(from.configMapRef.name);
    }
    for (const env of container?.env ?? []) {
      if (env?.valueFrom?.configMapKeyRef?.name) {
        names.push(env.valueFrom.configMapKeyRef.name);
      }
    }
  }
  return [...new Set(names)];
}

/** spec 里按名字引用的 Secret。 */
export function secretNames(spec: any): string[] {
  const names: string[] = [];
  for (const volume of spec?.volumes ?? []) {
    if (volume?.secret?.secretName) names.push(volume.secret.secretName);
    for (const source of volume?.projected?.sources ?? []) {
      if (source?.secret?.name) names.push(source.secret.name);
    }
  }
  for (const secret of spec?.imagePullSecrets ?? []) {
    if (secret?.name) names.push(secret.name);
  }
  for (const container of [
    ...(spec?.containers ?? []),
    ...(spec?.initContainers ?? []),
  ]) {
    for (const from of container?.envFrom ?? []) {
      if (from?.secretRef?.name) names.push(from.secretRef.name);
    }
    for (const env of container?.env ?? []) {
      if (env?.valueFrom?.secretKeyRef?.name) {
        names.push(env.valueFrom.secretKeyRef.name);
      }
    }
  }
  return [...new Set(names)];
}

/** spec 里挂载的 PVC。 */
export function pvcNames(spec: any): string[] {
  const names: string[] = [];
  for (const volume of spec?.volumes ?? []) {
    const claim = volume?.persistentVolumeClaim?.claimName;
    if (claim) names.push(claim);
  }
  return [...new Set(names)];
}

/** spec 里使用的 ServiceAccount。 */
export function serviceAccountNames(spec: any): string[] {
  const name = spec?.serviceAccountName;
  return name ? [name] : [];
}

/** ownerReferences（带 apiVersion/kind/name，按 kind 反查资源名）。 */
export function ownerRefsOf(object: any): { name: string; resource: string }[] {
  const refs = object?.metadata?.ownerReferences ?? [];
  const out: { name: string; resource: string }[] = [];
  for (const ref of refs) {
    if (!ref?.name || !ref?.kind) continue;
    const resource = kindToResource(ref.kind);
    if (!RESOURCE_API_VERSION[resource]) continue;
    out.push({ name: ref.name, resource });
  }
  return out;
}

/**
 * 按锚点引用窄化取一批对象。
 *
 * @param anchor 详情页当前对象
 * @param depth 关系深度（1–5）：引用展开的轮数
 * @param fetchDirect 直连取数（单测可注入假实现）
 */
export async function collectRelationPool(
  anchor: RelationAnchor,
  depth: number,
  fetchDirect: DirectFetch,
): Promise<{ failed: string[]; objects: any[] }> {
  const pool = new Map<string, any>();
  const fetched = new Set<string>();
  const failed: string[] = [];
  const keyOf = (resource: string, namespace: string, name: string) =>
    `${resource}/${namespace}/${name}`;

  const remember = (wrapper: any) => {
    const uid = wrapper?.data?.metadata?.uid ?? wrapper?.id;
    if (!uid || pool.has(uid)) return false;
    pool.set(uid, wrapper);
    return true;
  };

  async function fetchByName(
    resource: string,
    name: string,
    namespace: string,
  ): Promise<any[]> {
    const apiVersion = RESOURCE_API_VERSION[resource];
    if (!apiVersion || !name) return [];
    const ns = CLUSTER_SCOPED.has(resource) ? '' : namespace;
    const key = keyOf(resource, ns, name);
    if (fetched.has(key)) return [];
    fetched.add(key);
    try {
      return await fetchDirect({
        apiVersion,
        clusterId: anchor.clusterId,
        name,
        namespace: ns || undefined,
        resource,
      });
    } catch {
      if (!failed.includes(resource)) failed.push(resource);
      return [];
    }
  }

  /** 列举 Pod 后按 selector 过滤（Service / NetworkPolicy 的下钻）。 */
  async function fetchPodsBySelector(selector: Record<string, any>) {
    const key = `pods/selector/${JSON.stringify(selector)}`;
    if (fetched.has(key)) return [];
    fetched.add(key);
    try {
      const list = await fetchDirect({
        apiVersion: RESOURCE_API_VERSION.pods ?? 'v1',
        clusterId: anchor.clusterId,
        namespace: anchor.namespace || undefined,
        resource: 'pods',
      });
      return list.filter((item) =>
        matchSelector(selector, item?.data?.metadata?.labels ?? {}),
      );
    } catch {
      if (!failed.includes('pods')) failed.push('pods');
      return [];
    }
  }

  // ① 锚点自身（先落到池里，后面按 uid 兜底匹配）
  const seeds = await fetchByName(
    anchor.resource,
    anchor.name,
    anchor.namespace,
  );
  for (const seed of seeds) remember(seed);

  // ② 逐跳按引用展开：ownerReferences + 配置/存储/SA 的名字引用
  let frontier = seeds;
  for (let hop = 0; hop < Math.max(depth, 1); hop += 1) {
    const next: any[] = [];
    for (const wrapper of frontier) {
      const object = wrapper?.data ?? wrapper;
      const spec = podSpecOf(object);
      const wanted: { name: string; resource: string }[] = [
        ...ownerRefsOf(object),
        ...configMapNames(spec).map((name) => ({
          name,
          resource: 'configmaps',
        })),
        ...secretNames(spec).map((name) => ({ name, resource: 'secrets' })),
        ...pvcNames(spec).map((name) => ({
          name,
          resource: 'persistentvolumeclaims',
        })),
        ...serviceAccountNames(spec).map((name) => ({
          name,
          resource: 'serviceaccounts',
        })),
      ];
      // Service 的 EndpointSlice 与其同名（规则里就是这么比的）。
      if (object?.kind === 'Service') {
        wanted.push({
          name: object.metadata?.name ?? '',
          resource: 'endpointslices',
        });
      }
      for (const item of wanted) {
        if (!item.name) continue;
        for (const hit of await fetchByName(
          item.resource,
          item.name,
          anchor.namespace,
        )) {
          if (remember(hit)) next.push(hit);
        }
      }

      // 子对象：只按 selector 列举 Pod（Service / NetworkPolicy / 工作负载各自的选择器）。
      // 不按 ownerUid 向下枚举 —— 原版不做，那会把 anchor 下所有子对象都拉进图。
      const podSelector = podSelectorOf(object);
      if (podSelector && Object.keys(podSelector).length > 0) {
        for (const hit of await fetchPodsBySelector(podSelector)) {
          if (remember(hit)) next.push(hit);
        }
      }
    }
    if (next.length === 0) break;
    frontier = next;
  }

  // ③ 反向候补：列举一次，是否进图交给 BFS（没有边的候补不会出现）
  for (const resource of REVERSE_RESOURCES) {
    const apiVersion = RESOURCE_API_VERSION[resource];
    if (!apiVersion) continue;
    try {
      const list = await fetchDirect({
        apiVersion,
        clusterId: anchor.clusterId,
        namespace: anchor.namespace || undefined,
        resource,
      });
      for (const wrapper of list) remember(wrapper);
    } catch {
      if (!failed.includes(resource)) failed.push(resource);
    }
  }

  // ④ 整列补齐：某些锚点 kind 原版会把「池内已有对象的全部子对象」整列补进来 ——
  //    Service 锚点因此会画出同一 Deployment 的历史 ReplicaSet（实测 11 个）。
  //    ★ 必须按 ownerReference 归属过滤：不加过滤会把命名空间里**别的** Deployment 的
  //      历史 RS 也拉进来，图从 18 个节点涨到 25 个（实测踩过）。
  for (const resource of WHOLESALE_BY_KIND[anchor.kind] ?? []) {
    const apiVersion = RESOURCE_API_VERSION[resource];
    if (!apiVersion) continue;
    const ownerUids = new Set<string>();
    for (const wrapper of pool.values()) {
      const uid = (wrapper?.data ?? wrapper)?.metadata?.uid;
      if (uid) ownerUids.add(uid);
    }
    if (ownerUids.size === 0) continue;
    try {
      const list = await fetchDirect({
        apiVersion,
        clusterId: anchor.clusterId,
        namespace: anchor.namespace || undefined,
        resource,
      });
      for (const wrapper of list) {
        const refs =
          (wrapper?.data ?? wrapper)?.metadata?.ownerReferences ?? [];
        if (
          refs.some((ref: { uid?: string }) => ownerUids.has(ref.uid ?? ''))
        ) {
          remember(wrapper);
        }
      }
    } catch {
      if (!failed.includes(resource)) failed.push(resource);
    }
  }

  return { failed, objects: [...pool.values()] };
}

/**
 * 每种锚点 kind 的取数顺序（原版 `gt(kind)` 逐字复制）。
 *
 * 这张表决定两件事，缺一不可：
 *   1. **取哪些 source**（原版只取这些，而不是整个命名空间全量列举）；
 *   2. **列内行序** —— 节点列表是按 source 顺序拼接的，同一跳的节点因此有稳定次序
 *      （Pod 锚点实测就是 ReplicaSet / Service / ServiceAccount / PVC 的顺序）。
 */
const POD_SOURCES = [
  'pods',
  'replicasets',
  'deployments',
  'statefulsets',
  'daemonsets',
  'services',
  'endpointslices',
  'ingresses',
  'networkpolicies',
  'serviceaccounts',
  'configmaps',
  'secrets',
  'persistentvolumeclaims',
];

const WORKLOAD_SOURCES = [
  'deployments',
  'statefulsets',
  'daemonsets',
  'replicasets',
  'pods',
  'horizontalpodautoscalers',
  'services',
  'endpointslices',
  'ingresses',
  'configmaps',
  'secrets',
  'serviceaccounts',
  'persistentvolumeclaims',
];

const REPLICASET_SOURCES = [
  'replicasets',
  'deployments',
  'statefulsets',
  'daemonsets',
  'pods',
  'horizontalpodautoscalers',
  'services',
  'endpointslices',
  'ingresses',
  'configmaps',
  'secrets',
  'serviceaccounts',
  'persistentvolumeclaims',
];

const JOB_SOURCES = [
  'jobs',
  'pods',
  'cronjobs',
  'services',
  'ingresses',
  'configmaps',
  'secrets',
  'serviceaccounts',
  'persistentvolumeclaims',
];

const CRONJOB_SOURCES = [
  'cronjobs',
  'jobs',
  'pods',
  'services',
  'ingresses',
  'configmaps',
  'secrets',
  'serviceaccounts',
  'persistentvolumeclaims',
];

const SERVICE_SOURCES = [
  'services',
  'endpointslices',
  'pods',
  'ingresses',
  'replicasets',
  'deployments',
  'statefulsets',
  'daemonsets',
];

const INGRESS_SOURCES = [
  'ingresses',
  'services',
  'secrets',
  'pods',
  'replicasets',
  'deployments',
  'statefulsets',
  'daemonsets',
  'endpointslices',
];

const CONFIGMAP_SOURCES = [
  'configmaps',
  'pods',
  'deployments',
  'statefulsets',
  'daemonsets',
  'replicasets',
  'jobs',
  'cronjobs',
];

const SECRET_SOURCES = [
  'secrets',
  'serviceaccounts',
  'pods',
  'deployments',
  'statefulsets',
  'daemonsets',
  'replicasets',
  'jobs',
  'cronjobs',
  'ingresses',
];

const PVC_SOURCES = [
  'persistentvolumeclaims',
  'pods',
  'persistentvolumes',
  'deployments',
  'statefulsets',
  'daemonsets',
  'replicasets',
];

const PV_SOURCES = [
  'persistentvolumes',
  'persistentvolumeclaims',
  'pods',
  'replicasets',
  'deployments',
  'statefulsets',
  'daemonsets',
];

const HPA_SOURCES = [
  'horizontalpodautoscalers',
  'deployments',
  'statefulsets',
  'replicasets',
  'pods',
  'services',
  'endpointslices',
  'ingresses',
];

const NETWORKPOLICY_SOURCES = [
  'networkpolicies',
  'pods',
  'deployments',
  'replicasets',
  'services',
  'ingresses',
];

const SERVICEACCOUNT_SOURCES = [
  'serviceaccounts',
  'secrets',
  'pods',
  'roles',
  'rolebindings',
  'deployments',
  'statefulsets',
  'daemonsets',
  'replicasets',
  'jobs',
  'cronjobs',
];

const NODE_SOURCES = ['nodes', 'pods', 'namespaces'];

const NAMESPACE_SOURCES = [
  'namespaces',
  'pods',
  'deployments',
  'statefulsets',
  'services',
  'ingresses',
  'configmaps',
  'secrets',
  'persistentvolumeclaims',
];

/** 原版 `gt(kind)`：锚点 kind → 取数 source 顺序。 */
export const SOURCE_ORDER_BY_KIND: Record<string, string[]> = {
  ConfigMap: CONFIGMAP_SOURCES,
  CronJob: CRONJOB_SOURCES,
  DaemonSet: WORKLOAD_SOURCES,
  Deployment: WORKLOAD_SOURCES,
  HorizontalPodAutoscaler: HPA_SOURCES,
  Ingress: INGRESS_SOURCES,
  Job: JOB_SOURCES,
  Namespace: NAMESPACE_SOURCES,
  NetworkPolicy: NETWORKPOLICY_SOURCES,
  Node: NODE_SOURCES,
  PersistentVolume: PV_SOURCES,
  PersistentVolumeClaim: PVC_SOURCES,
  Pod: POD_SOURCES,
  ReplicaSet: REPLICASET_SOURCES,
  Secret: SECRET_SOURCES,
  Service: SERVICE_SOURCES,
  ServiceAccount: SERVICEACCOUNT_SOURCES,
  StatefulSet: WORKLOAD_SOURCES,
};

/**
 * 个别锚点 kind 的**列内次序**与原版不同，用它覆盖（只影响排序，不影响取数）。
 *
 * 实测：原版 Deployment 锚点（默认深度 4）第 1 列是 **PVC 在上、ReplicaSet 在下**
 * （两次探针一致：PVC(300,0) / RS(300,104)）；而 Pod 锚点第 1 列是
 * RS → Service → SA → PVC。同一张表解释不了这两种次序，所以按锚点 kind 单独记账。
 * StatefulSet / DaemonSet / ReplicaSet 锚点未实测，仍用 source 顺序。
 */
const COLUMN_ORDER_OVERRIDE: Record<string, string[]> = {
  Deployment: [
    'deployments',
    'persistentvolumeclaims',
    'statefulsets',
    'daemonsets',
    'replicasets',
    'pods',
    'horizontalpodautoscalers',
    'services',
    'endpointslices',
    'ingresses',
    'configmaps',
    'secrets',
    'serviceaccounts',
  ],
};

/** 锚点 kind 的 source 顺序（列内排序用）；未知 kind 退回「只有它自己」。 */
export function sourceOrderFor(kind: string, resource: string): string[] {
  const override = COLUMN_ORDER_OVERRIDE[kind];
  if (override) return override;
  return SOURCE_ORDER_BY_KIND[kind] ?? (resource ? [resource] : []);
}

/**
 * 按原版 source 顺序稳定排序节点（只为对齐列内行序，不影响节点集合）。
 */
export function sortBySourceOrder<T extends { kind: string }>(
  nodes: T[],
  kind: string,
  resource: string,
): T[] {
  const order = sourceOrderFor(kind, resource);
  const rank = new Map(order.map((item, index) => [item, index]));
  const rankOf = (node: T) => {
    const item = kindToResource(node.kind);
    return rank.get(item) ?? order.length;
  };
  return nodes
    .map((node, index) => ({ index, node, rank: rankOf(node) }))
    .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
    .map((item) => item.node);
}
