import type {
  ConfigMapState,
  ServiceState,
  WorkloadKind,
  WorkloadState,
} from '../createForms';

import { describe, expect, it } from 'vitest';

import {
  buildConfigMapObject,
  buildDockerConfigSecret,
  buildPvcObject,
  buildServiceObject,
  buildWorkloadObject,
  validateConfigMap,
  validatePvc,
  validateRegistryCredentials,
  validateService,
  validateWorkload,
} from '../createForms';
import { createFormPath } from '../helpers';

/**
 * 取不到就抛错 —— 替掉非空断言 `!`。
 *
 * 断言失败语义与 `x!` 一致（都是抛异常中止用例），但错误信息可读，
 * 且不违反 oxlint 的 typescript/no-non-null-assertion 规则。
 */
function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`not found: ${what}`);
  return value;
}

/**
 * 判据来源：原版 Kubuddy v4.3.7.1 构建产物 + prod-home 实测创建页
 * （2026-12-06，6 个创建页逐页抓 DOM）：
 *
 *   · StatefulSet 页签「基本信息 / 副本集规格 / 容器组模板」，默认 podManagementPolicy=OrderedReady、
 *     revisionHistoryLimit=10、updateStrategy=RollingUpdate{partition:0}；
 *   · DaemonSet 规格默认 updateStrategy=RollingUpdate{maxUnavailable:1}，无 replicas；
 *   · Job 的 restartPolicy 写在 spec.template.spec（不是 spec 顶层），默认 OnFailure；
 *   · CronJob 的 Job 模板在 spec.jobTemplate，容器组模板在 spec.jobTemplate.spec.template；
 *   · Service 默认 type=ClusterIP、端口 80 → targetPort 80、selector 为空时不写；
 *   · ConfigMap 的条目写进 data，immutable 只在开启时写。
 */
function hook() {
  return {
    command: '',
    enabled: false,
    path: '/',
    port: undefined,
    type: 'exec' as const,
  };
}

function probe() {
  return {
    command: '',
    enabled: false,
    failureThreshold: 3,
    initialDelaySeconds: 0,
    path: '/',
    periodSeconds: 10,
    port: undefined,
    successThreshold: 1,
    timeoutSeconds: 1,
    type: 'httpGet' as const,
  };
}

function workload(kind: WorkloadKind): WorkloadState {
  return {
    activeDeadlineSeconds: undefined,
    annotations: [],
    backoffLimit: undefined,
    completionMode: 'NonIndexed',
    completions: undefined,
    concurrencyPolicy: undefined,
    containers: [
      {
        args: '',
        command: '',
        env: [],
        envFrom: [],
        image: 'nginx:1.25.4',
        imagePullPolicy: 'IfNotPresent',
        imagePullSecret: '',
        kind: 'work',
        lifecycle: { postStart: hook(), preStop: hook() },
        livenessProbe: probe(),
        name: 'main',
        ports: [],
        readinessProbe: probe(),
        resources: {
          gpu: 'none',
          gpuCount: 1,
          limitsCpu: '',
          limitsMemory: '',
          requestsCpu: '',
          requestsMemory: '',
        },
        securityContext: {
          allowPrivilegeEscalation: true,
          privileged: false,
          readOnlyRootFilesystem: false,
          runAsGroup: undefined,
          runAsUser: undefined,
        },
        startupProbe: probe(),
        volumeMounts: [],
        workingDir: '',
      },
    ],
    deadlineOn: false,
    dsMaxUnavailable: 1,
    failedJobsHistoryLimit: undefined,
    jobLabels: [],
    jobRestartPolicy: 'OnFailure',
    kind,
    labels: [{ key: 'app', value: 'probe' }],
    maxSurge: '25%',
    maxUnavailable: '25%',
    minReadyOn: true,
    minReadySeconds: 0,
    name: 'probe',
    namespace: 'alert-platform',
    parallelism: undefined,
    partition: 0,
    paused: false,
    podAnnotationRows: [],
    podLabelRows: [],
    podManagementPolicy: 'OrderedReady',
    progressDeadlineSeconds: 600,
    replicas: 1,
    revisionHistoryLimit: 10,
    revisionHistoryOn: false,
    schedule: '* * * * *',
    selectorKeepMeta: true,
    selectorRows: [],
    selectorSyncTemplate: true,
    serviceName: 'probe-headless',
    startingDeadlineSeconds: undefined,
    strategyOn: false,
    strategyType: 'RollingUpdate',
    successfulJobsHistoryLimit: undefined,
    suspend: false,
    ttlSecondsAfterFinished: undefined,
    updateType: 'RollingUpdate',
    volumeClaimTemplates: [],
    volumes: [],
  };
}

describe('buildWorkloadObject', () => {
  it('deployment：默认不写 strategy，标签选择器取 metadata.labels', () => {
    const obj = buildWorkloadObject(workload('deployments'), 'apps', 'v1');
    expect(obj.apiVersion).toBe('apps/v1');
    expect(obj.kind).toBe('Deployment');
    expect(obj.metadata).toEqual({
      labels: { app: 'probe' },
      name: 'probe',
      namespace: 'alert-platform',
    });
    expect(obj.spec.selector).toEqual({ matchLabels: { app: 'probe' } });
    expect(obj.spec.strategy).toBeUndefined();
    expect(obj.spec.template.spec.containers).toHaveLength(1);
    expect(obj.spec.template.spec.containers[0]).toEqual({
      image: 'nginx:1.25.4',
      imagePullPolicy: 'IfNotPresent',
      name: 'main',
    });
  });

  it('statefulset：serviceName / podManagementPolicy / 更新分区恒写', () => {
    const obj = buildWorkloadObject(workload('statefulsets'), 'apps', 'v1');
    expect(obj.kind).toBe('StatefulSet');
    expect(obj.spec.serviceName).toBe('probe-headless');
    expect(obj.spec.podManagementPolicy).toBe('OrderedReady');
    expect(obj.spec.revisionHistoryLimit).toBe(10);
    expect(obj.spec.updateStrategy).toEqual({
      rollingUpdate: { partition: 0 },
      type: 'RollingUpdate',
    });
    expect(obj.spec.minReadySeconds).toBe(0);
  });

  it('daemonset：没有 replicas，最大不可用默认 1', () => {
    const obj = buildWorkloadObject(workload('daemonsets'), 'apps', 'v1');
    expect(obj.kind).toBe('DaemonSet');
    expect(obj.spec.replicas).toBeUndefined();
    expect(obj.spec.updateStrategy).toEqual({
      rollingUpdate: { maxUnavailable: 1 },
      type: 'RollingUpdate',
    });
  });

  it('job：restartPolicy 落在容器组模板，Indexed 才写 completionMode', () => {
    const state = workload('jobs');
    state.completions = 3;
    const obj = buildWorkloadObject(state, 'batch', 'v1');
    expect(obj.kind).toBe('Job');
    expect(obj.spec.completions).toBe(3);
    expect(obj.spec.completionMode).toBeUndefined();
    expect(obj.spec.template.spec.restartPolicy).toBe('OnFailure');
    expect(obj.spec.selector).toBeUndefined();

    state.completionMode = 'Indexed';
    const indexed = buildWorkloadObject(state, 'batch', 'v1');
    expect(indexed.spec.completionMode).toBe('Indexed');
  });

  it('cronjob：Job 模板与容器组模板层级正确', () => {
    const state = workload('cronjobs');
    state.parallelism = 2;
    const obj = buildWorkloadObject(state, 'batch', 'v1');
    expect(obj.kind).toBe('CronJob');
    expect(obj.spec.schedule).toBe('* * * * *');
    expect(obj.spec.jobTemplate.spec.parallelism).toBe(2);
    expect(obj.spec.jobTemplate.spec.template.spec.restartPolicy).toBe(
      'OnFailure',
    );
    expect(obj.spec.template).toBeUndefined();
  });
});

describe('validateWorkload', () => {
  it('statefulset 缺少服务名时报错', () => {
    const state = workload('statefulsets');
    state.serviceName = '  ';
    expect(validateWorkload(state)).toContain('服务名');
  });

  it('选择器为空（且未勾选与 metadata.labels 一致）时报错', () => {
    const state = workload('deployments');
    state.selectorKeepMeta = false;
    state.selectorRows = [];
    expect(validateWorkload(state)).toContain('标签选择器');
  });

  it('indexed 完成模式必须填写 completions', () => {
    const state = workload('jobs');
    state.completionMode = 'Indexed';
    expect(validateWorkload(state)).toContain('completions');
  });

  it('cron 表达式必须是 5 段', () => {
    const state = workload('cronjobs');
    state.schedule = '0 0 * * * *';
    expect(validateWorkload(state)).toContain('5 段');
  });

  it('容器镜像不能为空', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').image = ' ';
    expect(validateWorkload(state)).toContain('镜像');
  });
});

function service(): ServiceState {
  return {
    allocateLoadBalancerNodePorts: true,
    annotations: [],
    externalName: '',
    externalTrafficPolicy: '',
    externalIPs: '',
    headless: false,
    healthCheckNodePort: undefined,
    internalTrafficPolicy: '',
    ipFamilyPolicy: '',
    labels: [{ key: 'app', value: 'probe' }],
    loadBalancerClass: '',
    loadBalancerIP: '',
    loadBalancerSourceRanges: '',
    name: 'probe-svc',
    namespace: 'alert-platform',
    ports: [
      {
        appProtocol: '',
        name: 'http',
        nodePort: '',
        port: 80,
        protocol: 'TCP',
        targetPort: 8080,
      },
    ],
    publishNotReadyAddresses: false,
    selectorRows: [],
    sessionAffinity: 'None',
    sessionAffinityTimeoutSeconds: undefined,
    trafficDistribution: '',
    type: 'ClusterIP',
  };
}

describe('buildServiceObject', () => {
  it('默认 ClusterIP：端口 80 → 8080，空选择器不写', () => {
    const obj = buildServiceObject(service());
    expect(obj.apiVersion).toBe('v1');
    expect(obj.kind).toBe('Service');
    expect(obj.spec.type).toBe('ClusterIP');
    expect(obj.spec.selector).toBeUndefined();
    expect(obj.spec.ports).toEqual([
      { name: 'http', port: 80, protocol: 'TCP', targetPort: 8080 },
    ]);
  });

  it('headless：clusterIP=None，选择器与 NodePort 按分支写入', () => {
    const state = service();
    state.headless = true;
    state.type = 'NodePort';
    state.selectorRows = [{ key: 'app', value: 'probe' }];
    must(state.ports[0], 'ports[0]').nodePort = 30_080;
    const obj = buildServiceObject(state);
    expect(obj.spec.clusterIP).toBe('None');
    expect(obj.spec.type).toBe('ClusterIP');
    expect(obj.spec.selector).toEqual({ app: 'probe' });
    expect(must(obj.spec.ports[0], 'ports[0]').nodePort).toBe(30_080);
  });

  it('会话亲和 ClientIP 带超时配置', () => {
    const state = service();
    state.sessionAffinity = 'ClientIP';
    state.sessionAffinityTimeoutSeconds = 10_800;
    const obj = buildServiceObject(state);
    expect(obj.spec.sessionAffinity).toBe('ClientIP');
    expect(obj.spec.sessionAffinityConfig).toEqual({
      clientIP: { timeoutSeconds: 10_800 },
    });
  });
});

describe('validateService', () => {
  it('同端口同协议重复时报错', () => {
    const state = service();
    state.ports.push({ ...must(state.ports[0], 'ports[0]'), name: 'http2' });
    expect(validateService(state)).toContain('重复');
  });

  it('目标端口为空时报错', () => {
    const state = service();
    must(state.ports[0], 'ports[0]').targetPort = '';
    expect(validateService(state)).toContain('目标端口');
  });

  it('名称不符合 DNS-1123 时报错', () => {
    const state = service();
    state.name = 'Probe_Svc';
    expect(validateService(state)).toContain('DNS-1123');
  });
});

function configMap(): ConfigMapState {
  return {
    annotations: [{ key: 'note', value: 'probe' }],
    entries: [
      { key: 'a', value: '1' },
      { key: 'b', value: '2' },
    ],
    immutable: false,
    labels: [{ key: 'app', value: 'probe' }],
    name: 'probe-cm',
    namespace: 'alert-platform',
  };
}

describe('buildConfigMapObject', () => {
  it('条目写进 data，immutable 默认不写', () => {
    const obj = buildConfigMapObject(configMap());
    expect(obj.kind).toBe('ConfigMap');
    expect(obj.data).toEqual({ a: '1', b: '2' });
    expect(obj.metadata.annotations).toEqual({ note: 'probe' });
    expect(obj.immutable).toBeUndefined();
    expect(obj.metadata.immutable).toBeUndefined();
  });

  it('immutable 开启时写在顶层（不是 metadata）', () => {
    const state = configMap();
    state.immutable = true;
    const obj = buildConfigMapObject(state);
    expect(obj.immutable).toBe(true);
    expect(obj.metadata.immutable).toBeUndefined();
  });
});

describe('validateConfigMap', () => {
  it('条目键重复时报错', () => {
    const state = configMap();
    state.entries.push({ key: 'a', value: '3' });
    expect(validateConfigMap(state)).toContain('重复');
  });

  it('名称为空时报错', () => {
    const state = configMap();
    state.name = '';
    expect(validateConfigMap(state)).toContain('名称');
  });
});

describe('数据卷与存储卷声明模板', () => {
  it('deployment：configMap 数据卷与容器挂载写入容器组模板', () => {
    const state = workload('deployments');
    state.volumes = [
      {
        configMapName: 'probe-config',
        configMapOptional: false,
        defaultMode: 420,
        hostPathPath: '',
        hostPathType: '',
        items: [{ key: 'app.conf', mode: undefined, path: '' }],
        name: 'config',
        nfsPath: '',
        nfsReadOnly: false,
        nfsServer: '',
        pvcName: '',
        projectedSources: [],
        secretName: '',
        secretOptional: false,
        type: 'configMap',
      },
    ];
    must(state.containers[0], 'containers[0]').volumeMounts = [
      {
        mountPath: '/etc/app',
        mountPropagation: '',
        name: 'config',
        readOnly: true,
        subPath: '',
        subPathExpr: '',
        useSubPathExpr: false,
      },
    ];
    const obj = buildWorkloadObject(state, 'apps', 'v1');
    expect(obj.spec.template.spec.volumes).toEqual([
      {
        configMap: {
          items: [{ key: 'app.conf', path: 'app.conf' }],
          name: 'probe-config',
        },
        name: 'config',
      },
    ]);
    expect(obj.spec.template.spec.containers[0].volumeMounts).toEqual([
      { mountPath: '/etc/app', name: 'config', readOnly: true },
    ]);
  });

  it('statefulset：存储卷声明模板写入 spec.volumeClaimTemplates', () => {
    const state = workload('statefulsets');
    state.volumeClaimTemplates = [
      {
        accessModes: ['ReadWriteOnce'],
        name: 'data',
        storage: '2Gi',
        storageClassName: 'local-path',
        volumeMode: 'Filesystem',
      },
    ];
    must(state.containers[0], 'containers[0]').volumeMounts = [
      {
        mountPath: '/data',
        mountPropagation: '',
        name: 'data',
        readOnly: false,
        subPath: '',
        subPathExpr: '',
        useSubPathExpr: false,
      },
    ];
    const obj = buildWorkloadObject(state, 'apps', 'v1');
    expect(obj.spec.volumeClaimTemplates).toEqual([
      {
        apiVersion: 'v1',
        kind: 'PersistentVolumeClaim',
        metadata: {
          annotations: { 'k8s.kuboard.cn/pvcType': 'Dynamic' },
          name: 'data',
        },
        spec: {
          accessModes: ['ReadWriteOnce'],
          resources: { requests: { storage: '2Gi' } },
          storageClassName: 'local-path',
          volumeMode: 'Filesystem',
        },
      },
    ]);
    expect(obj.spec.template.spec.containers[0].volumeMounts[0]).toEqual({
      mountPath: '/data',
      name: 'data',
    });
  });

  it('挂载引用不存在的数据卷时报错', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').volumeMounts = [
      {
        mountPath: '/data',
        mountPropagation: '',
        name: 'missing',
        readOnly: false,
        subPath: '',
        subPathExpr: '',
        useSubPathExpr: false,
      },
    ];
    expect(validateWorkload(state)).toContain('不存在的数据卷');
  });

  it('statefulset 模板缺存储类时报错', () => {
    const state = workload('statefulsets');
    state.volumeClaimTemplates = [
      {
        accessModes: [],
        name: 'data',
        storage: '2Gi',
        storageClassName: '',
        volumeMode: 'Filesystem',
      },
    ];
    expect(validateWorkload(state)).toContain('存储类');
  });

  it('非 StatefulSet 不允许存储卷声明模板', () => {
    const state = workload('deployments');
    state.volumeClaimTemplates = [
      {
        accessModes: [],
        name: 'data',
        storage: '2Gi',
        storageClassName: 'local-path',
        volumeMode: 'Filesystem',
      },
    ];
    expect(validateWorkload(state)).toContain('只有有状态副本集');
  });
});

describe('容器编辑字段', () => {
  it('命令/参数按行拆开，工作目录写入容器', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').command = '/bin/sh\n-c';
    must(state.containers[0], 'containers[0]').args = 'echo hi\nsleep 1';
    must(state.containers[0], 'containers[0]').workingDir = '/app';
    const container = buildWorkloadObject(state, 'apps', 'v1').spec.template
      .spec.containers[0];
    expect(container.command).toEqual(['/bin/sh', '-c']);
    expect(container.args).toEqual(['echo hi', 'sleep 1']);
    expect(container.workingDir).toBe('/app');
  });

  it('环境变量支持字面量与 ConfigMap 引用', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').env = [
      {
        divisor: '',
        name: 'MODE',
        refKey: '',
        refName: '',
        resource: '',
        source: 'value',
        value: 'prod',
      },
      {
        divisor: '',
        name: 'FROM_CM',
        refKey: 'app.conf',
        refName: 'probe-config',
        resource: '',
        source: 'configMapKeyRef',
        value: '',
      },
    ];
    const env = buildWorkloadObject(state, 'apps', 'v1').spec.template.spec
      .containers[0].env;
    expect(env).toEqual([
      { name: 'MODE', value: 'prod' },
      {
        name: 'FROM_CM',
        valueFrom: {
          configMapKeyRef: { key: 'app.conf', name: 'probe-config' },
        },
      },
    ]);
  });

  it('端口与资源请求/限制', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').ports = [
      {
        containerPort: 8080,
        hostPort: undefined,
        name: 'http',
        protocol: 'TCP',
      },
    ];
    must(state.containers[0], 'containers[0]').resources = {
      gpu: 'none',
      gpuCount: 1,
      limitsCpu: '1',
      limitsMemory: '256Mi',
      requestsCpu: '100m',
      requestsMemory: '128Mi',
    };
    const container = buildWorkloadObject(state, 'apps', 'v1').spec.template
      .spec.containers[0];
    expect(container.ports).toEqual([
      { containerPort: 8080, name: 'http', protocol: 'TCP' },
    ]);
    expect(container.resources).toEqual({
      limits: { cpu: '1', memory: '256Mi' },
      requests: { cpu: '100m', memory: '128Mi' },
    });
  });

  it('http 探针写入 livenessProbe', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').livenessProbe = {
      ...probe(),
      enabled: true,
      path: '/healthz',
      port: 8080,
    };
    const container = buildWorkloadObject(state, 'apps', 'v1').spec.template
      .spec.containers[0];
    expect(container.livenessProbe).toEqual({
      failureThreshold: 3,
      httpGet: { path: '/healthz', port: 8080 },
      initialDelaySeconds: 0,
      periodSeconds: 10,
      successThreshold: 1,
      timeoutSeconds: 1,
    });
  });

  it('端口名为空但容器端口越界时报错', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').ports = [
      { containerPort: 70_000, hostPort: undefined, name: '', protocol: 'TCP' },
    ];
    expect(validateWorkload(state)).toContain('1-65535');
  });

  it('探针端口缺失时报错', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').readinessProbe = {
      ...probe(),
      enabled: true,
      port: undefined,
      type: 'tcpSocket',
    };
    expect(validateWorkload(state)).toContain('端口');
  });
});

describe('生命周期回调与安全上下文', () => {
  it('postStart 执行命令写入 lifecycle', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').lifecycle.postStart = {
      ...hook(),
      command: '/bin/sh\n-c\necho started',
      enabled: true,
    };
    const container = buildWorkloadObject(state, 'apps', 'v1').spec.template
      .spec.containers[0];
    expect(container.lifecycle).toEqual({
      postStart: { exec: { command: ['/bin/sh', '-c', 'echo started'] } },
    });
  });

  it('安全上下文只写非默认项', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').securityContext = {
      allowPrivilegeEscalation: false,
      privileged: true,
      readOnlyRootFilesystem: true,
      runAsGroup: 2000,
      runAsUser: 1000,
    };
    const container = buildWorkloadObject(state, 'apps', 'v1').spec.template
      .spec.containers[0];
    expect(container.securityContext).toEqual({
      allowPrivilegeEscalation: false,
      privileged: true,
      readOnlyRootFilesystem: true,
      runAsGroup: 2000,
      runAsUser: 1000,
    });
  });

  it('默认安全上下文不写', () => {
    const container = buildWorkloadObject(workload('deployments'), 'apps', 'v1')
      .spec.template.spec.containers[0];
    expect(container.securityContext).toBeUndefined();
  });

  it('postStart 启用但命令为空时报错', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').lifecycle.postStart = {
      ...hook(),
      enabled: true,
    };
    expect(validateWorkload(state)).toContain('postStart');
  });
});

describe('环境变量导入（envFrom）', () => {
  it('configMapRef / secretRef 与前缀写入容器', () => {
    const state = workload('deployments');
    const container = state.containers[0];
    if (!container) throw new Error('missing container');
    container.envFrom = [
      { name: 'app-config', prefix: 'APP_', type: 'configMapRef' },
      { name: 'app-secret', prefix: '', type: 'secretRef' },
    ];
    const envFrom = buildWorkloadObject(state, 'apps', 'v1').spec.template.spec
      .containers[0].envFrom;
    expect(envFrom).toEqual([
      { configMapRef: { name: 'app-config' }, prefix: 'APP_' },
      { secretRef: { name: 'app-secret' } },
    ]);
  });

  it('导入项未选择对象时报错', () => {
    const state = workload('deployments');
    const container = state.containers[0];
    if (!container) throw new Error('missing container');
    container.envFrom = [{ name: '', prefix: '', type: 'configMapRef' }];
    expect(validateWorkload(state)).toContain('导入项');
  });
});

describe('数据卷 items mode、subPathExpr 与 projected', () => {
  it('条目 mode 写入 items', () => {
    const state = workload('deployments');
    state.volumes = [
      {
        configMapName: 'probe-config',
        configMapOptional: false,
        defaultMode: 420,
        hostPathPath: '',
        hostPathType: '',
        items: [
          { key: 'app.conf', mode: 256, path: 'app.conf' },
          { key: 'other.conf', mode: undefined, path: 'other' },
        ],
        name: 'config',
        nfsPath: '',
        nfsReadOnly: false,
        nfsServer: '',
        pvcName: '',
        projectedSources: [],
        secretName: '',
        secretOptional: false,
        type: 'configMap',
      },
    ];
    const volume = buildWorkloadObject(state, 'apps', 'v1').spec.template.spec
      .volumes[0];
    expect(volume.configMap.items).toEqual([
      { key: 'app.conf', mode: 256, path: 'app.conf' },
      { key: 'other.conf', path: 'other' },
    ]);
  });

  it('subPathExpr 与 subPath 互斥', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').volumeMounts = [
      {
        mountPath: '/data',
        mountPropagation: '',
        name: 'data',
        readOnly: false,
        subPath: 'ignored',
        subPathExpr: '$(POD_NAME)',
        useSubPathExpr: true,
      },
    ];
    state.volumeClaimTemplates = [];
    const mount = buildWorkloadObject(state, 'apps', 'v1').spec.template.spec
      .containers[0].volumeMounts[0];
    expect(mount).toEqual({
      mountPath: '/data',
      name: 'data',
      subPathExpr: '$(POD_NAME)',
    });
  });

  it('projected 卷写入投影源', () => {
    const state = workload('deployments');
    state.volumes = [
      {
        configMapName: '',
        configMapOptional: false,
        defaultMode: 420,
        hostPathPath: '',
        hostPathType: '',
        items: [],
        name: 'projected',
        nfsPath: '',
        nfsReadOnly: false,
        nfsServer: '',
        pvcName: '',
        projectedSources: [
          {
            audience: '',
            expirationSeconds: undefined,
            fieldPath: '',
            items: [],
            name: 'probe-config',
            optional: false,
            path: '',
            type: 'configMap',
          },
          {
            audience: 'api',
            expirationSeconds: 3600,
            fieldPath: '',
            items: [],
            name: '',
            optional: false,
            path: 'token',
            type: 'serviceAccountToken',
          },
        ],
        secretName: '',
        secretOptional: false,
        type: 'projected',
      },
    ];
    const volume = buildWorkloadObject(state, 'apps', 'v1').spec.template.spec
      .volumes[0];
    expect(volume.projected.sources).toEqual([
      { configMap: { name: 'probe-config' } },
      {
        serviceAccountToken: {
          audience: 'api',
          expirationSeconds: 3600,
          path: 'token',
        },
      },
    ]);
  });

  it('投影源缺路径时报错', () => {
    const state = workload('deployments');
    state.volumes = [
      {
        configMapName: '',
        configMapOptional: false,
        defaultMode: 420,
        hostPathPath: '',
        hostPathType: '',
        items: [],
        name: 'projected',
        nfsPath: '',
        nfsReadOnly: false,
        nfsServer: '',
        pvcName: '',
        projectedSources: [
          {
            audience: '',
            expirationSeconds: undefined,
            fieldPath: 'metadata.name',
            items: [],
            name: '',
            optional: false,
            path: '',
            type: 'downwardAPI',
          },
        ],
        secretName: '',
        secretOptional: false,
        type: 'projected',
      },
    ];
    expect(validateWorkload(state)).toContain('路径');
  });
});

describe('镜像仓库密文快捷创建', () => {
  it('生成 dockerconfigjson 密文并编码 auth', () => {
    const secret = buildDockerConfigSecret(
      'probe-pull',
      'alert-platform',
      [
        {
          password: 'pass',
          server: 'registry.example.com:5000',
          username: 'user',
        },
      ],
      { app: 'probe' },
      { note: 'quick' },
    );
    expect(secret.type).toBe('kubernetes.io/dockerconfigjson');
    expect(secret.metadata).toEqual({
      annotations: { note: 'quick' },
      labels: { app: 'probe' },
      name: 'probe-pull',
      namespace: 'alert-platform',
    });
    const decoded = JSON.parse(atob(secret.data['.dockerconfigjson']));
    expect(decoded.auths['registry.example.com:5000']).toEqual({
      auth: btoa('user:pass'),
      password: 'pass',
      username: 'user',
    });
  });

  it('镜像仓库地址校验', () => {
    expect(
      validateRegistryCredentials([
        { password: '', server: 'registry.example.com:5000', username: '' },
      ]),
    ).toBeNull();
    expect(
      validateRegistryCredentials([
        { password: '', server: 'bad host', username: '' },
      ]),
    ).toContain('格式');
    expect(
      validateRegistryCredentials([{ password: '', server: '', username: '' }]),
    ).toContain('至少');
  });
});

describe('资源字段引用、GPU 与 PVC 快捷创建', () => {
  it('resourceFieldRef 写入 valueFrom', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').env = [
      {
        divisor: '',
        name: 'CPU_LIMIT',
        refKey: '',
        refName: '',
        resource: 'limits.cpu',
        source: 'resourceFieldRef',
        value: '',
      },
    ];
    const env = buildWorkloadObject(state, 'apps', 'v1').spec.template.spec
      .containers[0].env;
    expect(env).toEqual([
      {
        name: 'CPU_LIMIT',
        valueFrom: { resourceFieldRef: { resource: 'limits.cpu' } },
      },
    ]);
  });

  it('写入 GPU 限制', () => {
    const state = workload('deployments');
    must(state.containers[0], 'containers[0]').resources = {
      gpu: 'nvidia.com/gpu',
      gpuCount: 2,
      limitsCpu: '1',
      limitsMemory: '1Gi',
      requestsCpu: '100m',
      requestsMemory: '128Mi',
    };
    const resources = buildWorkloadObject(state, 'apps', 'v1').spec.template
      .spec.containers[0].resources;
    expect(resources.limits).toEqual({
      cpu: '1',
      memory: '1Gi',
      'nvidia.com/gpu': '2',
    });
    expect(resources.requests['nvidia.com/gpu']).toBe('2');
  });

  it('构建并校验 PVC', () => {
    const object = buildPvcObject(
      {
        accessModes: ['ReadWriteOnce'],
        name: 'probe-pvc',
        storage: '1Gi',
        storageClassName: 'local-path',
      },
      'alert-platform',
    );
    expect(object).toEqual({
      apiVersion: 'v1',
      kind: 'PersistentVolumeClaim',
      metadata: { name: 'probe-pvc', namespace: 'alert-platform' },
      spec: {
        accessModes: ['ReadWriteOnce'],
        resources: { requests: { storage: '1Gi' } },
        storageClassName: 'local-path',
      },
    });
    expect(
      validatePvc({
        accessModes: ['ReadWriteOnce'],
        name: 'probe-pvc',
        storage: '',
        storageClassName: '',
      }),
    ).toContain('需求容量');
    expect(
      validatePvc({
        accessModes: ['ReadWriteOnce'],
        name: 'probe-pvc',
        storage: '1GB!',
        storageClassName: '',
      }),
    ).toContain('格式');
  });
});

describe('下行接口多条目与原地 URL', () => {
  it('downwardAPI 多条目写入 items', () => {
    const state = workload('deployments');
    state.volumes = [
      {
        configMapName: '',
        configMapOptional: false,
        defaultMode: 420,
        hostPathPath: '',
        hostPathType: '',
        items: [],
        name: 'down',
        nfsPath: '',
        nfsReadOnly: false,
        nfsServer: '',
        pvcName: '',
        projectedSources: [
          {
            audience: '',
            expirationSeconds: undefined,
            fieldPath: '',
            items: [
              { key: 'metadata.name', mode: undefined, path: 'name' },
              { key: 'metadata.namespace', mode: 256, path: 'ns' },
            ],
            name: '',
            optional: false,
            path: '',
            type: 'downwardAPI',
          },
        ],
        secretName: '',
        secretOptional: false,
        type: 'projected',
      },
    ];
    const volume = buildWorkloadObject(state, 'apps', 'v1').spec.template.spec
      .volumes[0];
    expect(volume.projected.sources[0]).toEqual({
      downwardAPI: {
        items: [
          { fieldRef: { fieldPath: 'metadata.name' }, path: 'name' },
          {
            fieldRef: { fieldPath: 'metadata.namespace' },
            mode: 256,
            path: 'ns',
          },
        ],
      },
    });
  });

  it('createFormPath 生成原地 URL', () => {
    expect(
      createFormPath({
        apiGroup: 'apps',
        apiVersion: 'apps/v1',
        clusterId: 'c1',
        namespace: 'ns1',
        resource: 'deployments',
      }),
    ).toBe('/k8s/c1/apps/v1/namespaces/ns1/deployments');
    expect(
      createFormPath({
        apiGroup: '',
        apiVersion: 'v1',
        clusterId: 'c1',
        namespace: 'ns1',
        resource: 'services',
      }),
    ).toBe('/k8s/c1/api/v1/namespaces/ns1/services');
    expect(createFormPath({ clusterId: '', resource: 'pods' })).toBeNull();
  });
});
