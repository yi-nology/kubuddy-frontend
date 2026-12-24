import { describe, expect, it } from 'vitest';

import { batchContainerFor } from '../batchExec';

/**
 * #85：终端「批量执行」不能再给 WebSocket 传空 container。
 * 目标 Pod 含当前容器 ⇒ 用当前容器；不含（或当前未指定）⇒ 回退该 Pod 第一个主容器。
 */
const multi = {
  spec: { containers: [{ name: 'app' }, { name: 'sidecar' }] },
};
const single = { spec: { containers: [{ name: 'nginx' }] } };

describe('batchContainerFor（#85）', () => {
  it('目标 Pod 含当前终端容器 ⇒ 用当前容器', () => {
    expect(batchContainerFor(multi, 'sidecar')).toBe('sidecar');
  });

  it('目标 Pod 不含当前容器 ⇒ 回退第一个主容器（不能传原名）', () => {
    expect(batchContainerFor(single, 'app')).toBe('nginx');
  });

  it('当前未指定容器 ⇒ 取该 Pod 第一个主容器', () => {
    expect(batchContainerFor(multi, '')).toBe('app');
    expect(batchContainerFor(multi, undefined)).toBe('app');
  });

  it('拿不到 Pod 对象时保留原值（不丢当前容器）', () => {
    expect(batchContainerFor(undefined, 'app')).toBe('app');
    expect(batchContainerFor(undefined, '')).toBe('');
  });
});
