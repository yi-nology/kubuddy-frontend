import { describe, expect, it } from 'vitest';

import { clusterIdNamespacesParam } from '../cacheScope';

describe('clusterIdNamespacesParam', () => {
  it('命名空间筛选为空时不带该参数', () => {
    expect(clusterIdNamespacesParam('cid', [])).toEqual({});
  });

  it('缺少 clusterId 时不带该参数', () => {
    expect(clusterIdNamespacesParam('', ['kuboard'])).toEqual({});
  });

  it('单个命名空间 → cid/ns', () => {
    expect(clusterIdNamespacesParam('cid', ['kuboard'])).toEqual({
      clusterIdNamespaces: ['cid/kuboard'],
    });
  });

  it('多个命名空间保持顺序、逐项拼 cid/ns（交给 repeat 序列化）', () => {
    expect(clusterIdNamespacesParam('cid', ['kuboard', 'zeus'])).toEqual({
      clusterIdNamespaces: ['cid/kuboard', 'cid/zeus'],
    });
  });
});
