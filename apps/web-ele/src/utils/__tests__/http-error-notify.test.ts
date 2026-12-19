import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  claimLocalErrorToast,
  isLocalErrorToastClaimed,
  resetLocalErrorToastClaim,
} from '../error-toast-claim';
import {
  CONFLICT_TITLE,
  httpErrorToastContent,
  isHttpConflict,
  isTooLargeRequest,
  notifyHttpFailure,
  scheduleHttpErrorToast,
  showHttpErrorToast,
  TOO_LARGE_TITLE,
} from '../http-error-toast';

/**
 * 全局 HTTP 错误提示（对齐原版 v4.3.7.3 的 uv / ra / DB / zxe）。
 *
 * 字面量全部来自原版活体观测：
 *   - 2026-12-19 伪造 500（`{code:500,message:'boom-500'}`）⇒ 原版 30895 弹一条
 *     「服务异常！ message: boom-500」；
 *   - 原版 `uv(e)` 的 switch 与 `ra(e,t)` 的样式串逐字见 http-error-toast.ts 头注。
 */

const toast = vi.hoisted(() => ({ calls: [] as any[], errors: [] as any[] }));

vi.mock('#/adapter/element-plus', () => {
  const fn: any = (options: any) => {
    toast.calls.push(options);
  };
  fn.error = (options: any) => {
    toast.errors.push(options);
  };
  return { ElMessage: fn };
});

describe('全局 HTTP 错误提示（原版 uv / ra / DB / zxe）', () => {
  beforeEach(() => {
    toast.calls.length = 0;
    toast.errors.length = 0;
    resetLocalErrorToastClaim();
  });

  it('500 ⇒ 标题「服务异常！ 」+ message: 正文，grouping / 6s / 可关', () => {
    const shown = notifyHttpFailure({
      body: { code: 500, message: 'boom-500' },
      status: 500,
    });
    expect(shown).toBe(true);
    expect(toast.calls).toHaveLength(1);
    expect(toast.calls[0]).toMatchObject({
      grouping: true,
      type: 'error',
      duration: 6000,
      showClose: true,
    });
    // 标题带尾空格是原版原文；正文是「message: <body.message>」
    const vnode = toast.calls[0].message as any;
    const [title, detail] = vnode.children as any[];
    expect(title.children).toBe('服务异常！ ');
    expect(detail.children[0].children).toBe('message: ');
    expect(detail.children[1].children).toBe('boom-500');
  });

  it('404 / 429 各自的原版标题', () => {
    notifyHttpFailure({ body: { message: 'nope' }, status: 404 });
    notifyHttpFailure({ body: { message: 'slow' }, status: 429 });
    const titles = toast.calls.map(
      (c) => (c.message as any).children[0].children as string,
    );
    expect(titles).toEqual([
      '你所访问的资源不存在！ ',
      '请求过于频繁，请稍后重试！ ',
    ]);
  });

  it('没有 response.body.message 时只出标题（原版 ra 第二行是按 e.message 才有）', () => {
    notifyHttpFailure({ status: 502 });
    const vnode = toast.calls[0].message as any;
    expect(vnode.children).toHaveLength(1);
    expect(vnode.children[0].children).toBe('网关错误！ ');
  });

  it('409 且是冲突体 ⇒ 「对象已被其他操作修改，请刷新页面后重新编辑。 」', () => {
    expect(
      isHttpConflict({
        status: 409,
        response: { status: 409, data: { reason: 'Conflict' } },
      }),
    ).toBe(true);
    expect(
      isHttpConflict({
        status: 409,
        response: {
          data: { message: 'the object has been modified' },
          status: 409,
        },
      }),
    ).toBe(true);
    notifyHttpFailure({ body: { reason: 'Conflict' }, status: 409 });
    expect((toast.calls[0].message as any).children[0].children).toBe(
      CONFLICT_TITLE,
    );
  });

  it('409 但**不是**冲突体 ⇒ 回落「请求失败！ 」+ message', () => {
    notifyHttpFailure({ body: { message: 'duplicated name' }, status: 409 });
    const vnode = toast.calls[0].message as any;
    expect(vnode.children[0].children).toBe('请求失败！ ');
    expect(vnode.children[1].children[1].children).toBe('duplicated name');
  });

  it('400/413/414/431 且响应体不是 {code:number} ⇒ 「请求过大」', () => {
    expect(isTooLargeRequest(400, 'not json')).toBe(true);
    expect(isTooLargeRequest(400, { code: 400 })).toBe(false); // 是 KuBuddy 信封 ⇒ 走 switch
    expect(isTooLargeRequest(500, undefined)).toBe(false);
    notifyHttpFailure({
      body: 'Request Header Or Cookie Too Large',
      status: 431,
    });
    expect((toast.calls[0].message as any).children[0].children).toBe(
      TOO_LARGE_TITLE,
    );
  });

  it('无响应：timeout / Network Error 走原版那两句（ElMessage.error 简写）', () => {
    notifyHttpFailure({ message: 'timeout of 30000ms exceeded' });
    notifyHttpFailure({ message: 'Network Error' });
    expect(toast.errors).toEqual([
      '请求超时！请您稍后重试',
      '网络错误！请您稍后重试',
    ]);
  });

  it('401 / 403 不走通用错误 toast（各有自己的处理器）', () => {
    expect(notifyHttpFailure({ status: 401 })).toBe(false);
    expect(notifyHttpFailure({ status: 403 })).toBe(false);
    expect(toast.calls).toHaveLength(0);
  });

  it('延后一个宏任务再弹：页面先弹了错误提示 ⇒ 全局这条让位（不双弹）', async () => {
    scheduleHttpErrorToast({ body: { message: 'boom-500' }, status: 500 });
    claimLocalErrorToast(); // 页面 catch 里 ElMessage.error(...)
    await new Promise((r) => setTimeout(r, 20));
    expect(toast.calls).toHaveLength(0);
  });

  it('没人认领 ⇒ 到点照弹一条', async () => {
    scheduleHttpErrorToast({ body: { message: 'boom-500' }, status: 500 });
    await new Promise((r) => setTimeout(r, 20));
    expect(toast.calls).toHaveLength(1);
  });

  it('认领表：早于失败时刻的旧认领不算认领', async () => {
    claimLocalErrorToast();
    const before = Date.now();
    await new Promise((r) => setTimeout(r, 5));
    expect(isLocalErrorToastClaimed(before + 1)).toBe(false);
    expect(isLocalErrorToastClaimed(before - 1)).toBe(true);
  });

  it('toast 内容结构：标题 p + message 行（粗体标签 + 正文）', () => {
    const vnode: any = httpErrorToastContent('服务异常！ ', 'boom-500');
    expect(vnode.children).toHaveLength(2);
    expect(vnode.children[0].props.style).toContain('font-weight: bolder');
    expect(vnode.children[0].props.style).toContain('Consolas');
    expect(vnode.children[1].children[0].props.style).toContain(
      'font-weight: bolder',
    );
  });

  it('showHttpErrorToast 也走 grouping / 6s（与 uv 里一致）', () => {
    showHttpErrorToast('服务异常！ ', 'boom-500');
    expect(toast.calls[0]).toMatchObject({
      grouping: true,
      type: 'error',
      duration: 6000,
      showClose: true,
    });
  });
});
