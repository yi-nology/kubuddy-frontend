import type { ServicePortRow } from '../serviceDetail';

import { describe, expect, it } from 'vitest';

import {
  accessHintRows,
  advancedEntries,
  backendCounts,
  endpointBadge,
  isHeadless,
  selectorEntries,
  serviceBackendRows,
  serviceDnsName,
  servicePortRows,
  serviceTypeMeta,
  serviceTypeOf,
} from '../serviceDetail';

/** 43（30895 原版 DOM）实测的三个对象。 */
const nodePortSvc = {
  metadata: { name: 'alert-platform-api', namespace: 'alert-platform' },
  spec: {
    type: 'NodePort',
    clusterIP: '10.43.115.97',
    sessionAffinity: 'None',
    internalTrafficPolicy: 'Cluster',
    externalTrafficPolicy: 'Cluster',
    ipFamilyPolicy: 'SingleStack',
    ipFamilies: ['IPv4'],
    selector: {
      'app.kubernetes.io/name': 'alert-platform',
      'app.kubernetes.io/component': 'api',
    },
    ports: [
      {
        name: 'http',
        protocol: 'TCP',
        port: 80,
        targetPort: 'http',
        nodePort: 30_707,
      },
    ],
  },
};

const nodePortEp = {
  subsets: [
    {
      addresses: [
        {
          ip: '10.42.204.135',
          nodeName: 'ubuntu-2404-k3s-worker02',
          targetRef: {
            kind: 'Pod',
            name: 'alert-platform-api-69886c7b65-lp7xm',
            namespace: 'alert-platform',
          },
        },
      ],
      ports: [{ name: 'http', port: 8080, protocol: 'TCP' }],
    },
    {
      addresses: [
        {
          ip: '10.42.71.100',
          nodeName: 'ubuntu-2404-k3s-worker01',
          targetRef: {
            kind: 'Pod',
            name: 'alert-platform-api-69886c7b65-bqn5l',
            namespace: 'alert-platform',
          },
        },
      ],
      ports: [{ name: 'http', port: 8080, protocol: 'TCP' }],
    },
  ],
};

const externalNameSvc = {
  metadata: { name: 'postgres', namespace: 'rainbow-bridge' },
  spec: {
    type: 'ExternalName',
    externalName: 'postgres.insights-catalog.svc.cluster.local',
    sessionAffinity: 'None',
    ports: [
      { name: 'postgres', protocol: 'TCP', port: 5432, targetPort: 5432 },
    ],
  },
};

const headlessSvc = {
  metadata: { name: 'kubelet', namespace: 'kube-system' },
  spec: {
    type: 'ClusterIP',
    clusterIP: 'None',
    sessionAffinity: 'None',
    internalTrafficPolicy: 'Cluster',
    ipFamilyPolicy: 'RequireDualStack',
    ipFamilies: ['IPv4', 'IPv6'],
    ports: [
      {
        name: 'https-metrics',
        protocol: 'TCP',
        port: 10_250,
        targetPort: 10_250,
      },
    ],
  },
};

const lbSvc = {
  metadata: { name: 'traefik', namespace: 'kube-system' },
  spec: {
    type: 'LoadBalancer',
    clusterIP: '10.43.37.124',
    sessionAffinity: 'None',
    internalTrafficPolicy: 'Cluster',
    externalTrafficPolicy: 'Cluster',
    ipFamilyPolicy: 'PreferDualStack',
    ipFamilies: ['IPv4'],
    externalIPs: ['10.60.226.43', '10.60.226.44', '10.60.226.45'],
    allocateLoadBalancerNodePorts: true,
    ports: [
      {
        name: 'web',
        protocol: 'TCP',
        port: 80,
        targetPort: 'web',
        nodePort: 30_108,
      },
    ],
  },
  status: {
    loadBalancer: {
      ingress: [
        { ip: '10.60.226.43' },
        { ip: '10.60.226.44' },
        { ip: '10.60.226.45' },
      ],
    },
  },
};

describe('serviceDetail：类型与概览（原版 43 实测）', () => {
  it('类型徽标与描述逐字', () => {
    expect(serviceTypeOf(nodePortSvc)).toBe('NodePort');
    expect(serviceTypeMeta(nodePortSvc)).toEqual({
      desc: '在每个节点上的固定端口暴露服务',
      tone: 'success',
    });
    expect(serviceTypeMeta(externalNameSvc)).toEqual({
      desc: '将服务映射到外部 DNS 名称',
      tone: 'info',
    });
    expect(serviceTypeMeta(lbSvc)).toEqual({
      desc: '创建云提供商的负载均衡器',
      tone: 'warning',
    });
    expect(serviceTypeMeta(headlessSvc)).toEqual({
      desc: '仅在集群内部暴露服务',
      tone: 'primary',
    });
  });

  it('集群内 DNS / Headless / 选择器排序', () => {
    expect(serviceDnsName(nodePortSvc)).toBe(
      'alert-platform-api.alert-platform.svc.cluster.local',
    );
    expect(isHeadless(headlessSvc)).toBe(true);
    expect(isHeadless(nodePortSvc)).toBe(false);
    expect(selectorEntries(nodePortSvc).map((x) => x.text)).toEqual([
      'app.kubernetes.io/component=api',
      'app.kubernetes.io/name=alert-platform',
    ]);
  });

  it('端点徽标：2 / 2 就绪；0 条时是「暂无后端地址」', () => {
    const rows = serviceBackendRows(nodePortEp);
    expect(endpointBadge(rows)).toEqual({
      text: '2 / 2 就绪',
      tone: 'success',
    });
    expect(endpointBadge([])).toEqual({
      text: '暂无后端地址',
      tone: 'neutral',
    });
  });

  it('高级配置字段（四类 Service 各自的行）', () => {
    expect(advancedEntries(nodePortSvc).map((x) => x.label)).toEqual([
      '会话亲和',
      '内部流量策略',
      '外部流量策略',
      'IP 协议族策略',
      'IP 协议族',
    ]);
    expect(advancedEntries(externalNameSvc).map((x) => x.label)).toEqual([
      '会话亲和',
    ]);
    expect(advancedEntries(headlessSvc)).toEqual([
      { label: '会话亲和', value: 'None' },
      { label: '内部流量策略', value: 'Cluster' },
      { label: 'IP 协议族策略', value: 'RequireDualStack' },
      { label: 'IP 协议族', value: 'IPv4, IPv6' },
    ]);
    expect(advancedEntries(lbSvc).map((x) => `${x.label}=${x.value}`)).toEqual([
      '会话亲和=None',
      '内部流量策略=Cluster',
      '外部流量策略=Cluster',
      'IP 协议族策略=PreferDualStack',
      'IP 协议族=IPv4',
      '分配 NodePort=已启用',
      '外部 IP=10.60.226.43, 10.60.226.44, 10.60.226.45',
      '负载均衡器入口=10.60.226.43, 10.60.226.44, 10.60.226.45',
    ]);
  });
});

describe('serviceDetail：端口表与访问提示', () => {
  it('命名端口由 endpoints 解析，tooltip 逐字', () => {
    const [row] = servicePortRows(nodePortSvc, nodePortEp) as [ServicePortRow];
    expect(row.targetPort).toBe('http');
    expect(row.targetPortResolved).toBe(8080);
    expect(row.targetTooltip).toBe('命名端口 http 已根据端点解析为 8080');
    expect(row.withNodePort).toBe(true);
  });

  it('数字目标端口不解析、NodePort 列按类型出现', () => {
    const [row] = servicePortRows(externalNameSvc, null) as [ServicePortRow];
    expect(row.targetPort).toBe('5432');
    expect(row.withNodePort).toBe(false);
    expect(row.nodePort).toBeNull();
    expect(row.targetTooltip).toBe('');
  });

  it('访问提示四行（NodePort）与三行（ClusterIP）', () => {
    const [row] = servicePortRows(nodePortSvc, nodePortEp) as [ServicePortRow];
    expect(accessHintRows(nodePortSvc, row)).toEqual([
      { label: '集群内访问', value: '10.43.115.97:80' },
      {
        label: '名称空间 alert-platform 内的容器组访问',
        value: 'alert-platform-api:80',
      },
      {
        label: '其他名称空间内的容器组访问',
        value: 'alert-platform-api.alert-platform.svc.cluster.local:80',
      },
      { label: '从任意节点访问', value: '<任意节点IP>:30707' },
    ]);
    const cip = {
      ...nodePortSvc,
      spec: {
        ...nodePortSvc.spec,
        type: 'ClusterIP',
        ports: [
          { name: 'health', port: 8081, protocol: 'TCP', targetPort: 'health' },
        ],
      },
    };
    const [row2] = servicePortRows(cip, null) as [ServicePortRow];
    expect(accessHintRows(cip, row2).map((x) => x.value)).toEqual([
      '10.43.115.97:8081',
      'alert-platform-api:8081',
      'alert-platform-api.alert-platform.svc.cluster.local:8081',
    ]);
  });

  it('headless 的集群内访问用 DNS 名', () => {
    const [row] = servicePortRows(headlessSvc, null) as [ServicePortRow];
    const rows = accessHintRows(headlessSvc, row);
    expect(rows[0]?.value).toBe('kubelet.kube-system.svc.cluster.local:10250');
    expect(rows[1]?.value).toBe('kubelet:10250');
  });
});

describe('serviceDetail：后端地址', () => {
  it('就绪行 / 端口串 / 容器组 / 节点', () => {
    const rows = serviceBackendRows(nodePortEp);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      ip: '10.42.204.135',
      node: 'ubuntu-2404-k3s-worker02',
      pod: 'alert-platform-api-69886c7b65-lp7xm',
      podNamespace: 'alert-platform',
      ports: 'http:8080/TCP',
      ready: true,
      statusText: '就绪',
      tone: 'success',
    });
    expect(backendCounts(rows)).toEqual({ all: 2, ready: 2, notReady: 0 });
  });

  it('未命名端口的多端口拼串', () => {
    const rows = serviceBackendRows({
      subsets: [
        {
          addresses: [{ ip: '10.60.226.43', nodeName: 'n1' }],
          ports: [{ port: 10_250, protocol: 'TCP' }],
        },
      ],
    });
    expect(rows[0]?.ports).toBe('10250/TCP');
    expect(rows[0]?.pod).toBe('');
  });

  it('targetRef 不是 Pod（如 kubelet 指向 Node）时容器组为空', () => {
    const rows = serviceBackendRows({
      subsets: [
        {
          addresses: [
            {
              ip: '10.60.226.43',
              nodeName: 'ubuntu-2404-k3s-master01',
              targetRef: { kind: 'Node', name: 'ubuntu-2404-k3s-master01' },
            },
          ],
          ports: [{ name: 'https-metrics', port: 10_250, protocol: 'TCP' }],
        },
      ],
    });
    expect(rows[0]?.pod).toBe('');
    expect(rows[0]?.podNamespace).toBe('');
    expect(rows[0]?.node).toBe('ubuntu-2404-k3s-master01');
  });

  it('notReadyAddresses 排到就绪之后并计未就绪', () => {
    const rows = serviceBackendRows({
      subsets: [
        {
          notReadyAddresses: [{ ip: '1.2.3.4' }],
          addresses: [{ ip: '5.6.7.8' }],
          ports: [{ name: 'http', port: 80, protocol: 'TCP' }],
        },
      ],
    });
    expect(rows.map((r) => r.ready)).toEqual([true, false]);
    expect(backendCounts(rows)).toEqual({ all: 2, ready: 1, notReady: 1 });
    expect(endpointBadge(rows)).toEqual({
      text: '1 / 2 就绪',
      tone: 'warning',
    });
  });
});
