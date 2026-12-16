import { describe, expect, it } from 'vitest';

import {
  copyYaml,
  detailYaml,
  javaHashMapOrder,
  javaStringHash,
} from '../detailYaml';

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
 * ISSUE-163：键序对齐原版 Java `HashMap` 桶序。
 *
 * 期望值都来自 2026-12-16 对原版 30895 的实测（cluster-cache 原始报文 +
 * 详情抽屉 YAML 文本），不是猜的。
 */
describe('详情抽屉 YAML 键序（ISSUE-163）', () => {
  it('javaStringHash 与 Java String.hashCode 一致', () => {
    // Java: "metadata".hashCode() = 3844963119（无符号）
    expect(javaStringHash('metadata')).toBe(3_844_963_119);
    // Java: "kind".hashCode() = 3292052
    expect(javaStringHash('kind')).toBe(3_292_052);
  });

  it('configMap 顶层按桶序：metadata → apiVersion → data → kind', () => {
    const text = detailYaml({
      apiVersion: 'v1',
      data: { 'ca.crt': 'x' },
      kind: 'ConfigMap',
      metadata: { name: 'kube-root-ca.crt', namespace: 'default' },
    });
    expect(text.split('\n').filter((l) => l && !l.startsWith(' '))).toEqual([
      'metadata:',
      'apiVersion: v1',
      'data:',
      'kind: ConfigMap',
    ]);
  });

  it('metadata 内部按桶序：uid → resourceVersion → name → …', () => {
    const text = detailYaml({
      apiVersion: 'v1',
      kind: 'ConfigMap',
      metadata: {
        annotations: { a: 'b' },
        creationTimestamp: '2026-12-07T06:17:29Z',
        name: 'kube-root-ca.crt',
        namespace: 'default',
        resourceVersion: '535',
        uid: '38640923-f563-4d91-92c5-1958a901e145',
      },
    });
    const metaKeys = text
      .split('\n')
      .filter((l) => l.startsWith('  ') && !l.startsWith('    '))
      .map((l) => l.trim().split(':')[0]);
    expect(metaKeys).toEqual([
      'uid',
      'resourceVersion',
      'name',
      'namespace',
      'creationTimestamp',
      'annotations',
    ]);
  });

  it('service 顶层保留 apiVersion 在 spec 之前（原版实测顺序）', () => {
    const text = detailYaml({
      apiVersion: 'v1',
      kind: 'Service',
      metadata: { name: 'kubernetes', namespace: 'default' },
      spec: { ports: [] },
      status: { loadBalancer: {} },
    });
    const top = text.split('\n').filter((l) => l && !l.startsWith(' '));
    expect(top.slice(0, 3)).toEqual(['metadata:', 'apiVersion: v1', 'spec:']);
  });

  it('嵌套结构（spec.containers）保持 Kubernetes 原始字段序', () => {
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
    const iImage = idx('image: alpine');
    const iPolicy = idx('imagePullPolicy');
    const iName = idx('name: c');
    expect(iImage).toBeGreaterThanOrEqual(0);
    expect(iPolicy).toBeGreaterThan(iImage);
    expect(iName).toBeGreaterThan(iPolicy);
  });

  it('javaHashMapOrder 会按桶序重排（不是字母序）', () => {
    const keys = javaHashMapOrder(
      { apiVersion: 1, data: 1, kind: 1, metadata: 1 },
      ['metadata', 'data', 'kind', 'apiVersion'],
    );
    expect(keys).toEqual(['metadata', 'apiVersion', 'data', 'kind']);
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
      .map((l) => l.split(':')[0]);
    expect(tops).toEqual(['z', 'a', 'metadata']);
  });

  it('空对象 / 畸形输入不抛', () => {
    expect(() => copyYaml(null)).not.toThrow();
    expect(() => copyYaml(undefined)).not.toThrow();
    expect(copyYaml({})).toBe('{}\n');
  });
});
