// @vitest-environment happy-dom
//
// 面板渲染冒烟：真挂载面板组件（Element Plus 走桩），核对**卡片标题 / 字段标签 /
// 取值 / 空态文案**与原版逐字一致。
//
// 仓库未引入 @vue/test-utils，沿用 createApp + 桩组件的做法
// （同 resourceMap/__tests__/scale-dialog-prefill.test.ts）。

import { createApp } from 'vue';

import { describe, expect, it } from 'vitest';

import { registerPanelStubs } from '#/views/k8s/__tests__/elementStubs';

import ConfigMapExpandPanel from '../ConfigMapExpandPanel.vue';
import DeploymentExpandPanel from '../DeploymentExpandPanel.vue';
import PodExpandPanel from '../PodExpandPanel.vue';
import SecretExpandPanel from '../SecretExpandPanel.vue';

/** 挂载面板，返回根元素。 */
function mount(component: any, props: any): HTMLElement {
  const app = createApp(component, props);
  registerPanelStubs(app);
  const root = document.createElement('div');
  app.mount(root);
  return root;
}

function text(root: HTMLElement): string {
  return root.textContent?.replaceAll(/\s+/g, ' ') ?? '';
}

describe('pod 面板渲染', () => {
  it('卡片标题 / 字段标签 / 取值与原版一致', () => {
    const root = mount(PodExpandPanel, {
      apiGroup: '',
      resource: 'pods',
      row: {
        __raw: {
          spec: { nodeName: 'rpi4-011', serviceAccountName: 'default' },
          status: {
            hostIP: '10.10.10.11',
            podIP: '10.44.3.234',
            qosClass: 'Burstable',
          },
        },
      },
    });
    expect(root.querySelector('.pod-expand-panel')).toBeTruthy();
    const out = text(root);
    expect(out).toContain('Pod 信息');
    expect(out).toContain('容器组IP');
    expect(out).toContain('所在节点');
    expect(out).toContain('QoS 等级');
    expect(out).toContain('服务账号');
    expect(out).toContain('容器');
    expect(out).toContain('10.44.3.234');
    expect(out).toContain('10.10.10.11 / rpi4-011');
    expect(out).toContain('Burstable');
    expect(out).toContain('default');
  });
});

describe('deployment 面板渲染', () => {
  it('副本概览 + Conditions 标题与进度', () => {
    const root = mount(DeploymentExpandPanel, {
      apiGroup: 'apps',
      resource: 'deployments',
      row: {
        __raw: {
          spec: { replicas: 2 },
          status: {
            availableReplicas: 1,
            conditions: [
              {
                message: 'msg',
                reason: 'why',
                status: 'False',
                type: 'Available',
              },
              {
                message: 'msg2',
                reason: 'why2',
                status: 'True',
                type: 'Progressing',
              },
            ],
            readyReplicas: 1,
            replicas: 3,
            updatedReplicas: 2,
          },
        },
      },
    });
    const out = text(root);
    expect(out).toContain('副本概览');
    expect(out).toContain('期望');
    expect(out).toContain('就绪');
    expect(out).toContain('可用');
    expect(out).toContain('最新');
    expect(out).toContain('进度');
    expect(out).toContain('Conditions');
    expect(out).toContain('类型');
    expect(out).toContain('状态');
    expect(out).toContain('原因');
    expect(out).toContain('信息');
    expect(
      (root.querySelector('.stub-progress') as HTMLElement | null)?.dataset
        ?.percentage,
    ).toBe('50');
    expect(out).toContain(
      '当前副本 3 / 期望 2 · 实际副本数与期望不一致（滚动更新 / 缩容进行中）',
    );
  });
});

describe('configMap 面板渲染', () => {
  it('大小按字节算、数据预览给完整 value（单行省略靠 CSS）', () => {
    const root = mount(ConfigMapExpandPanel, {
      apiGroup: '',
      resource: 'configmaps',
      row: {
        __raw: {
          data: { 'ca.crt': 'a'.repeat(570) },
        },
      },
    });
    const out = text(root);
    expect(out).toContain('概览');
    expect(out).toContain('数据条目');
    expect(out).toContain('二进制');
    expect(out).toContain('大小');
    expect(out).toContain('570 B');
    expect(out).toContain('数据预览');
    expect(out).toContain('ca.crt');
    expect(root.querySelector('.cm-value')?.getAttribute('title')).toHaveLength(
      570,
    );
  });
});

describe('secret 面板渲染', () => {
  it('只给 key + 长度，**不显示明文**', () => {
    const root = mount(SecretExpandPanel, {
      apiGroup: '',
      resource: 'secrets',
      row: {
        __raw: {
          data: { token: 'eXBsYXNocy1wbGFpbG9hZA==' },
          type: 'Opaque',
        },
      },
    });
    const out = text(root);
    expect(out).toContain('概览');
    expect(out).toContain('类型');
    expect(out).toContain('数据条目');
    expect(out).toContain('数据预览');
    expect(out).toContain('token');
    expect(out).not.toContain('eXBsYXNocy1wbGFpbG9hZA==');
    expect(root.querySelector('.secret-length')?.textContent?.trim()).toBe(
      '18 B',
    );
  });
});
