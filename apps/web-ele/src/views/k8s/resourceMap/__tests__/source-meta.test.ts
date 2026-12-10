import { describe, expect, it } from 'vitest';

import {
  buildCachedSet,
  buildCacheStatusFlags,
  buildCountIndex,
  sourceKey,
  sourceMeta,
} from '../sourceMeta';

/**
 * 期望值口径：原版数据源弹层的实测形态（RESOURCEMAP-2026-12-07 §2.3）
 * —— 每个源带对象数量，集群未同步的源标「未缓存」。
 */
describe('数据源元信息（计数 / 未缓存）', () => {
  it('sourceKey 把空 apiGroup 归一成空串前缀', () => {
    expect(sourceKey('', 'pods')).toBe('/pods');
    expect(sourceKey('apps', 'deployments')).toBe('apps/deployments');
  });

  it('buildCountIndex 按 (apiGroup, resource) 归集，同键取最大值', () => {
    const idx = buildCountIndex([
      { apiGroup: '', count: 165, resource: 'pods' },
      { apiGroup: 'apps', count: 105, resource: 'deployments' },
      // 同一资源被不同 syncType 各报一次 ⇒ 取大的
      { apiGroup: 'apps', count: 98, resource: 'deployments' },
    ]);
    expect(idx.get('/pods')).toBe(165);
    expect(idx.get('apps/deployments')).toBe(105);
  });

  it('buildCountIndex 丢掉没有 resource / 计数非法的行', () => {
    const idx = buildCountIndex([
      { count: 5, resource: '' },
      { apiGroup: '', count: Number.NaN, resource: 'secrets' },
      { apiGroup: '', count: 7, resource: 'services' },
    ]);
    expect(idx.size).toBe(1);
    expect(idx.get('/services')).toBe(7);
  });

  it('已缓存的源：给出计数且 cached=true', () => {
    const counts = buildCountIndex([
      { apiGroup: '', count: 158, resource: 'configmaps' },
    ]);
    const cached = buildCachedSet([{ apiGroup: '', resource: 'configmaps' }]);
    expect(sourceMeta('', 'configmaps', counts, cached)).toEqual({
      cached: true,
      count: 158,
    });
  });

  it('未缓存的源：cached=false（弹层标「未缓存」）', () => {
    const counts = buildCountIndex([]);
    const cached = buildCachedSet([{ apiGroup: '', resource: 'pods' }]);
    expect(
      sourceMeta('gateway.networking.k8s.io', 'gateways', counts, cached)
        .cached,
    ).toBe(false);
  });

  it('清单为空（接口失败）时一律按已缓存，避免整表被染成未缓存', () => {
    const counts = buildCountIndex([]);
    const cached = buildCachedSet([]);
    expect(sourceMeta('', 'pods', counts, cached).cached).toBe(true);
  });

  it('没拿到计数时 count 为 undefined（不渲染数字）', () => {
    const counts = buildCountIndex([]);
    const cached = buildCachedSet([{ apiGroup: '', resource: 'pods' }]);
    expect(sourceMeta('', 'pods', counts, cached).count).toBeUndefined();
  });
});
/**
 * 「未缓存」判定的**真口径**：cluster-cache/cache-status（按 Kind 逐个）。
 *
 * 2026-12-10 在 demo.kuboard.cn（v4.3.7.2）实测：
 *   cache-status?apiGroup=&resource=pods          ⇒ items:[{clusterId:'1ud3RKl8LG8', …}]
 *   cache-status?apiGroup=apps&resource=replicasets ⇒ items:[]   ← 原版据此标 Not cached
 *
 * 旧实现用 cache-resources（跨集群全局清单）判定 ⇒ 会把别的集群的缓存算成当前
 * 集群已缓存，未缓存标记漏报。
 */
describe('buildCacheStatusFlags（cache-status 口径）', () => {
  const cid = '1ud3RKl8LG8';
  const podsKey = sourceKey('', 'pods');
  const rsKey = sourceKey('apps', 'replicasets');

  it('items 里有当前集群 ⇒ true（已缓存）', () => {
    const flags = buildCacheStatusFlags(cid, [
      { items: [{ clusterId: cid, healthStatus: 'ready' }], key: podsKey },
    ]);
    expect(flags.get(podsKey)).toBe(true);
  });

  it('items 为空 ⇒ false（确认未缓存，对应原版 Not cached）', () => {
    const flags = buildCacheStatusFlags(cid, [{ items: [], key: rsKey }]);
    expect(flags.get(rsKey)).toBe(false);
  });

  it('items 只有别的集群 ⇒ false（不能把别的集群的缓存算作本集群已缓存）', () => {
    const flags = buildCacheStatusFlags(cid, [
      { items: [{ clusterId: 'other-cluster' }], key: podsKey },
    ]);
    expect(flags.get(podsKey)).toBe(false);
  });

  it('请求失败 ⇒ 不写键（未知，调用侧按已缓存，不误标）', () => {
    const flags = buildCacheStatusFlags(cid, [{ failed: true, key: rsKey }]);
    expect(flags.has(rsKey)).toBe(false);
  });

  it('集群 id 为空 ⇒ 空表（全部按未知处理）', () => {
    const flags = buildCacheStatusFlags('', [
      { items: [{ clusterId: cid }], key: podsKey },
    ]);
    expect(flags.size).toBe(0);
  });
});
