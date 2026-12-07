import { describe, expect, it } from 'vitest';

import {
  applyScale,
  canScale,
  currentReplicas,
  validateReplicas,
} from '../scale';

describe('伸缩纯逻辑', () => {
  it('canScale 与原版菜单白名单一致（三类工作负载）', () => {
    expect(canScale('Deployment')).toBe(true);
    expect(canScale('StatefulSet')).toBe(true);
    expect(canScale('DaemonSet')).toBe(true);
    expect(canScale('ReplicaSet')).toBe(false);
    expect(canScale('Pod')).toBe(false);
  });

  it('currentReplicas 缺省为 1', () => {
    expect(currentReplicas({ spec: { replicas: 5 } })).toBe(5);
    expect(currentReplicas({ spec: {} })).toBe(1);
    expect(currentReplicas({})).toBe(1);
  });

  it('applyScale 不改原对象（失败时不能把画布数据改脏）', () => {
    const obj = {
      metadata: { name: 'a' },
      spec: { replicas: 2, selector: {} },
    };
    const next = applyScale(obj, 7);
    expect(next.spec.replicas).toBe(7);
    expect(next.spec.selector).toEqual({});
    expect(obj.spec.replicas).toBe(2);
  });

  it('applyScale 对没有 spec 的对象也能用', () => {
    expect(applyScale({ metadata: {} }, 3).spec).toEqual({ replicas: 3 });
  });

  it('validateReplicas 边界：0 合法，负数/超上限/小数非法', () => {
    expect(validateReplicas(0)).toBeNull();
    expect(validateReplicas(999)).toBeNull();
    expect(validateReplicas(-1)).toBe('副本数不能小于 0');
    expect(validateReplicas(1000)).toBe('副本数不能大于 999');
    expect(validateReplicas(1.5)).toBe('副本数必须是整数');
  });
});
