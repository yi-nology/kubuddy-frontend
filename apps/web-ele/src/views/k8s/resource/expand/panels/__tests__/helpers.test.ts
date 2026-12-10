import { describe, expect, it } from 'vitest';

import {
  abbreviateAccessModes,
  cmSizeBytes,
  compareVersions,
  conditionOf,
  daemonSetConditions,
  deploymentConditions,
  formatBytes,
  formatDuration,
  ingressBackend,
  isK8sAtLeast124,
  jobConditions,
  jobDurationMs,
  normalizePeer,
  normalizePeers,
  normalizePorts,
  npPolicyTypes,
  rawOf,
  roleBindingRisk,
  roleRisk,
  secretLengthText,
  servicePorts,
  sortVerbs,
  statefulSetConditions,
  workloadStatus,
} from '../helpers';

/**
 * 行展开面板的纯函数层 —— 口径逐字对齐原版 kuboard v4.3.7.1 bundle。
 * 覆盖规格里最容易做反的几处：体积 / 字节、动词排序、时长、访问模式缩写、
 * peer 归一、四类 Conditions 过滤差异（附录 B）。
 */

describe('rawOf / 扁平化取值', () => {
  it('优先取 __raw，其次 data，最后回落自身', () => {
    const obj = { kind: 'Pod' };
    expect(rawOf({ __raw: obj }).kind).toBe('Pod');
    expect(rawOf({ data: obj }).kind).toBe('Pod');
    expect(rawOf(obj).kind).toBe('Pod');
  });

  it('roles / rolebindings 的规则与主体：先扁平、后回落 spec', () => {
    const flat = { rules: [{ verbs: ['get'] }] };
    expect(rawOf({ __raw: flat })).toBe(flat);
    const nested = { spec: { rules: [{ verbs: ['get'] }] } };
    expect(rawOf({ __raw: nested }).spec?.rules).toHaveLength(1);
  });
});

describe('formatBytes（ConfigMap 大小）', () => {
  it('小于 1024 走 n B，非法输入归零', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(570)).toBe('570 B');
    expect(formatBytes(-1)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
  });

  it('逐级除 1024：>= 10 保留 0 位、否则 1 位小数', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(10 * 1024)).toBe('10 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB');
    expect(formatBytes(1024 ** 3)).toBe('1.0 GB');
  });

  it('cmSizeBytes 只统计 data，不含 binaryData', () => {
    const bytes = cmSizeBytes({
      data: { a: 'abc', b: '中文' },
      binaryData: { c: 'x'.repeat(1000) },
    });
    expect(bytes).toBe(9);
  });
});

describe('secretLengthText（Secret 只给体积、不给明文）', () => {
  it('base64 长度 × 0.75 近似解码字节数', () => {
    expect(secretLengthText('')).toBe('0 B');
    expect(secretLengthText('abcd')).toBe('3 B');
    expect(secretLengthText('a'.repeat(2000))).toBe('1.5 KB');
    expect(secretLengthText('a'.repeat(2_000_000))).toBe('1.4 MB');
  });
});

describe('sortVerbs（Role 操作列动词排序）', () => {
  it('按固定优先级 get,list,watch,create,update,patch,delete…', () => {
    expect(sortVerbs(['delete', 'get', 'list', 'watch', 'create'])).toEqual([
      'get',
      'list',
      'watch',
      'create',
      'delete',
    ]);
    expect(sortVerbs(['escalate', 'bind', 'use'])).toEqual([
      'use',
      'bind',
      'escalate',
    ]);
  });

  it('未知动词按字母序排在已知动词之后', () => {
    expect(sortVerbs(['zebra', 'get', 'apple'])).toEqual([
      'get',
      'apple',
      'zebra',
    ]);
  });
});

describe('formatDuration / jobDurationMs（Job 时长）', () => {
  it('null ⇒ --，不足 1 秒 ⇒ <1s', () => {
    expect(formatDuration(null)).toBe('--');
    expect(formatDuration(0)).toBe('<1s');
    expect(formatDuration(999)).toBe('<1s');
  });

  it('拆成 天/时/分/秒，秒只在已产出段数少于 2 时追加', () => {
    expect(formatDuration(1000)).toBe('1s');
    expect(formatDuration(61_000)).toBe('1m1s');
    expect(formatDuration(90_000)).toBe('1m30s');
    expect(formatDuration(3_600_000)).toBe('1h');
    expect(formatDuration(3_661_000)).toBe('1h1m');
    expect(formatDuration(86_400_000)).toBe('1d');
  });

  it('终点取 completionTime，缺省取当前时间', () => {
    const data = {
      status: {
        completionTime: '2026-12-09T10:00:10.000Z',
        startTime: '2026-12-09T10:00:00.000Z',
      },
    };
    expect(jobDurationMs(data)).toBe(10_000);
    expect(
      jobDurationMs(
        { status: { startTime: '2026-12-09T10:00:00.000Z' } },
        Date.parse('2026-12-09T10:01:00.000Z'),
      ),
    ).toBe(60_000);
    expect(jobDurationMs({})).toBeNull();
  });
});

describe('abbreviateAccessModes（StatefulSet 访问模式缩写）', () => {
  it('readWrite ⇒ RW、ReadOnly ⇒ RO，逗号加空格连接', () => {
    expect(abbreviateAccessModes(['ReadWriteOnce', 'ReadOnlyMany'])).toBe(
      'RWOnce, ROMany',
    );
    expect(abbreviateAccessModes([])).toBe('-');
    expect(abbreviateAccessModes(undefined)).toBe('-');
  });
});

describe('normalizePeer（NetworkPolicy peer 归一）', () => {
  it('ipBlock 带 except 时追加 except 列表', () => {
    expect(
      normalizePeer({
        ipBlock: { cidr: '10.0.0.0/8', except: ['10.1.0.0/16'] },
      }),
    ).toBe('ipBlock 10.0.0.0/8 except 10.1.0.0/16');
    expect(normalizePeer({ ipBlock: { cidr: '10.0.0.0/8' } })).toBe(
      'ipBlock 10.0.0.0/8',
    );
  });

  it('namespaceSelector / podSelector，缺标签时用 *', () => {
    expect(
      normalizePeer({ namespaceSelector: { matchLabels: { env: 'prod' } } }),
    ).toBe('namespace env=prod');
    expect(normalizePeer({ namespaceSelector: {} })).toBe('namespace *');
    expect(normalizePeer({ podSelector: { matchLabels: { app: 'x' } } })).toBe(
      'pod app=x',
    );
  });

  it('两者同时存在 ⇒ namespace X + pod Y', () => {
    expect(
      normalizePeer({
        namespaceSelector: { matchLabels: { env: 'prod' } },
        podSelector: { matchLabels: { app: 'x' } },
      }),
    ).toBe('namespace env=prod + pod app=x');
  });

  it('peer 列表与端口列表归一', () => {
    expect(
      normalizePeers([{ podSelector: { matchLabels: { app: 'x' } } }, {}]),
    ).toEqual(['pod app=x']);
    expect(
      normalizePorts([
        { port: 80 },
        { port: 8080, endPort: 8090, protocol: 'UDP' },
      ]),
    ).toEqual(['80/TCP', '8080-8090/UDP']);
  });

  it('policyTypes 缺省按 ["Ingress"] 处理', () => {
    expect(npPolicyTypes({})).toEqual(['Ingress']);
    expect(npPolicyTypes({ spec: { policyTypes: ['Egress'] } })).toEqual([
      'Egress',
    ]);
  });
});

describe('conditions 过滤差异（规格附录 B）', () => {
  const conditions = [
    { type: 'Available', status: 'False' },
    { type: 'Progressing', status: 'True' },
    { type: 'ReplicaFailure', status: 'True' },
    { type: 'SomethingElse', status: 'True' },
  ];
  const data = { status: { conditions } };

  it('deployments / statefulsets 保留 Available / Progressing / ReplicaFailure', () => {
    expect(deploymentConditions(data).map((item) => item.type)).toEqual([
      'Available',
      'Progressing',
      'ReplicaFailure',
    ]);
    expect(statefulSetConditions(data).map((item) => item.type)).toEqual([
      'Available',
      'Progressing',
      'ReplicaFailure',
    ]);
  });

  it('daemonsets 只保留 Available', () => {
    expect(daemonSetConditions(data).map((item) => item.type)).toEqual([
      'Available',
    ]);
  });

  it('jobs 过滤并按 Failed → Complete → Suspended → FailureTarget 排序', () => {
    const job = {
      status: {
        conditions: [
          { type: 'FailureTarget', status: 'True' },
          { type: 'Suspended', status: 'True' },
          { type: 'Complete', status: 'False' },
          { type: 'Failed', status: 'True' },
          { type: 'Other', status: 'True' },
        ],
      },
    };
    expect(jobConditions(job).map((item) => item.type)).toEqual([
      'Failed',
      'Complete',
      'Suspended',
      'FailureTarget',
    ]);
    expect(conditionOf(job, 'Failed')?.status).toBe('True');
  });
});

describe('workloadStatus（Deployment 副本归一）', () => {
  it('期望 / 就绪 / 可用 / 最新 与进度百分比', () => {
    const status = workloadStatus({
      spec: { replicas: 2 },
      status: {
        availableReplicas: 1,
        readyReplicas: 1,
        replicas: 2,
        updatedReplicas: 2,
      },
    });
    expect(status.desired).toBe(2);
    expect(status.ready).toBe(1);
    expect(status.available).toBe(1);
    expect(status.updated).toBe(2);
    expect(status.current).toBe(2);
    expect(status.progressPercent).toBe(50);
    expect(status.progressStatus).toBe('warning');
  });

  it('期望为 0 ⇒ 进度 0 且无配色', () => {
    const status = workloadStatus({ spec: { replicas: 0 }, status: {} });
    expect(status.progressPercent).toBe(0);
    expect(status.progressStatus).toBe('');
  });
});

describe('rBAC 风险评估', () => {
  it('role：含通配符 ⇒ wildcard；规则 >= 10 ⇒ many；否则 normal', () => {
    expect(roleRisk({ rules: [{ resources: ['*'] }] })).toBe('wildcard');
    expect(roleRisk({ rules: [{ verbs: ['*'] }] })).toBe('wildcard');
    expect(
      roleRisk({
        rules: Array.from({ length: 10 }, () => ({ verbs: ['get'] })),
      }),
    ).toBe('many');
    expect(roleRisk({ rules: [{ verbs: ['get'] }] })).toBe('normal');
  });

  it('roleBinding：匿名 > 全员认证 > 正常', () => {
    expect(
      roleBindingRisk({
        subjects: [{ kind: 'User', name: 'system:anonymous' }],
      }),
    ).toBe('anonymous');
    expect(
      roleBindingRisk({
        subjects: [{ kind: 'User', name: 'system:unauthenticated' }],
      }),
    ).toBe('anonymous');
    expect(
      roleBindingRisk({
        subjects: [{ kind: 'Group', name: 'system:authenticated' }],
      }),
    ).toBe('authenticated');
    expect(
      roleBindingRisk({ subjects: [{ kind: 'User', name: 'alice' }] }),
    ).toBe('normal');
  });
});

describe('servicePorts / ingressBackend', () => {
  it('service 端口缺 protocol 默认 TCP、缺 port/targetPort 用 -', () => {
    const ports = servicePorts({
      spec: { ports: [{ name: 'http', port: 80, targetPort: 8080 }, {}] },
    });
    expect(ports[0]?.protocol).toBe('TCP');
    expect(ports[0]?.text).toBe('80→8080/TCP');
    expect(ports[1]?.port).toBe('-');
    expect(ports[1]?.targetPort).toBe('-');
  });

  it('ingress 后端：service ⇒ name:port，resource ⇒ kind:name', () => {
    expect(
      ingressBackend({
        backend: { service: { name: 'web', port: { number: 80 } } },
      }),
    ).toBe('web:80');
    expect(
      ingressBackend({ backend: { resource: { kind: 'Bucket', name: 'b' } } }),
    ).toBe('Bucket:b');
    expect(ingressBackend({})).toBe('-');
  });
});

describe('k8s 版本判定（ServiceAccount 的 1.24 提示）', () => {
  it('缺版本按 >= 1.24 处理', () => {
    expect(isK8sAtLeast124(undefined)).toBe(true);
    expect(isK8sAtLeast124('')).toBe(true);
  });

  it('带 v 前缀也能比较', () => {
    expect(isK8sAtLeast124('v1.32.5+k3s1')).toBe(true);
    expect(isK8sAtLeast124('v1.23.0')).toBe(false);
    expect(compareVersions('1.24.0', '1.24')).toBe(0);
  });
});
