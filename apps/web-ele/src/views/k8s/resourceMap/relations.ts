/**
 * 资源全景图的关系规则表（纯 TS，不依赖任何框架，可被单测/复用）。
 *
 * 关系用一份「声明式规则表」描述：
 *   rule(fromSource, toSource, predicate, label, category)
 *   · fromSource / toSource 是**资源名**（pods / configmaps / …），不是 Kind
 *   · toSource 缺省表示「任意资源」（按 ownerReferences 或全表匹配）
 *   · predicate 读两个对象的 kubeObject（s = 起点，e = 终点）
 *   · category ∈ owner/selector/reference/rbac/gateway/storage/config/webhook
 *     （默认启用前 7 类，webhook 不默认启用）
 *
 * 规则源自旧前端 kuboard-web 的 views/k8s/resourceMap/relations.ts
 * （由原版前端产物自动生成），此处按 vben 工程规范重排格式并补上可读注释。
 */

/** 关系规则：from/to 为资源名；predicate 判定 s → e 是否成立。 */
export interface RelationRule {
  /** 起点资源名（如 pods）。 */
  fromSource: string;
  /** 终点资源名；缺省表示任意资源。 */
  toSource?: string;
  /** 谓词：读两个对象的 kubeObject。 */
  predicate: (s: any, e: any) => boolean;
  /** 边标签。 */
  label: ((s: any, e: any) => string) | string;
  /** 关系类别（见 {@link RELATION_CATEGORIES}）。 */
  category: string;
}

/** 关系类别描述。 */
export interface RelationCategory {
  /** 类别 id（规则表里的 category）。 */
  id: string;
  /** 中文标签。 */
  label: string;
  /** 含义提示。 */
  hint: string;
}

/** 关系类别（8 类，默认启用 7 类）。 */
export const RELATION_CATEGORIES: RelationCategory[] = [
  { id: 'owner', label: 'Owner', hint: 'ownerReferences 父子关系' },
  {
    id: 'selector',
    label: 'Selector',
    hint: 'Service → Pod / NetworkPolicy → Pod',
  },
  { id: 'reference', label: '引用', hint: 'Ingress → Service、HPA → 工作负载' },
  { id: 'rbac', label: 'RBAC', hint: 'RoleBinding → Role / ServiceAccount' },
  {
    id: 'gateway',
    label: 'Gateway',
    hint: 'Gateway / HTTPRoute / GRPCRoute 拓扑',
  },
  { id: 'storage', label: '存储', hint: 'PVC → Pod、PV → PVC' },
  { id: 'config', label: '配置引用', hint: 'Pod/Job → ConfigMap / Secret' },
  { id: 'webhook', label: 'Webhook', hint: 'VWC/MWC → Service' },
];

/** 默认启用的关系类别（不含 webhook）。 */
export const DEFAULT_RELATION_CATEGORIES: string[] = [
  'owner',
  'selector',
  'reference',
  'rbac',
  'gateway',
  'storage',
  'config',
];

/** 各 Kind 的展示权重（影响代表节点的选择，缺省 500）。 */
export const KIND_WEIGHT: Record<string, number> = {
  HorizontalPodAutoscaler: 1000,
  Deployment: 980,
  CronJob: 960,
  DaemonSet: 960,
  JobSet: 960,
  StatefulSet: 960,
  Job: 920,
  ReplicaSet: 900,
  Service: 860,
  ServiceAccount: 860,
  Ingress: 850,
  IngressClass: 850,
  Endpoints: 840,
  EndpointSlice: 830,
  ClusterRole: 820,
  Role: 820,
  ClusterRoleBinding: 810,
  RoleBinding: 810,
  NetworkPolicy: 800,
  Pod: 800,
  PersistentVolumeClaim: 790,
  ConfigMap: 780,
  Secret: 770,
  Gateway: 740,
  GatewayClass: 730,
  HTTPRoute: 720,
  BackendTLSPolicy: 710,
  BackendTrafficPolicy: 710,
  StorageClass: 700,
  PersistentVolume: 690,
  Node: 680,
  Namespace: 670,
  Event: 660,
  ValidatingWebhookConfiguration: 650,
  MutatingWebhookConfiguration: 640,
  PodDisruptionBudget: 630,
  ResourceQuota: 620,
  LimitRange: 610,
  PriorityClass: 600,
  RuntimeClass: 590,
  Lease: 580,
  CustomResourceDefinition: 500,
};

/** 取 Kind 的权重（缺省 500）。 */
export function kindWeight(kind: string): number {
  return KIND_WEIGHT[kind] ?? 500;
}

/* ------------------------------------------------------------------ */
/* 谓词小工具                                                          */
/* ------------------------------------------------------------------ */

/** 取对象名。 */
function nameOf(o: any): string {
  return o?.metadata?.name ?? '';
}

/** 取对象 labels。 */
function labelsOf(o: any): Record<string, any> {
  return o?.metadata?.labels ?? {};
}

/** 取 ownerReferences 里的 uid 列表。 */
export function ownerUids(o: any): string[] {
  const refs = o?.metadata?.ownerReferences ?? [];
  return refs
    .map((r: any) => r?.uid)
    .filter((uid: any): uid is string => !!uid);
}

/** Pod 自身的 spec。 */
function podSpec(o: any): any {
  return o?.spec ?? undefined;
}

/** 工作负载（Deployment/STS/DS/RS/Job）的 Pod 模板 spec。 */
function tmplSpec(o: any): any {
  return o?.spec?.template?.spec ?? undefined;
}

/** CronJob 的 Job 模板 spec。 */
function jobSpec(o: any): any {
  return o?.spec?.jobTemplate?.spec?.template?.spec ?? undefined;
}

/** spec 里的 volumes。 */
function volumesOf(spec: any): any[] {
  return spec?.volumes ?? [];
}

/** spec 里的 containers + initContainers。 */
function containersOf(spec: any): any[] {
  return [...(spec?.containers ?? []), ...(spec?.initContainers ?? [])];
}

/** 选择器匹配（selector 的每个键值都要与 labels 相等）。 */
export function matchSelector(
  selector: Record<string, any> | undefined,
  labels: Record<string, any>,
): boolean {
  if (!selector) return false;
  for (const [k, v] of Object.entries(selector)) {
    if (labels[k] !== v) return false;
  }
  return true;
}

/** owner 类规则：fromSource 没有 toSource，按 ownerReferences 展开。 */
const OWNER_SOURCES = [
  'pods',
  'replicasets',
  'jobs',
  'daemonsets',
  'cronjobs',
  'clusterrolebindings',
  'rolebindings',
];

/**
 * 是否是「owner 类规则」（label === 'owner' 且没有 toSource）。
 *
 * 这类规则在建边时走 ownerReferences 的 uid 索引（O(n)），
 * 而不是对每个起终点做全表扫描。
 */
export function isOwnerRule(rule: RelationRule): boolean {
  return rule.label === 'owner' && !rule.toSource;
}

/* ------------------------------------------------------------------ */
/* 规则表                                                              */
/* ------------------------------------------------------------------ */

/**
 * 关系规则表。
 *
 * ⚠️ 顺序有意义：同一对 (起点, 终点) 只保留**第一条**命中的规则。
 */
export const RELATION_RULES: RelationRule[] = [
  /* ---------------- owner：ownerReferences 父子 ---------------- */
  {
    fromSource: 'pods',
    label: 'owner',
    category: 'owner',
    predicate: (s, e) => ownerUids(s).includes(e?.metadata?.uid),
  },
  {
    fromSource: 'replicasets',
    label: 'owner',
    category: 'owner',
    predicate: (s, e) => ownerUids(s).includes(e?.metadata?.uid),
  },
  {
    fromSource: 'jobs',
    label: 'owner',
    category: 'owner',
    predicate: (s, e) =>
      ownerUids(s).includes(e?.metadata?.uid) &&
      (e?.kind === 'CronJob' || e?.kind === 'JobSet'),
  },
  {
    fromSource: 'daemonsets',
    label: 'owner',
    category: 'owner',
    predicate: (s, e) => ownerUids(s).includes(e?.metadata?.uid),
  },

  /* ---------------- config：ConfigMap 引用 ---------------- */
  {
    fromSource: 'pods',
    toSource: 'configmaps',
    label: '使用 ConfigMap（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(podSpec(s)).some((v: any) => v?.configMap?.name === nameOf(e)),
  },
  {
    fromSource: 'pods',
    toSource: 'configmaps',
    label: '使用 ConfigMap（envFrom）',
    category: 'config',
    predicate: (s, e) =>
      containersOf(podSpec(s)).some((c: any) =>
        (c?.envFrom ?? []).some(
          (i: any) => i?.configMapRef?.name === nameOf(e),
        ),
      ),
  },
  {
    fromSource: 'deployments',
    toSource: 'configmaps',
    label: '使用 ConfigMap（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some((v: any) => v?.configMap?.name === nameOf(e)),
  },
  {
    fromSource: 'statefulsets',
    toSource: 'configmaps',
    label: '使用 ConfigMap（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some((v: any) => v?.configMap?.name === nameOf(e)),
  },
  {
    fromSource: 'daemonsets',
    toSource: 'configmaps',
    label: '使用 ConfigMap（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some((v: any) => v?.configMap?.name === nameOf(e)),
  },
  {
    fromSource: 'replicasets',
    toSource: 'configmaps',
    label: '使用 ConfigMap（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some((v: any) => v?.configMap?.name === nameOf(e)),
  },
  {
    fromSource: 'jobs',
    toSource: 'configmaps',
    label: '使用 ConfigMap（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some((v: any) => v?.configMap?.name === nameOf(e)),
  },
  {
    fromSource: 'cronjobs',
    toSource: 'configmaps',
    label: '使用 ConfigMap（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(jobSpec(s)).some((v: any) => v?.configMap?.name === nameOf(e)),
  },

  /* ---------------- config：Secret 引用 ---------------- */
  {
    fromSource: 'pods',
    toSource: 'secrets',
    label: '使用 Secret（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(podSpec(s)).some(
        (v: any) => v?.secret?.secretName === nameOf(e),
      ),
  },
  {
    fromSource: 'pods',
    toSource: 'secrets',
    label: '使用 Secret（env）',
    category: 'config',
    predicate: (s, e) =>
      containersOf(podSpec(s)).some((c: any) =>
        (c?.env ?? []).some(
          (i: any) => i?.valueFrom?.secretKeyRef?.name === nameOf(e),
        ),
      ),
  },
  {
    fromSource: 'pods',
    toSource: 'secrets',
    label: '使用 Secret（imagePullSecret）',
    category: 'config',
    predicate: (s, e) =>
      (podSpec(s)?.imagePullSecrets ?? []).some(
        (o: any) => o?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'deployments',
    toSource: 'secrets',
    label: '使用 Secret（imagePullSecret）',
    category: 'config',
    predicate: (s, e) =>
      (tmplSpec(s)?.imagePullSecrets ?? []).some(
        (o: any) => o?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'statefulsets',
    toSource: 'secrets',
    label: '使用 Secret（imagePullSecret）',
    category: 'config',
    predicate: (s, e) =>
      (tmplSpec(s)?.imagePullSecrets ?? []).some(
        (o: any) => o?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'daemonsets',
    toSource: 'secrets',
    label: '使用 Secret（imagePullSecret）',
    category: 'config',
    predicate: (s, e) =>
      (tmplSpec(s)?.imagePullSecrets ?? []).some(
        (o: any) => o?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'replicasets',
    toSource: 'secrets',
    label: '使用 Secret（imagePullSecret）',
    category: 'config',
    predicate: (s, e) =>
      (tmplSpec(s)?.imagePullSecrets ?? []).some(
        (o: any) => o?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'jobs',
    toSource: 'secrets',
    label: '使用 Secret（imagePullSecret）',
    category: 'config',
    predicate: (s, e) =>
      (tmplSpec(s)?.imagePullSecrets ?? []).some(
        (o: any) => o?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'cronjobs',
    toSource: 'secrets',
    label: '使用 Secret（imagePullSecret）',
    category: 'config',
    predicate: (s, e) =>
      (jobSpec(s)?.imagePullSecrets ?? []).some(
        (o: any) => o?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'deployments',
    toSource: 'secrets',
    label: '使用 Secret（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some(
        (v: any) => v?.secret?.secretName === nameOf(e),
      ),
  },
  {
    fromSource: 'statefulsets',
    toSource: 'secrets',
    label: '使用 Secret（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some(
        (v: any) => v?.secret?.secretName === nameOf(e),
      ),
  },
  {
    fromSource: 'daemonsets',
    toSource: 'secrets',
    label: '使用 Secret（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some(
        (v: any) => v?.secret?.secretName === nameOf(e),
      ),
  },
  {
    fromSource: 'replicasets',
    toSource: 'secrets',
    label: '使用 Secret（volume）',
    category: 'config',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some(
        (v: any) => v?.secret?.secretName === nameOf(e),
      ),
  },
  {
    fromSource: 'jobs',
    toSource: 'secrets',
    label: '使用 Secret（env）',
    category: 'config',
    predicate: (s, e) =>
      containersOf(tmplSpec(s)).some((c: any) =>
        (c?.env ?? []).some(
          (i: any) => i?.valueFrom?.secretKeyRef?.name === nameOf(e),
        ),
      ),
  },

  /* ---------------- rbac：ServiceAccount ---------------- */
  {
    fromSource: 'pods',
    toSource: 'serviceaccounts',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => podSpec(s)?.serviceAccountName === nameOf(e),
  },
  {
    fromSource: 'deployments',
    toSource: 'serviceaccounts',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => tmplSpec(s)?.serviceAccountName === nameOf(e),
  },
  {
    fromSource: 'statefulsets',
    toSource: 'serviceaccounts',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => tmplSpec(s)?.serviceAccountName === nameOf(e),
  },
  {
    fromSource: 'daemonsets',
    toSource: 'serviceaccounts',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => tmplSpec(s)?.serviceAccountName === nameOf(e),
  },
  {
    fromSource: 'replicasets',
    toSource: 'serviceaccounts',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => tmplSpec(s)?.serviceAccountName === nameOf(e),
  },
  {
    fromSource: 'cronjobs',
    toSource: 'serviceaccounts',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => jobSpec(s)?.serviceAccountName === nameOf(e),
  },
  {
    fromSource: 'jobs',
    toSource: 'serviceaccounts',
    label: '使用 SA',
    category: 'rbac',
    // Job 的 Pod 模板在 spec.template.spec（不是 spec），用 podSpec 会一条边都取不到。
    predicate: (s, e) => tmplSpec(s)?.serviceAccountName === nameOf(e),
  },

  /* ---------------- storage：PVC 挂载 ---------------- */
  {
    fromSource: 'pods',
    toSource: 'persistentvolumeclaims',
    label: '挂载 PVC',
    category: 'storage',
    predicate: (s, e) =>
      volumesOf(podSpec(s)).some(
        (v: any) => v?.persistentVolumeClaim?.claimName === nameOf(e),
      ),
  },
  {
    fromSource: 'deployments',
    toSource: 'persistentvolumeclaims',
    label: '挂载 PVC',
    category: 'storage',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some(
        (v: any) => v?.persistentVolumeClaim?.claimName === nameOf(e),
      ),
  },
  {
    fromSource: 'statefulsets',
    toSource: 'persistentvolumeclaims',
    label: '挂载 PVC',
    category: 'storage',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some(
        (v: any) => v?.persistentVolumeClaim?.claimName === nameOf(e),
      ),
  },
  {
    fromSource: 'daemonsets',
    toSource: 'persistentvolumeclaims',
    label: '挂载 PVC',
    category: 'storage',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some(
        (v: any) => v?.persistentVolumeClaim?.claimName === nameOf(e),
      ),
  },
  {
    fromSource: 'replicasets',
    toSource: 'persistentvolumeclaims',
    label: '挂载 PVC',
    category: 'storage',
    predicate: (s, e) =>
      volumesOf(tmplSpec(s)).some(
        (v: any) => v?.persistentVolumeClaim?.claimName === nameOf(e),
      ),
  },

  /* ---------------- reference：HPA 伸缩目标 ---------------- */
  {
    fromSource: 'horizontalpodautoscalers',
    label: '伸缩目标',
    category: 'reference',
    predicate: (s, e) => {
      const t = s?.spec?.scaleTargetRef;
      if (!t) return false;
      return (
        t.name === nameOf(e) &&
        (e?.kind === 'Deployment' ||
          e?.kind === 'StatefulSet' ||
          e?.kind === 'ReplicaSet')
      );
    },
  },

  /* ---------------- webhook：准入控制器 ---------------- */
  {
    fromSource: 'validatingwebhookconfigurations',
    toSource: 'services',
    label: 'Webhook 目标',
    category: 'webhook',
    predicate: (s, e) =>
      (s?.webhooks ?? []).some(
        (a: any) => a?.clientConfig?.service?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'mutatingwebhookconfigurations',
    toSource: 'services',
    label: 'Webhook 目标',
    category: 'webhook',
    predicate: (s, e) =>
      (s?.webhooks ?? []).some(
        (a: any) => a?.clientConfig?.service?.name === nameOf(e),
      ),
  },

  /* ---------------- selector：选择器匹配 ---------------- */
  {
    fromSource: 'services',
    toSource: 'pods',
    label: '选择器匹配',
    category: 'selector',
    predicate: (s, e) => matchSelector(s?.spec?.selector, labelsOf(e)),
  },
  {
    fromSource: 'endpoints',
    toSource: 'services',
    label: '关联 Service',
    category: 'selector',
    predicate: (s, e) => nameOf(s) === nameOf(e),
  },
  {
    fromSource: 'endpointslices',
    toSource: 'services',
    label: '关联 Service',
    category: 'selector',
    predicate: (s, e) => ownerUids(s).includes(e?.metadata?.uid),
  },

  /* ---------------- reference：Ingress 路由 ---------------- */
  {
    fromSource: 'ingresses',
    toSource: 'services',
    label: '路由目标',
    category: 'reference',
    predicate: (s, e) =>
      (s?.spec?.rules ?? []).some((a: any) =>
        (a?.http?.paths ?? []).some(
          (o: any) => o?.backend?.service?.name === nameOf(e),
        ),
      ),
  },
  {
    fromSource: 'ingresses',
    toSource: 'secrets',
    label: 'TLS 证书',
    category: 'config',
    predicate: (s, e) =>
      (s?.spec?.tls ?? []).some((a: any) => a?.secretName === nameOf(e)),
  },
  {
    fromSource: 'networkpolicies',
    toSource: 'pods',
    label: '策略目标',
    category: 'selector',
    predicate: (s, e) =>
      matchSelector(s?.spec?.podSelector?.matchLabels, labelsOf(e)),
  },

  /* ---------------- rbac：Role / ClusterRole 绑定 ---------------- */
  {
    fromSource: 'rolebindings',
    toSource: 'roles',
    label: '绑定角色',
    category: 'rbac',
    predicate: (s, e) => {
      const t = s?.roleRef;
      return t?.name === nameOf(e) && t?.kind === 'Role';
    },
  },
  {
    fromSource: 'rolebindings',
    toSource: 'serviceaccounts',
    label: '绑定 SA',
    category: 'rbac',
    predicate: (s, e) =>
      (s?.subjects ?? []).some(
        (a: any) => a?.kind === 'ServiceAccount' && a?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'serviceaccounts',
    toSource: 'deployments',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => tmplSpec(e)?.serviceAccountName === nameOf(s),
  },
  {
    fromSource: 'serviceaccounts',
    toSource: 'daemonsets',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => tmplSpec(e)?.serviceAccountName === nameOf(s),
  },
  {
    fromSource: 'serviceaccounts',
    toSource: 'statefulsets',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => tmplSpec(e)?.serviceAccountName === nameOf(s),
  },
  {
    fromSource: 'serviceaccounts',
    toSource: 'replicasets',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => tmplSpec(e)?.serviceAccountName === nameOf(s),
  },
  {
    fromSource: 'serviceaccounts',
    toSource: 'cronjobs',
    label: '使用 SA',
    category: 'rbac',
    predicate: (s, e) => jobSpec(e)?.serviceAccountName === nameOf(s),
  },
  {
    fromSource: 'serviceaccounts',
    toSource: 'secrets',
    label: '引用的 Secret',
    category: 'config',
    predicate: (s, e) =>
      (s?.spec?.secrets ?? []).some((o: any) => o?.name === nameOf(e)),
  },
  {
    fromSource: 'secrets',
    toSource: 'serviceaccounts',
    label: '属于 SA',
    category: 'config',
    predicate: (s, e) => {
      const t =
        s?.metadata?.annotations?.['kubernetes.io/service-account.name'];
      return !!t && t === nameOf(e);
    },
  },
  {
    fromSource: 'serviceaccounts',
    toSource: 'secrets',
    label: '镜像拉取 Secret',
    category: 'config',
    predicate: (s, e) =>
      (s?.spec?.imagePullSecrets ?? []).some((o: any) => o?.name === nameOf(e)),
  },
  {
    fromSource: 'persistentvolumeclaims',
    toSource: 'pods',
    label: '挂载 PVC',
    category: 'storage',
    predicate: (s, e) =>
      volumesOf(podSpec(e)).some(
        (a: any) => a?.persistentVolumeClaim?.claimName === nameOf(s),
      ),
  },

  /* ---------------- gateway：Gateway API ---------------- */
  {
    fromSource: 'gateways',
    toSource: 'gatewayclasses',
    label: '使用 GatewayClass',
    category: 'gateway',
    predicate: (s, e) => s?.spec?.gatewayClassName === nameOf(e),
  },
  {
    fromSource: 'httproutes',
    toSource: 'gateways',
    label: '父网关',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.parentRefs ?? []).some((a: any) => a?.name === nameOf(e)),
  },
  {
    fromSource: 'httproutes',
    toSource: 'services',
    label: '后端目标',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.rules ?? []).some((a: any) =>
        (a?.backendRefs ?? []).some((o: any) => o?.name === nameOf(e)),
      ),
  },
  {
    fromSource: 'backendtlspolicies',
    toSource: 'services',
    label: 'TLS 目标',
    category: 'gateway',
    predicate: (s, e) => {
      const t = s?.spec?.targetRef;
      return t?.name === nameOf(e) && t?.kind === 'Service';
    },
  },
  {
    fromSource: 'backendtrafficpolicies',
    toSource: 'services',
    label: '流量策略目标',
    category: 'gateway',
    predicate: (s, e) => {
      const t = s?.spec?.targetRef;
      return t?.name === nameOf(e) && t?.kind === 'Service';
    },
  },
  {
    fromSource: 'clusterrolebindings',
    toSource: 'clusterroles',
    label: '绑定集群角色',
    category: 'rbac',
    predicate: (s, e) => {
      const t = s?.roleRef;
      return t?.name === nameOf(e) && t?.kind === 'ClusterRole';
    },
  },
  {
    fromSource: 'clusterrolebindings',
    toSource: 'serviceaccounts',
    label: '绑定 SA',
    category: 'rbac',
    predicate: (s, e) =>
      (s?.subjects ?? []).some(
        (a: any) => a?.kind === 'ServiceAccount' && a?.name === nameOf(e),
      ),
  },
  {
    fromSource: 'rolebindings',
    toSource: 'clusterroles',
    label: '绑定集群角色',
    category: 'rbac',
    predicate: (s, e) => {
      const t = s?.roleRef;
      return t?.name === nameOf(e) && t?.kind === 'ClusterRole';
    },
  },
  {
    fromSource: 'cronjobs',
    toSource: 'jobs',
    label: '创建的 Job',
    category: 'owner',
    predicate: (s, e) => ownerUids(e).includes(s?.metadata?.uid),
  },
  {
    fromSource: 'services',
    toSource: 'endpoints',
    label: '关联端点',
    category: 'selector',
    predicate: (s, e) => nameOf(s) === nameOf(e),
  },
  {
    fromSource: 'services',
    toSource: 'endpointslices',
    label: '关联端点切片',
    category: 'selector',
    predicate: (s, e) => nameOf(s) === nameOf(e),
  },
  {
    fromSource: 'persistentvolumes',
    toSource: 'persistentvolumeclaims',
    label: '绑定 PVC',
    category: 'storage',
    predicate: (s, e) => s?.spec?.claimRef?.name === nameOf(e),
  },
  {
    fromSource: 'gateways',
    toSource: 'secrets',
    label: 'TLS 证书',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.tls ?? []).some((a: any) =>
        (a?.certificateRefs ?? []).some((o: any) => o?.name === nameOf(e)),
      ),
  },
  {
    fromSource: 'grpcroutes',
    toSource: 'gateways',
    label: '父网关',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.parentRefs ?? []).some((a: any) => a?.name === nameOf(e)),
  },
  {
    fromSource: 'grpcroutes',
    toSource: 'services',
    label: '后端目标',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.rules ?? []).some((a: any) =>
        (a?.backendRefs ?? []).some((o: any) => o?.name === nameOf(e)),
      ),
  },
  {
    fromSource: 'tcproutes',
    toSource: 'gateways',
    label: '父网关',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.parentRefs ?? []).some((a: any) => a?.name === nameOf(e)),
  },
  {
    fromSource: 'tcproutes',
    toSource: 'services',
    label: '后端目标',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.rules ?? []).some((a: any) =>
        (a?.backendRefs ?? []).some((o: any) => o?.name === nameOf(e)),
      ),
  },
  {
    fromSource: 'tlsroutes',
    toSource: 'gateways',
    label: '父网关',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.parentRefs ?? []).some((a: any) => a?.name === nameOf(e)),
  },
  {
    fromSource: 'tlsroutes',
    toSource: 'services',
    label: '后端目标',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.rules ?? []).some((a: any) =>
        (a?.backendRefs ?? []).some((o: any) => o?.name === nameOf(e)),
      ),
  },
  {
    fromSource: 'udproutes',
    toSource: 'gateways',
    label: '父网关',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.parentRefs ?? []).some((a: any) => a?.name === nameOf(e)),
  },
  {
    fromSource: 'udproutes',
    toSource: 'services',
    label: '后端目标',
    category: 'gateway',
    predicate: (s, e) =>
      (s?.spec?.rules ?? []).some((a: any) =>
        (a?.backendRefs ?? []).some((o: any) => o?.name === nameOf(e)),
      ),
  },
  {
    fromSource: 'referencegrants',
    toSource: 'services',
    label: '授权目标',
    category: 'gateway',
    predicate: (s, _e) =>
      (s?.spec?.to ?? []).some((a: any) => a?.kind === 'Service'),
  },
];

/** owner 类规则涉及的资源名（用于快速判定「该走 ownerReferences 索引」）。 */
export const OWNER_RULE_SOURCES = OWNER_SOURCES;

/* ------------------------------------------------------------------ */
/* 关系索引（半连接加速）                                              */
/* ------------------------------------------------------------------ */

/**
 * 关系索引提示。
 *
 * 规则表里的 predicate 判定「起点引用了终点」，而绝大多数引用都是
 * **按名字引用**（configMap 名、secret 名、SA 名、PVC 名、Service 名…）。
 *
 * 本表给出「起点引用到的键」与「终点登记的键」⇒ 建边时先用哈希索引取出
 * 候选终点（O(1)），再交给原 predicate 复核 ⇒ **结果与全表扫描逐条一致**，
 * 但复杂度从 O(起点数 × 终点数) 降到 O(起点数 + 终点数)。
 *
 * ⚠️ 键提取器必须是「predicate 可能命中的名字集合」的**超集**；
 *    少给一个键就会漏一条边（predicate 复核只能过滤，不能补回）。
 */
export interface RelationIndex {
  /** 起点对象引用到的目标键（可多个）。 */
  sourceKeys: (s: any) => string[];
  /** 终点对象登记的键（可多个）。 */
  targetKeys: (e: any) => string[];
}

/** 收集非空字符串键。 */
function pick(...groups: any[][]): string[] {
  const out: string[] = [];
  for (const group of groups) {
    for (const v of group) {
      if (typeof v === 'string' && v !== '') out.push(v);
    }
  }
  return out;
}

/** 目标对象的名字（大多数「按名引用」规则的终点键）。 */
const byName = (e: any): string[] => [nameOf(e)];

/** 卷里引用的 configMap 名。 */
const cmVolumeKeys = (spec: any): string[] =>
  volumesOf(spec).map((v: any) => v?.configMap?.name);

/** 容器里引用的 configMap 名（envFrom / env.configMapKeyRef）。 */
const cmEnvKeys = (spec: any): string[] =>
  containersOf(spec).flatMap((c: any) => [
    ...(c?.envFrom ?? []).map((i: any) => i?.configMapRef?.name),
    ...(c?.env ?? []).map((i: any) => i?.valueFrom?.configMapKeyRef?.name),
  ]);

/** 卷里引用的 secret 名。 */
const secretVolumeKeys = (spec: any): string[] =>
  volumesOf(spec).map((v: any) => v?.secret?.secretName);

/** 容器里引用的 secret 名（envFrom / env.secretKeyRef）。 */
const secretEnvKeys = (spec: any): string[] =>
  containersOf(spec).flatMap((c: any) => [
    ...(c?.envFrom ?? []).map((i: any) => i?.secretRef?.name),
    ...(c?.env ?? []).map((i: any) => i?.valueFrom?.secretKeyRef?.name),
  ]);

/** imagePullSecrets 的名字。 */
const pullSecretKeys = (spec: any): string[] =>
  (spec?.imagePullSecrets ?? []).map((o: any) => o?.name);

/** 卷里引用的 PVC 名。 */
const pvcVolumeKeys = (spec: any): string[] =>
  volumesOf(spec).map((v: any) => v?.persistentVolumeClaim?.claimName);

/** serviceAccountName。 */
const saKeys = (spec: any): string[] => [spec?.serviceAccountName];

/** ownerReferences 里的 owner 名（owner 关系按 uid 判定，这里只做候选索引）。 */
const ownerNameKeys = (o: any): string[] =>
  (o?.metadata?.ownerReferences ?? []).map((r: any) => r?.name);

/** roleRef 的名字。 */
const roleRefKeys = (s: any): string[] => [s?.roleRef?.name];

/** subjects 里 ServiceAccount 类型的名字。 */
const subjectSaKeys = (s: any): string[] =>
  (s?.subjects ?? [])
    .filter((a: any) => a?.kind === 'ServiceAccount')
    .map((a: any) => a?.name);

/** webhooks 里的 clientConfig.service.name。 */
const webhookServiceKeys = (s: any): string[] =>
  (s?.webhooks ?? []).map((w: any) => w?.clientConfig?.service?.name);

/** Ingress rules 里的 backend service 名。 */
const ingressBackendKeys = (s: any): string[] =>
  (s?.spec?.rules ?? []).flatMap((r: any) =>
    (r?.http?.paths ?? []).map((p: any) => p?.backend?.service?.name),
  );

/** Ingress tls 里的 secretName。 */
const ingressTlsKeys = (s: any): string[] =>
  (s?.spec?.tls ?? []).map((t: any) => t?.secretName);

/** Gateway tls 里的 certificateRefs 名。 */
const gatewayCertKeys = (s: any): string[] =>
  (s?.spec?.tls ?? []).flatMap((t: any) =>
    (t?.certificateRefs ?? []).map((r: any) => r?.name),
  );

/** GatewayClass 名。 */
const gatewayClassKeys = (s: any): string[] => [s?.spec?.gatewayClassName];

/** parentRefs 里的网关名。 */
const parentRefKeys = (s: any): string[] =>
  (s?.spec?.parentRefs ?? []).map((p: any) => p?.name);

/** rules 里的 backendRefs 名。 */
const backendRefKeys = (s: any): string[] =>
  (s?.spec?.rules ?? []).flatMap((r: any) =>
    (r?.backendRefs ?? []).map((b: any) => b?.name),
  );

/** targetRef 的名字。 */
const targetRefKeys = (s: any): string[] => [s?.spec?.targetRef?.name];

/** scaleTargetRef 的名字。 */
const scaleTargetKeys = (s: any): string[] => [s?.spec?.scaleTargetRef?.name];

/** SA 引用的 secret 名（spec.secrets + imagePullSecrets）。 */
const saSecretKeys = (s: any): string[] =>
  pick(
    (s?.spec?.secrets ?? []).map((o: any) => o?.name),
    pullSecretKeys(s?.spec),
  );

/**
 * 规则索引表：键为 `fromSource>toSource`（toSource 缺省为空串）。
 *
 * 未登记的规则走「命名空间分桶 + 全量扫描」，适用于**按标签/注解匹配**
 * 的规则（Service → Pod、NetworkPolicy → Pod）与**按 uid 匹配**的规则
 * （CronJob → Job）—— 它们没有可枚举的名字键。
 */
export const RELATION_INDEX: Record<string, RelationIndex> = {
  /* --- configmap --- */
  'pods>configmaps': {
    sourceKeys: (s) => pick(cmVolumeKeys(podSpec(s)), cmEnvKeys(podSpec(s))),
    targetKeys: byName,
  },
  'deployments>configmaps': {
    sourceKeys: (s) => cmVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'statefulsets>configmaps': {
    sourceKeys: (s) => cmVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'daemonsets>configmaps': {
    sourceKeys: (s) => cmVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'replicasets>configmaps': {
    sourceKeys: (s) => cmVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'jobs>configmaps': {
    sourceKeys: (s) => cmVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'cronjobs>configmaps': {
    sourceKeys: (s) => cmVolumeKeys(jobSpec(s)),
    targetKeys: byName,
  },

  /* --- secret --- */
  'pods>secrets': {
    sourceKeys: (s) =>
      pick(
        secretVolumeKeys(podSpec(s)),
        secretEnvKeys(podSpec(s)),
        pullSecretKeys(podSpec(s)),
      ),
    targetKeys: byName,
  },
  'deployments>secrets': {
    sourceKeys: (s) =>
      pick(secretVolumeKeys(tmplSpec(s)), pullSecretKeys(tmplSpec(s))),
    targetKeys: byName,
  },
  'statefulsets>secrets': {
    sourceKeys: (s) =>
      pick(secretVolumeKeys(tmplSpec(s)), pullSecretKeys(tmplSpec(s))),
    targetKeys: byName,
  },
  'daemonsets>secrets': {
    sourceKeys: (s) =>
      pick(secretVolumeKeys(tmplSpec(s)), pullSecretKeys(tmplSpec(s))),
    targetKeys: byName,
  },
  'replicasets>secrets': {
    sourceKeys: (s) =>
      pick(secretVolumeKeys(tmplSpec(s)), pullSecretKeys(tmplSpec(s))),
    targetKeys: byName,
  },
  'jobs>secrets': {
    sourceKeys: (s) =>
      pick(
        secretVolumeKeys(tmplSpec(s)),
        secretEnvKeys(tmplSpec(s)),
        pullSecretKeys(tmplSpec(s)),
      ),
    targetKeys: byName,
  },
  'cronjobs>secrets': {
    sourceKeys: (s) =>
      pick(secretVolumeKeys(jobSpec(s)), pullSecretKeys(jobSpec(s))),
    targetKeys: byName,
  },
  'serviceaccounts>secrets': {
    sourceKeys: (s) => saSecretKeys(s),
    targetKeys: byName,
  },
  'secrets>serviceaccounts': {
    sourceKeys: (s) => [
      s?.metadata?.annotations?.['kubernetes.io/service-account.name'],
    ],
    targetKeys: byName,
  },
  'ingresses>secrets': {
    sourceKeys: (s) => ingressTlsKeys(s),
    targetKeys: byName,
  },
  'gateways>secrets': {
    sourceKeys: (s) => gatewayCertKeys(s),
    targetKeys: byName,
  },

  /* --- serviceaccount --- */
  'pods>serviceaccounts': {
    sourceKeys: (s) => saKeys(podSpec(s)),
    targetKeys: byName,
  },
  'deployments>serviceaccounts': {
    sourceKeys: (s) => saKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'statefulsets>serviceaccounts': {
    sourceKeys: (s) => saKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'daemonsets>serviceaccounts': {
    sourceKeys: (s) => saKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'replicasets>serviceaccounts': {
    sourceKeys: (s) => saKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'jobs>serviceaccounts': {
    sourceKeys: (s) => saKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'cronjobs>serviceaccounts': {
    sourceKeys: (s) => saKeys(jobSpec(s)),
    targetKeys: byName,
  },
  'serviceaccounts>deployments': {
    sourceKeys: (s) => byName(s),
    targetKeys: (e) => saKeys(tmplSpec(e)),
  },
  'serviceaccounts>statefulsets': {
    sourceKeys: (s) => byName(s),
    targetKeys: (e) => saKeys(tmplSpec(e)),
  },
  'serviceaccounts>daemonsets': {
    sourceKeys: (s) => byName(s),
    targetKeys: (e) => saKeys(tmplSpec(e)),
  },
  'serviceaccounts>replicasets': {
    sourceKeys: (s) => byName(s),
    targetKeys: (e) => saKeys(tmplSpec(e)),
  },
  'serviceaccounts>cronjobs': {
    sourceKeys: (s) => byName(s),
    targetKeys: (e) => saKeys(jobSpec(e)),
  },
  'rolebindings>serviceaccounts': {
    sourceKeys: (s) => subjectSaKeys(s),
    targetKeys: byName,
  },
  'clusterrolebindings>serviceaccounts': {
    sourceKeys: (s) => subjectSaKeys(s),
    targetKeys: byName,
  },

  /* --- 角色绑定 --- */
  'rolebindings>roles': {
    sourceKeys: (s) => roleRefKeys(s),
    targetKeys: byName,
  },
  'rolebindings>clusterroles': {
    sourceKeys: (s) => roleRefKeys(s),
    targetKeys: byName,
  },
  'clusterrolebindings>clusterroles': {
    sourceKeys: (s) => roleRefKeys(s),
    targetKeys: byName,
  },

  /* --- 存储 --- */
  'pods>persistentvolumeclaims': {
    sourceKeys: (s) => pvcVolumeKeys(podSpec(s)),
    targetKeys: byName,
  },
  'deployments>persistentvolumeclaims': {
    sourceKeys: (s) => pvcVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'statefulsets>persistentvolumeclaims': {
    sourceKeys: (s) => pvcVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'daemonsets>persistentvolumeclaims': {
    sourceKeys: (s) => pvcVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'replicasets>persistentvolumeclaims': {
    sourceKeys: (s) => pvcVolumeKeys(tmplSpec(s)),
    targetKeys: byName,
  },
  'persistentvolumeclaims>pods': {
    sourceKeys: (s) => byName(s),
    targetKeys: (e) => pvcVolumeKeys(podSpec(e)),
  },
  'persistentvolumes>persistentvolumeclaims': {
    sourceKeys: (s) => [s?.spec?.claimRef?.name],
    targetKeys: byName,
  },

  /* --- 服务 / 端点 --- */
  'services>endpoints': {
    sourceKeys: (s) => byName(s),
    targetKeys: byName,
  },
  'services>endpointslices': {
    sourceKeys: (s) => byName(s),
    targetKeys: byName,
  },
  'endpoints>services': {
    sourceKeys: (s) => byName(s),
    targetKeys: byName,
  },
  'endpointslices>services': {
    sourceKeys: (s) => ownerNameKeys(s),
    targetKeys: byName,
  },
  'ingresses>services': {
    sourceKeys: (s) => ingressBackendKeys(s),
    targetKeys: byName,
  },
  'validatingwebhookconfigurations>services': {
    sourceKeys: (s) => webhookServiceKeys(s),
    targetKeys: byName,
  },
  'mutatingwebhookconfigurations>services': {
    sourceKeys: (s) => webhookServiceKeys(s),
    targetKeys: byName,
  },

  /* --- 网关 --- */
  'gateways>gatewayclasses': {
    sourceKeys: (s) => gatewayClassKeys(s),
    targetKeys: byName,
  },
  'httproutes>gateways': {
    sourceKeys: (s) => parentRefKeys(s),
    targetKeys: byName,
  },
  'grpcroutes>gateways': {
    sourceKeys: (s) => parentRefKeys(s),
    targetKeys: byName,
  },
  'tcproutes>gateways': {
    sourceKeys: (s) => parentRefKeys(s),
    targetKeys: byName,
  },
  'tlsroutes>gateways': {
    sourceKeys: (s) => parentRefKeys(s),
    targetKeys: byName,
  },
  'udproutes>gateways': {
    sourceKeys: (s) => parentRefKeys(s),
    targetKeys: byName,
  },
  'httproutes>services': {
    sourceKeys: (s) => backendRefKeys(s),
    targetKeys: byName,
  },
  'grpcroutes>services': {
    sourceKeys: (s) => backendRefKeys(s),
    targetKeys: byName,
  },
  'tcproutes>services': {
    sourceKeys: (s) => backendRefKeys(s),
    targetKeys: byName,
  },
  'tlsroutes>services': {
    sourceKeys: (s) => backendRefKeys(s),
    targetKeys: byName,
  },
  'udproutes>services': {
    sourceKeys: (s) => backendRefKeys(s),
    targetKeys: byName,
  },
  'backendtlspolicies>services': {
    sourceKeys: (s) => targetRefKeys(s),
    targetKeys: byName,
  },
  'backendtrafficpolicies>services': {
    sourceKeys: (s) => targetRefKeys(s),
    targetKeys: byName,
  },

  /* --- 伸缩目标（toSource 缺省：终点遍历全量对象） --- */
  'horizontalpodautoscalers>': {
    sourceKeys: (s) => scaleTargetKeys(s),
    targetKeys: byName,
  },
};

/** 取规则的索引提示（没有则 undefined ⇒ 走全量扫描）。 */
export function relationIndexOf(
  fromSource: string,
  toSource?: string,
): RelationIndex | undefined {
  return RELATION_INDEX[`${fromSource}>${toSource ?? ''}`];
}
