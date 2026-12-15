import { describe, expect, it } from 'vitest';

import { GENERIC_HINT, statusModel } from '../statusModel';

function descItems(obj: any, kind: string) {
  return (
    (statusModel(kind, obj).find((b) => b.kind === 'desc') as any)?.items ?? []
  );
}

function tables(obj: any, kind: string) {
  return statusModel(kind, obj).filter((b) => b.kind === 'table') as any[];
}

describe('状态页模型（对齐原版 components/status/*）', () => {
  it('容器组状态描述 + 容器表 + Conditions 表', () => {
    const pod = {
      spec: { containers: [{ image: 'nginx:1', name: 'web' }], nodeName: 'n1' },
      status: {
        conditions: [
          { message: 'ok', reason: 'R', status: 'True', type: 'Ready' },
        ],
        containerStatuses: [
          {
            image: 'nginx:1',
            name: 'web',
            ready: true,
            restartCount: 2,
            state: { running: { startedAt: '2026-12-14T00:00:00Z' } },
          },
        ],
        phase: 'Running',
        podIP: '10.0.0.2',
        qosClass: 'BestEffort',
      },
    };
    const items = Object.fromEntries(
      descItems(pod, 'Pod').map((i: any) => [i.label, i.value]),
    );
    expect(items.Phase).toBe('Running');
    expect(items['Pod IP']).toBe('10.0.0.2');
    expect(items['所在节点']).toBe('n1');
    expect(items['QoS Class']).toBe('BestEffort');
    expect(items['重启次数']).toBe('2');
    const ts = tables(pod, 'Pod');
    expect(ts.map((t) => t.title)).toEqual(['容器', 'Conditions']);
    expect(ts[0]?.columns.map((c: any) => c.label)).toEqual([
      'Name',
      'Ready',
      'Restarts',
      'Image',
      'State',
    ]);
    expect(ts[0]?.rows[0].state).toContain(
      'Running (started 2026-12-14T00:00:00Z)',
    );
    expect(ts[1]?.rows[0].status).toBe('True');
  });

  it('工作负载副本字段（Deployment / DaemonSet）', () => {
    const dep = Object.fromEntries(
      descItems(
        {
          spec: { replicas: 3 },
          status: {
            availableReplicas: 3,
            readyReplicas: 2,
            updatedReplicas: 3,
          },
        },
        'Deployment',
      ).map((i: any) => [i.label, i.value]),
    );
    expect(dep['期望副本']).toBe('3');
    expect(dep['就绪副本']).toBe('2');
    expect(dep['已更新副本']).toBe('3');
    const ds = Object.fromEntries(
      descItems(
        { spec: { desiredNumberScheduled: 7 }, status: { numberReady: 7 } },
        'DaemonSet',
      ).map((i: any) => [i.label, i.value]),
    );
    expect(ds['期望副本']).toBe('7');
    expect(ds['就绪副本']).toBe('7');
  });

  it('定时任务 / 任务 / 节点 / 弹性伸缩关键字段', () => {
    const cj = Object.fromEntries(
      descItems(
        {
          spec: { schedule: '*/5 * * * *', suspend: true },
          status: { active: [{ name: 'job-1' }] },
        },
        'CronJob',
      ).map((i: any) => [i.label, i.value]),
    );
    expect(cj['调度']).toBe('*/5 * * * *');
    expect(cj['暂停']).toBe('已暂停');
    const cjBlocks = statusModel('CronJob', {
      spec: { schedule: '*' },
      status: { active: ['job-1'] },
    });
    expect(
      cjBlocks.some((b) => b.kind === 'desc' && b.title === '活动 Job'),
    ).toBe(true);

    const job = Object.fromEntries(
      descItems(
        {
          spec: { parallelism: 2 },
          status: { active: 1, failed: 0, succeeded: 3 },
        },
        'Job',
      ).map((i: any) => [i.label, i.value]),
    );
    expect(job.Succeeded).toBe('3');
    expect(job['并行度']).toBe('2');

    const node = Object.fromEntries(
      descItems(
        {
          metadata: { labels: { 'node-role.kubernetes.io/control-plane': '' } },
          spec: { podCIDR: '10.42.0.0/24' },
          status: {
            addresses: [{ address: '10.0.0.1', type: 'InternalIP' }],
            conditions: [{ status: 'True', type: 'Ready' }],
            nodeInfo: { kubeletVersion: 'v1.32.5' },
          },
        },
        'Node',
      ).map((i: any) => [i.label, i.value]),
    );
    expect(node['状态']).toBe('Ready');
    const nodeItems = descItems(
      {
        metadata: { labels: { 'node-role.kubernetes.io/control-plane': '' } },
        spec: { podCIDR: '10.42.0.0/24' },
        status: {
          addresses: [{ address: '10.0.0.1', type: 'InternalIP' }],
          conditions: [{ status: 'True', type: 'Ready' }],
          nodeInfo: { kubeletVersion: 'v1.32.5' },
        },
      },
      'Node',
    );
    expect(nodeItems.find((i: any) => i.label === '角色')?.tags).toEqual([
      'control-plane',
    ]);
    expect(node['Internal IP']).toBe('10.0.0.1');
    expect(node.PodCIDR).toBe('10.42.0.0/24');

    const hpa = Object.fromEntries(
      descItems(
        {
          spec: {
            maxReplicas: 10,
            metrics: [
              {
                resource: {
                  name: 'cpu',
                  target: { averageUtilization: 80, type: 'Utilization' },
                },
                type: 'Resource',
              },
            ],
            minReplicas: 2,
            scaleTargetRef: { kind: 'Deployment', name: 'web' },
          },
          status: { currentReplicas: 4 },
        },
        'HorizontalPodAutoscaler',
      ).map((i: any) => [i.label, i.value]),
    );
    expect(hpa['最小副本']).toBe('2');
    expect(hpa['最大副本']).toBe('10');
    expect(hpa['当前副本']).toBe('4');
    expect(hpa['目标']).toBe('Deployment/web');
  });

  it('服务端口表 + 端点表 + 入口规则/TLS 表', () => {
    const svcTables = tables(
      {
        spec: {
          clusterIP: '10.0.0.9',
          ports: [{ name: 'http', port: 80, targetPort: 8080 }],
          type: 'ClusterIP',
        },
      },
      'Service',
    );
    expect(svcTables[0]?.rows[0]).toMatchObject({
      name: 'http',
      port: 80,
      targetPort: 8080,
    });
    const epTables = tables(
      {
        subsets: [
          {
            addresses: [
              {
                ip: '10.0.0.3',
                nodeName: 'n1',
                targetRef: { kind: 'Pod', name: 'p1' },
              },
            ],
          },
        ],
      },
      'Endpoints',
    );
    expect(epTables.map((t) => t.title)).toEqual(['端点子集', '端点地址']);
    expect(epTables[1]?.rows[0]).toMatchObject({
      ip: '10.0.0.3',
      node: 'n1',
      ready: true,
      target: 'Pod/p1',
    });

    const ing = statusModel('Ingress', {
      spec: {
        rules: [
          {
            host: 'a.example.com',
            http: {
              paths: [
                {
                  backend: { service: { name: 'web', port: { number: 80 } } },
                  path: '/',
                  pathType: 'Prefix',
                },
              ],
            },
          },
        ],
      },
      status: { loadBalancer: { ingress: [{ ip: '1.2.3.4' }] } },
    }) as any[];
    const ingTables = ing.filter((b) => b.kind === 'table');
    expect(ingTables.map((t) => t.title)).toEqual(['Rules']);
    expect(ingTables[0]?.rows[0].paths[0]).toContain('web:80');
  });

  it('secret 只出 key / 长度 / 类型，绝不出现 value；configmap 出 key/value/length', () => {
    const secret = statusModel('Secret', {
      data: { password: 'c2VjcmV0LXZhbHVl' },
      metadata: { resourceVersion: '12' },
      type: 'Opaque',
    }) as any[];
    const table = secret.find((b) => b.kind === 'table');
    expect(table.rows[0]).toMatchObject({
      key: 'password',
      length: 16,
      secretType: 'Opaque',
    });
    expect(JSON.stringify(secret)).not.toContain('c2VjcmV0LXZhbHVl');
    expect(secret.some((b) => b.kind === 'alert')).toBe(true);
    expect(secret.some((b) => b.kind === 'footer' && b.text === '12')).toBe(
      true,
    );

    const cm = statusModel('ConfigMap', {
      data: { 'a.conf': 'hello' },
    }) as any[];
    const cmTable = cm.find((b) => b.kind === 'table');
    expect(cmTable.rows[0]).toMatchObject({
      key: 'a.conf',
      length: 5,
      value: 'hello',
    });
  });

  it('未知 Kind 走 Generic：有 conditions 输出表，否则给统一提示', () => {
    const plain = statusModel('SomeCustomKind', {
      metadata: { namespace: 'ns', resourceVersion: '7' },
      kind: 'SomeCustomKind',
    });
    expect(
      plain.some((b) => b.kind === 'empty' && b.text === GENERIC_HINT),
    ).toBe(true);
    const withCond = statusModel('SomeCustomKind', {
      status: { conditions: [{ status: 'True', type: 'Ready' }] },
    });
    expect(
      withCond.some((b) => b.kind === 'table' && b.title === 'Conditions'),
    ).toBe(true);
  });

  it('缺字段的畸形对象不抛（集群里什么样都有）', () => {
    for (const kind of [
      'Pod',
      'Deployment',
      'CronJob',
      'Node',
      'Service',
      'Endpoints',
      'Ingress',
      'HorizontalPodAutoscaler',
      'EndpointSlice',
      'Gateway',
      'HTTPRoute',
      'Role',
      'ResourceQuota',
      'ConfigMap',
      'Secret',
      'SomeCustomKind',
    ]) {
      expect(() => statusModel(kind, {})).not.toThrow();
      expect(() => statusModel(kind, null)).not.toThrow();
    }
  });
});
