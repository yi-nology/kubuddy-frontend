import { describe, expect, it } from 'vitest';

import { detailYaml } from '../detailYaml';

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
