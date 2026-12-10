import { describe, expect, it } from 'vitest';

import { hpaMetrics } from '../helpers';

/**
 * HPA 指标表回归（hpaMetrics）。
 *
 * 真实缺陷（2026-12-09 在 20 环境实测发现）：target / current 被写成从
 * `metric.target` / `metric.current` 取，而 K8s 里它们挂在
 * `metric.resource.target` / `metric.resource.current` 上 ⇒ 指标表恒为空，
 * 面板显示「未配置指标」，原版显示 CPU 75% / 9%。
 */

/** 与 20 环境 home-k8s / enjoydream/release-public 同形（kubectl 实测原文）。 */
const v2Obj = {
  apiVersion: 'autoscaling/v2',
  kind: 'HorizontalPodAutoscaler',
  metadata: { name: 'release-public', namespace: 'enjoydream', uid: 'u1' },
  spec: {
    maxReplicas: 6,
    metrics: [
      {
        resource: {
          name: 'cpu',
          target: { averageUtilization: 75, type: 'Utilization' },
        },
        type: 'Resource',
      },
    ],
    minReplicas: 2,
    scaleTargetRef: {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      name: 'release-public',
    },
  },
  status: {
    currentMetrics: [
      {
        resource: {
          current: { averageUtilization: 7, averageValue: '3m' },
          name: 'cpu',
        },
        type: 'Resource',
      },
    ],
    currentReplicas: 2,
    desiredReplicas: 2,
  },
};

describe('hpaMetrics', () => {
  it('autoscaling/v2 Resource 指标：目标 75% / 当前 7%', () => {
    const rows = hpaMetrics(v2Obj);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      current: '7%',
      currentPercent: 7,
      index: 0,
      name: 'cpu',
      target: '75%',
      targetPercent: 75,
      type: 'Resource',
    });
  });

  it('status 缺该指标 ⇒ 当前值为 -（不抛、不误报 0）', () => {
    const rows = hpaMetrics({ ...v2Obj, status: {} });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.current).toBe('-');
    expect(rows[0]?.currentPercent).toBeNull();
  });

  it('多指标（cpu + memory）各自成行', () => {
    const rows = hpaMetrics({
      ...v2Obj,
      status: {
        currentMetrics: [
          {
            resource: { current: { averageUtilization: 1 }, name: 'cpu' },
            type: 'Resource',
          },
          {
            resource: { current: { averageUtilization: 27 }, name: 'memory' },
            type: 'Resource',
          },
        ],
      },
      spec: {
        maxReplicas: 1,
        metrics: [
          {
            resource: {
              name: 'cpu',
              target: { averageUtilization: 70, type: 'Utilization' },
            },
            type: 'Resource',
          },
          {
            resource: {
              name: 'memory',
              target: { averageUtilization: 80, type: 'Utilization' },
            },
            type: 'Resource',
          },
        ],
        minReplicas: 1,
      },
    });
    expect(rows.map((r) => [r.name, r.target, r.current])).toEqual([
      ['cpu', '70%', '1%'],
      ['memory', '80%', '27%'],
    ]);
  });

  it('external 指标的指标名在 .metric.name 上', () => {
    const rows = hpaMetrics({
      apiVersion: 'autoscaling/v2',
      spec: {
        metrics: [
          {
            external: {
              metric: { name: 'queue_depth' },
              target: { averageValue: '30', type: 'AverageValue' },
            },
            type: 'External',
          },
        ],
      },
      status: {
        currentMetrics: [
          {
            external: {
              current: { averageValue: '12' },
              metric: { name: 'queue_depth' },
            },
            type: 'External',
          },
        ],
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      current: '12',
      name: 'queue_depth',
      target: '30',
    });
  });

  it('autoscaling/v1 只认 targetCPUUtilizationPercentage', () => {
    const rows = hpaMetrics({
      apiVersion: 'autoscaling/v1',
      spec: { targetCPUUtilizationPercentage: 80 },
      status: { currentCPUUtilizationPercentage: 42 },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      current: '42%',
      name: 'cpu',
      target: '80%',
    });
  });

  it('无 metrics ⇒ 空数组（面板走「未配置指标」）', () => {
    expect(hpaMetrics({ apiVersion: 'autoscaling/v2', spec: {} })).toEqual([]);
  });
});
