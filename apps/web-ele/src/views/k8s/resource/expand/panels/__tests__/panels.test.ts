import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PANEL_RESOURCE_NAMES, PANELS_19 } from '../index';

/**
 * 19 类面板的登记与骨架自检。
 *
 * · 覆盖范围：必须正好是规格里的 19 个资源名（不多不少）；
 * · 面板类名：原版逐类给了 `<res>-expand-panel`，这里做源码级核对，
 *   避免「组件在、类名错」这种对拍时才发现的偏差。
 */

const EXPECTED_RESOURCES = [
  'configmaps',
  'cronjobs',
  'customresourcedefinitions',
  'daemonsets',
  'deployments',
  'events',
  'horizontalpodautoscalers',
  'ingresses',
  'jobs',
  'networkpolicies',
  'nodes',
  'persistentvolumeclaims',
  'pods',
  'rolebindings',
  'roles',
  'secrets',
  'serviceaccounts',
  'services',
  'statefulsets',
];

/** 原版面板类名（规格附录 A / 各节）。 */
const PANEL_CLASS: Record<string, string> = {
  configmaps: 'cm-expand-panel',
  cronjobs: 'cron-expand-panel',
  customresourcedefinitions: 'crd-expand-panel',
  daemonsets: 'ds-expand-panel',
  deployments: 'deployment-expand-panel',
  events: 'event-expand-panel',
  horizontalpodautoscalers: 'hpa-expand-panel',
  ingresses: 'ing-expand-panel',
  jobs: 'job-expand-panel',
  networkpolicies: 'np-expand-panel',
  nodes: 'node-expand-panel',
  persistentvolumeclaims: 'pvc-expand-panel',
  pods: 'pod-expand-panel',
  rolebindings: 'rb-expand-panel',
  roles: 'role-expand-panel',
  secrets: 'secret-expand-panel',
  serviceaccounts: 'sa-expand-panel',
  services: 'svc-expand-panel',
  statefulsets: 'sts-expand-panel',
};

/** 面板源码文件（相对 panels 目录）。 */
const PANEL_FILE: Record<string, string> = {
  configmaps: 'ConfigMapExpandPanel.vue',
  cronjobs: 'CronJobExpandPanel.vue',
  customresourcedefinitions: 'CrdExpandPanel.vue',
  daemonsets: 'DaemonSetExpandPanel.vue',
  deployments: 'DeploymentExpandPanel.vue',
  events: 'EventExpandPanel.vue',
  horizontalpodautoscalers: 'HpaExpandPanel.vue',
  ingresses: 'IngressExpandPanel.vue',
  jobs: 'JobExpandPanel.vue',
  networkpolicies: 'NetworkPolicyExpandPanel.vue',
  nodes: 'NodeExpandPanel.vue',
  persistentvolumeclaims: 'PvcExpandPanel.vue',
  pods: 'PodExpandPanel.vue',
  rolebindings: 'RoleBindingExpandPanel.vue',
  roles: 'RoleExpandPanel.vue',
  secrets: 'SecretExpandPanel.vue',
  serviceaccounts: 'ServiceAccountExpandPanel.vue',
  services: 'ServiceExpandPanel.vue',
  statefulsets: 'StatefulSetExpandPanel.vue',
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

describe('PANELS_19', () => {
  it('覆盖全部 19 个资源名（不多不少）', () => {
    expect(Object.keys(PANELS_19).toSorted()).toEqual(EXPECTED_RESOURCES);
    expect(PANEL_RESOURCE_NAMES).toHaveLength(19);
  });

  it('每个资源都挂上了组件', () => {
    for (const resource of EXPECTED_RESOURCES) {
      expect(PANELS_19[resource], resource).toBeTruthy();
    }
  });
});

describe('面板骨架', () => {
  it('根节点带原版面板类名', () => {
    for (const [resource, file] of Object.entries(PANEL_FILE)) {
      const code = src(
        `apps/web-ele/src/views/k8s/resource/expand/panels/${file}`,
      );
      expect(code, resource).toContain(
        `kb-expand-panel ${PANEL_CLASS[resource]}`,
      );
    }
  });

  it('卡片一律走共享积木 ExpandCard', () => {
    for (const file of Object.values(PANEL_FILE)) {
      const code = src(
        `apps/web-ele/src/views/k8s/resource/expand/panels/${file}`,
      );
      expect(code, file).toContain('<ExpandCard');
      expect(code, file).not.toContain('<el-card');
    }
  });

  it('字段行走共享积木 ExpandField（HPA 除外：原版伸缩条件 / 指标区是自定义结构）', () => {
    for (const [resource, file] of Object.entries(PANEL_FILE)) {
      if (resource === 'horizontalpodautoscalers') continue;
      const code = src(
        `apps/web-ele/src/views/k8s/resource/expand/panels/${file}`,
      );
      expect(code, resource).toContain('<ExpandField');
    }
  });
});
