import { describe, expect, it } from 'vitest';

import {
  crdSources,
  DATA_SOURCE_GROUPS,
  DATA_SOURCES,
  defaultSourceIds,
} from '../graph';

/**
 * 数据源目录的判据。
 *
 * 期望值全部来自原版 v4.3.7.1 的 `resourceMapSources` 表（8 个分组、项内
 * 顺序、默认勾选），因此这里断言的就是「与原版同形」这件事本身。
 */
describe('数据源目录（对齐原版 resourceMapSources）', () => {
  it('8 个分组，id / label / 默认启用与原版一致', () => {
    expect(
      DATA_SOURCE_GROUPS.map((g) => [g.id, g.label, g.defaultEnabled]),
    ).toEqual([
      ['workloads', '工作负载', true],
      ['storage', '存储', true],
      ['network', '网络', true],
      ['security', '安全', false],
      ['configuration', '配置', true],
      ['cluster', '集群', false],
      ['gateway-beta', 'Gateway (Beta)', false],
      ['customresource', '自定义资源', false],
    ]);
  });

  it('静态源 48 项，自定义资源组静态为空（由 CRD 运行时填充）', () => {
    expect(DATA_SOURCES).toHaveLength(48);
    expect(
      DATA_SOURCE_GROUPS.find((g) => g.id === 'customresource')?.sources,
    ).toHaveLength(0);
  });

  it('默认勾选 10 项且顺序与原版一致', () => {
    expect(defaultSourceIds()).toEqual([
      'pods',
      'deployments',
      'statefulsets',
      'daemonsets',
      'replicasets',
      'persistentvolumeclaims',
      'services',
      'ingresses',
      'configmaps',
      'secrets',
    ]);
  });

  it('apiGroup 由 apiVersion 推导，命名空间级标志照抄原版', () => {
    const by = new Map(DATA_SOURCES.map((s) => [s.resource, s]));
    expect(by.get('pods')?.apiGroup).toBe('');
    expect(by.get('deployments')?.apiGroup).toBe('apps');
    expect(by.get('cronjobs')?.apiVersion).toBe('batch/v1');
    expect(by.get('jobsets')?.apiVersion).toBe('jobset.x-k8s.io/v1');
    expect(by.get('gatewayclasses')?.apiGroup).toBe(
      'gateway.networking.k8s.io',
    );
    // 命名空间级 / 集群级
    expect(by.get('pods')?.namespaced).toBe(true);
    expect(by.get('events')?.namespaced).toBe(true);
    expect(by.get('nodes')?.namespaced).toBe(false);
    expect(by.get('gatewayclasses')?.namespaced).toBe(false);
    expect(by.get('clusterroles')?.namespaced).toBe(false);
  });
});

describe('cRD 动态数据源', () => {
  it('按 spec 生成源：group / plural / kind / 首个版本 / scope', () => {
    const out = crdSources([
      {
        data: {
          spec: {
            group: 'kubeflow.org',
            names: { kind: 'Notebook', plural: 'notebooks' },
            scope: 'Namespaced',
            versions: [{ name: 'v1' }, { name: 'v1beta1' }],
          },
        },
      },
      {
        data: {
          spec: {
            group: 'example.com',
            names: { kind: 'ClusterThing', plural: 'clusterthings' },
            scope: 'Cluster',
            versions: [],
          },
        },
      },
    ]);
    // 顺序照抄缓存返回顺序（原版也不排序）
    expect(out.map((s) => s.resource)).toEqual(['notebooks', 'clusterthings']);
    const nb = out.find((s) => s.resource === 'notebooks');
    expect(nb).toMatchObject({
      apiGroup: 'kubeflow.org',
      apiVersion: 'kubeflow.org/v1',
      defaultChecked: false,
      dynamicCR: true,
      label: 'Notebook',
      namespaced: true,
    });
    // versions 为空时回落到 v1（原版 `versions?.[0]?.name || "v1"`）
    const ct = out.find((s) => s.resource === 'clusterthings');
    expect(ct?.apiVersion).toBe('example.com/v1');
    expect(ct?.namespaced).toBe(false);
  });

  it('缺 names.plural 的 CRD 与重复 group/plural 都被跳过', () => {
    const out = crdSources([
      { data: { spec: { group: 'a.io', names: { kind: 'NoPlural' } } } },
      {
        data: {
          spec: {
            group: 'a.io',
            names: { kind: 'Foo', plural: 'foos' },
            scope: 'Namespaced',
            versions: [{ name: 'v1' }],
          },
        },
      },
      {
        data: {
          spec: {
            group: 'a.io',
            names: { kind: 'Foo', plural: 'foos' },
            scope: 'Namespaced',
            versions: [{ name: 'v1' }],
          },
        },
      },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.resource).toBe('foos');
  });
});
