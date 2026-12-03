import { describe, expect, it } from 'vitest';

import {
  ageText,
  healthStatusOf,
  importStatusOf,
  importTypeText,
  infoItems,
  k8sVersionText,
  toRow,
} from '../helpers';

/**
 * 集群列表页的口径（2026-12-03 对齐原版 v4.3.7.1）。
 *
 * 文案与配色真相源：原版 bundle（app-extracted/public/assets/js/index-8E-ewyVQ.js）里的
 * KuboardCluster{ImportType,ImportStatus,HealthStatus}EnumWrapper。
 */
describe('importTypeText', () => {
  it('token / kubeconfig 按原版中文回显', () => {
    expect(importTypeText('token')).toBe('Secret Token 导入');
    expect(importTypeText('kubeconfig')).toBe('kubeconfig 文件导入');
  });

  it('空值返回空串，未知值原样回显', () => {
    expect(importTypeText('')).toBe('');
    expect(importTypeText(undefined)).toBe('');
    expect(importTypeText('other')).toBe('other');
  });
});

describe('importStatusOf', () => {
  it('三种取值的中文与标签配色同原版', () => {
    expect(importStatusOf('success')).toEqual({
      tagType: 'success',
      text: '导入成功',
    });
    expect(importStatusOf('failed')).toEqual({
      tagType: 'danger',
      text: '导入失败',
    });
    expect(importStatusOf('importing')).toEqual({
      tagType: 'warning',
      text: '正在导入',
    });
  });

  it('空值返回 null（表格显示 -）', () => {
    expect(importStatusOf('')).toBeNull();
    expect(importStatusOf(undefined)).toBeNull();
  });
});

describe('healthStatusOf', () => {
  it('ready/error/unknown 的中文与配色同原版', () => {
    expect(healthStatusOf('ready')).toEqual({
      tagType: 'success',
      text: '就绪',
    });
    expect(healthStatusOf('error')).toEqual({
      tagType: 'danger',
      text: '失联',
    });
    expect(healthStatusOf('unknown')).toEqual({
      tagType: 'info',
      text: '未知',
    });
  });

  it('未知取值不吞掉', () => {
    expect(healthStatusOf('draining')).toEqual({
      tagType: 'info',
      text: 'draining',
    });
  });
});

describe('ageText', () => {
  const now = Date.UTC(2026, 11, 3, 12, 0, 0);

  it('按原版档位输出相对时间', () => {
    expect(ageText(now - 2 * 1000, now)).toBe('刚刚');
    expect(ageText(now - 30 * 1000, now)).toBe('30 秒前');
    expect(ageText(now - 30 * 60 * 1000, now)).toBe('30 分钟前');
    expect(ageText(now - 11 * 3600 * 1000, now)).toBe('11 小时前');
    expect(ageText(now - 3 * 24 * 3600 * 1000, now)).toBe('3 天前');
  });

  it('无效/缺失时间返回空串（表格显示 --）', () => {
    expect(ageText(0, now)).toBe('');
    expect(ageText(Number.NaN, now)).toBe('');
  });
});

describe('k8sVersionText', () => {
  it('对象取 gitVersion，字符串原样，空对象为空串', () => {
    expect(k8sVersionText({ gitVersion: 'v1.32.5+k3s1' })).toBe('v1.32.5+k3s1');
    expect(k8sVersionText({})).toBe('');
    expect(k8sVersionText('v1.30.0')).toBe('v1.30.0');
    expect(k8sVersionText(null)).toBe('');
  });
});

describe('toRow', () => {
  const payload = {
    metadata: {
      createTime: '2026-12-03T12:26:18.834+08:00',
      name: 'k3s43',
      uid: 'a2mrz71m66f4',
    },
    spec: {
      apiServerUrl: 'https://10.60.226.43:6443',
      description: '',
      importType: 'token',
      timeZone: 'Asia/Shanghai',
    },
    status: {
      healthStatusLastCheckTime: '2026-12-03T12:26:18.834+08:00',
      healthStatusReason: '',
      importStatus: 'success',
      k8sVersion: { gitVersion: 'v1.32.5+k3s1' },
      status: 'ready',
    },
  };

  it('按后端载荷路径扁平化（metadata/spec/status）', () => {
    const row = toRow(payload);
    expect(row.uid).toBe('a2mrz71m66f4');
    expect(row.name).toBe('k3s43');
    expect(row.importType).toBe('token');
    expect(row.k8sVersion).toBe('v1.32.5+k3s1');
    expect(row.createdAt).toBe(
      new Date('2026-12-03T12:26:18.834+08:00').getTime(),
    );
  });

  it('缺字段不抛错，时间缺失时时间戳为 0', () => {
    const row = toRow({});
    expect(row.createdAt).toBe(0);
    expect(row.name).toBe('');
    expect(row.k8sVersion).toBe('');
  });

  it('infoItems 字段与顺序同原版截图', () => {
    expect(infoItems(toRow(payload)).map((i) => i.label)).toEqual([
      '编号',
      '集群名称',
      '集群版本',
      '集群状态',
      '导入方式',
      '导入状态',
      'API Server',
      '时区',
      '检查时间',
      '失联原因',
      '描述',
    ]);
  });

  it('状态是标签项，长字段占两列', () => {
    const items = infoItems(toRow(payload));
    const byLabel = (label: string) => items.find((i) => i.label === label)!;
    expect(byLabel('集群状态')).toMatchObject({
      kind: 'tag',
      tagType: 'success',
      text: '就绪',
    });
    expect(byLabel('导入状态')).toMatchObject({
      kind: 'tag',
      text: '导入成功',
    });
    expect(byLabel('API Server').span).toBe(2);
    expect(byLabel('检查时间').span).toBe(2);
    expect(byLabel('描述').span).toBe(2);
  });

  it('空值口径：失联原因缺省「正常」，其余按 - 兜底', () => {
    const items = infoItems(toRow(payload));
    const byLabel = (label: string) => items.find((i) => i.label === label)!;
    expect(byLabel('失联原因').text).toBe('正常');
    expect(byLabel('描述').text).toBe('-');
    expect(byLabel('导入方式').text).toBe('Secret Token 导入');
  });

  it('状态缺失时降级为文本 -，不是标签', () => {
    const items = infoItems(toRow({}));
    expect(items.find((i) => i.label === '集群状态')).toEqual({
      label: '集群状态',
      text: '-',
    });
    expect(items.find((i) => i.label === '导入状态')).toEqual({
      label: '导入状态',
      text: '-',
    });
  });
});
