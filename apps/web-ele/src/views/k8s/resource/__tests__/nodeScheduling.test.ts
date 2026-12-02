import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import {
  currentNodeName,
  currentNodeSelector,
  hasPodSpec,
  insertNodeName,
  insertNodeSelector,
  locatePodSpec,
} from '../nodeScheduling';

/**
 * 「节点调度」写入器（ISSUE-127 ②）。
 *
 * 锁三件事：
 *   ① Pod 模板 spec 的定位顺序（Pod 本体 / spec.template.spec / CronJob 的
 *      spec.jobTemplate.spec.template.spec），定位不到时必须报错而不是乱写；
 *   ② `nodeName` 覆盖写；
 *   ③ `nodeSelector` **合并**写（本仓对上游表单赋值的偏差，见 nodeScheduling.ts 文件头）。
 */

const POD_YAML = `apiVersion: v1
kind: Pod
metadata:
  name: demo
  namespace: default
spec:
  containers:
    - image: nginx:1.27
      name: web
`;

const DEPLOY_YAML = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: demo
  namespace: default
spec:
  replicas: 1
  template:
    spec:
      containers:
        - image: nginx:1.27
          name: web
`;

const CRON_YAML = `apiVersion: batch/v1
kind: CronJob
metadata:
  name: demo
  namespace: default
spec:
  schedule: '* * * * *'
  jobTemplate:
    spec:
      template:
        spec:
          containers:
            - image: busybox
              name: job
`;

const SERVICE_YAML = `apiVersion: v1
kind: Service
metadata:
  name: demo
  namespace: default
spec:
  ports:
    - port: 80
`;

describe('locatePodSpec', () => {
  it('pod 本体取 spec', () => {
    expect(locatePodSpec(JSON.parse('{"kind":"Pod","spec":{}}'))).toEqual([
      'spec',
    ]);
  });

  it('非 Pod 不复用 spec（即使 spec 存在）', () => {
    expect(locatePodSpec({ kind: 'Service', spec: { ports: [] } })).toBeNull();
  });

  it('工作负载取 spec.template.spec', () => {
    const doc = { kind: 'Deployment', spec: { template: { spec: {} } } };
    expect(locatePodSpec(doc)).toEqual(['spec', 'template', 'spec']);
  });

  it('cronJob 取 spec.jobTemplate.spec.template.spec', () => {
    const doc = {
      kind: 'CronJob',
      spec: { jobTemplate: { spec: { template: { spec: {} } } } },
    };
    expect(locatePodSpec(doc)).toEqual([
      'spec',
      'jobTemplate',
      'spec',
      'template',
      'spec',
    ]);
  });
});

describe('hasPodSpec', () => {
  it('三种可写入形态都为真', () => {
    expect(hasPodSpec(POD_YAML)).toBe(true);
    expect(hasPodSpec(DEPLOY_YAML)).toBe(true);
    expect(hasPodSpec(CRON_YAML)).toBe(true);
  });

  it('service / 坏 YAML 都为假', () => {
    expect(hasPodSpec(SERVICE_YAML)).toBe(false);
    expect(hasPodSpec('kind: [')).toBe(false);
  });
});

describe('insertNodeName', () => {
  it('pod 写到 spec.nodeName，其它字段原样保留', () => {
    const { path, text } = insertNodeName(POD_YAML, 'node-a');
    expect(path).toBe('spec.nodeName');
    expect(currentNodeName(text)).toBe('node-a');
    expect(text).toContain('nginx:1.27');
  });

  it('deployment 写到 spec.template.spec.nodeName（不是顶层 spec）', () => {
    const { path, text } = insertNodeName(DEPLOY_YAML, 'node-b');
    expect(path).toBe('spec.template.spec.nodeName');
    const doc: any = parse(text);
    expect(doc.spec.nodeName).toBeUndefined();
    expect(doc.spec.template.spec.nodeName).toBe('node-b');
  });

  it('定位不到 Pod 模板时报错且文案可读', () => {
    expect(() => insertNodeName(SERVICE_YAML, 'x')).toThrowError(
      /找不到 Pod 模板/,
    );
  });
});

describe('insertNodeSelector', () => {
  it('合并写入：已有键保留，同键以新选择为准', () => {
    const base = DEPLOY_YAML.replace(
      '      containers:',
      '      nodeSelector:\n        disktype: ssd\n        zone: old\n      containers:',
    );
    const { path, text } = insertNodeSelector(base, { zone: 'new' });
    expect(path).toBe('spec.template.spec.nodeSelector');
    expect(currentNodeSelector(text)).toEqual({ disktype: 'ssd', zone: 'new' });
  });

  it('原本没有 nodeSelector 时新建', () => {
    const { text } = insertNodeSelector(POD_YAML, { gpu: 'true' });
    expect(currentNodeSelector(text)).toEqual({ gpu: 'true' });
  });
});
