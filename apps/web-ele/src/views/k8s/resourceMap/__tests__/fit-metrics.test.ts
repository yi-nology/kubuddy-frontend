import { describe, expect, it } from 'vitest';

import { boundingBox, computeFit } from '../fitMetrics';

/**
 * 「适应屏幕」的包围盒口径（ISSUE-164）。
 *
 * 实测口径（2026-12-16，43 双侧同参数 1600×951 视口）：
 *   · 原版 vue-flow fitView 用的是**实际渲染**节点 + 分组框的极值包围盒；
 *   · 以前这里用 ELK 根图的宽松尺寸（1700×1000），比真实包围盒大约 2%
 *     ⇒ 缩放 0.784314 vs 原版 0.798802。
 */
describe('fitMetrics 适应屏幕口径', () => {
  it('boundingBox 取极值（同时算 min 与 max）', () => {
    const bb = boundingBox([
      { h: 80, w: 260, x: 35, y: 35 },
      { h: 300, w: 400, x: 100, y: 200 },
    ]);
    expect(bb).toEqual({ h: 465, minX: 35, minY: 35, w: 465 });
  });

  it('空输入返回 null（画布无内容时不改视角）', () => {
    expect(boundingBox([])).toBeNull();
    expect(computeFit({ boxes: [], height: 951, width: 1600 })).toBeNull();
  });

  it('按极值包围盒算缩放（不是 ELK 根图尺寸）', () => {
    // 2026-12-16 复刻端实测：分组框 bbox x20 y20 w1240 h1410，视口 1600×951。
    const r = computeFit({
      boxes: [{ h: 1410, w: 1240, x: 20, y: 20 }],
      height: 951,
      width: 1600,
    });
    // 这里受高度约束：951 / (1.2 × 1410) = 0.5620567。
    const zoom = r?.zoom ?? 0;
    expect(zoom).toBeCloseTo(951 / (1.2 * 1410), 10);
    // 平移把包围盒原点折进去，结果是内容在视口里居中。
    expect(r?.panX).toBeCloseTo((1600 - 1240 * zoom) / 2 - 20 * zoom, 6);
    expect(r?.panY).toBeCloseTo((951 - 1410 * zoom) / 2 - 20 * zoom, 6);
  });

  it('同样的包围盒下复刻与原版缩放一致（ISSUE-164 回归）', () => {
    // 原版 2026-12-16 实测：bbox x35 y35 w1240 h1310，视口 1600×951 ⇒ 0.604962。
    const orig = computeFit({
      boxes: [{ h: 1310, w: 1240, x: 35, y: 35 }],
      height: 951,
      width: 1600,
    });
    expect(orig?.zoom).toBeCloseTo(0.604_962, 5);
  });

  it('缩放被夹在 [minZoom, maxZoom] 内，但 fit 仍如实返回', () => {
    const tiny = computeFit({
      boxes: [{ h: 10, w: 10, x: 0, y: 0 }],
      height: 1000,
      maxZoom: 3,
      minZoom: 0.1,
      width: 1000,
    });
    expect(tiny?.zoom).toBe(3);
    expect(tiny?.fit).toBeGreaterThan(3);

    const huge = computeFit({
      boxes: [{ h: 100_000, w: 100_000, x: 0, y: 0 }],
      height: 1000,
      minZoom: 0.1,
      width: 1000,
    });
    expect(huge?.zoom).toBe(0.1);
    expect(huge?.fit).toBeLessThan(0.1);
  });

  it('padding 按 vue-flow 的 size / (1 + 2 × padding) 口径', () => {
    const p10 = computeFit({
      boxes: [{ h: 100, w: 100, x: 0, y: 0 }],
      height: 1000,
      width: 1000,
    });
    expect(p10?.fit).toBeCloseTo(1000 / 1.2 / 100, 10);
    const p20 = computeFit({
      boxes: [{ h: 100, w: 100, x: 0, y: 0 }],
      height: 1000,
      padding: 0.2,
      width: 1000,
    });
    expect(p20?.fit).toBeCloseTo(1000 / 1.4 / 100, 10);
  });
});
