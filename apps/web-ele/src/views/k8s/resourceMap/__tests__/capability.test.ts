import { describe, expect, it } from 'vitest';

import { probeCapabilities, probeOne } from '../capability';

/**
 * 造一个带 HTTP 状态的 Error。
 *
 * capability.ts 的 statusOf 读 `e?.response?.status ?? e?.status ?? 0`，
 * 所以把 status 挂成自有字段即可命中；用 Error 而不是裸对象是为了满足
 * prefer-promise-reject-errors（reject 只传 Error）。
 */
function httpError(status: number): Error {
  return Object.assign(new Error(`http ${status}`), { response: { status } });
}

/** 构造一个可控的探测依赖。 */
function deps(opts: {
  cachedResult?: () => Promise<unknown[]>;
  directResult?: () => Promise<unknown>;
}) {
  return {
    cached: () => (opts.cachedResult ?? (() => Promise.resolve([])))(),
    direct: () => (opts.directResult ?? (() => Promise.resolve({})))(),
  };
}

const spec = {
  apiGroup: 'gateway.networking.k8s.io',
  namespace: '',
  namespaced: false,
  resource: 'gatewayclasses',
};

describe('能力探测（缓存 → 直连 → 只认 404）', () => {
  it('缓存命中即认为存在（不发直连）', async () => {
    let directCalled = false;
    const d = {
      cached: () => Promise.resolve([{ ok: 1 }]),
      direct: () => {
        directCalled = true;
        return Promise.resolve({});
      },
    };
    await expect(probeOne(d, spec)).resolves.toBe(true);
    expect(directCalled).toBe(false);
  });

  it('缓存失败、直连成功 ⇒ 存在', async () => {
    const d = deps({
      cachedResult: () => Promise.reject(new Error('cache miss')),
      directResult: () => Promise.resolve({ items: [] }),
    });
    await expect(probeOne(d, spec)).resolves.toBe(true);
  });

  it('两次都 404 ⇒ 不存在', async () => {
    const err = httpError(404);
    const d = deps({
      cachedResult: () => Promise.reject(err),
      directResult: () => Promise.reject(err),
    });
    await expect(probeOne(d, spec)).resolves.toBe(false);
  });

  it('探测自身失败（500/网络）按存在处理，不能误藏资源', async () => {
    const d = deps({
      cachedResult: () => Promise.reject(httpError(500)),
      directResult: () => Promise.reject(new Error('network')),
    });
    await expect(probeOne(d, spec)).resolves.toBe(true);
  });

  it('probeCapabilities 两项并发各自判定', async () => {
    const d = deps({
      cachedResult: () => Promise.reject(httpError(404)),
      directResult: () => Promise.reject(httpError(404)),
    });
    await expect(probeCapabilities(d)).resolves.toEqual({
      gateway: false,
      jobset: false,
    });
  });
});
