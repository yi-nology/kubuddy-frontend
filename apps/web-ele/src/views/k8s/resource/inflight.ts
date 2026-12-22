/**
 * 资源列表取数的「在飞去重」闸门。
 *
 * 列表页会被 watch(immediate) / onMounted / clusterId 变化连触发 2–3 次，
 * 密文这类大资源一份页载荷 1.7–6 MB ⇒ 并发拉 2–3 份直接把首屏拖死。
 *
 * 语义：
 *   · 同 key 已在飞 ⇒ 本次不发起（`pending`），没有「事后补跑」：key 里已经包含
 *     全部取数状态（范围 / 命名空间 / 关键字 / 存活态 / 页码），状态变了 key 就变、
 *     自然不会被拦；key 没变说明要的数据一模一样，补跑纯属重复拉一份大包。
 *   · 增删改之后要重取时用 `force`（换一个带后缀的 key），不受在飞去重约束。
 *   · 不同 key 互不干扰，`exit` 只摘自己那把牌。
 */
export interface InflightGate {
  /** 尝试进入：`run` 可以发起请求（必须配对 `exit`），`pending` 表示同 key 已在飞。 */
  tryEnter: (key: string, latestOnly?: boolean) => 'pending' | 'run';
  /** 结束一次请求。 */
  exit: (key: string) => void;
  /** 当前在飞的 key（排障与断言用）。 */
  inflight: () => string[];
}

export function createInflightGate(): InflightGate {
  const keys = new Set<string>();

  return {
    tryEnter(key, latestOnly = false) {
      if (keys.has(key)) return 'pending';
      // 页面只采纳最后一次请求的结果。A → B → A 必须重新启动 A。
      // 该模式下调用方也只允许最后一次请求 exit。
      if (latestOnly) keys.clear();
      keys.add(key);
      return 'run';
    },
    exit(key) {
      keys.delete(key);
    },
    inflight() {
      return [...keys];
    },
  };
}
