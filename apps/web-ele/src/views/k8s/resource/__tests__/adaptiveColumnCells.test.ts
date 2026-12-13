import { describe, expect, it } from 'vitest';

import { toRow } from '../columns';
import fixtures from './fixtures/real-objects.json';

/**
 * 自适应可选列的**单元格取值** —— 逐项对齐活体原版。
 *
 * 取证（2026-12-13）：
 *   1. 原版各资源页 chunk 的列渲染函数（镜像取第一个容器 + 「+N」；
 *      策略两套文案；操作范围取规则里的 verb 并列）；
 *   2. 原版活体实测值（镜像列 ghcr.io/yi-nology/argus:sha-7973ad1、
 *      策略列「滚动更新」、操作范围列「get, list, watch +4」）。
 *
 * 期望值取自本仓 fixtures/real-objects.json（home-k8s 集群真实对象）。
 */
const obj = fixtures as Record<string, any>;

describe('自适应可选列取值（对齐原版）', () => {
  it('「镜像」：取第一个容器的镜像；无容器则空', () => {
    const row = toRow(obj.deployment, 'home-k8s');
    expect(row.image).toBe(
      'registry.cn-hangzhou.aliyuncs.com/goodrain/nfs-subdir-external-provisioner:v4.0.2',
    );
    expect(row.imageMore).toBe(0);
  });

  it('「镜像」：多容器时 imageMore = 容器数 − 1（原版右侧「+N」）', () => {
    const two = {
      kind: 'Deployment',
      metadata: { name: 'x' },
      spec: {
        template: {
          spec: {
            containers: [{ image: 'a:1' }, { image: 'b:2' }, { image: 'c:3' }],
          },
        },
      },
    };
    const row = toRow(two, 'home-k8s');
    expect(row.image).toBe('a:1');
    expect(row.imageMore).toBe(2);
  });

  it('「策略」：Deployment 用 spec.strategy.type（Recreate=删除重建）', () => {
    const row = toRow(obj.deployment, 'home-k8s');
    expect(row.strategy).toBe('删除重建');
  });

  it('「策略」：DaemonSet 用 spec.updateStrategy.type（RollingUpdate=滚动更新）', () => {
    const row = toRow(obj.daemonset, 'home-k8s');
    expect(row.strategy).toBe('滚动更新');
  });

  it('「策略」：OnDelete=删除更新；未知类型为空（原版显示「-」）', () => {
    const onDelete = {
      kind: 'StatefulSet',
      metadata: { name: 'x' },
      spec: { updateStrategy: { type: 'OnDelete' } },
    };
    expect(toRow(onDelete, 'home-k8s').strategy).toBe('删除更新');
    const unknown = {
      kind: 'StatefulSet',
      metadata: { name: 'x' },
      spec: { updateStrategy: { type: 'Weird' } },
    };
    expect(toRow(unknown, 'home-k8s').strategy).toBe('');
  });

  it('「操作范围」：规则里的 verb 去重 + 字典序，最多 3 个 + 「+N」', () => {
    const row = toRow(obj.role, 'home-k8s');
    expect(row.verbScope).toBe('create, delete, get +4');
  });

  it('「操作范围」：无规则则为空（原版显示「-」）', () => {
    const row = toRow(
      { kind: 'Role', metadata: { name: 'x' }, rules: [] },
      'home-k8s',
    );
    expect(row.verbScope).toBe('');
  });
});
