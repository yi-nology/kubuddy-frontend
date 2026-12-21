import { Square } from '@kubuddy/icons';

import { describe, expect, it } from 'vitest';

import {
  EpDataAnalysis,
  EpDownload,
  EpEdit,
  EpFirstAidKit,
  EpFolderOpened,
  EpHomeFilled,
  EpLock,
  EpMedal,
  EpMonitor,
  EpSetting,
  EpSetUp,
  EpShare,
  EpStar,
  EpTickets,
  EpUpload,
  EpUserOutline,
} from '#/components/epIcons';

import { resolveMenuIcon } from '../menu-adapter';

/**
 * 侧栏菜单 EP 图标对齐（ISSUE-186）。
 *
 * 原版侧栏 meta.icon 的 16 个 Element Plus 图标是 1024 viewBox 的实心 path；
 * 复刻此前把它们映射到 lucide 近似图标（viewBox 24 描边）⇒ 字形明显不同。
 * 现在必须逐个映射到本地 epIcons 里从 30895 DOM 提取的同形组件。
 */
describe('resolveMenuIcon · Element Plus 图标映射', () => {
  const expected: Record<string, unknown> = {
    ElIconDataAnalysis: EpDataAnalysis,
    ElIconDownload: EpDownload,
    ElIconEdit: EpEdit,
    ElIconFirstAidKit: EpFirstAidKit,
    ElIconFolderOpened: EpFolderOpened,
    ElIconHomeFilled: EpHomeFilled,
    ElIconLock: EpLock,
    ElIconMedal: EpMedal,
    ElIconMonitor: EpMonitor,
    ElIconSetUp: EpSetUp,
    ElIconSetting: EpSetting,
    ElIconShare: EpShare,
    ElIconStar: EpStar,
    ElIconTickets: EpTickets,
    ElIconUpload: EpUpload,
    ElIconUser: EpUserOutline,
  };

  it.each(Object.entries(expected))(
    '%s 映射到原版同形 EP 图标',
    (name, comp) => {
      expect(resolveMenuIcon({ icon: name })).toBe(comp);
    },
  );

  it('未知图标回落 Square', () => {
    expect(resolveMenuIcon({ icon: 'ElIconUnknown' })).toBe(Square);
  });

  it('无 icon/svgicon 的分组（如 CRD 分组）不返回图标', () => {
    expect(resolveMenuIcon({})).toBeUndefined();
    expect(resolveMenuIcon(undefined)).toBeUndefined();
  });

  it('svgicon 优先于 icon', () => {
    expect(resolveMenuIcon({ icon: 'ElIconStar', svgicon: 'pod' })).toBe(
      'svg:kb-pod',
    );
  });
});
