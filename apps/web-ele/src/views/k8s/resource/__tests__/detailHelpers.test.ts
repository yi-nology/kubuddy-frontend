import { describe, expect, it } from 'vitest';

import {
  apiVersionOf,
  conditionRows,
  containerRows,
  deleteOptionsQuery,
  eventRows,
  eventsPath,
  kindToResource,
  objectApiPath,
  objectYaml,
  ownerApiPath,
  ownerDetailRoute,
  ownerRefs,
  parseDetailTarget,
  resolveDetailTab,
  volumeRows,
} from '../detailHelpers';

/**
 * 详情页判据 —— 用例直接来自原版前端 bundle（kuboard v4.3.7.1，
 * `K8sPageFormView-CPmXjxrf.js`）与语言包（`index-BKoGh5c-.js`）的实证：
 *
 *  · 页签集合 `["detail","yaml","relation"]`，URL 参数名 `kb-tab-name`；
 *  · 文案 `layout.objectViewTabs = {detail:'详情', yaml:'YAML', relation:'关联资源'}`；
 *  · YAML 视图是 `js-yaml.dump(object,{indent:2})` 的只读渲染；
 *  · 删除参数走 **query**（`params = {...params, propagationPolicy, gracePeriodSeconds}`）；
 *  · 归属链接文案 `viewOwner = "查看归属的 {kind} {name}"`，取 ownerReferences 首个 controller。
 */
describe('parseDetailTarget · 路由反解', () => {
  it('命名空间级对象（族 B）', () => {
    expect(
      parseDetailTarget('/k8s/a1epkbpw0buo/api/v1/namespaces/bianque/pods/foo'),
    ).toEqual({
      apiGroup: '',
      clusterId: 'a1epkbpw0buo',
      name: 'foo',
      namespace: 'bianque',
      resource: 'pods',
      version: 'v1',
    });
  });

  it('集群级对象（无 namespaces 段）', () => {
    expect(parseDetailTarget('/k8s/c1/api/v1/nodes/rpi5-022')).toMatchObject({
      namespace: '',
      resource: 'nodes',
    });
  });

  it('带组 + 复数资源', () => {
    expect(
      parseDetailTarget('/k8s/c1/apps/v1/namespaces/default/deployments/nginx'),
    ).toMatchObject({ apiGroup: 'apps', resource: 'deployments' });
  });

  it('/edit 后缀不算对象名', () => {
    expect(
      parseDetailTarget(
        '/k8s/c1/api/v1/namespaces/default/configmaps/foo/edit',
      ),
    ).toMatchObject({ name: 'foo', resource: 'configmaps' });
  });

  it('params 优先于路径段', () => {
    expect(
      parseDetailTarget('/k8s/c1/api/v1/namespaces/default/pods/foo', {
        name: 'bar',
        namespace: 'kube-system',
      }),
    ).toMatchObject({ name: 'bar', namespace: 'kube-system' });
  });
});

describe('resolveDetailTab · 三态页签', () => {
  it('合法值原样返回', () => {
    expect(resolveDetailTab('detail')).toBe('detail');
    expect(resolveDetailTab('yaml')).toBe('yaml');
    expect(resolveDetailTab('relation')).toBe('relation');
  });

  it('缺失/非法值回落 detail', () => {
    expect(resolveDetailTab(undefined)).toBe('detail');
    expect(resolveDetailTab('')).toBe('detail');
    expect(resolveDetailTab('xxx')).toBe('detail');
  });

  it('数组取首个（query 重复键）', () => {
    expect(resolveDetailTab(['relation', 'yaml'])).toBe('relation');
  });
});

describe('objectApiPath / apiVersionOf', () => {
  const namespaced = parseDetailTarget(
    '/k8s/c1/apps/v1/namespaces/default/deployments/nginx',
  );
  const clusterScoped = parseDetailTarget('/k8s/c1/api/v1/nodes/rpi5-022');

  it('core 组走 /api/<version>', () => {
    expect(objectApiPath(clusterScoped)).toBe('/api/v1/nodes/rpi5-022');
  });

  it('有组走 /apis/<group>/<version>，命名空间级带 /namespaces/<ns>', () => {
    expect(objectApiPath(namespaced)).toBe(
      '/apis/apps/v1/namespaces/default/deployments/nginx',
    );
  });

  it('apiVersion 形态', () => {
    expect(apiVersionOf(namespaced)).toBe('apps/v1');
    expect(apiVersionOf(clusterScoped)).toBe('v1');
  });

  it('信息不全返回空串', () => {
    expect(objectApiPath(parseDetailTarget('/k8s/c1/api/v1/pods'))).toBe('');
  });
});

describe('objectYaml · YAML 视图', () => {
  it('缩进 2、不折行', () => {
    const text = objectYaml({
      apiVersion: 'v1',
      kind: 'ConfigMap',
      metadata: { name: 'demo' },
    });
    expect(text).toContain('apiVersion: v1');
    expect(text.split('\n', 1)[0]).toBe('apiVersion: v1');
    expect(text).toContain('  name: demo');
  });

  it('空对象返回空串', () => {
    expect(objectYaml(null)).toBe('');
  });

  it('剔除 status 与 metadata.managedFields，且不修改传入对象', () => {
    const obj = {
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'demo', managedFields: [{ manager: 'kubectl' }] },
      spec: { containers: [] },
      status: { phase: 'Running' },
    };
    const text = objectYaml(obj);
    expect(text).toContain('kind: Pod');
    expect(text).toContain('spec:');
    expect(text).not.toContain('managedFields');
    expect(text).not.toContain('status');
    // 原对象不被修改（页签切换/重复渲染不受影响）
    expect(obj.metadata.managedFields).toHaveLength(1);
    expect(obj.status.phase).toBe('Running');
  });

  it('数字形态字符串用双引号、-c 列表项不额外加引号（对齐原版 yaml 风格）', () => {
    const text = objectYaml({
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name: 'demo', resourceVersion: '57540553' },
      spec: { containers: [{ command: ['sh', '-c', 'echo hi'] }] },
    });
    expect(text).toContain('resourceVersion: "57540553"');
    expect(text).toContain('  - -c');
    expect(text).not.toContain('"-c"');
  });
});

describe('containerRows / conditionRows / volumeRows · 结构化区块', () => {
  const pod = {
    spec: {
      containers: [
        { image: 'nginx:1.25', name: 'nginx', ports: [{ containerPort: 80 }] },
      ],
      initContainers: [{ image: 'busybox', name: 'init' }],
      volumes: [{ name: 'data', persistentVolumeClaim: { claimName: 'x' } }],
    },
    status: {
      containerStatuses: [{ name: 'nginx', ready: true, restartCount: 2 }],
      conditions: [
        {
          lastTransitionTime: '2026-12-05T00:00:00Z',
          message: 'ok',
          reason: 'Ready',
          status: 'True',
          type: 'Ready',
        },
      ],
    },
  };

  it('主容器带就绪与重启次数，初始化容器未知就绪', () => {
    const rows = containerRows(pod);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      category: '主容器',
      name: 'nginx',
      ports: '80',
      ready: '是',
      restartCount: 2,
    });
    expect(rows[1]).toMatchObject({ category: '初始化容器', ready: '-' });
  });

  it('条件表按 status.conditions 展开', () => {
    expect(conditionRows(pod)[0]).toMatchObject({
      reason: 'Ready',
      status: 'True',
      type: 'Ready',
    });
  });

  it('卷表取除 name 外的首个键作类型', () => {
    expect(volumeRows(pod)).toEqual([
      { name: 'data', type: 'persistentVolumeClaim' },
    ]);
  });
});

describe('ownerRefs / kindToResource / ownerDetailRoute · 归属链接', () => {
  const obj = {
    metadata: {
      ownerReferences: [
        { apiVersion: 'apps/v1', kind: 'ReplicaSet', name: 'rs-1', uid: 'u1' },
        {
          apiVersion: 'apps/v1',
          controller: true,
          kind: 'Deployment',
          name: 'deploy-1',
          uid: 'u2',
        },
      ],
    },
  };

  it('controller=true 排在最前（原版「查看归属的」取它）', () => {
    expect(ownerRefs(obj)[0]).toMatchObject({
      kind: 'Deployment',
      name: 'deploy-1',
    });
  });

  it('kind ⇒ 复数 resource', () => {
    expect(kindToResource('Pod')).toBe('pods');
    expect(kindToResource('Ingress')).toBe('ingresses');
    expect(kindToResource('EndpointSlice')).toBe('endpointslices');
    expect(kindToResource('Endpoints')).toBe('endpoints');
    expect(kindToResource('')).toBe('');
    // 辅音+y ⇒ ies（#84）；元音+y（Gateway）仍 +s
    expect(kindToResource('NetworkPolicy')).toBe('networkpolicies');
    expect(kindToResource('PodSecurityPolicy')).toBe('podsecuritypolicies');
    expect(kindToResource('ValidatingAdmissionPolicy')).toBe(
      'validatingadmissionpolicies',
    );
    expect(kindToResource('CSIStorageCapacity')).toBe('csistoragecapacities');
    expect(kindToResource('Gateway')).toBe('gateways');
  });

  it('core 组归属走 /api，带组走 /apis 的组段', () => {
    expect(
      ownerDetailRoute('c1', {
        apiVersion: 'v1',
        kind: 'Node',
        name: 'n1',
        uid: 'u',
      }),
    ).toBe('/k8s/c1/api/v1/nodes/n1');
    expect(
      ownerDetailRoute('c1', {
        apiVersion: 'apps/v1',
        kind: 'ReplicaSet',
        name: 'rs-1',
        uid: 'u',
      }),
    ).toBe('/k8s/c1/apps/v1/replicasets/rs-1');
  });

  it('namespaced 归属带 /namespaces/:namespace 段（#76）', () => {
    expect(
      ownerDetailRoute(
        'c1',
        {
          apiVersion: 'apps/v1',
          kind: 'ReplicaSet',
          name: 'rs-1',
          uid: 'u',
        },
        'default',
      ),
    ).toBe('/k8s/c1/apps/v1/namespaces/default/replicasets/rs-1');
    expect(
      ownerDetailRoute(
        'c1',
        {
          apiVersion: 'batch/v1',
          kind: 'Job',
          name: 'job-1',
          uid: 'u',
        },
        'kube-system',
      ),
    ).toBe('/k8s/c1/batch/v1/namespaces/kube-system/jobs/job-1');
  });

  it('归属对象的 apiserver 路径（供归属链逐层上溯）', () => {
    expect(
      ownerApiPath(
        { apiVersion: 'apps/v1', kind: 'ReplicaSet', name: 'rs-1', uid: 'u' },
        'kuboard',
      ),
    ).toBe('/apis/apps/v1/namespaces/kuboard/replicasets/rs-1');
    expect(
      ownerApiPath({ apiVersion: 'v1', kind: 'Pod', name: 'p', uid: 'u' }, ''),
    ).toBe('/api/v1/pods/p');
  });

  it('信息不全返回 null', () => {
    expect(
      ownerDetailRoute('', {
        apiVersion: 'v1',
        kind: 'Pod',
        name: 'p',
        uid: 'u',
      }),
    ).toBeNull();
  });
});

describe('eventsPath / eventRows · K8S事件 (N)', () => {
  const namespaced = parseDetailTarget(
    '/k8s/c1/api/v1/namespaces/bianque/pods/foo',
  );

  it('命名空间级按 involvedObject.uid 精确命中', () => {
    const path = eventsPath(namespaced, { metadata: { uid: 'abc' } });
    expect(path).toContain('/api/v1/namespaces/bianque/events');
    expect(decodeURIComponent(path.split('fieldSelector=', 2)[1] ?? '')).toBe(
      'involvedObject.uid=abc',
    );
  });

  it('没有 uid 时退回 name+kind', () => {
    const path = eventsPath(namespaced, {
      kind: 'Pod',
      metadata: { name: 'foo' },
    });
    expect(decodeURIComponent(path.split('fieldSelector=', 2)[1] ?? '')).toBe(
      'involvedObject.name=foo,involvedObject.kind=Pod',
    );
  });

  it('集群级资源走 /api/v1/events', () => {
    const node = parseDetailTarget('/k8s/c1/api/v1/nodes/n1');
    expect(eventsPath(node, { metadata: { uid: 'u' } })).toContain(
      '/api/v1/events?',
    );
  });

  it('行按最近发生时间倒序', () => {
    const rows = eventRows([
      { lastTimestamp: '2026-12-01T00:00:00Z', reason: 'old' },
      { lastTimestamp: '2026-12-05T00:00:00Z', reason: 'new' },
    ]);
    expect(rows.map((r) => r.reason)).toEqual(['new', 'old']);
  });
});

describe('deleteOptionsQuery · 删除参数走 query', () => {
  it('宽限期为 0 不写（原版默认 0）', () => {
    expect(deleteOptionsQuery({ gracePeriodSeconds: 0 })).toEqual({});
  });

  it('宽限期 > 0 写整数秒', () => {
    expect(deleteOptionsQuery({ gracePeriodSeconds: 30 })).toEqual({
      gracePeriodSeconds: '30',
    });
  });

  it('波及策略只认三个合法值', () => {
    expect(deleteOptionsQuery({ propagationPolicy: 'Foreground' })).toEqual({
      propagationPolicy: 'Foreground',
    });
    expect(deleteOptionsQuery({ propagationPolicy: 'Nope' })).toEqual({});
  });

  it('两者同时给出', () => {
    expect(
      deleteOptionsQuery({
        gracePeriodSeconds: 0,
        propagationPolicy: 'Orphan',
      }),
    ).toEqual({ propagationPolicy: 'Orphan' });
  });
});
