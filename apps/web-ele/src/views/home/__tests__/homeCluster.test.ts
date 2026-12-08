import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * 首页默认集群 = 全站「当前集群」优先，不在可访问集合里才退到第一个。
 *
 * 2026-12-07 实测：复刻导入 4 个集群，页头/资源页用当前集群，首页原先一律取 list[0]
 * ⇒ 页头写 A、首页「异常工作负载」显示 B（同一台异常 Pod 在原版首页可见、复刻看不到）。
 * 原版只有 1 个集群看不出这个分叉。
 */
function src(rel: string): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const hit = join(dir, rel);
    if (existsSync(hit)) return readFileSync(hit, 'utf8');
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`找不到 ${rel}`);
}

const home = src('apps/web-ele/src/views/home/index.vue');

describe('首页默认集群', () => {
  it('有统一的取值函数，且优先当前集群', () => {
    expect(home).toContain('function pickDefaultClusterId');
    expect(home).toMatch(/list\.some\(\(c\) => c\.id === current\)/);
    expect(home).toContain('clusterStore.currentId');
  });

  it('可访问集群的 watcher 与 onMounted 都走它（别再各自取 list[0]）', () => {
    const callSites = home.match(/pickDefaultClusterId\(/g) ?? [];
    // 1 处定义 + 2 处调用（watcher / onMounted）
    expect(callSites.length).toBeGreaterThanOrEqual(3);
    expect(home).not.toMatch(/const first = list\[0\];/);
    expect(home).not.toMatch(/const first = accessibleClusters\.value\[0\];/);
  });
});
