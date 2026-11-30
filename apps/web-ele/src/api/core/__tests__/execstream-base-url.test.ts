import { describe, expect, it } from 'vitest';

/**
 * 流式服务基址的端口推导（ISSUE：43 环境流式通道连不上）。
 *
 * 背景：容器内流式服务监听 19095，但 **NodePort 范围是 30000-32767** ⇒
 * 对外暴露的是 30894（主端口 30893 + 1，两套部署清单一致）。
 * 前端若按容器内端口 19095 连，浏览器直接「连接被拒」（不是 404）。
 *
 * 判据：NodePort 形态 ⇒ 主端口 +1；同源 80/443 与本地 dev ⇒ 仍用 19095。
 */
describe('streamBaseUrl 端口推导', () => {
  // 复刻 src/api/core/execstream.ts 的推导逻辑（不含 import.meta.env 覆盖分支）。
  const derive = (loc: {
    hostname: string;
    port: string;
    protocol: string;
  }): string => {
    const STREAM_PORT = 19_095;
    const pagePort = loc.port;
    const n = pagePort ? Number(pagePort) : Number.NaN;
    if (Number.isInteger(n) && n >= 30_000 && n <= 32_767) {
      return `${loc.protocol}//${loc.hostname}:${n + 1}`;
    }
    return `${loc.protocol}//${loc.hostname}:${STREAM_PORT}`;
  };

  it('43 集群 NodePort ⇒ 流式 nodePort 30894', () => {
    expect(
      derive({ protocol: 'http:', hostname: '10.60.226.43', port: '30893' }),
    ).toBe('http://10.60.226.43:30894');
  });

  it('home-k8s NodePort ⇒ 同样是 30894（两套清单端口一致）', () => {
    expect(
      derive({ protocol: 'http:', hostname: '10.10.10.22', port: '30893' }),
    ).toBe('http://10.10.10.22:30894');
  });

  it('同源 80（无端口）⇒ 兜底容器内 19095', () => {
    expect(derive({ protocol: 'http:', hostname: 'x.com', port: '' })).toBe(
      'http://x.com:19095',
    );
  });

  it('同源 443 ⇒ 兜底 19095（不做 +1）', () => {
    expect(derive({ protocol: 'https:', hostname: 'x.com', port: '443' })).toBe(
      'https://x.com:19095',
    );
  });

  it('本地 dev（19090）⇒ 兜底 19095（后端流式端口未变）', () => {
    expect(
      derive({ protocol: 'http:', hostname: '127.0.0.1', port: '19090' }),
    ).toBe('http://127.0.0.1:19095');
  });
});
