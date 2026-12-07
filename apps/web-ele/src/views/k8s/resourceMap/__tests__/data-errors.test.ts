import { describe, expect, it } from 'vitest';

import {
  classifyError,
  dedupeErrors,
  notCachedHint,
  toFetchError,
} from '../dataErrors';

describe('取数失败的分类（空图三态）', () => {
  it('403 判无权限，404 判不存在，其余判 other', () => {
    expect(classifyError({ response: { status: 403 } })).toBe('forbidden');
    expect(classifyError({ response: { status: 404 } })).toBe('notFound');
    expect(classifyError({ response: { status: 500 } })).toBe('other');
    expect(classifyError(new Error('boom'))).toBe('other');
  });

  it('toFetchError 给出可直接展示的文案', () => {
    expect(toFetchError({ response: { status: 403 } }, 'secrets').message).toBe(
      '无权限访问 secrets',
    );
    expect(toFetchError(new Error('x'), 'pods').message).toBe('pods 加载失败');
  });

  it('dedupeErrors 同资源同类别只留一条（多命名空间各失败一次）', () => {
    const list = [
      { kind: 'forbidden' as const, message: 'a', resource: 'secrets' },
      { kind: 'forbidden' as const, message: 'b', resource: 'secrets' },
      { kind: 'other' as const, message: 'c', resource: 'secrets' },
    ];
    expect(dedupeErrors(list)).toHaveLength(2);
  });

  it('notCachedHint 空列表不出文案', () => {
    expect(notCachedHint([])).toBe('');
    expect(notCachedHint(['a', 'b'])).toContain('未缓存');
  });
});
