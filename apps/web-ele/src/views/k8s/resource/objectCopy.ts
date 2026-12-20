/**
 * 「从已有对象复制」的对象变换 —— 逐条移植原版 `objectCopy-BdPnkHF8.js`。
 *
 * 上游对外只暴露三个函数（`export{me as d,W as i,ye as p,Y as v}`）：
 *   i = isCopyable(resource)       —— 哪些资源**不允许**复制（原件是黑名单）
 *   d = defaultCopyName(name)      —— 默认副本名（原名 + `-copy`，超 63 字符截断）
 *   v = validateName(name, kind)   —— 名称合法性（DNS-1123 / DNS-1123 subdomain）
 *   p = previewCopy(request)       —— 主入口：source 对象 → 要创建的对象列表
 *
 * `p` 的完整语义（本文件按同样顺序实现）：
 *   ① 去掉服务端字段（uid / resourceVersion / generation / creationTimestamp /
 *      selfLink / managedFields / ownerReferences / finalizers / generateName）；
 *   ② 去掉会误导接管的注解（last-applied-configuration / deployment revision /
 *      deprecated daemonset generation）；
 *   ③ 删 `status`；重写 `metadata.name` / `metadata.namespace`；
 *   ④ 可选写入来源注解 `k8s.kuboard.cn/copied-from`（值 = 集群/名称空间/Kind/名称）；
 *   ⑤ **把 selector 里指向原名的那一份标签改成新名**（否则新旧对象会互相抢占 Pod），
 *      Deployment/StatefulSet/DaemonSet 及 Job/CronJob 的模板标签同理；
 *   ⑥ 逐类资源的必须清理：Service 的 clusterIP/端口 nodePort/LoadBalancerIP、
 *      PVC 的 volumeName 与 pv.kubernetes.io/* 注解、PV 的 claimRef、
 *      Job/CronJob 的 controller-uid 标签与 manualSelector。
 *
 * ⚠️ 与原版的差异（有意）：
 *   · 原版复制是「主对象 + 关联对象（Service/Ingress 一起复制）」的多对象预览，
 *     本仓的「创建副本」入口只复制**单个对象** ⇒ 不做 serviceNameMap 重写，
 *     改为把「Service 名指向未复制的对象」作为 issue 提示出来（不静默改错）。
 *   · 原版把 issues 渲染成预览弹窗里的警告面板；本仓在对话框里用 ElMessage 汇总提示。
 */

/** 不支持复制的资源（原版 `z` 数组，逐条照抄；判据只看资源名、不看 apiGroup）。 */
const COPY_UNSUPPORTED = new Set([
  'bindings',
  'componentstatuses',
  'controllerrevisions',
  'endpoints',
  'endpointslices',
  'events',
  'leases',
  'namespaces',
  'nodes',
  'pods',
  'replicasets',
]);

/** 副本名字注解（原版 `g`）。 */
const NAME_ANNOTATION = 'k8s.kuboard.cn/name';

/** 来源注解键（原版 `h`）。 */
export const COPIED_FROM_ANNOTATION = 'k8s.kuboard.cn/copied-from';

/** 必须从 metadata 里删掉的字段（原版 `M`）。 */
const METADATA_STRIP = [
  'creationTimestamp',
  'finalizers',
  'generateName',
  'generation',
  'managedFields',
  'ownerReferences',
  'resourceVersion',
  'selfLink',
  'uid',
];

/** 必须从 annotations 里删掉的键（原版 `V`）。 */
const ANNOTATION_STRIP = [
  'deployment.kubernetes.io/revision',
  'deprecated.daemonset.template.generation',
  'kubectl.kubernetes.io/last-applied-configuration',
];

/** Job/CronJob 的控制器引用标签（原版 `J`，复制后必须删，否则新 Job 抢旧 Pod）。 */
const JOB_CONTROLLER_LABELS = [
  'batch.kubernetes.io/controller-uid',
  'batch.kubernetes.io/job-name',
  'controller-uid',
  'job-name',
];

/** PVC 的静态绑定注解前缀（原版 `K`）。 */
const PVC_ANNOTATION_PREFIXES = [
  'pv.kubernetes.io/',
  'volume.beta.kubernetes.io/',
];

/** 名称按 DNS-1123 label 校验的 Kind（原版 `F`）。 */
const DNS1123_KINDS = new Set([
  'CronJob',
  'DaemonSet',
  'Deployment',
  'Job',
  'Pod',
  'ReplicaSet',
  'Service',
  'StatefulSet',
]);

/** resource（复数）→ Kind（原版 `H`，仅在对象自带 kind 时作兜底）。 */
const RESOURCE_TO_KIND: Record<string, string> = {
  configmaps: 'ConfigMap',
  controllerrevisions: 'ControllerRevision',
  cronjobs: 'CronJob',
  daemonsets: 'DaemonSet',
  deployments: 'Deployment',
  endpoints: 'Endpoints',
  endpointslices: 'EndpointSlice',
  events: 'Event',
  horizontalpodautoscalers: 'HorizontalPodAutoscaler',
  ingresses: 'Ingress',
  jobs: 'Job',
  leases: 'Lease',
  namespaces: 'Namespace',
  nodes: 'Node',
  persistentvolumeclaims: 'PersistentVolumeClaim',
  persistentvolumes: 'PersistentVolume',
  pods: 'Pod',
  replicasets: 'ReplicaSet',
  secrets: 'Secret',
  services: 'Service',
  statefulsets: 'StatefulSet',
};

const DNS1123_LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const DNS1123_SUBDOMAIN =
  /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;

/** 复制过程中发现的风险/提示（原版 issues，按严重度排序后展示）。 */
export interface CopyIssue {
  code: string;
  params?: Record<string, unknown>;
  severity: 'danger' | 'info' | 'warning';
}

/** 该资源是否允许「从已有对象复制」（原版导出 `i`）。 */
export function isCopyable(resource: string): boolean {
  return Boolean(resource) && !COPY_UNSUPPORTED.has(resource);
}

/** 默认副本名（原版导出 `d`）：原名 + `-copy`；超过 63 字符按 58 截断并去掉尾部 `-`。 */
export function defaultCopyName(name: string): {
  name: string;
  raw: string;
  truncated: boolean;
} {
  const raw = `${name || ''}-copy`;
  return raw.length <= 63
    ? { name: raw, raw, truncated: false }
    : { name: raw.slice(0, 58).replace(/-+$/, ''), raw, truncated: true };
}

/** 名称合法性（原版导出 `v`）：返回 null 表示合法，否则返回原因码。 */
export function validateName(
  name: string,
  kind: string,
): 'dns63' | 'dns253' | 'empty' | null {
  const text = typeof name === 'string' ? name : '';
  if (!text.trim()) return 'empty';
  if (DNS1123_KINDS.has(kind)) {
    return text.length <= 63 && DNS1123_LABEL.test(text) ? null : 'dns63';
  }
  return text.length <= 253 && DNS1123_SUBDOMAIN.test(text) ? null : 'dns253';
}

/** 深拷贝（原版 `de`：优先 structuredClone，失败退回 JSON 往返）。 */
function clone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  try {
    return structuredClone(value);
  } catch {
    // eslint-disable-next-line unicorn/prefer-structured-clone -- 这就是 structuredClone 失败后的兜底路径
    return JSON.parse(JSON.stringify(value)) as T;
  }
}

/** 删服务端字段 + 删 status（原版 `X`）。 */
function stripServerFields(object: Record<string, any>): Record<string, any> {
  const out = clone(object);
  if (!out || typeof out !== 'object') return out;
  const meta = out.metadata;
  if (meta && typeof meta === 'object') {
    for (const key of METADATA_STRIP) Reflect.deleteProperty(meta, key);
    const ann = meta.annotations;
    if (ann && typeof ann === 'object' && !Array.isArray(ann)) {
      for (const key of ANNOTATION_STRIP) Reflect.deleteProperty(ann, key);
      if (Object.keys(ann).length === 0) delete meta.annotations;
    }
  }
  delete out.status;
  return out;
}

/** 把对象里「值等于 from 的标签」改成 to（原版 `q`）。 */
function renameLabelValue(
  object: Record<string, any>,
  from: string,
  to: string,
  options: { selector?: boolean } = {},
): string[] {
  if (!object || typeof object !== 'object' || !from || !to || from === to) {
    return [];
  }
  const changed = new Set<string>();
  const visit = (labels: any) => {
    if (!labels || typeof labels !== 'object' || Array.isArray(labels)) return;
    for (const key of Object.keys(labels)) {
      if (labels[key] === from) {
        labels[key] = to;
        changed.add(key);
      }
    }
  };
  if (options.selector !== false) {
    visit(object?.spec?.selector);
    visit(object?.spec?.selector?.matchLabels);
    visit(object?.spec?.template?.metadata?.labels);
    visit(object?.spec?.jobTemplate?.spec?.template?.metadata?.labels);
  }
  const labels = object?.metadata?.labels;
  if (
    labels &&
    typeof labels === 'object' &&
    labels[NAME_ANNOTATION] === from
  ) {
    labels[NAME_ANNOTATION] = to;
    changed.add(NAME_ANNOTATION);
  }
  return [...changed];
}

/** Job/CronJob：删 selector 与控制器引用标签（原版 `Q`）。 */
function stripJobSelector(object: Record<string, any>) {
  if (!object || typeof object !== 'object') return;
  const dropUid = (labels: any) => {
    if (!labels || typeof labels !== 'object' || Array.isArray(labels)) return;
    for (const key of JOB_CONTROLLER_LABELS)
      Reflect.deleteProperty(labels, key);
  };
  const dropSelector = (spec: any) => {
    if (!spec || typeof spec !== 'object') return;
    delete spec.selector;
    delete spec.manualSelector;
  };
  dropSelector(object.spec);
  dropUid(object?.spec?.template?.metadata?.labels);
  const jobSpec = object?.spec?.jobTemplate?.spec;
  if (jobSpec && typeof jobSpec === 'object') {
    dropSelector(jobSpec);
    dropUid(jobSpec?.template?.metadata?.labels);
  }
}

/**
 * 主对象 Kind（原版 `fe`）。
 *
 * 导出出来是给「创建副本」弹窗做名称校验用的：列表接口返回的 items **不保证带 kind**，
 * 只靠 item.kind 会判成空串 ⇒ 名称规范会从 DNS-1123 label(63) 放宽到 subdomain(253)。
 */
export function resolveKind(
  object: Record<string, any>,
  resource: string,
): string {
  const kind = typeof object?.kind === 'string' ? object.kind : '';
  return kind || RESOURCE_TO_KIND[resource || ''] || '';
}

/** 逐类资源修复（原版 `x`）。 */
function applyKindFixups(
  object: Record<string, any>,
  ctx: {
    clusterId: string;
    issues: CopyIssue[];
    kind: string;
    sourceClusterId: string;
  },
) {
  switch (ctx.kind) {
    case 'CronJob':
    case 'Job': {
      stripJobSelector(object);
      ctx.issues.push({ code: 'job-selector-removed', severity: 'info' });
      break;
    }
    case 'DaemonSet': {
      // 跨集群复制守护进程集：目标集群节点标签可能完全不同
      if (ctx.sourceClusterId === ctx.clusterId) {
        ctx.issues.push({ code: 'daemonset-node-wide', severity: 'warning' });
      }
      break;
    }
    case 'HorizontalPodAutoscaler': {
      const target = object?.spec?.scaleTargetRef?.name;
      if (typeof target === 'string' && target) {
        ctx.issues.push({
          code: 'hpa-target',
          params: { name: target },
          severity: 'warning',
        });
      }
      break;
    }
    case 'Ingress': {
      stripIngressBackends(object, ctx.issues);
      break;
    }
    case 'PersistentVolume': {
      if (object?.spec && typeof object.spec === 'object') {
        delete object.spec.claimRef;
      }
      ctx.issues.push({ code: 'pv-claim-ref', severity: 'info' });
      break;
    }
    case 'PersistentVolumeClaim': {
      stripPvcBinding(object);
      break;
    }
    case 'Service': {
      stripServiceRuntimeFields(object, ctx.issues);
      break;
    }
  }
}

/** Ingress：后端指向未复制的 Service ⇒ 提示（原版 `re`）。 */
function stripIngressBackends(
  object: Record<string, any>,
  issues: CopyIssue[],
) {
  const spec = object?.spec;
  if (!spec || typeof spec !== 'object') return;
  const seen = new Set<string>();
  const seenTls = new Set<string>();
  const visit = (backend: any) => {
    if (!backend || typeof backend !== 'object') return;
    const service =
      backend.service && typeof backend.service === 'object'
        ? backend.service
        : undefined;
    const name =
      (service && typeof service.name === 'string' && service.name) ||
      (typeof backend.serviceName === 'string' ? backend.serviceName : '');
    if (!name || seen.has(name)) return;
    seen.add(name);
    issues.push({
      code: 'ingress-backend',
      params: { serviceName: name },
      severity: 'warning',
    });
  };
  for (const rule of Array.isArray(spec.rules) ? spec.rules : []) {
    for (const path of Array.isArray(rule?.http?.paths)
      ? rule.http.paths
      : []) {
      visit(path?.backend);
    }
  }
  visit(spec.defaultBackend);
  for (const tls of Array.isArray(spec.tls) ? spec.tls : []) {
    const name = tls?.secretName;
    if (typeof name !== 'string' || !name || seenTls.has(name)) continue;
    seenTls.add(name);
    issues.push({
      code: 'tls-secret',
      params: { name },
      severity: 'warning',
    });
  }
}

/** Service：清掉会冲突的运行时字段（原版 `te`）。 */
function stripServiceRuntimeFields(
  object: Record<string, any>,
  issues: CopyIssue[],
) {
  const spec = object?.spec;
  if (!spec || typeof spec !== 'object') return;
  // headless（clusterIP: None）要保留，否则会变成普通 Service
  if (spec.clusterIP !== 'None') delete spec.clusterIP;
  delete spec.clusterIPs;
  delete spec.ipFamilies;
  delete spec.ipFamilyPolicy;
  if (Array.isArray(spec.ports)) {
    for (const port of spec.ports) {
      if (port && typeof port === 'object') delete port.nodePort;
    }
  }
  delete spec.healthCheckNodePort;
  if (typeof spec.loadBalancerIP === 'string' && spec.loadBalancerIP) {
    issues.push({
      code: 'loadbalancer-ip',
      params: { ip: spec.loadBalancerIP },
      severity: 'warning',
    });
    delete spec.loadBalancerIP;
  }
}

/** PVC：清静态绑定残留（原版 `se`）。 */
function stripPvcBinding(object: Record<string, any>) {
  const spec = object?.spec;
  if (spec && typeof spec === 'object') delete spec.volumeName;
  const ann = object?.metadata?.annotations;
  if (ann && typeof ann === 'object' && !Array.isArray(ann)) {
    for (const key of Object.keys(ann)) {
      if (PVC_ANNOTATION_PREFIXES.some((p) => key.startsWith(p)))
        Reflect.deleteProperty(ann, key);
    }
    if (Object.keys(ann).length === 0) delete object.metadata.annotations;
  }
}

/** 来源注解值：集群/名称空间/Kind/名称（原版 `E`）。 */
function copiedFromValue(ctx: {
  kind: string;
  sourceClusterId: string;
  sourceName: string;
  sourceNamespace: string;
}): string {
  return [ctx.sourceClusterId, ctx.sourceNamespace, ctx.kind, ctx.sourceName]
    .filter((x) => typeof x === 'string' && x.length > 0)
    .join('/');
}

/** 复制一个对象（原版 `w`）。 */
export function buildCopyObject(
  source: Record<string, any>,
  ctx: {
    annotateSource: boolean;
    /** apiVersion 全形态（列表项的 items 里可能缺 apiVersion/kind，用它兜底）。 */
    apiVersion?: string;
    clusterId: string;
    issues: CopyIssue[];
    kind?: string;
    renameSelectorLabels?: boolean;
    resource?: string;
    sourceClusterId: string;
    sourceName: string;
    sourceNamespace: string;
    targetName: string;
    targetNamespace?: string;
  },
): Record<string, any> {
  const object = stripServerFields(source);
  if (!object || typeof object !== 'object') return object;
  if (!object.metadata || typeof object.metadata !== 'object') {
    object.metadata = {};
  }
  const kind = ctx.kind || resolveKind(object, ctx.resource || '');
  const renameSelectorLabels = ctx.renameSelectorLabels !== false;

  object.metadata.name = ctx.targetName;
  if (ctx.targetNamespace) object.metadata.namespace = ctx.targetNamespace;
  else delete object.metadata.namespace;

  // 来源注解：先删后按需写（避免把源对象的同名注解带过来）
  const annotations = object.metadata.annotations;
  if (
    annotations &&
    typeof annotations === 'object' &&
    !Array.isArray(annotations)
  ) {
    Reflect.deleteProperty(annotations, COPIED_FROM_ANNOTATION);
    if (ctx.annotateSource) {
      annotations[COPIED_FROM_ANNOTATION] = copiedFromValue({
        kind,
        sourceClusterId: ctx.sourceClusterId,
        sourceName: ctx.sourceName,
        sourceNamespace: ctx.sourceNamespace,
      });
    }
  } else if (ctx.annotateSource) {
    object.metadata.annotations = {
      [COPIED_FROM_ANNOTATION]: copiedFromValue({
        kind,
        sourceClusterId: ctx.sourceClusterId,
        sourceName: ctx.sourceName,
        sourceNamespace: ctx.sourceNamespace,
      }),
    };
  }

  const renames = [{ from: ctx.sourceName, to: ctx.targetName }].filter(
    (r) => r.from && r.to && r.from !== r.to,
  );

  const before = { ...selectorLabels(object) };
  for (const rename of renames) {
    renameLabelValue(object, rename.from, rename.to, {
      selector: renameSelectorLabels,
    });
  }
  const after = { ...selectorLabels(object) };

  if (renameSelectorLabels) {
    const renamed = Object.keys(before).filter((key) =>
      renames.some((r) => before[key] === r.from && after[key] === r.to),
    );
    if (renamed.length > 0) {
      ctx.issues.push({
        code: 'selector-renamed',
        params: { count: renamed.length, keys: renamed.join(', ') },
        severity: 'info',
      });
    }
  } else if (
    Object.values(selectorLabels(object)).some((value) =>
      renames.some((r) => r.from === value),
    )
  ) {
    ctx.issues.push({ code: 'selector-shared', severity: 'danger' });
  }

  checkSelectorMismatch(object, ctx.issues);
  applyKindFixups(object, {
    clusterId: ctx.clusterId,
    issues: ctx.issues,
    kind,
    sourceClusterId: ctx.sourceClusterId,
  });

  // apiVersion / kind 放到最前面（列表接口返回的 items 不保证带这两个字段，
  // 缺了 apiserver 会拒收「Object 'Kind' is missing」⇒ 用上下文兜底）
  const { apiVersion: objectApiVersion, kind: objectKind, ...rest } = object;
  return {
    apiVersion: objectApiVersion ?? ctx.apiVersion ?? '',
    kind: objectKind ?? kind,
    ...rest,
  } as Record<string, any>;
}

/** spec.selector 与模板标签的匹配校验（原版 `ae`，不一致 ⇒ 警告）。 */
function checkSelectorMismatch(
  object: Record<string, any>,
  issues: CopyIssue[],
) {
  const template = object?.spec?.template;
  if (!template || typeof template !== 'object') return;
  const selector = selectorLabels(object);
  if (Object.keys(selector).length === 0) return;
  const labels = templateLabels(object);
  const mismatch = Object.keys(selector).some(
    (key) => labels[key] !== selector[key],
  );
  if (mismatch) {
    issues.push({ code: 'selector-mismatch', severity: 'warning' });
  }
}

/** spec.selector（matchLabels 优先，退回普通 map）：原版 `N`。 */
function selectorLabels(object: Record<string, any>): Record<string, string> {
  const selector = object?.spec?.selector;
  if (!selector || typeof selector !== 'object' || Array.isArray(selector)) {
    return {};
  }
  const source =
    selector.matchLabels &&
    typeof selector.matchLabels === 'object' &&
    !Array.isArray(selector.matchLabels)
      ? selector.matchLabels
      : selector;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

/** 模板标签：原版 `C`。 */
function templateLabels(object: Record<string, any>): Record<string, string> {
  const labels = object?.spec?.template?.metadata?.labels;
  if (!labels || typeof labels !== 'object' || Array.isArray(labels)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(labels)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

/** 去重 + 按严重度排序（原版 `ie`/严重度表 `O`：danger < warning < info）。 */
export function sortIssues(issues: CopyIssue[]): CopyIssue[] {
  const order: Record<string, number> = { danger: 0, warning: 1, info: 2 };
  const seen = new Set<string>();
  const out: CopyIssue[] = [];
  for (const issue of issues) {
    const key = `${issue.code}|${issue.severity}|${JSON.stringify(issue.params ?? {})}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue);
  }
  const rank = (issue: CopyIssue) => order[issue.severity] ?? 3;
  return out.toSorted((a, b) => rank(a) - rank(b));
}
