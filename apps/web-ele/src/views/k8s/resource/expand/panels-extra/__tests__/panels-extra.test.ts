// @vitest-environment happy-dom
//
// 19 类之外的 6 类面板：登记 / 骨架自检 + 两个面板的渲染冒烟。
//
// · 覆盖范围：必须正好是原版 dist 里另外带 type:"expand" 列的 6 个资源名；
// · 面板类名：原版逐类给了 <res>-expand-panel，这里做源码级核对；
// · 第二张卡：原版直接渲染在 el-card__body 里（没有 expand-card-body）⇒ 必须走 plain。

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { createApp, defineComponent, h } from 'vue';

import { describe, expect, it } from 'vitest';

import { PANELS_19 } from '../../panels';
import ClusterRoleBindingExpandPanel from '../ClusterRoleBindingExpandPanel.vue';
import { PANEL_EXTRA_RESOURCE_NAMES, PANELS_EXTRA_6 } from '../index';
import PersistentVolumeExpandPanel from '../PersistentVolumeExpandPanel.vue';

const EXPECTED_RESOURCES = [
  'clusterrolebindings',
  'clusterroles',
  'ingressclasses',
  'namespaces',
  'persistentvolumes',
  'storageclasses',
];

/** 原版面板类名（各 chunk 的根节点 class）。 */
const PANEL_CLASS: Record<string, string> = {
  clusterrolebindings: 'crb-expand-panel',
  clusterroles: 'cr-expand-panel',
  ingressclasses: 'ic-expand-panel',
  namespaces: 'ns-expand-panel',
  persistentvolumes: 'pv-expand-panel',
  storageclasses: 'sc-expand-panel',
};

/** 面板源码文件（相对 panels-extra 目录）。 */
const PANEL_FILE: Record<string, string> = {
  clusterrolebindings: 'ClusterRoleBindingExpandPanel.vue',
  clusterroles: 'ClusterRoleExpandPanel.vue',
  ingressclasses: 'IngressClassExpandPanel.vue',
  namespaces: 'NamespaceExpandPanel.vue',
  persistentvolumes: 'PersistentVolumeExpandPanel.vue',
  storageclasses: 'StorageClassExpandPanel.vue',
};

function src(rel: string): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const hit = join(dir, rel);
    if (existsSync(hit)) return readFileSync(hit, 'utf8');
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`找不到 ${rel}`);
}

function panelSrc(file: string): string {
  return src(`apps/web-ele/src/views/k8s/resource/expand/panels-extra/${file}`);
}

describe('pANELS_EXTRA_6', () => {
  it('覆盖 6 个资源名（不多不少）', () => {
    expect(
      Object.keys(PANELS_EXTRA_6).toSorted((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    ).toEqual(EXPECTED_RESOURCES);
    expect(PANEL_EXTRA_RESOURCE_NAMES).toHaveLength(6);
  });

  it('每个资源都挂上了组件', () => {
    for (const resource of EXPECTED_RESOURCES) {
      expect(PANELS_EXTRA_6[resource]).toBeTruthy();
    }
  });

  it('与 19 类不重叠，合起来正好 25 类', () => {
    const names19 = Object.keys(PANELS_19);
    for (const resource of EXPECTED_RESOURCES) {
      expect(names19).not.toContain(resource);
    }
    expect(new Set([...names19, ...Object.keys(PANELS_EXTRA_6)]).size).toBe(25);
  });
});

describe('面板骨架', () => {
  it('根节点带原版面板类名', () => {
    for (const [resource, file] of Object.entries(PANEL_FILE)) {
      expect(panelSrc(file)).toContain(
        `kb-expand-panel ${PANEL_CLASS[resource]}`,
      );
    }
  });

  it('卡片一律走共享积木 ExpandCard', () => {
    for (const file of Object.values(PANEL_FILE)) {
      const code = panelSrc(file);
      expect(code).toContain('<ExpandCard');
      expect(code).not.toContain('<el-card');
    }
  });

  it('字段行走共享积木 ExpandField', () => {
    for (const file of Object.values(PANEL_FILE)) {
      expect(panelSrc(file)).toContain('<ExpandField');
    }
  });

  it('第二张卡走 plain（原版不包 expand-card-body）', () => {
    for (const file of Object.values(PANEL_FILE)) {
      expect(panelSrc(file)).toMatch(/<ExpandCard[^>]*\bplain\b/);
    }
  });
});

describe('调度器', () => {
  it('同时接 19 类与 6 类，并引入骨架样式', () => {
    const code = src('apps/web-ele/src/views/k8s/resource/expand/index.vue');
    expect(code).toContain("from './panels'");
    expect(code).toContain("from './panels-extra'");
    expect(code).toContain("import './expand.css'");
  });
});

/* ------------------------------ 渲染冒烟 ------------------------------ */

const SlotStub = defineComponent({
  name: 'ElSlotStub',
  setup(_, { slots }) {
    return () => h('div', {}, slots.default?.());
  },
});

const CardStub = defineComponent({
  name: 'ElCard',
  setup(_, { slots }) {
    return () =>
      h('div', { class: 'stub-card' }, [slots.header?.(), slots.default?.()]);
  },
});

const TableStub = defineComponent({
  name: 'ElTable',
  setup(_, { slots }) {
    return () => h('div', { class: 'stub-table' }, slots.default?.());
  },
});

const TableColumnStub = defineComponent({
  name: 'ElTableColumn',
  props: { label: { default: '', type: String } },
  setup(props) {
    return () => h('div', { class: 'stub-column' }, props.label);
  },
});

const EmptyStub = defineComponent({
  name: 'ElEmpty',
  props: { description: { default: '', type: String } },
  setup(props) {
    return () => h('div', { class: 'stub-empty' }, props.description);
  },
});

function renderText(component: any, row: any): string {
  const container = document.createElement('div');
  const app = createApp(component, { row, resource: 'x' });
  app.component('ElCard', CardStub);
  app.component('ElIcon', SlotStub);
  app.component('ElTag', SlotStub);
  app.component('ElTooltip', SlotStub);
  app.component('ElTable', TableStub);
  app.component('ElTableColumn', TableColumnStub);
  app.component('ElEmpty', EmptyStub);
  app.mount(container);
  const text = container.textContent ?? '';
  app.unmount();
  return text;
}

describe('渲染冒烟', () => {
  it('persistentvolumes：字段标签 / 取值 / 访问模式逐字对齐原版', () => {
    const text = renderText(PersistentVolumeExpandPanel, {
      __raw: {
        metadata: { name: 'pv-1' },
        spec: {
          capacity: { storage: '10Gi' },
          storageClassName: 'local-path',
          persistentVolumeReclaimPolicy: 'Retain',
          volumeMode: 'Filesystem',
          accessModes: ['ReadWriteOnce'],
          claimRef: { namespace: 'default', name: 'pvc-1' },
          hostPath: { path: '/data' },
        },
        status: { phase: 'Bound' },
      },
    });
    for (const expected of [
      '概览',
      '状态',
      '已绑定',
      '存储类',
      'local-path',
      '存储卷类型',
      '文件系统',
      '回收策略',
      'Retain',
      '卷源类型',
      'hostPath',
      '容量',
      '10Gi',
      '绑定到 PVC',
      'default/pvc-1',
      '访问模式',
      'ReadWriteOnce',
    ]) {
      expect(text).toContain(expected);
    }
  });

  it('persistentvolumes：未绑定 + 无访问模式走空态', () => {
    const text = renderText(PersistentVolumeExpandPanel, {
      __raw: {
        metadata: { name: 'pv-2' },
        spec: {},
        status: { phase: 'Available' },
      },
    });
    expect(text).toContain('可用');
    expect(text).toContain('未绑定');
    expect(text).toContain('访问模式');
  });

  it('clusterrolebindings：绑定角色 / 作用范围 / 主体数 / 安全评估', () => {
    const text = renderText(ClusterRoleBindingExpandPanel, {
      __raw: {
        metadata: { name: 'crb-1' },
        roleRef: { kind: 'ClusterRole', name: 'cluster-admin' },
        subjects: [
          { kind: 'User', name: 'system:anonymous' },
          { kind: 'ServiceAccount', name: 'sa-1', namespace: 'kube-system' },
        ],
      },
    });
    for (const expected of [
      '概览',
      '绑定角色',
      'ClusterRole',
      'cluster-admin',
      '作用范围',
      '集群级',
      '主体数',
      '共 2 个主体',
      '安全评估',
      '匿名可访问',
      '主体明细',
      '类型',
      '名称空间',
      '名称',
    ]) {
      expect(text).toContain(expected);
    }
  });
});
