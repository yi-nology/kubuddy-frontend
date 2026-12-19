import { describe, expect, it } from 'vitest';

import {
  clampColumnWidth,
  clampLeftWidth,
  columnMode,
  DEPLOY_HISTORY_WIDTH_KEY,
  dragWidth,
  HISTORY_WIDTH_DEFAULT,
  HISTORY_WIDTH_MAX,
  HISTORY_WIDTH_MIN,
  leftWidthLimit,
  loadWidth,
  NARROW_COLUMN_WIDTH,
  narrowWidth,
  NUDGE_STEP,
  STS_HISTORY_WIDTH_KEY,
} from '../leftColumnLayout';

describe('发布版本面板的三态断点（原版 leftColumnLayout）', () => {
  it('<960 是 chip，960–1280 是 narrow，≥1280 是 full', () => {
    expect(columnMode(900)).toBe('chip');
    expect(columnMode(959)).toBe('chip');
    expect(columnMode(960)).toBe('narrow');
    expect(columnMode(1180)).toBe('narrow');
    expect(columnMode(1279)).toBe('narrow');
    expect(columnMode(1280)).toBe('full');
    expect(columnMode(1349)).toBe('full');
  });

  it('宽度非法时按 full（原版 F() 的默认分支）', () => {
    expect(columnMode(0)).toBe('full');
    expect(columnMode(-10)).toBe('full');
    expect(columnMode(Number.NaN)).toBe('full');
    expect(columnMode(undefined)).toBe('full');
    expect(columnMode('1200')).toBe('full');
  });

  it('窄列固定 168px', () => {
    expect(narrowWidth()).toBe(NARROW_COLUMN_WIDTH);
    expect(NARROW_COLUMN_WIDTH).toBe(168);
  });
});

describe('左栏宽度的夹取（300..min(560, 容器宽*0.4)，默认 375）', () => {
  it('容器宽 1349 ⇒ 上限 540', () => {
    expect(leftWidthLimit(1349)).toBe(540);
    expect(leftWidthLimit(1074)).toBe(430);
  });

  it('容器很窄时上限不会低于 300', () => {
    expect(leftWidthLimit(500)).toBe(HISTORY_WIDTH_MIN);
    expect(leftWidthLimit(200)).toBe(HISTORY_WIDTH_MIN);
  });

  it('容器很宽时上限不会超过 560', () => {
    expect(leftWidthLimit(5000)).toBe(HISTORY_WIDTH_MAX);
  });

  it('容器宽非法 ⇒ 上限 560', () => {
    expect(leftWidthLimit(undefined)).toBe(560);
    expect(leftWidthLimit(0)).toBe(560);
  });

  it('缺省 375，超范围夹回', () => {
    expect(clampLeftWidth(undefined, 1349)).toBe(HISTORY_WIDTH_DEFAULT);
    expect(clampLeftWidth(100, 1349)).toBe(300);
    expect(clampLeftWidth(5000, 1349)).toBe(540);
    expect(clampLeftWidth(375, 1349)).toBe(375);
  });

  it('拖拽：指针 x 减容器左边界再夹取', () => {
    expect(dragWidth(600, 100, 1349)).toBe(500);
    expect(dragWidth(120, 100, 1349)).toBe(300);
    expect(dragWidth(900, 100, 1349)).toBe(540);
  });

  it('localStorage 读出的原始值：非法一律 375', () => {
    expect(loadWidth(null)).toBe(HISTORY_WIDTH_DEFAULT);
    expect(loadWidth('')).toBe(HISTORY_WIDTH_DEFAULT);
    expect(loadWidth('abc')).toBe(HISTORY_WIDTH_DEFAULT);
    expect(loadWidth('299')).toBe(HISTORY_WIDTH_DEFAULT);
    expect(loadWidth('561')).toBe(HISTORY_WIDTH_DEFAULT);
    expect(loadWidth('300')).toBe(300);
    expect(loadWidth('560')).toBe(560);
    expect(loadWidth(420)).toBe(420);
  });

  it('窄列的另一套夹取：100..180，非法 120', () => {
    expect(clampColumnWidth(undefined)).toBe(120);
    expect(clampColumnWidth(50)).toBe(100);
    expect(clampColumnWidth(400)).toBe(180);
    expect(clampColumnWidth(168.4)).toBe(168);
  });

  it('键盘每次 16px，两个面板的 localStorage 键各不相同', () => {
    expect(NUDGE_STEP).toBe(16);
    expect(DEPLOY_HISTORY_WIDTH_KEY).toBe('kuboard-deploy-history-width');
    expect(STS_HISTORY_WIDTH_KEY).toBe('kuboard-statefulset-history-width');
  });
});
