/**
 * 19 类之外的 6 类资源行展开面板（键 = 资源名）。
 *
 * 原版 dist 里这 6 类同样有 type:"expand" 列（线索见 /tmp/kb20/expand-spec-extra6.md，
 * 实测证据见 kubuddy-service/docs/comparison-2026-12-09/evidence/orig-ab-ns.json）。
 * 契约与 panels/index.ts 一致：props row / resource / apiGroup / clusterId? / clusterVersion?。
 */
import type { Component } from 'vue';

import ClusterRoleBindingExpandPanel from './ClusterRoleBindingExpandPanel.vue';
import ClusterRoleExpandPanel from './ClusterRoleExpandPanel.vue';
import IngressClassExpandPanel from './IngressClassExpandPanel.vue';
import NamespaceExpandPanel from './NamespaceExpandPanel.vue';
import PersistentVolumeExpandPanel from './PersistentVolumeExpandPanel.vue';
import StorageClassExpandPanel from './StorageClassExpandPanel.vue';

/** 19 类之外的 6 类资源行展开面板（键 = 资源名）。 */
export const PANELS_EXTRA_6: Record<string, Component> = {
  clusterrolebindings: ClusterRoleBindingExpandPanel,
  clusterroles: ClusterRoleExpandPanel,
  ingressclasses: IngressClassExpandPanel,
  namespaces: NamespaceExpandPanel,
  persistentvolumes: PersistentVolumeExpandPanel,
  storageclasses: StorageClassExpandPanel,
};

/** 6 个资源名（按字母序，便于对拍）。 */
export const PANEL_EXTRA_RESOURCE_NAMES = Object.keys(PANELS_EXTRA_6).toSorted(
  (a, b) => (a < b ? -1 : a > b ? 1 : 0),
);

export {
  ClusterRoleBindingExpandPanel,
  ClusterRoleExpandPanel,
  IngressClassExpandPanel,
  NamespaceExpandPanel,
  PersistentVolumeExpandPanel,
  StorageClassExpandPanel,
};
