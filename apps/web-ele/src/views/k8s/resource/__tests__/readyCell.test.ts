/**
 * 列表「就绪」列的测试（#741，对齐原版 v4.3.7.3）。
 *
 * 夹具取自原版 30895 实测响应（/tmp/o741_z_all.json、/tmp/ready2_orig.json），
 * 断言逐条对应原版页面上抓到的 `el-tag--{type}` 与是否挂 tooltip。
 */

import type { ReadyCell } from '../readyCell';

import { describe, expect, it } from 'vitest';

import { readyCellOf } from '../readyCell';

/** 取单元，null 直接报错（避免测试里到处写非空断言）。 */
function must(obj: any): ReadyCell {
  const cell = readyCellOf(obj);
  if (!cell) throw new Error('expected a ready cell');
  return cell;
}

function dep(patch: Record<string, any>, status: Record<string, any>) {
  return {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { name: 'zz', namespace: 'ns' },
    spec: { replicas: 1, ...patch },
    status,
  };
}

const cond = (type: string, status: string, reason: string) => ({
  message: 'msg',
  reason,
  status,
  type,
});

describe('readyCellOf — Deployment（按发布阶段定色）', () => {
  it('滚动进行中且可用数足 ⇒ warning + 提示（原版 zz-roll3 / zz-multi-741）', () => {
    const cell = must(
      dep(
        { replicas: 1 },
        {
          availableReplicas: 1,
          conditions: [cond('Progressing', 'True', 'ReplicaSetUpdated')],
          readyReplicas: 1,
          replicas: 2,
          unavailableReplicas: 1,
          updatedReplicas: 1,
        },
      ),
    );
    expect(cell).not.toBeNull();
    expect(cell.type).toBe('warning');
    expect(cell.needAttention).toBe(true);
    expect(cell.text).toBe('1/1');
    expect(cell.tooltipClass).toBe('deployment-tooltip');
    // 原版 /tmp/tip2_orig.json 抓到的六行结构（逐字）
    expect(cell.rows.map((r) => [r.label, r.value, r.warn])).toEqual([
      ['状态', '进行中', false],
      ['期望 / 就绪', '1 / 1', false],
      ['可用 / 最新', '1 / 1', false],
      [
        '当前副本',
        '2（实际副本数与期望不一致（滚动更新 / 缩容进行中））',
        true,
      ],
      ['不可用', '1', true],
    ]);
    expect(cell.commonCauses).toBe(
      '常见原因：镜像拉取失败 / 资源不足 / 健康检查未通过 / ConfigMap 或 Secret 不存在',
    );
  });

  it('进度落后 ⇒ warning，带「少 N 个副本」与失败条件', () => {
    const cell = must(
      dep(
        { replicas: 1 },
        {
          availableReplicas: 0,
          conditions: [
            cond('Progressing', 'True', 'ReplicaSetUpdated'),
            cond('Available', 'False', 'MinimumReplicasUnavailable'),
          ],
          readyReplicas: 0,
          replicas: 1,
          updatedReplicas: 1,
          unavailableReplicas: 1,
        },
      ),
    );
    expect(cell.type).toBe('warning');
    expect(cell.needAttention).toBe(true);
    expect(cell.rows.map((r) => [r.label, r.value])).toContainEqual([
      '进度',
      '少 1 个副本',
    ]);
    expect(cell.conditions.map((c) => c.type)).toEqual(['Available']);
    expect(cell.conditions[0]?.status).toBe('False');
  });

  it('progressing=False（滚动失败）⇒ danger + 提示', () => {
    const cell = must(
      dep(
        { replicas: 2 },
        {
          availableReplicas: 0,
          conditions: [
            cond('Progressing', 'False', 'ProgressDeadlineExceeded'),
          ],
          readyReplicas: 0,
          replicas: 2,
          updatedReplicas: 2,
        },
      ),
    );
    expect(cell.type).toBe('danger');
    expect(cell.needAttention).toBe(true);
    expect(cell.rows[0]?.value).toBe('失败');
    expect(cell.conditions.map((c) => c.type)).toContain('Progressing');
  });

  it('滚动完成 ⇒ success，无提示', () => {
    const cell = must(
      dep(
        { replicas: 2 },
        {
          availableReplicas: 2,
          conditions: [cond('Progressing', 'True', 'NewReplicaSetAvailable')],
          readyReplicas: 2,
          replicas: 2,
          updatedReplicas: 2,
        },
      ),
    );
    expect(cell.type).toBe('success');
    expect(cell.needAttention).toBe(false);
    expect(cell.rows).toEqual([]);
    expect(cell.conditions).toEqual([]);
  });

  it('paused ⇒ info，无提示', () => {
    const cell = must(
      dep(
        {
          paused: true,
          replicas: 2,
        },
        { availableReplicas: 2, readyReplicas: 2, updatedReplicas: 2 },
      ),
    );
    expect(cell.type).toBe('info');
    expect(cell.needAttention).toBe(false);
  });

  it('缩容到 0 ⇒ info，无提示（原版 zz-zero-741 是 `0/0` + info）', () => {
    const cell = must(
      dep({ replicas: 0 }, { availableReplicas: 0, readyReplicas: 0 }),
    );
    expect(cell.type).toBe('info');
    expect(cell.needAttention).toBe(false);
    expect(cell.text).toBe('0/0');
  });
});

describe('readyCellOf — StatefulSet（按就绪数定色）', () => {
  const sts = (desired: number, ready: number, extra: any = {}) => ({
    apiVersion: 'apps/v1',
    kind: 'StatefulSet',
    metadata: { name: 'zz-sts', namespace: 'ns' },
    spec: { replicas: desired },
    status: { readyReplicas: ready, ...extra },
  });

  it('就绪不足 ⇒ primary + 提示（原版 zz-sts-roll 是 `1/2` + primary）', () => {
    const cell = must(sts(2, 1));
    expect(cell.type).toBe('primary');
    expect(cell.needAttention).toBe(true);
    expect(cell.tooltipClass).toBe('sts-tooltip');
    expect(cell.rows.map((r) => [r.label, r.value, r.warn])).toEqual([
      ['期望 / 就绪', '2 / 1', false],
      ['进度', '少 1 个副本', true],
    ]);
  });

  it('就绪 0 且期望 > 0 ⇒ warning', () => {
    expect(must(sts(2, 0)).type).toBe('warning');
  });

  it('期望 0 且就绪 0 ⇒ success 且不提示', () => {
    const cell = must(sts(0, 0));
    expect(cell.type).toBe('success');
    expect(cell.needAttention).toBe(false);
  });

  it('就绪齐 ⇒ success，无提示', () => {
    const cell = must(sts(2, 2));
    expect(cell.type).toBe('success');
    expect(cell.needAttention).toBe(false);
  });

  it('条件按 Available → Progressing → ReplicaFailure 排序，最多 3 条', () => {
    const cell = must(
      sts(2, 1, {
        conditions: [
          cond('ReplicaFailure', 'Unknown', 'X'),
          cond('Progressing', 'Unknown', 'Y'),
          cond('Available', 'False', 'Z'),
        ],
      }),
    );
    expect(cell.conditions.map((c) => c.type)).toEqual([
      'Available',
      'Progressing',
      'ReplicaFailure',
    ]);
  });
});

describe('readyCellOf — DaemonSet', () => {
  const ds = (desired: number, ready: number, extra: any = {}) => ({
    apiVersion: 'apps/v1',
    kind: 'DaemonSet',
    metadata: { name: 'zz-ds', namespace: 'ns' },
    status: { desiredNumberScheduled: desired, numberReady: ready, ...extra },
  });

  it('就绪不足 ⇒ primary + 提示，文案用「个 Pod」', () => {
    const cell = must(ds(3, 2));
    expect(cell.type).toBe('primary');
    expect(cell.needAttention).toBe(true);
    expect(cell.tooltipClass).toBe('ds-tooltip');
    expect(cell.rows.map((r) => [r.label, r.value])).toEqual([
      ['期望 / 就绪', '3 / 2'],
      ['进度', '少 1 个 Pod'],
    ]);
    expect(cell.commonCauses).toContain('节点标签不匹配选择器');
  });

  it('期望 0 ⇒ warning 且不提示（原版 Qe：a===0 → warning）', () => {
    const cell = must(ds(0, 0));
    expect(cell.type).toBe('warning');
    expect(cell.needAttention).toBe(false);
  });

  it('就绪 0 且期望 > 0 ⇒ danger', () => {
    expect(must(ds(3, 0)).type).toBe('danger');
  });
});

describe('readyCellOf — 其它 kind', () => {
  it('pod 与 replicaSet 不走新口径 ⇒ null', () => {
    expect(readyCellOf({ kind: 'Pod', status: {} })).toBeNull();
    expect(readyCellOf({ kind: 'ReplicaSet', status: {} })).toBeNull();
    expect(readyCellOf(undefined)).toBeNull();
  });
});
