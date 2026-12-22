/** 资源的数据来源在装载行时确定。写操作不接受页面或全局集群作为兜底。 */
export interface ResourceTarget {
  apiVersion: string;
  clusterId: string;
  collection: string;
  label: string;
  name: string;
  namespace: string;
  path: string;
  resource: string;
  uid: string;
}

interface RowSource {
  apiVersion: string;
  clusterId: string;
  clusterName: string;
  namespaced: boolean;
  resource: string;
}

export function resourceTarget(
  source: RowSource,
  object: {
    apiVersion?: string;
    metadata?: { name?: string; namespace?: string; uid?: string };
  },
): null | Readonly<ResourceTarget> {
  const { clusterName, namespaced, resource } = source;
  const clusterId = source.clusterId.trim();
  const name = object?.metadata?.name?.trim() ?? '';
  const namespace = object?.metadata?.namespace?.trim() ?? '';
  const apiVersion = object?.apiVersion || source.apiVersion;
  if (
    !clusterId ||
    !resource ||
    !apiVersion ||
    !name ||
    (namespaced && !namespace)
  )
    return null;
  const prefix = apiVersion.includes('/') ? '/apis' : '/api';
  const ns = namespace ? `/namespaces/${encodeURIComponent(namespace)}` : '';
  const collection = `${prefix}/${apiVersion}${ns}/${resource}`;
  const location =
    clusterName && clusterName !== clusterId
      ? `${clusterName} (${clusterId})`
      : clusterId;
  return Object.freeze({
    apiVersion,
    clusterId,
    collection,
    label: [location, namespace, resource, name].filter(Boolean).join(' / '),
    name,
    namespace,
    path: `${collection}/${encodeURIComponent(name)}`,
    resource,
    uid: object.metadata?.uid ?? '',
  });
}

export function scaleRequest(target: ResourceTarget, replicas: number) {
  if (
    !['deployments', 'statefulsets'].includes(target.resource) ||
    !target.namespace ||
    !Number.isSafeInteger(replicas) ||
    replicas < 0 ||
    replicas > 2_147_483_647
  ) {
    throw new Error('无效的伸缩对象或副本数');
  }
  return {
    body: { spec: { replicas } },
    clusterId: target.clusterId,
    path: `${target.path}/scale`,
  };
}

export function copyResourceBody(raw: Record<string, any>) {
  // Vue 代理不能直接 structuredClone，K8s 对象仅包含 JSON 数据。
  // eslint-disable-next-line unicorn/prefer-structured-clone
  const body = JSON.parse(JSON.stringify(raw));
  delete body.metadata.creationTimestamp;
  delete body.metadata.generation;
  delete body.metadata.managedFields;
  delete body.metadata.resourceVersion;
  delete body.metadata.selfLink;
  delete body.metadata.uid;
  delete body.status;
  body.metadata.name = `${body.metadata.name}-copy`;
  return body;
}
