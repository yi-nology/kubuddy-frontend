import { describe, expect, it } from 'vitest';

import {
  decodeHelmValues,
  HELM_PREFILL_VALUES_KEY,
  parseHelmPrefillQuery,
} from '../prefill';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    size: () => map.size,
  };
}

describe('helm 安装页预填契约（#90）', () => {
  it('读取 repo / name / version 与 base64 values', () => {
    const raw = 'replicaCount: 2\nimage:\n  tag: "1.0"\n';
    const b64 = btoa(unescape(encodeURIComponent(raw)));
    const out = parseHelmPrefillQuery({
      name: 'nginx',
      repo: 'bitnami',
      values: b64,
      version: '1.2.3',
    });
    expect(out).toEqual({
      chart: 'nginx',
      repo: 'bitnami',
      values: raw,
      version: '1.2.3',
    });
  });

  it('兼容旧 chart 参数（repo/name）', () => {
    const out = parseHelmPrefillQuery({
      chart: 'bitnami/nginx',
      version: '1.0.0',
    });
    expect(out.chart).toBe('nginx');
    expect(out.repo).toBe('bitnami');
  });

  it('大 values 走 sessionStorage 并优先于 query.values', () => {
    const storage = memoryStorage({
      [HELM_PREFILL_VALUES_KEY]: 'big: values',
    });
    const out = parseHelmPrefillQuery(
      { name: 'nginx', repo: 'bitnami', values: 'eA==' },
      storage,
    );
    expect(out.values).toBe('big: values');
    // 读后清理，避免残留到下一次安装
    expect(storage.size()).toBe(0);
  });

  it('非法 base64 不抛错', () => {
    expect(decodeHelmValues('@@@')).toBeUndefined();
  });
});
