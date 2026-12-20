import { describe, expect, it } from 'vitest';

import { createInflightGate } from '../inflight';

/**
 * 在飞去重的判定（资源列表页的并发去重）。
 *
 * 现场：同一页会被 watch(immediate) / onMounted / clusterId 变化连触发 2–3 次，
 * 密文这类大资源一份页载荷 1.7–6 MB ⇒ 并发拉多份直接把首屏拖死。
 */
describe('createInflightGate', () => {
  it('同 key 重复触发只放行一次，其余判 pending', () => {
    const gate = createInflightGate();
    expect(gate.tryEnter('p1')).toBe('run');
    expect(gate.tryEnter('p1')).toBe('pending');
    expect(gate.tryEnter('p1')).toBe('pending');
    expect(gate.inflight()).toEqual(['p1']);
  });

  it('收尾后同 key 可以再次放行', () => {
    const gate = createInflightGate();
    expect(gate.tryEnter('p1')).toBe('run');
    gate.exit('p1');
    expect(gate.tryEnter('p1')).toBe('run');
  });

  it('不同 key 互不干扰：A 在飞时 B 照常发起', () => {
    const gate = createInflightGate();
    expect(gate.tryEnter('p1')).toBe('run');
    expect(gate.tryEnter('p2')).toBe('run');
    expect(
      gate.inflight().toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['p1', 'p2']);
  });

  it('旧 key 收尾不影响新 key 的在飞状态', () => {
    const gate = createInflightGate();
    gate.tryEnter('p1');
    gate.tryEnter('p2');
    gate.exit('p1');
    expect(gate.inflight()).toEqual(['p2']);
    expect(gate.tryEnter('p2')).toBe('pending');
    gate.exit('p2');
    expect(gate.inflight()).toEqual([]);
  });
});
