/**
 * 资源全景图 —— 集群能力探测（Gateway API / JobSet）。
 *
 * 原版口径（`resourceMapSources-4YGRUSp7.js` 的 `ee()` / `se()`）：
 *   1. 先查集群缓存里的该资源；成功 ⇒ 认为存在；
 *   2. 失败再直连 apiserver；成功 ⇒ 认为存在；
 *   3. 两次都失败 ⇒ **只有 404 才算「不存在」**，其余一律按存在处理。
 *
 * 第 3 条是关键：把「探测本身失败」（网络抖动 / 权限不足 / 缓存没同步）当成
 * 「没有该能力」，会**藏掉用户真正拥有的资源**。宁可显示一个空分组，也不能误藏。
 *
 * ⚠️ **实测：这段逻辑在日常情况下几乎恒为真**。缓存接口对「没被缓存的资源」返回
 * 的是 **200 + 空列表**（不是 404）⇒ 第一步就成功返回 true。所以原版线上那两个
 * 明明「未缓存」的组（Gateway / JobSet）照样展示 —— 「没装就隐藏」只是代码意图，
 * 实际不生效。我们 1:1 保留该行为（见 RESOURCEMAP-DESIGN §10.1）。
 * 真要实现「没装就隐藏」，得另外查 CRD 列表，那属于超越原版的增强。
 */

/** 探测结果。 */
export interface CapabilityResult {
  /** 是否具备 Gateway API。 */
  gateway: boolean;
  /** 是否具备 JobSet。 */
  jobset: boolean;
}

/** 探测依赖（注入以便单测）。 */
export interface ProbeDeps {
  /** 走集群缓存取数（失败抛错）。 */
  cached: (
    apiGroup: string,
    resource: string,
    namespaced: boolean,
  ) => Promise<unknown[]>;
  /** 走直连取数（失败抛错）。 */
  direct: (
    apiGroup: string,
    resource: string,
    namespaced: boolean,
    namespace: string,
  ) => Promise<unknown>;
}

/** 一个被探测的资源。 */
interface ProbeSpec {
  apiGroup: string;
  /** 直连时用的命名空间（集群级资源传 '*'）。 */
  namespace: string;
  namespaced: boolean;
  resource: string;
}

/** 从错误里取 HTTP 状态。 */
function statusOf(error: unknown): number {
  const e = error as any;
  return Number(e?.response?.status ?? e?.status ?? 0);
}

/** 探测单个资源（见文件头三条口径）。 */
export async function probeOne(
  deps: ProbeDeps,
  spec: ProbeSpec,
): Promise<boolean> {
  try {
    await deps.cached(spec.apiGroup, spec.resource, spec.namespaced);
    return true;
  } catch {
    try {
      await deps.direct(
        spec.apiGroup,
        spec.resource,
        spec.namespaced,
        spec.namespace,
      );
      return true;
    } catch (error) {
      // 只有服务端明确说「没有」才算没有。
      return statusOf(error) !== 404;
    }
  }
}

/** Gateway API 探测目标。 */
const GATEWAY_SPEC: ProbeSpec = {
  apiGroup: 'gateway.networking.k8s.io',
  namespace: '',
  namespaced: false,
  resource: 'gatewayclasses',
};

/** JobSet 探测目标。 */
const JOBSET_SPEC: ProbeSpec = {
  apiGroup: 'jobset.x-k8s.io',
  namespace: '*',
  namespaced: true,
  resource: 'jobsets',
};

/** 并发探测两项能力。 */
export async function probeCapabilities(
  deps: ProbeDeps,
): Promise<CapabilityResult> {
  const [gateway, jobset] = await Promise.all([
    probeOne(deps, GATEWAY_SPEC),
    probeOne(deps, JOBSET_SPEC),
  ]);
  return { gateway, jobset };
}

/**
 * 某能力是否被探测为「不可用」。
 *
 * 注意「未探测」（值 undefined）一律按**可用**处理 —— 探测还没跑完时不能提前把
 * 分组藏掉，否则首帧会闪一下再出现。
 */
export function isUnavailable(
  caps: CapabilityResult | null,
  kind: 'gateway' | 'jobset',
): boolean {
  if (!caps) return false;
  return caps[kind] === false;
}
