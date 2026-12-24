import { describe, expect, it, vi } from 'vitest';

import { buildLogStreamUrl } from '#/api/core/logstream';

// 流式基址依赖 window/location，单测里打桩（推导逻辑另有 execstream-base-url 用例）。
// vi.mock 会被提升到 import 之前 ⇒ 放在 import 之后同样生效，且满足 import/first。
vi.mock('#/api/core/execstream', () => ({
  resolveAccessToken: () => '',
  streamBaseUrl: () => 'http://probe.local:30894',
}));

/**
 * 日志流 URL 必须带上 container。
 *
 * 背景：Pod 有多个容器时，apiserver 收到不带 container 的 pods/log 请求会直接
 * 回 400「a container name must be specified for pod ...」⇒ 前端一旦漏传，
 * 多容器 Pod 的日志页就只剩一条错误（与后端是否透传无关）。
 */
describe('buildLogStreamUrl 的 container 参数', () => {
  const base = {
    clusterId: 'c1',
    namespace: 'default',
    podName: 'p1',
    tailLines: 100,
  };

  it('给了 container ⇒ 出现在查询串里', () => {
    const url = buildLogStreamUrl({ ...base, container: 'beta' });
    const q = new URL(url).searchParams;
    expect(q.get('container')).toBe('beta');
    expect(q.get('follow')).toBeNull(); // follow 由后端固定为 true，不由前端传
    expect(q.get('tailLines')).toBe('100');
    expect(url.startsWith('http://probe.local:30894/k8s-ws/logstream?')).toBe(
      true,
    );
  });

  it('没给 container ⇒ 不出现该键（由 apiserver 判默认容器）', () => {
    const q = new URL(buildLogStreamUrl(base)).searchParams;
    expect(q.has('container')).toBe(false);
  });

  it('给了 charset ⇒ 透传到查询串（#83）', () => {
    const q = new URL(buildLogStreamUrl({ ...base, charset: 'GBK' }))
      .searchParams;
    expect(q.get('charset')).toBe('GBK');
    expect(new URL(buildLogStreamUrl(base)).searchParams.has('charset')).toBe(
      false,
    );
  });
});
