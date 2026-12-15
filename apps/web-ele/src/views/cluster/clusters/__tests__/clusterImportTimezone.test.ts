import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { TIMEZONE_GROUPS } from '../../../k8s/resource/timeRange';

/**
 * ISSUE-069：集群导入 / 编辑页的时区字段应对齐原版 KbTimeZonePicker
 * （5 组折叠下拉 + 原版 39 项 IANA 时区与中文名），而不是把整份时区表平铺在页面上。
 */

function src(rel: string): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const hit = join(dir, rel);
    if (existsSync(hit)) return readFileSync(hit, 'utf8');
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`找不到 ${rel}`);
}

const formVue = src(
  'apps/web-ele/src/views/cluster/clusters/components/ClusterImportForm.vue',
);
const pickerVue = src(
  'apps/web-ele/src/views/k8s/resource/components/KbTimeZonePicker.vue',
);

describe('集群导入/编辑页时区选择器（ISSUE-069）', () => {
  it('表单使用折叠分组组件 KbTimeZonePicker，不再平铺时区列表', () => {
    expect(formVue).toContain(
      "import KbTimeZonePicker from '#/views/k8s/resource/components/KbTimeZonePicker.vue';",
    );
    expect(formVue).toContain('<KbTimeZonePicker v-model="timeZone" />');
    expect(formVue).not.toContain('TIME_ZONES');
    expect(formVue).not.toContain('v-for="tz in TIME_ZONES"');
  });

  it('选择器按 5 组渲染且提示「选择时区」（KbTimeZonePicker）', () => {
    expect(pickerVue).toContain('TIMEZONE_GROUPS');
    expect(pickerVue).toContain('placeholder="选择时区"');
    expect(pickerVue).toContain('<el-option-group');
  });

  it('39 项时区值与顺序逐项对齐原版 KbTimeZonePicker', () => {
    const values = TIMEZONE_GROUPS.flatMap((g) =>
      g.timezones.map((t) => t.value),
    );
    expect(values).toEqual([
      'Asia/Shanghai',
      'Asia/Hong_Kong',
      'Asia/Taipei',
      'Asia/Singapore',
      'Asia/Tokyo',
      'Asia/Seoul',
      'Asia/Bangkok',
      'Asia/Jakarta',
      'Asia/Dhaka',
      'Asia/Kolkata',
      'Asia/Karachi',
      'Asia/Dubai',
      'Asia/Tehran',
      'Europe/London',
      'Europe/Dublin',
      'Europe/Paris',
      'Europe/Berlin',
      'Europe/Rome',
      'Europe/Helsinki',
      'Europe/Athens',
      'Europe/Moscow',
      'America/New_York',
      'America/Toronto',
      'America/Chicago',
      'America/Denver',
      'America/Los_Angeles',
      'America/Anchorage',
      'America/Caracas',
      'America/Argentina/Buenos_Aires',
      'America/Sao_Paulo',
      'Australia/Sydney',
      'Australia/Brisbane',
      'Pacific/Auckland',
      'Pacific/Fiji',
      'Pacific/Honolulu',
      'Pacific/Midway',
      'Atlantic/Azores',
      'Atlantic/South_Georgia',
      'Pacific/Noumea',
    ]);
    const labels = Object.fromEntries(
      TIMEZONE_GROUPS.flatMap((g) =>
        g.timezones.map((t) => [t.value, t.label] as const),
      ),
    );
    // 原版 zh 字典逐字：honolulu=夏威夷（旧复刻写檀香山）、azores=亚速尔群岛（旧复刻写亚速尔）
    expect(labels['Pacific/Honolulu']).toBe('夏威夷');
    expect(labels['Atlantic/Azores']).toBe('亚速尔群岛');
  });
});
