import { describe, expect, it } from 'vitest';

import { toRow } from '../columns';
import fixtures from './fixtures/real-objects.json';

/**
 * 通用资源页单元格口径 —— 逐项对齐**活体原版**（Java Kuboard v4.3.7.1，20 环境 NodePort 30896）。
 *
 * 取证方式（2026-12-10）：
 *   1. Playwright 抓原版页面 DOM（tools/kb_probe_page.mjs）拿到每列的真实文本；
 *   2. 原版产物 chunk 里的 zh 字典（PvcExpandedRow / CrdExpandedRow / SecretPreviewRow …）；
 *   3. fixtures/real-objects.json = 同一集群（home-k8s）的真实对象（kubectl 取）。
 *
 * 期望值一律写原版页面上的**字面文本**。
 */
const obj = fixtures as Record<string, any>;

describe('通用资源行取值（对齐活体原版）', () => {
  it('工作负载「就绪」：Deployment = status.readyReplicas / spec.replicas', () => {
    const row = toRow(obj.deployment, 'home-k8s');
    expect(row.replicas).toBe(1);
    // 该 Deployment 的 status 里没有 readyReplicas 字段（0 不写）⇒ 原版显示 0/1
    expect(row.readyReplicas).toBe('');
    // ⚠️ readyText 之前一律用 Pod 的容器口径 ⇒ 显示 0/0（活体原版是 0/1）
    expect(row.readyText).toBe('0/1');
  });

  it('工作负载「就绪」：DaemonSet = status.numberReady / desiredNumberScheduled', () => {
    const row = toRow(obj.daemonset, 'home-k8s');
    expect(row.readyReplicas).toBe(3);
    expect(row.replicas).toBe(3);
  });

  it('pVC：状态中文「已绑定」+ 容量「请求 → 实际」', () => {
    const row = toRow(obj.pvc, 'home-k8s');
    expect(row.phase).toBe('已绑定');
    expect(row.capacity).toBe('5Gi → 5Gi');
  });

  it('service：端口「端口→目标端口/协议」', () => {
    const row = toRow(obj.service, 'home-k8s');
    expect(row.portsText).toBe('8080→http/TCP');
  });

  it('configMap：不可修改「可以修改」+ 大小按 data UTF-8 字节与 1024 进制', () => {
    const row = toRow(obj.configmap, 'home-k8s');
    expect(row.immutable).toBe('可以修改');
    expect(row.sizeText).toBe('570 B');
  });

  it('configMap：大小口径对齐原版（1024 进制 / >=10 取整 / 仅 data 且按 UTF-8 字节）', () => {
    // 现场差异：argocd-ssh-known-hosts-cm data.ssh_known_hosts 长 3983 ⇒ 原版 3.9 KB
    const cm = (
      data: Record<string, string>,
      binaryData?: Record<string, string>,
    ) => toRow({ kind: 'ConfigMap', metadata: {}, data, binaryData }, 'k3s43');
    expect(cm({ ssh_known_hosts: 'x'.repeat(3983) }).sizeText).toBe('3.9 KB');
    expect(cm({ a: 'x'.repeat(1024) }).sizeText).toBe('1.0 KB');
    expect(cm({ a: 'x'.repeat(10_240) }).sizeText).toBe('10 KB');
    expect(cm({ a: 'x'.repeat(1536) }).sizeText).toBe('1.5 KB');
    // UTF-8：400 个汉字 = 1200 字节 ⇒ 1.2 KB（不是 String.length 400 B）
    expect(cm({ a: '中'.repeat(400) }).sizeText).toBe('1.2 KB');
    // binaryData 不计入列表「大小」列（原版 F(data) 只看 data）
    expect(cm({ a: 'x' }, { b: 'x'.repeat(5000) }).sizeText).toBe('1 B');
  });

  it('serviceAccount：引用的 Secret / 镜像拉取 Secret 显示个数', () => {
    const row = toRow(obj.serviceaccount, 'home-k8s');
    expect(row.secretRefs).toBe('0');
    expect(row.imagePullSecrets).toBe('0');
  });

  it('node：内部 IP 列出全部 InternalIP（不含 Hostname）', () => {
    const row = toRow(obj.node, 'home-k8s');
    const addrs = obj.node.status.addresses
      .filter((a: any) => a.type === 'InternalIP')
      .map((a: any) => a.address);
    expect(row.internalIP).toBe(addrs.join(''));
    expect(row.internalIP).toContain('2408:');
    expect(row.internalIP).not.toContain(obj.node.metadata.name);
  });

  it('ingress：入口地址空 → 「-」；路径 → 后端带端口名', () => {
    const row = toRow(obj.ingress, 'home-k8s');
    expect(row.addresses).toBe('-');
    expect(row.pathsText).toBe('/ → pigeonbox-frontend:http');
  });

  it('networkPolicy：策略类型中文 + 选择器用「 · 」分隔', () => {
    const row = toRow(obj.networkpolicy, 'home-k8s');
    expect(row.policyTypes).toBe('出站');
    expect(row.podSelector).toContain(' · ');
  });

  it('cRD：Kind 取 spec.names.kind + 作用范围中文 + 状态「已建立」', () => {
    const row = toRow(obj.crd, 'home-k8s');
    expect(row.kind).toBe('AccessControlPolicy');
    expect(row.scope).toBe('集群级');
    expect(row.statusText).toBe('已建立');
  });

  it('role：权限范围 = 规则资源去重排序取前 3 + 「+N」', () => {
    const row = toRow(obj.role, 'home-k8s');
    expect(row.roleScope).toBe('applications, applicationsets, appprojects +4');
  });

  it('roleBinding：绑定角色 = 「Kind 名称」+ 主体数', () => {
    const row = toRow(obj.rolebinding, 'home-k8s');
    expect(row.roleRef).toBe('Role argocd-application-controller');
    expect(row.subjectCount).toBe(1);
  });
});
