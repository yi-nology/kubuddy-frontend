import { describe, expect, it } from 'vitest';

import {
  containerNameOf,
  isExecutable,
  labelSelectorOf,
  splitBatchTargets,
  workloadSelector,
} from '../batchExec';
import {
  metaFinalizers,
  metaKvEntries,
  metaTechRows,
  parseYamlObject,
} from '../detailHelpers';
import {
  buildNetworkServices,
  buildRollbackBody,
  endpointCounts,
  filterRevisionEvents,
  labelsMatch,
  matchServices,
  pickRevisions,
  readinessRank,
  readinessState,
  revisionEventsParams,
  revisionHealth,
  revisionHealthText,
  revisionImages,
  revisionOf,
  servicePorts,
  serviceTypeAndIp,
  templateLabels,
} from '../workloadRelations';
import {
  computeWorkloadStatus,
  isWorkloadResource,
  shortRevision,
  workloadAlerts,
  workloadMetrics,
  workloadPhaseText,
  workloadPhaseTone,
} from '../workloadStatus';

/**
 * Deployment 夹具（复刻原版实测到的那条：0/1、MinimumReplicasUnavailable）。
 */
function deploymentFixture() {
  return {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: {
      annotations: { 'deployment.kubernetes.io/revision': '17' },
      name: 'fuxi-artifact',
      namespace: 'fuxi',
      uid: 'uid-deploy',
    },
    spec: {
      replicas: 1,
      selector: { matchLabels: { app: 'fuxi-artifact' } },
      template: {
        metadata: { labels: { app: 'fuxi-artifact' } },
        spec: { containers: [{ image: 'fuxi/artifact:v1', name: 'main' }] },
      },
    },
    status: {
      availableReplicas: 0,
      conditions: [
        {
          message: 'Deployment does not have minimum availability.',
          reason: 'MinimumReplicasUnavailable',
          status: 'False',
          type: 'Available',
        },
      ],
      readyReplicas: 0,
      replicas: 1,
      unavailableReplicas: 1,
      updatedReplicas: 1,
    },
  };
}

describe('workloadStatus（原版 workloadStatus.js 逐字移植）', () => {
  it('deployment：期望/就绪/可用/最新/不可用 取值与原版一致', () => {
    const s = computeWorkloadStatus(deploymentFixture());
    expect(s.desired).toBe(1);
    expect(s.ready).toBe(0);
    expect(s.available).toBe(0);
    expect(s.current).toBe(1);
    expect(s.unavailable).toBe(1);
    expect(s.updated).toBe(1);
    expect(s.phase).toBe('progressing');
    expect(s.progressPercent).toBe(0);
    expect(s.progressStatus).toBe('exception');
  });

  it('daemonSet 用 status.desiredNumberScheduled / numberReady / numberAvailable', () => {
    const s = computeWorkloadStatus({
      kind: 'DaemonSet',
      spec: {},
      status: {
        currentNumberScheduled: 3,
        desiredNumberScheduled: 3,
        numberAvailable: 2,
        numberReady: 3,
        numberMisscheduled: 1,
        updatedNumberScheduled: 3,
      },
    });
    expect(s.isDaemonSet).toBe(true);
    expect(s.desired).toBe(3);
    expect(s.ready).toBe(3);
    expect(s.available).toBe(2);
    expect(s.misscheduled).toBe(1);
    expect(s.unavailable).toBe(1);
    expect(s.scheduled).toBe(3);
  });

  it('statefulSet 不展示可用/不可用，unavailable 恒 0', () => {
    const s = computeWorkloadStatus({
      kind: 'StatefulSet',
      spec: { replicas: 2 },
      status: {
        availableReplicas: 2,
        currentReplicas: 2,
        readyReplicas: 2,
        unavailableReplicas: 5,
        updatedReplicas: 2,
      },
    });
    expect(s.showAvailable).toBe(false);
    expect(s.showUnavailable).toBe(false);
    expect(s.unavailable).toBe(0);
    expect(s.current).toBe(2);
    expect(s.phase).toBe('complete');
  });

  it('replicaFailure=True ⇒ failed（失败条件判定）', () => {
    const s = computeWorkloadStatus({
      kind: 'Deployment',
      spec: { replicas: 1 },
      status: {
        conditions: [
          { reason: 'FailedCreate', status: 'True', type: 'ReplicaFailure' },
        ],
        readyReplicas: 0,
        replicas: 1,
      },
    });
    expect(s.phase).toBe('failed');
    expect(s.failureConditions).toHaveLength(1);
    expect(s.progressStatus).toBe('exception');
  });

  it('progressing=False ⇒ failed（按原版 w() 的判定）', () => {
    const s = computeWorkloadStatus({
      kind: 'Deployment',
      spec: { replicas: 1 },
      status: {
        conditions: [
          {
            reason: 'ProgressDeadlineExceeded',
            status: 'False',
            type: 'Progressing',
          },
        ],
        readyReplicas: 0,
        replicas: 1,
      },
    });
    expect(s.phase).toBe('failed');
  });

  it('spec.paused ⇒ paused；replicas=0 ⇒ scaledToZero', () => {
    expect(
      computeWorkloadStatus({
        kind: 'Deployment',
        spec: { paused: true, replicas: 1 },
      }).phase,
    ).toBe('paused');
    expect(
      computeWorkloadStatus({ kind: 'Deployment', spec: { replicas: 0 } })
        .phase,
    ).toBe('scaledToZero');
  });

  it('异常条件只取 Available/Progressing/ReplicaFailure 且状态为 False/Unknown', () => {
    const s = computeWorkloadStatus({
      kind: 'Deployment',
      spec: { replicas: 1 },
      status: {
        conditions: [
          { reason: 'X', status: 'False', type: 'Available' },
          { reason: 'Y', status: 'Unknown', type: 'ReplicaFailure' },
          { reason: 'Z', status: 'False', type: 'Other' },
          { reason: 'W', status: 'True', type: 'Progressing' },
        ],
      },
    });
    expect(s.abnormalConditions.map((c) => c.type)).toEqual([
      'Available',
      'ReplicaFailure',
    ]);
  });

  it('阶段 → 色调/文案映射', () => {
    expect(workloadPhaseTone('failed')).toBe('danger');
    expect(workloadPhaseTone('complete')).toBe('success');
    expect(workloadPhaseTone('progressing')).toBe('warning');
    expect(workloadPhaseTone('scaledToZero')).toBe('info');
    expect(workloadPhaseText('failed', false)).toBe('失败');
    expect(workloadPhaseText('complete', false)).toBe('已完成');
    expect(workloadPhaseText('progressing', false)).toBe('进行中');
    expect(workloadPhaseText('paused', false)).toBe('已暂停');
    expect(workloadPhaseText('scaledToZero', false)).toBe('已缩容到 0');
    expect(workloadPhaseText('scaledToZero', true)).toBe('尚未调度');
  });

  it('指标列表顺序与原版一致，且 StatefulSet 不含可用/不可用', () => {
    const metrics = workloadMetrics(computeWorkloadStatus(deploymentFixture()));
    expect(metrics.map((m) => m.key)).toEqual([
      'desired',
      'ready',
      'available',
      'updated',
      'unavailable',
    ]);
    // 原版 zh 语言包：期望 / 就绪 / 可用 / 最新 / 不可用（5 项，无「当前」）。
    expect(metrics.map((m) => m.label)).toEqual([
      '期望',
      '就绪',
      '可用',
      '最新',
      '不可用',
    ]);
    const sts = workloadMetrics(
      computeWorkloadStatus({ kind: 'StatefulSet', spec: { replicas: 1 } }),
    );
    expect(sts.map((m) => m.key)).toEqual([
      'desired',
      'ready',
      'current',
      'updated',
    ]);
    expect(sts.map((m) => m.label)).toEqual(['期望', '就绪', '当前', '最新']);
  });

  it('daemonSet 指标集合含已调度，且不可用为派生值', () => {
    const s = computeWorkloadStatus({
      kind: 'DaemonSet',
      spec: {},
      status: {
        desiredNumberScheduled: 3,
        numberAvailable: 2,
        numberReady: 3,
        updatedNumberScheduled: 3,
      },
    });
    expect(workloadMetrics(s).map((m) => m.key)).toEqual([
      'desired',
      'ready',
      'available',
      'scheduled',
      'updated',
      'unavailable',
    ]);
    const metrics = workloadMetrics(s);
    expect(metrics.find((m) => m.key === 'unavailable')?.value).toBe(1);
    expect(metrics.find((m) => m.key === 'ready')?.tone).toBe('success');
  });

  it('短版本号取最后一段的前 6 位（原版 v()）', () => {
    expect(shortRevision('alert-platform-api-55496ff6bf')).toBe('55496f');
    expect(shortRevision('myapp-6f7d4b8c9')).toBe('6f7d4b');
    expect(shortRevision('')).toBe('');
    expect(shortRevision(undefined)).toBe('');
  });

  it('daemonSet 告警条：错调度 + 未调度', () => {
    const s = computeWorkloadStatus({
      kind: 'DaemonSet',
      spec: {},
      status: {
        currentNumberScheduled: 2,
        desiredNumberScheduled: 3,
        numberAvailable: 2,
        numberReady: 2,
        numberMisscheduled: 1,
      },
    });
    // 原版逐字：DaemonSet 的「已调度」= status.currentNumberScheduled。
    expect(s.scheduled).toBe(2);
    const alerts = workloadAlerts(s);
    expect(alerts.map((a) => a.key)).toEqual(['misscheduled', 'notScheduled']);
    expect(alerts[0]?.title).toBe('1 个实例运行在不该运行的节点上');
    expect(alerts[1]?.title).toBe('1 个节点尚未调度容器组');
    expect(workloadAlerts(computeWorkloadStatus(deploymentFixture()))).toEqual(
      [],
    );
  });

  it('工作负载判定：只有 apps 三种', () => {
    expect(isWorkloadResource('deployments')).toBe(true);
    expect(isWorkloadResource('statefulsets')).toBe(true);
    expect(isWorkloadResource('daemonsets')).toBe(true);
    expect(isWorkloadResource('pods')).toBe(false);
  });
});

describe('workloadRelations（原版 ReplicaSets / networkRelations 逐字移植）', () => {
  it('健康度判定与原版 ft() 一致', () => {
    expect(revisionHealth({ status: { replicas: 0 } })).toBe('info');
    expect(revisionHealth({ status: { replicas: 2, readyReplicas: 2 } })).toBe(
      'success',
    );
    expect(revisionHealth({ status: { replicas: 2, readyReplicas: 0 } })).toBe(
      'danger',
    );
    expect(revisionHealth({ status: { replicas: 2, readyReplicas: 1 } })).toBe(
      'warning',
    );
    expect(revisionHealthText('success')).toBe('正常');
    expect(revisionHealthText('info')).toBe('已缩容');
  });

  it('版本号取注解，缺失时 null', () => {
    expect(
      revisionOf({
        metadata: {
          annotations: { 'deployment.kubernetes.io/revision': '17' },
        },
      }),
    ).toBe(17);
    expect(revisionOf({ metadata: { annotations: {} } })).toBe(null);
  });

  it('版本列表只认 ownerReferences 命中 workload uid 的副本集，且倒序', () => {
    const workload = deploymentFixture();
    const rs = (rev: number, uid: string) => ({
      metadata: {
        annotations: { 'deployment.kubernetes.io/revision': String(rev) },
        creationTimestamp: '2026-12-01T00:00:00Z',
        name: `fuxi-artifact-${rev}`,
        ownerReferences: [{ uid }],
      },
      status: { replicas: 1, readyReplicas: 1 },
    });
    const rows = pickRevisions(
      [rs(16, 'uid-deploy'), rs(17, 'uid-deploy'), rs(18, 'uid-other')],
      workload,
    );
    expect(rows.map((r) => r.revision)).toEqual([17, 16]);
    expect(rows[0]?.isCurrent).toBe(true);
  });

  it('回滚体：模板换成副本集的，标签换成 workload 的 selector', () => {
    const workload = deploymentFixture();
    const rs = {
      spec: {
        template: {
          metadata: {
            creationTimestamp: '2026-11-01T00:00:00Z',
            labels: { app: 'fuxi-artifact', 'pod-template-hash': 'abc123' },
          },
          spec: { containers: [{ image: 'fuxi/artifact:v0', name: 'main' }] },
        },
      },
    };
    const body = buildRollbackBody(workload, rs);
    expect(body.spec.template.spec.containers[0]?.image).toBe(
      'fuxi/artifact:v0',
    );
    // pod-template-hash 必须去掉，否则选择器失配
    expect(body.spec.template.metadata.labels).toEqual({
      app: 'fuxi-artifact',
    });
    expect(body.spec.template.metadata.creationTimestamp).toBeUndefined();
    // workload 自身不被污染
    expect(workload.spec.template.metadata.labels).toEqual({
      app: 'fuxi-artifact',
    });
  });

  it('回滚体：入参是 Vue 响应式代理时也不能抛错（structuredClone 对 Proxy 会 DataCloneError）', () => {
    const workload = deploymentFixture();
    // 用 Proxy 模拟 Vue 的响应式包装。
    const reactive = new Proxy(workload, { get: (t, k) => Reflect.get(t, k) });
    const rs = {
      spec: {
        template: {
          metadata: { labels: { app: 'x', 'pod-template-hash': 'h' } },
        },
      },
    };
    const body = buildRollbackBody(reactive, rs);
    expect(body.spec.template.metadata.labels).toEqual({
      app: 'fuxi-artifact',
    });
    expect(body.metadata.name).toBe('fuxi-artifact');
  });

  it('镜像摘要：initContainers 在前，digest 取 @sha256: 前缀', () => {
    const imgs = revisionImages({
      spec: {
        template: {
          spec: {
            initContainers: [{ image: 'init:v1', name: 'init' }],
            containers: [{ image: 'main:v1', name: 'main' }],
          },
        },
      },
      status: {
        containerStatuses: [
          { imageID: 'x@sha256:0123456789abcdef', name: 'main' },
        ],
      },
    });
    expect(imgs.map((i) => i.name)).toEqual(['init', 'main']);
    expect(imgs[1]?.digest).toBe('@sha256:0123456789abcdef');
  });

  it('标签匹配：选择器的每个键都要在标签里取到相同值', () => {
    expect(labelsMatch({ a: '1' }, { a: '1' })).toBe(true);
    expect(labelsMatch({ a: '1' }, { a: '2' })).toBe(false);
    expect(labelsMatch({ a: '1', b: '2' }, { a: '1' })).toBe(false);
    expect(labelsMatch({}, { a: '1' })).toBe(false);
  });

  it('service 匹配：选择器命中工作负载模板标签', () => {
    const workload = deploymentFixture();
    const services = [
      {
        metadata: { name: 'hit' },
        spec: { selector: { app: 'fuxi-artifact' } },
      },
      { metadata: { name: 'miss' }, spec: { selector: { app: 'other' } } },
      { metadata: { name: 'nosel' }, spec: {} },
    ];
    expect(
      matchServices(workload, services).map((s) => s.metadata.name),
    ).toEqual(['hit']);
    expect(templateLabels(workload)).toEqual({ app: 'fuxi-artifact' });
  });

  it('endpoints 就绪计数与状态判定', () => {
    const counts = endpointCounts([
      {
        metadata: { name: 'svc' },
        subsets: [
          { addresses: [{ ip: '1' }], notReadyAddresses: [{ ip: '2' }] },
        ],
      },
    ]);
    expect(counts.get('svc')).toEqual({ ready: 1, total: 2 });
    expect(readinessState(1, 2, true)).toBe('partial');
    expect(readinessState(0, 2, true)).toBe('not-ready');
    expect(readinessState(0, 0, true)).toBe('no-endpoints');
    expect(readinessState(1, 1, true)).toBe('ready');
    expect(readinessState(0, 0, false)).toBe('unknown');
    expect(readinessRank('not-ready')).toBeLessThan(readinessRank('ready'));
  });

  it('网络面板：按就绪状态排序，同状态按名称', () => {
    const workload = deploymentFixture();
    const services = [
      {
        metadata: { name: 'b' },
        spec: {
          selector: { app: 'fuxi-artifact' },
          type: 'ClusterIP',
          clusterIP: '10.0.0.2',
        },
      },
      {
        metadata: { name: 'a' },
        spec: {
          selector: { app: 'fuxi-artifact' },
          type: 'ClusterIP',
          clusterIP: '10.0.0.1',
        },
      },
    ];
    const endpoints = [
      { metadata: { name: 'a' }, subsets: [{ addresses: [{ ip: '1' }] }] },
      {
        metadata: { name: 'b' },
        subsets: [{ addresses: [{ ip: '2' }], notReadyAddresses: [{}] }],
      },
    ];
    const rows = buildNetworkServices(workload, { endpoints, services });
    expect(rows.map((r) => r.name)).toEqual(['b', 'a']);
    expect(rows[0]?.state).toBe('partial');
    expect(rows[1]?.state).toBe('ready');
  });

  describe('批量执行（原版 resolvePods 逐字移植）', () => {
    it('选择器串：键排序、跳过空值', () => {
      expect(labelSelectorOf({ b: '2', a: '1' })).toBe('a=1,b=2');
      expect(labelSelectorOf({ a: '', b: '2' })).toBe('b=2');
      expect(labelSelectorOf(undefined)).toBe('');
    });

    it('replicaSet 的选择器补 pod-template-hash', () => {
      expect(
        workloadSelector(
          'ReplicaSet',
          { 'pod-template-hash': 'h1' },
          { app: 'x' },
        ),
      ).toEqual({ 'pod-template-hash': 'h1', app: 'x' });
      expect(
        workloadSelector(
          'Deployment',
          { 'pod-template-hash': 'h1' },
          { app: 'x' },
        ),
      ).toEqual({ app: 'x' });
    });

    it('容器名取不到时沿用调用方传入值（原版 w() 的字面行为）', () => {
      const pod = {
        spec: { containers: [{ name: 'api' }, { name: 'sidecar' }] },
      };
      expect(containerNameOf(pod, 'api')).toBe('api');
      // 原版逐字：o && 容器存在 ? o : (o || 第一个主容器)
      // ⇒ 传入的容器名不存在时**仍返回传入值**（原版的既有行为）。
      expect(containerNameOf(pod, 'nope')).toBe('nope');
      expect(containerNameOf(pod, '')).toBe('api');
    });

    it('只有 Running + Ready 的应用容器才可执行', () => {
      const running = {
        metadata: { name: 'pod-a' },
        status: {
          containerStatuses: [
            { name: 'api', ready: true, state: { running: {} } },
          ],
        },
      };
      const notReady = {
        metadata: { name: 'pod-b' },
        status: {
          containerStatuses: [
            { name: 'api', ready: false, state: { running: {} } },
          ],
        },
      };
      expect(isExecutable(running, 'api')).toBe(true);
      expect(isExecutable(notReady, 'api')).toBe(false);
      expect(isExecutable({ status: {} }, 'api')).toBe(false);
      const split = splitBatchTargets([running, notReady], 'api');
      expect(split.targets.map((one) => one.name)).toEqual(['pod-a']);
      expect(split.skipped.map((one) => one.name)).toEqual(['pod-b']);
    });
  });

  describe('元信息与 YAML 助手', () => {
    it('更多细节行：UID / 资源版本 / 代数 / API 版本', () => {
      const rows = metaTechRows({
        apiVersion: 'apps/v1',
        metadata: { generation: 3, resourceVersion: '9', uid: 'u1' },
      });
      expect(rows.map((row) => row.label)).toEqual([
        'UID',
        '资源版本',
        '代数',
        'API 版本',
      ]);
    });

    it('finalizers 只在非空时给出（原版 metadata.finalizers?.length 判定）', () => {
      expect(metaFinalizers({ metadata: { finalizers: ['a', 'b'] } })).toEqual([
        'a',
        'b',
      ]);
      expect(metaFinalizers({ metadata: {} })).toEqual([]);
      expect(metaFinalizers({})).toEqual([]);
    });

    it('标签与注解取键值对', () => {
      expect(
        metaKvEntries({ metadata: { labels: { app: 'x' } } }, 'labels'),
      ).toEqual([{ key: 'app', value: 'x' }]);
    });

    it('yaml 解析：非法内容返回 null', () => {
      expect(parseYamlObject('a: 1')).toEqual({ a: 1 });
      expect(parseYamlObject('a: [1, 2')).toBe(null);
      expect(parseYamlObject('')).toBe(null);
    });
  });

  it('service 类型与端口描述', () => {
    expect(
      serviceTypeAndIp({ spec: { type: 'NodePort', clusterIP: '10.0.0.1' } }),
    ).toEqual({
      clusterIP: '10.0.0.1',
      type: 'NodePort',
    });
    expect(serviceTypeAndIp({ spec: { clusterIP: 'None' } }).clusterIP).toBe(
      'Headless',
    );
    expect(serviceTypeAndIp({ spec: {} }).clusterIP).toBe('—');
    expect(
      servicePorts({
        spec: { ports: [{ port: 80, targetPort: 8080, protocol: 'TCP' }] },
      }),
    ).toBe('80 → 8080/TCP');
    expect(servicePorts({ spec: { ports: [] } })).toBe('');
  });

  it('发布版本内嵌事件区的取数参数与原版一致', () => {
    // 原版 EventsRegardingObject 的 v()：
    // listK8sObjectInCache({ apiGroup:'', resource:'events', namespaced:true,
    //   clusterIdNamespaces:[`${clusterId}/${namespace}`], ownerUid1, pageNum, pageSize,
    //   orderBy:'creationTimestamp' })
    expect(revisionEventsParams('cid', 'manage', 'rs-uid')).toEqual({
      apiGroup: '',
      clusterIdNamespaces: ['cid/manage'],
      namespaced: true,
      orderBy: 'creationTimestamp',
      ownerUid1: 'rs-uid',
      pageNum: 1,
      pageSize: 10,
      resource: 'events',
    });
    expect(revisionEventsParams('cid', 'manage', 'rs-uid', 3).pageNum).toBe(3);
  });

  it('事件区档位：仅看告警只留 Warning', () => {
    const rows = [
      { id: 'a', type: 'Normal' },
      { id: 'b', type: 'Warning' },
    ];
    expect(filterRevisionEvents(rows, false)).toHaveLength(2);
    expect(filterRevisionEvents(rows, true)).toEqual([
      { id: 'b', type: 'Warning' },
    ]);
  });
});
