import { describe, expect, it } from 'vitest';

import { copyYaml, detailYaml } from '../detailYaml';

const sample = {
  apiVersion: 'v1',
  kind: 'Pod',
  metadata: {
    annotations: {
      'kubectl.kubernetes.io/last-applied-configuration': JSON.stringify({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: { name: 'kb-image-import' },
        spec: { containers: [{ image: 'alpine:3.20', name: 'importer' }] },
        status: { phase: 'Running' },
      }),
    },
    managedFields: [{ manager: 'kubectl' }],
    name: 'kb-image-import',
    namespace: 'kuboard',
  },
  spec: { containers: [{ image: 'alpine:3.20', name: 'importer' }] },
  status: { phase: 'Succeeded' },
};

describe('详情抽屉 YAML 生成', () => {
  it('默认隐藏 managedFields 与 status', () => {
    const text = detailYaml(sample);
    expect(text).toContain('name: kb-image-import');
    expect(text).not.toContain('managedFields');
    expect(text).not.toContain('status:');
    expect(text).not.toContain('phase: Succeeded');
  });

  it('两个开关可分别关闭（保留对应字段）', () => {
    const text = detailYaml(sample, {
      hideManagedFields: false,
      hideStatus: false,
    });
    expect(text).toContain('managedFields:');
    expect(text).toContain('status:');
    expect(text).toContain('phase: Succeeded');
  });

  it('长单行注解按块标量输出且不改调用方对象', () => {
    const text = detailYaml(sample);
    expect(text).toContain('last-applied-configuration: |');
    expect(text).toContain('"name":"kb-image-import"');
    expect(sample.metadata.managedFields).toHaveLength(1);
    expect(sample.status.phase).toBe('Succeeded');
  });

  it('空对象 / 畸形输入不抛', () => {
    expect(() => detailYaml(null)).not.toThrow();
    expect(() => detailYaml(undefined)).not.toThrow();
    expect(detailYaml({})).toBe('{}');
  });
});

/**
 * ISSUE-170：键序不再由前端重排，等于传入对象自身的键序。
 *
 * 原版的键序来自后端 Jackson 绑定的 Java HashMap 迭代序；复刻后端
 * clusterObjectContent 现在直接输出同一顺序（10 种资源 75 个对象实测：
 * 顶层 72/75、metadata 75/75 与原版一致，余下 3 个是原版被 watch 改写过
 * 的对象）。前端再按旧模型重排会把 158 个真实对象里的 80 个改错。
 */
describe('详情抽屉 YAML 键序（ISSUE-170）', () => {
  it('顶层保持传入对象的键序（metadata → apiVersion → kind → spec → status）', () => {
    const text = detailYaml(
      {
        metadata: { name: 'kubuddy-service', namespace: 'kuboard' },
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        spec: { replicas: 1 },
        status: { readyReplicas: 1 },
      },
      { hideStatus: false },
    );
    const top = text.split('\n').filter((l) => l && !l.startsWith(' '));
    expect(top.map((l) => l.split(':', 1)[0])).toEqual([
      'metadata',
      'apiVersion',
      'kind',
      'spec',
      'status',
    ]);
  });

  it('metadata 保持传入对象的键序（不重排成桶序）', () => {
    const text = detailYaml({
      metadata: {
        name: 'default',
        namespace: 'kuboard',
        uid: 'u-1',
        resourceVersion: '123',
        creationTimestamp: '2026-12-06T10:22:12Z',
      },
    });
    const metaKeys = text
      .split('\n')
      .filter((l) => l.startsWith('  ') && !l.startsWith('    '))
      .map((l) => l.trim().split(':', 1)[0]);
    expect(metaKeys).toEqual([
      'name',
      'namespace',
      'uid',
      'resourceVersion',
      'creationTimestamp',
    ]);
  });

  it('嵌套结构（spec.containers）保持传入顺序', () => {
    const text = detailYaml({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'p', namespace: 'default' },
      spec: {
        containers: [
          {
            image: 'alpine',
            imagePullPolicy: 'IfNotPresent',
            name: 'c',
            ports: [],
          },
        ],
      },
    });
    const idx = (needle: string) => text.indexOf(needle);
    expect(idx('image: alpine')).toBeGreaterThanOrEqual(0);
    expect(idx('imagePullPolicy')).toBeGreaterThan(idx('image: alpine'));
    expect(idx('name: c')).toBeGreaterThan(idx('imagePullPolicy'));
  });
});

/**
 * 「复制」按钮复制出的文本（js-yaml 默认 dump 风格）。
 *
 * 期望值来自 2026-12-17 对原版 30895 的实测（Pod kb-image-import 点「复制」，
 * 注入假 clipboard 抓到 5493 字符，与 js-yaml 4.1.1 `dump(obj)` 逐字节相等）。
 */
describe('复制 YAML 文本（js-yaml 默认 dump 风格）', () => {
  it('字符串加单引号、末尾带换行（编辑器那份不是这样）', () => {
    const text = copyYaml({
      apiVersion: 'v1',
      kind: 'ConfigMap',
      metadata: { name: 'kb-chartrepo', resourceVersion: '56962651' },
    });
    // 数字样的字符串被 js-yaml 加单引号；普通字符串不加。
    expect(text).toContain("resourceVersion: '56962651'");
    expect(text).toContain('name: kb-chartrepo');
    expect(text).toContain('apiVersion: v1');
    expect(text.endsWith('\n')).toBe(true);
    // 编辑器显示的那份是双引号、无尾换行 —— 两者确实不同
    expect(detailYaml({ metadata: { name: 'a' } })).not.toContain("'");
  });

  it('按 80 列折行（长单行注解折成多行，不用块标量）', () => {
    // js-yaml 只在空白处折行（原版实测的注解里 `sleep 3600` 恰好有空格 ⇒ 折行）
    const long = JSON.stringify({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'kb-image-import', namespace: 'kuboard' },
      spec: {
        containers: [
          {
            command: ['sh', '-c', 'sleep 3600'],
            image: 'alpine:3.20',
            name: 'importer',
          },
        ],
      },
    });
    const text = copyYaml({
      metadata: {
        annotations: {
          'kubectl.kubernetes.io/last-applied-configuration': long,
        },
        name: 'kb-image-import',
      },
    });
    // js-yaml 默认用折叠标量 `>-`，并在空白处按 80 列断行
    expect(text).toContain('last-applied-configuration: >');
    expect(text).not.toContain('last-applied-configuration: |');
    // 注解散成了多行（`3600"],"image"…` 那截被折到下一行）
    const folded = text
      .split('\n')
      .filter((l) => l.trimStart().startsWith('{') || l.includes('3600'));
    expect(folded.length).toBeGreaterThan(1);
    expect(folded[0]).toContain('sleep');
    expect(folded[1]).toContain('3600');
    // 编辑器那份用的是块标量 `|`
    expect(
      detailYaml({
        metadata: {
          annotations: {
            'kubectl.kubernetes.io/last-applied-configuration': long,
          },
        },
      }),
    ).toContain('last-applied-configuration: |');
  });

  it('保持传入对象的键序（不重排成桶序）', () => {
    const text = copyYaml({ z: 1, a: 2, metadata: { uid: 'u', name: 'n' } });
    const tops = text
      .split('\n')
      .filter((l) => l && !l.startsWith(' '))
      .map((l) => l.split(':', 1)[0]);
    expect(tops).toEqual(['z', 'a', 'metadata']);
  });

  it('空对象 / 畸形输入不抛', () => {
    expect(() => copyYaml(null)).not.toThrow();
    expect(() => copyYaml(undefined)).not.toThrow();
    expect(copyYaml({})).toBe('{}\n');
  });
});
