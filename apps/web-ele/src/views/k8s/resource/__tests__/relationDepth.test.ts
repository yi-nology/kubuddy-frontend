import type { RelationDepthStorage } from '../relationDepth';

import { describe, expect, it } from 'vitest';

import {
  defaultDepthForKind,
  isValidRelationDepth,
  markDepthTipSeen,
  readDepthTipSeen,
  readStoredRelationDepth,
  RELATION_DEEP_DEFAULT_DEPTH,
  RELATION_DEFAULT_DEPTH,
  RELATION_DEPTH_MAX,
  RELATION_DEPTH_MIN,
  RELATION_DEPTH_STORAGE_KEY,
  RELATION_DEPTH_TIP_STORAGE_KEY,
  RELATION_DEPTHS,
  resolveRelationDepth,
  writeStoredRelationDepth,
} from '../relationDepth';

/**
 * 关系图深度的判据 —— 逐条对齐原版 `KbResourceRelationPanel`：
 *   · 范围 1–5（原版 `Xt`/`qt`），非整数一律不算合法；
 *   · 默认 3（`Fe`），Deployment / StatefulSet / DaemonSet / Service / Ingress 默认 4（`Qt`）；
 *   · 初始值 = 上次记住的合法值，否则按 kind 取默认（`tn`）；
 *   · 提示条「已看过」读不到时当作已看过（原版 `we()`），避免隐私模式下反复打扰。
 */

/** 内存版存储：vitest 这里是 node 环境，没有浏览器 localStorage。 */
function memoryStorage() {
  const map = new Map<string, string>();
  const store: RelationDepthStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
  return { map, store };
}

describe('rELATION_DEPTHS', () => {
  it('是 1–5 的连续整数，且端点与 MIN/MAX 一致', () => {
    expect([...RELATION_DEPTHS]).toEqual([1, 2, 3, 4, 5]);
    expect(RELATION_DEPTH_MIN).toBe(1);
    expect(RELATION_DEPTH_MAX).toBe(5);
    expect(RELATION_DEFAULT_DEPTH).toBe(3);
    expect(RELATION_DEEP_DEFAULT_DEPTH).toBe(4);
  });
});

describe('isValidRelationDepth', () => {
  it('接受 1–5 的整数（含字符串形式）', () => {
    for (const value of [1, 2, 3, 4, 5, '1', '5']) {
      expect(isValidRelationDepth(value)).toBe(true);
    }
  });

  it('拒绝越界、非整数与空值', () => {
    for (const value of [0, 6, -1, 2.5, 'abc', '', null, undefined]) {
      expect(isValidRelationDepth(value)).toBe(false);
    }
  });
});

describe('defaultDepthForKind', () => {
  it('五类长链条对象默认 4（单复数与大小写都算）', () => {
    for (const kind of [
      'Deployment',
      'deployments',
      'StatefulSet',
      'DaemonSet',
      'Service',
      'services',
      'Ingress',
      'INGRESSES',
    ]) {
      expect(defaultDepthForKind(kind)).toBe(4);
    }
  });

  it('其余 kind 默认 3', () => {
    for (const kind of ['Pod', 'ReplicaSet', 'ConfigMap', 'Secret']) {
      expect(defaultDepthForKind(kind)).toBe(RELATION_DEFAULT_DEPTH);
    }
  });

  it('kind 为空时退回通用默认值', () => {
    expect(defaultDepthForKind(undefined)).toBe(RELATION_DEFAULT_DEPTH);
    expect(defaultDepthForKind('')).toBe(RELATION_DEFAULT_DEPTH);
    expect(defaultDepthForKind('   ')).toBe(RELATION_DEFAULT_DEPTH);
  });
});

describe('resolveRelationDepth', () => {
  it('记住的合法值优先于 kind 默认值', () => {
    expect(resolveRelationDepth(2, 'Deployment')).toBe(2);
    expect(resolveRelationDepth('5', 'Pod')).toBe(5);
  });

  it('没记住或记得不合法时按 kind 取默认值', () => {
    expect(resolveRelationDepth(null, 'Service')).toBe(4);
    expect(resolveRelationDepth(null, 'Pod')).toBe(3);
    expect(resolveRelationDepth('9', 'Pod')).toBe(3);
    expect(resolveRelationDepth('abc', 'Deployment')).toBe(4);
  });
});

describe('localStorage 记忆', () => {
  it('写入后可读回，没写过时返回 null', () => {
    const { store } = memoryStorage();
    expect(readStoredRelationDepth(store)).toBeNull();
    writeStoredRelationDepth(4, store);
    expect(store.getItem(RELATION_DEPTH_STORAGE_KEY)).toBe('4');
    expect(readStoredRelationDepth(store)).toBe(4);
  });

  it('存量值不合法时返回 null（不会被 9 这种脏值带偏）', () => {
    const { store } = memoryStorage();
    store.setItem(RELATION_DEPTH_STORAGE_KEY, '9');
    expect(readStoredRelationDepth(store)).toBeNull();
    store.setItem(RELATION_DEPTH_STORAGE_KEY, '3.5');
    expect(readStoredRelationDepth(store)).toBeNull();
  });

  it('提示条默认没看过，标记后为已看过', () => {
    const { store } = memoryStorage();
    expect(readDepthTipSeen(store)).toBe(false);
    markDepthTipSeen(store);
    expect(store.getItem(RELATION_DEPTH_TIP_STORAGE_KEY)).toBe('1');
    expect(readDepthTipSeen(store)).toBe(true);
  });

  it('没有存储可用时：深度读回 null、提示条当作已看过、写入不抛', () => {
    expect(readStoredRelationDepth(null)).toBeNull();
    expect(readDepthTipSeen(null)).toBe(true);
    expect(() => writeStoredRelationDepth(3, null)).not.toThrow();
    expect(() => markDepthTipSeen(null)).not.toThrow();
  });

  it('存储抛错时按不可用处理，不把异常抛给看图的人', () => {
    const throwing: RelationDepthStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(readStoredRelationDepth(throwing)).toBeNull();
    expect(readDepthTipSeen(throwing)).toBe(true);
    expect(() => writeStoredRelationDepth(3, throwing)).not.toThrow();
    expect(() => markDepthTipSeen(throwing)).not.toThrow();
  });
});
