/**
 * 19 类资源的行展开面板映射（键 = 资源名）。
 *
 * 契约（父会话的调度器按这个调用）：
 *   props  row / resource / apiGroup / clusterId? / clusterVersion?
 *   event  proxy({ row, port }) —— services 面板「访问」按钮
 *
 * 面板类名与区块标题逐字对齐原版 kuboard v4.3.7.1（规格见
 * /tmp/kb20/expand-spec.md，附录 A 是 chunk 速查）。
 */
import type { Component } from 'vue';

import ConfigMapExpandPanel from './ConfigMapExpandPanel.vue';
import CrdExpandPanel from './CrdExpandPanel.vue';
import CronJobExpandPanel from './CronJobExpandPanel.vue';
import DaemonSetExpandPanel from './DaemonSetExpandPanel.vue';
import DeploymentExpandPanel from './DeploymentExpandPanel.vue';
import EventExpandPanel from './EventExpandPanel.vue';
import HpaExpandPanel from './HpaExpandPanel.vue';
import IngressExpandPanel from './IngressExpandPanel.vue';
import JobExpandPanel from './JobExpandPanel.vue';
import NetworkPolicyExpandPanel from './NetworkPolicyExpandPanel.vue';
import NodeExpandPanel from './NodeExpandPanel.vue';
import PodExpandPanel from './PodExpandPanel.vue';
import PvcExpandPanel from './PvcExpandPanel.vue';
import RoleBindingExpandPanel from './RoleBindingExpandPanel.vue';
import RoleExpandPanel from './RoleExpandPanel.vue';
import SecretExpandPanel from './SecretExpandPanel.vue';
import ServiceAccountExpandPanel from './ServiceAccountExpandPanel.vue';
import ServiceExpandPanel from './ServiceExpandPanel.vue';
import StatefulSetExpandPanel from './StatefulSetExpandPanel.vue';

/** 19 类资源的行展开面板（键 = 资源名）。 */
export const PANELS_19: Record<string, Component> = {
  configmaps: ConfigMapExpandPanel,
  cronjobs: CronJobExpandPanel,
  customresourcedefinitions: CrdExpandPanel,
  daemonsets: DaemonSetExpandPanel,
  deployments: DeploymentExpandPanel,
  events: EventExpandPanel,
  horizontalpodautoscalers: HpaExpandPanel,
  ingresses: IngressExpandPanel,
  jobs: JobExpandPanel,
  networkpolicies: NetworkPolicyExpandPanel,
  nodes: NodeExpandPanel,
  persistentvolumeclaims: PvcExpandPanel,
  pods: PodExpandPanel,
  rolebindings: RoleBindingExpandPanel,
  roles: RoleExpandPanel,
  secrets: SecretExpandPanel,
  serviceaccounts: ServiceAccountExpandPanel,
  services: ServiceExpandPanel,
  statefulsets: StatefulSetExpandPanel,
};

/** 19 个资源名（按字母序，便于对拍）。 */
export const PANEL_RESOURCE_NAMES = Object.keys(PANELS_19).toSorted((a, b) =>
  a < b ? -1 : a > b ? 1 : 0,
);

export {
  ConfigMapExpandPanel,
  CrdExpandPanel,
  CronJobExpandPanel,
  DaemonSetExpandPanel,
  DeploymentExpandPanel,
  EventExpandPanel,
  HpaExpandPanel,
  IngressExpandPanel,
  JobExpandPanel,
  NetworkPolicyExpandPanel,
  NodeExpandPanel,
  PodExpandPanel,
  PvcExpandPanel,
  RoleBindingExpandPanel,
  RoleExpandPanel,
  SecretExpandPanel,
  ServiceAccountExpandPanel,
  ServiceExpandPanel,
  StatefulSetExpandPanel,
};
