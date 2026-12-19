import { beforeEach, describe, expect, it, vi } from 'vitest';

import { forbiddenMessage, showForbiddenToast } from '../http-error-toast';

/**
 * 403「权限不足」结构化提示（对齐原版 v4.3.7.3 的 qxe / Gxe / Wxe）。
 *
 * 用例里的中文全部来自原版活体观测（43 上 kb-orig 30895
 * `assets/js/index-0TLyv65N.js` 的 Wxe/Gxe/jxe 字面量），逐字钉住：
 *   - 原版 2026-12-17 活体样本：POST /k8s-api/<cid>/api/v1/nodes 无权限 ⇒
 *     「你的账号没有执行此操作的权限。需要集群「k3s43」的 apps/deployments 删除权限，
 *       请联系管理员在「认证管理 → 角色」中为你的角色添加。」
 *   - 本轮 2026-12-19 伪造 403 响应实测（原版 30895 弹 el-message--warning）：
 *     「你的账号没有执行此操作的权限。需要集群「a2rz7xk2d4pf」/ 名称空间「default」的
 *       api/services 查看列表权限，请联系管理员在「认证管理 → 角色」中为你的角色添加。」
 */

const toast = vi.hoisted(() => ({ calls: [] as any[] }));

vi.mock('#/adapter/element-plus', () => ({
  ElMessage: (options: any) => {
    toast.calls.push(options);
  },
}));

describe('403 权限提示（原版 qxe/Gxe/Wxe 对齐）', () => {
  beforeEach(() => {
    toast.calls.length = 0;
  });

  it('namespace 作用域：逐字对齐原版活体文案', () => {
    const body = {
      message: 'forbidden',
      code: 403,
      data: {
        required: {
          scopeType: 'namespace',
          apiGroup: 'api',
          resource: 'services',
          verb: 'list',
          cluster: 'a2rz7xk2d4pf',
          namespace: 'default',
        },
      },
    };
    expect(forbiddenMessage(body)).toBe(
      '你的账号没有执行此操作的权限。需要集群「a2rz7xk2d4pf」/ 名称空间「default」的 api/services 查看列表权限，请联系管理员在「认证管理 → 角色」中为你的角色添加。',
    );
  });

  it('cluster 作用域：动词 delete → 删除', () => {
    const body = {
      code: 403,
      data: {
        required: {
          scopeType: 'cluster',
          apiGroup: 'apps',
          resource: 'deployments',
          verb: 'delete',
          cluster: 'k3s43',
        },
      },
    };
    expect(forbiddenMessage(body)).toBe(
      '你的账号没有执行此操作的权限。需要集群「k3s43」的 apps/deployments 删除权限，请联系管理员在「认证管理 → 角色」中为你的角色添加。',
    );
  });

  it('kuboard 作用域用复刻品牌口径「KuBuddy 作用域的」', () => {
    const body = {
      data: {
        required: {
          scopeType: 'kuboard',
          apiGroup: 'auth.kubuddy.cn',
          resource: 'users',
          verb: 'create',
        },
      },
    };
    expect(forbiddenMessage(body)).toBe(
      '你的账号没有执行此操作的权限。需要KuBuddy 作用域的 auth.kubuddy.cn/users 创建权限，请联系管理员在「认证管理 → 角色」中为你的角色添加。',
    );
  });

  it('无 required 时回落 message；K8s Status 体的英文 message 不上屏', () => {
    expect(forbiddenMessage({ message: '  nope  ' })).toBe('nope');
    expect(
      forbiddenMessage({ kind: 'Status', message: 'services is forbidden' }),
    ).toBe(
      '你的账号没有执行此操作的权限。请联系管理员在「认证管理 → 角色」中为你的角色添加对应权限。',
    );
  });

  it('弹出 warning（grouping / 8s / 可关）+ 同键 2 秒去重', () => {
    const body = {
      code: 403,
      data: {
        required: {
          scopeType: 'cluster',
          apiGroup: 'api',
          resource: 'nodes',
          verb: 'create',
          cluster: 'c1',
        },
      },
    };
    showForbiddenToast(body);
    showForbiddenToast(body); // 同键 ⇒ 去重窗口内不再弹
    expect(toast.calls).toHaveLength(1);
    expect(toast.calls[0]).toMatchObject({
      grouping: true,
      type: 'warning',
      duration: 8000,
      showClose: true,
    });

    // 换一个键 ⇒ 再弹
    showForbiddenToast({
      code: 403,
      data: {
        required: {
          scopeType: 'cluster',
          apiGroup: 'api',
          resource: 'pods',
          verb: 'create',
          cluster: 'c1',
        },
      },
    });
    expect(toast.calls).toHaveLength(2);
  });

  it('无 required 的 403 不走去重（每次都弹）', () => {
    showForbiddenToast({ message: 'forbidden' });
    showForbiddenToast({ message: 'forbidden' });
    expect(toast.calls).toHaveLength(2);
  });
});
