import { describe, expect, it } from 'vitest';

import { diffLines, diffSummary, isSameYaml } from '../yamlDiff';

/**
 * 「对比 YAML」确认框的纯计算层回归。
 *
 * 原版口径：保存前把改动行展示出来，只显示改动附近 3 行上下文；
 * 未改动则直接保存（不弹确认）。
 */
describe('yamlDiff', () => {
  const before = [
    'apiVersion: apps/v1',
    'kind: Deployment',
    'metadata:',
    '  name: demo',
    'spec:',
    '  replicas: 2',
    '  template:',
    '    spec:',
    '      containers:',
    '      - image: nginx:1.25',
    '        name: web',
  ].join('\n');

  it('未改动：isSameYaml 为真，diff 为空', () => {
    expect(isSameYaml(before, before)).toBe(true);
    expect(diffLines(before, before)).toEqual([]);
    expect(diffSummary(diffLines(before, before))).toEqual({
      added: 0,
      removed: 0,
    });
  });

  it('副本数 2 → 3：一删一增，且都带上下文', () => {
    const after = before.replace('replicas: 2', 'replicas: 3');
    const rows = diffLines(before, after);
    const dels = rows.filter((r) => r.kind === 'del');
    const adds = rows.filter((r) => r.kind === 'add');
    expect(dels.map((r) => r.text)).toEqual(['  replicas: 2']);
    expect(adds.map((r) => r.text)).toEqual(['  replicas: 3']);
    // 上下文：改动行前后各最多 3 行，且不出现整份文件
    expect(rows.filter((r) => r.kind === 'context').length).toBeLessThanOrEqual(
      6,
    );
    expect(rows.length).toBeLessThan(11);
    expect(diffSummary(rows)).toEqual({ added: 1, removed: 1 });
  });

  it('新增一段容器：只增不删', () => {
    const after = `${before}\n      - image: redis:7\n        name: cache`;
    const rows = diffLines(before, after);
    expect(diffSummary(rows)).toEqual({ added: 2, removed: 0 });
    expect(
      rows.some((r) => r.kind === 'add' && r.text.includes('redis:7')),
    ).toBe(true);
  });

  it('删除整段：只删不增，且上下文只保留尾部 3 行', () => {
    const after = before.split('\n').slice(0, 5).join('\n');
    const rows = diffLines(before, after);
    expect(diffSummary(rows).removed).toBe(6);
    expect(diffSummary(rows).added).toBe(0);
    expect(rows.filter((r) => r.kind === 'context').length).toBeLessThanOrEqual(
      3,
    );
  });

  it('cRLF 与行尾差异不被当成改动', () => {
    const crlf = before.replaceAll('\n', '\r\n');
    expect(isSameYaml(before, crlf)).toBe(true);
    expect(diffLines(before, crlf)).toEqual([]);
  });

  it('改动分散在多处时，每处都保留上下文', () => {
    const after = before
      .replace('kind: Deployment', 'kind: Deployment')
      .replace('name: demo', 'name: demo2')
      .replace('nginx:1.25', 'nginx:1.27');
    const rows = diffLines(before, after);
    const dels = rows.filter((r) => r.kind === 'del');
    expect(dels.length).toBe(2);
    expect(diffSummary(rows)).toEqual({ added: 2, removed: 2 });
  });
});
