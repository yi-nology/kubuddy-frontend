import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { logRequestOutcome } from '../logging';

/**
 * 集群代理 4xx 的日志口径（2026-12-11 用户决定「收敛成静默失败」）。
 *
 * 背景：k8s 列表页的范围树对每个集群预载一次
 * `/k8s-api/<cid>/api/v1/namespaces`；凭据失效的集群回原生 Status 401、
 * 无权限的集群回 403 —— 这不是 KuBuddy 的故障，页面已降级为空列表。
 * 此前按 error 级记日志 ⇒ 每次打开列表页刷一条红色错误。
 */
/**
 * 构造一次失败请求的 outcome。
 *
 * ⚠️ error 形状按**真实 rejected 分支**来：axios error 的 message 是框架文案
 * （"Request failed with status code 403"），后端信封文案在
 * `error.response.data.message` 里 —— 静默判据必须从那儿取。
 */
function outcome(url: string, status: number, bodyMessage = 'boom') {
  return {
    config: { method: 'get', url } as any,
    durationMs: 12,
    error: Object.assign(
      new Error(`Request failed with status code ${status}`),
      {
        response: { status, data: { message: bodyMessage, code: status } },
      },
    ),
    ok: false,
    status,
  };
}

describe('logRequestOutcome —— 集群代理失败的静默口径', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('集群代理 401/403/404 ⇒ 不记 error（预期内拒绝）', () => {
    for (const status of [401, 403, 404]) {
      logRequestOutcome(
        outcome('/k8s-api/a34hv91r1l34/api/v1/namespaces', status),
      );
    }
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('k8s-proxy 路径同样静默', () => {
    logRequestOutcome(
      outcome('/k8s-proxy/c1/api/v1/namespaces/ns/services/x/proxy/', 404),
    );
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('/api/** 的 4xx 仍然按 error 记（不能吞掉真正的接口故障）', () => {
    logRequestOutcome(outcome('/api/cluster.kubuddy.cn/v4/cluster-cache', 403));
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it('集群代理的 5xx 仍然按 error 记', () => {
    logRequestOutcome(outcome('/k8s-api/c1/api/v1/namespaces', 500));
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  /*
   * 「目标集群拒绝」型 403（2026-12-11 实测 43 环境）：
   * 后端 cluster-cache/direct 把 apiserver 的 403 原样透传成
   * 「无权限访问集群 <cid> 的资源 <resource>」（cluster_cache2.go:1131）。
   * 它走的是 /api/** 路径（不是集群代理路径），但语义同属「目标集群拒绝」——
   * 前端已按「无权限」分类并禁用该数据源，页面本身是好的 ⇒ 不该刷 error。
   */
  it('目标集群拒绝型 403（/api/** 路径）⇒ 不记 error', () => {
    logRequestOutcome(
      outcome(
        '/api/cluster.kubuddy.cn/v4/cluster-cache/direct?apiGroup=&resource=persistentvolumeclaims',
        403,
        '无权限访问集群 a3572cfsc2kg 的资源 persistentvolumeclaims',
      ),
    );
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('/api/** 上**其它** 403 仍然按 error 记（不能吞掉真正的接口故障）', () => {
    logRequestOutcome(
      outcome(
        '/api/cluster.kubuddy.cn/v4/cluster-cache/direct',
        403,
        '没有权限',
      ),
    );
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it('目标集群拒绝文案只在 403 时豁免（同样文案配 500 仍记 error）', () => {
    logRequestOutcome(
      outcome(
        '/api/cluster.kuboard.cn/v4/cluster-cache/direct',
        500,
        '无权限访问集群 c1 的资源 x',
      ),
    );
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
