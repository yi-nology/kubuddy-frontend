import { describe, expect, it } from 'vitest';

import { toRow } from '../columns';

/**
 * 节点行的取值口径 —— 2026-12-07 在 43 上实测到的两个真实差异。
 *
 * ① 内部 IP 曾经是「把所有 status.addresses 的 address 用空串 join」⇒ 同时有
 *    InternalIP 与 Hostname 时渲染成 `10.60.226.43ubuntu-2404-k3s-master01`；
 *    原版该列只显示 InternalIP。
 * ② 角色在原版是 el-tag 徽章（innerText 以空格分隔：`control-plane etcd master`），
 *    复刻此前直接逗号拼接纯文本（`control-plane, etcd, master`）。
 */
describe('节点行取值', () => {
  const node = {
    apiVersion: 'v1',
    kind: 'Node',
    metadata: {
      labels: {
        'kubernetes.io/hostname': 'ubuntu-2404-k3s-master01',
        'node-role.kubernetes.io/control-plane': '',
        'node-role.kubernetes.io/etcd': '',
        'node-role.kubernetes.io/master': '',
      },
      name: 'ubuntu-2404-k3s-master01',
    },
    spec: { podCIDR: '10.42.0.0/24' },
    status: {
      addresses: [
        { address: '10.60.226.43', type: 'InternalIP' },
        { address: 'ubuntu-2404-k3s-master01', type: 'Hostname' },
      ],
      nodeInfo: { kubeletVersion: 'v1.32.5+k3s1' },
    },
  };

  it('内部 IP 只取 InternalIP（不再把 Hostname 粘上去）', () => {
    expect(toRow(node, 'k3s43').internalIP).toBe('10.60.226.43');
  });

  it('角色给出数组（模板据此渲染 el-tag）', () => {
    expect(toRow(node, 'k3s43').roleTags).toEqual([
      'control-plane',
      'etcd',
      'master',
    ]);
  });
});
