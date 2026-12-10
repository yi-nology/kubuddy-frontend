import { describe, expect, it } from 'vitest';

import { labelPatchBody, labelPatchPath, parseLabelLines } from '../labelBatch';

/** 「批量打标签」纯计算层（原版节点页 BatchLabelDialog 的等价实现）。 */
describe('labelBatch', () => {
  it('每行 键=值：全部收入 labels', () => {
    const { errors, labels } = parseLabelLines('env=prod\nrole=worker');
    expect(errors).toEqual([]);
    expect(labels).toEqual({ env: 'prod', role: 'worker' });
  });

  it('容忍空行与首尾空白；值里允许 =', () => {
    const { errors, labels } = parseLabelLines('  env = prod  \n\n note=a=b');
    expect(errors).toEqual([]);
    expect(labels).toEqual({ env: 'prod', note: 'a=b' });
  });

  it('非法行进 errors（无 = / 空键 / 含空白）', () => {
    const { errors, labels } = parseLabelLines('novalue\n=x\nen v=prod\nok=1');
    expect(errors).toEqual(['novalue', '=x', 'en v=prod']);
    expect(labels).toEqual({ ok: '1' });
  });

  it('同名键后者覆盖前者', () => {
    expect(parseLabelLines('env=a\nenv=b').labels).toEqual({ env: 'b' });
  });

  it('pATCH 体只带 metadata.labels（合并语义，不整对象覆盖）', () => {
    expect(labelPatchBody({ env: 'prod' })).toEqual({
      metadata: { labels: { env: 'prod' } },
    });
  });

  it('pATCH 路径对名称做 URL 编码', () => {
    expect(labelPatchPath('/api/v1/nodes', 'node a/b')).toBe(
      '/api/v1/nodes/node%20a%2Fb',
    );
  });
});
