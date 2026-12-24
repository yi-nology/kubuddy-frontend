import { describe, expect, it } from 'vitest';

import { buildCopyObject, defaultCopyName, isCopyable } from '../objectCopy';

/**
 * #73：「创建副本」统一走 objectCopy —— Service 清运行时字段、
 * Deployment 改 selector/模板标签、长名称截断、不可复制黑名单。
 */
function copy(source: Record<string, any>, targetName: string) {
  const issues: any[] = [];
  const object = buildCopyObject(source, {
    annotateSource: true,
    apiVersion: source.apiVersion,
    clusterId: 'c1',
    issues,
    kind: source.kind,
    resource: `${source.kind.toLowerCase()}s`,
    sourceClusterId: 'c1',
    sourceName: source.metadata.name,
    sourceNamespace: source.metadata.namespace ?? '',
    targetName,
    targetNamespace: source.metadata.namespace,
  });
  return { issues, object };
}

describe('buildCopyObject · 创建副本语义（#73）', () => {
  it('service：清掉 clusterIP/clusterIPs/nodePort 等运行时字段', () => {
    const { object } = copy(
      {
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: 'svc', namespace: 'default', uid: 'u1' },
        spec: {
          clusterIP: '10.96.0.10',
          clusterIPs: ['10.96.0.10'],
          ports: [{ name: 'http', port: 80, nodePort: 30_080 }],
          selector: { app: 'svc' },
        },
      },
      'svc-copy',
    );
    expect(object.metadata.name).toBe('svc-copy');
    expect(object.metadata.uid).toBeUndefined();
    expect(object.spec.clusterIP).toBeUndefined();
    expect(object.spec.clusterIPs).toBeUndefined();
    expect(object.spec.ports[0].nodePort).toBeUndefined();
    expect(object.spec.ports[0].port).toBe(80);
  });

  it('deployment：selector 与模板标签一起改名为新名', () => {
    const { object } = copy(
      {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name: 'demo', namespace: 'default' },
        spec: {
          selector: { matchLabels: { app: 'demo' } },
          template: { metadata: { labels: { app: 'demo' } } },
        },
      },
      'demo-copy',
    );
    expect(object.spec.selector.matchLabels.app).toBe('demo-copy');
    expect(object.spec.template.metadata.labels.app).toBe('demo-copy');
  });

  it('长名称副本名按 63 字符上限截断', () => {
    const longName = 'a'.repeat(60);
    const { name, truncated } = defaultCopyName(longName);
    expect(truncated).toBe(true);
    expect(name.length).toBeLessThanOrEqual(63);
    const { object } = copy(
      {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        metadata: { name: longName, namespace: 'default' },
        data: { k: 'v' },
      },
      name,
    );
    expect(object.metadata.name).toBe(name);
  });

  it('isCopyable 黑名单与 NO_COPY 口径一致并覆盖 Service/Deployment', () => {
    expect(isCopyable('services')).toBe(true);
    expect(isCopyable('deployments')).toBe(true);
    expect(isCopyable('pods')).toBe(false);
    expect(isCopyable('replicasets')).toBe(false);
    expect(isCopyable('namespaces')).toBe(false);
    expect(isCopyable('events')).toBe(false);
  });
});
