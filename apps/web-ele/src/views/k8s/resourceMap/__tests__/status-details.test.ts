import { describe, expect, it } from 'vitest';

import { GENERIC_HINT, statusDetails } from '../statusDetails';

describe('kind 专属状态摘要', () => {
  it('pod 给出阶段/节点/容器/重启次数', () => {
    const rows = statusDetails('Pod', {
      spec: { containers: [{ image: 'nginx:1', name: 'web' }], nodeName: 'n1' },
      status: {
        containerStatuses: [{ name: 'web', restartCount: 2 }],
        phase: 'Running',
      },
    });
    const map = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(map['阶段']).toBe('Running');
    expect(map['所在节点']).toBe('n1');
    expect(map['容器']).toContain('nginx:1');
    expect(map['重启次数']).toContain('2');
  });

  it('deployment 给出期望/就绪/可用/已更新', () => {
    const rows = statusDetails('Deployment', {
      spec: { replicas: 3 },
      status: { availableReplicas: 3, readyReplicas: 2, updatedReplicas: 3 },
    });
    const map = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(map['期望副本']).toBe('3');
    expect(map['就绪副本']).toBe('2');
  });

  it('daemonset 用 desiredNumberScheduled 而不是 replicas', () => {
    const rows = statusDetails('DaemonSet', {
      status: { desiredNumberScheduled: 7, numberReady: 7 },
    });
    const map = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(map['期望调度']).toBe('7');
    expect(map['就绪副本']).toBe('7');
  });

  it('cronjob 汇总调度/暂停/活动 Job', () => {
    const rows = statusDetails('CronJob', {
      spec: { schedule: '*/5 * * * *', suspend: true },
      status: { active: [{ name: 'job-1' }] },
    });
    const map = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(map['调度']).toBe('*/5 * * * *');
    expect(map['暂停']).toBe('已暂停');
    expect(map['活动 Job']).toContain('job-1');
  });

  it('node 从标签推角色，从 addresses 出地址', () => {
    const rows = statusDetails('Node', {
      metadata: { labels: { 'node-role.kubernetes.io/control-plane': '' } },
      status: { addresses: [{ address: '10.0.0.1', type: 'InternalIP' }] },
    });
    const map = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(map['角色']).toContain('control-plane');
    expect(map['节点地址']).toContain('10.0.0.1');
  });

  it('hpa 给出副本区间与目标', () => {
    const rows = statusDetails('HorizontalPodAutoscaler', {
      spec: {
        maxReplicas: 10,
        metrics: [
          {
            resource: { name: 'cpu', target: { averageUtilization: 80 } },
            type: 'Resource',
          },
        ],
        minReplicas: 2,
        scaleTargetRef: { kind: 'Deployment', name: 'web' },
      },
      status: { currentReplicas: 4 },
    });
    const map = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(map['最小副本']).toBe('2');
    expect(map['最大副本']).toBe('10');
    expect(map['目标']).toContain('web');
    expect(map['指标']).toContain('cpu');
  });

  it('pvc 与 ingress 的边界文案', () => {
    const pvc = Object.fromEntries(
      statusDetails('PersistentVolumeClaim', {
        spec: {
          accessModes: ['ReadWriteOnce'],
          resources: { requests: { storage: '1Gi' } },
        },
        status: { capacity: { storage: '1Gi' }, phase: 'Bound' },
      }).map((r) => [r.label, r.value]),
    );
    expect(pvc['访问模式']).toContain('ReadWriteOnce');
    const ing = Object.fromEntries(
      statusDetails('Ingress', { spec: { rules: [] }, status: {} }).map((r) => [
        r.label,
        r.value,
      ]),
    );
    expect(ing['访问入口']).toBe('尚未分配');
  });

  it('secret 只出 key 与长度，绝不出现 value', () => {
    const rows = statusDetails('Secret', {
      data: { password: 'c2VjcmV0LXZhbHVl' },
      type: 'Opaque',
    });
    const text = rows.map((r) => r.value).join('\n');
    expect(text).toContain('password');
    expect(text).toContain('字符');
    expect(text).not.toContain('c2VjcmV0LXZhbHVl');
  });

  it('缺字段的畸形对象不抛（集群里什么样都有）', () => {
    for (const kind of [
      'Pod',
      'Deployment',
      'CronJob',
      'Node',
      'Service',
      'HPA',
    ]) {
      expect(() => statusDetails(kind, {})).not.toThrow();
    }
    expect(() => statusDetails('Pod', null)).not.toThrow();
  });

  it('未知 Kind 返回空数组，由调用方给 Generic 提示', () => {
    expect(statusDetails('SomeCustomKind', {})).toEqual([]);
    expect(GENERIC_HINT).toContain('暂未提供专属摘要');
  });
});
