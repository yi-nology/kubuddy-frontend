import { describe, expect, it } from 'vitest';

import {
  ADAPTIVE_PROFILES,
  baseMinWidth,
  COLUMN_BUDGET,
  pickOptional,
  WIDE_VIEWPORT,
} from '../columnBudget';

/**
 * 自适应列预算 —— 逐项对齐**活体原版**（Java Kuboard v4.3.7.1，原版 NodePort 30896）。
 *
 * 取证方式（2026-12-13）：
 *   1. 原版前端产物：各资源页 chunk 的列定义 + columnBudget / useAdaptiveColumns chunk；
 *   2. 原版活体实测：1920 / 1600 / 1280 三档视口下逐页读表头 + 量表格内容宽
 *      （.el-table .el-scrollbar__wrap 的 clientWidth）。
 *
 * 期望值一律写原版活体的**实际表现**，不是推算。
 */

/** 原版活体实测的表格内容宽（2026-12-13）。 */
const LIVE_TABLE_WIDTH = {
  1920: 1397,
  1600: 1077,
  1280: 757,
} as const;

describe('自适应列预算（对齐原版 columnBudget chunk）', () => {
  it('基础宽公式：56 + 260 + 120 + 名称空间 140 + 创建时间 100 + 操作列 + 本页自有列', () => {
    const base = baseMinWidth({
      namespaced: true,
      isWide: true,
      operationColumnWidth: 320,
      ownWidth: 144,
    });
    // 56+260+120+140+100+320+144
    expect(base).toBe(1140);
  });

  it('非宽屏时操作列宽取 202（原版 columnBudget.d/M）', () => {
    const wide = baseMinWidth({
      namespaced: true,
      isWide: true,
      operationColumnWidth: 320,
      ownWidth: 144,
    });
    const narrow = baseMinWidth({
      namespaced: true,
      isWide: false,
      operationColumnWidth: 320,
      ownWidth: 144,
    });
    expect(wide - narrow).toBe(320 - COLUMN_BUDGET.narrowOperationWidth);
  });

  it('宽屏断点 = 1920（原版 isWide 口径）', () => {
    expect(WIDE_VIEWPORT).toBe(1920);
  });
});

describe('贪心挑选可选列（原版 columnBudget.U）', () => {
  it('装得下就选，装不下就跳过', () => {
    expect(
      pickOptional(1397, 1140, [
        { field: 'image', minWidth: 240 },
        { field: 'strategy', minWidth: 120 },
      ]),
    ).toEqual(['image']);
  });

  it('顺序即原版 optional 数组顺序（statefulsets 是「策略」先、「镜像」后）', () => {
    expect(
      pickOptional(1397, 1154, [
        { field: 'strategy', minWidth: 110 },
        { field: 'image', minWidth: 220 },
      ]),
    ).toEqual(['strategy']);
  });
});

describe('原版活体校准：1920 出可选列，1600/1280 全不出', () => {
  const cases = [
    {
      resource: 'deployments',
      namespaced: true,
      expected1920: ['image'],
      expectedNarrow: [],
    },
    {
      resource: 'statefulsets',
      namespaced: true,
      expected1920: ['strategy'],
      expectedNarrow: [],
    },
    {
      resource: 'daemonsets',
      namespaced: true,
      expected1920: ['strategy'],
      expectedNarrow: [],
    },
    {
      resource: 'roles',
      namespaced: true,
      expected1920: ['verbScope'],
      expectedNarrow: [],
    },
  ];

  for (const c of cases) {
    it(`${c.resource}：1920 ⇒ ${JSON.stringify(c.expected1920)}；1600/1280 ⇒ 无`, () => {
      const profile = ADAPTIVE_PROFILES[c.resource];
      if (!profile) throw new Error(`缺少自适应档案：${c.resource}`);
      for (const [viewport, expected] of [
        [1920, c.expected1920],
        [1600, c.expectedNarrow],
        [1280, c.expectedNarrow],
      ] as const) {
        const base = baseMinWidth({
          namespaced: c.namespaced,
          isWide: viewport >= WIDE_VIEWPORT,
          operationColumnWidth: profile.operationColumnWidth,
          ownWidth: profile.ownWidth,
        });
        expect(
          pickOptional(LIVE_TABLE_WIDTH[viewport], base, profile.optional),
        ).toEqual(expected);
      }
    });
  }
});
