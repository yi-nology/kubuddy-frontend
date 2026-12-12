import { describe, expect, it } from 'vitest';

import { parseSnapshotText, toYaml } from '../yaml-lite';

/**
 * 配置快照解析（对齐原版 `Oe(content, fileName)`）。
 *
 * 回归背景：复刻导出支持 YAML，导入却只做 `JSON.parse` ⇒ 自己导出的 YAML 快照无法导入。
 */
describe('parseSnapshotText', () => {
  const snap = {
    apiVersion: 'config.kuboard.cn/v1',
    kind: 'KuboardConfigSnapshot',
    metadata: { createTime: '2026-12-12T10:00:00Z', sections: ['users'] },
    spec: { users: [{ metadata: { name: 'admin' }, spec: { enabled: true } }] },
  };

  it('解析 JSON 快照', () => {
    expect(parseSnapshotText(JSON.stringify(snap))).toEqual(snap);
  });

  it('解析 YAML 快照（toYaml 导出 ⇒ parseSnapshotText 导入 闭环）', () => {
    expect(parseSnapshotText(toYaml(snap))).toEqual(snap);
  });

  it('空文本抛错', () => {
    expect(() => parseSnapshotText('   \n ')).toThrow('文件内容为空');
  });

  it('根节点为数组/null/标量时抛错', () => {
    expect(() => parseSnapshotText('[]')).toThrow(
      '快照文件的根节点必须是一个对象',
    );
    expect(() => parseSnapshotText('null')).toThrow(
      '快照文件的根节点必须是一个对象',
    );
    expect(() => parseSnapshotText('- a\n- b')).toThrow(
      '快照文件的根节点必须是一个对象',
    );
  });

  it('非法文本抛出 JSON 与 YAML 双重错误', () => {
    expect(() => parseSnapshotText('{bad: [unclosed')).toThrow(' / ');
  });
});
