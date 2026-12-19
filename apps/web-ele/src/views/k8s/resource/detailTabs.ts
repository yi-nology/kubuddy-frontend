/**
 * 资源详情页的「上下文条」（原版 `tool-bar-lf__context`）状态。
 *
 * 原版实测（43，30895，Deployment / Pod / StatefulSet / ConfigMap / Node 详情）：
 *   顶栏（header）面包屑右侧依次是
 *     「集群名称 k3s43 / 名称空间 alert-platform / 部署详情 alert-platform-api」
 *     ＋ 按钮组「详情 / 网络 / YAML / 关联资源」。
 *   页面正文里**没有**这排按钮。复刻曾把它画在正文里（`.view-switch`），
 *   位置与原版不同 ⇒ 这里改为顶栏插槽（layouts/basic.vue 的 header-left-3）渲染。
 */
import { reactive } from 'vue';

export interface DetailCrumbSegment {
  key: string;
  value: string;
}

export interface DetailTabItem {
  label: string;
  name: string;
}

interface DetailTabsState {
  active: string;
  crumb: DetailCrumbSegment[];
  /** 详情页面包屑首段（资源列表名，如「容器组」）与回列表的路径。 */
  listPath: string;
  resourceLabel: string;
  switchTab: (name: string) => void;
  tabs: DetailTabItem[];
  visible: boolean;
}

export const detailTabsState = reactive<DetailTabsState>({
  active: '',
  crumb: [],
  listPath: '',
  resourceLabel: '',
  switchTab: () => undefined,
  tabs: [],
  visible: false,
});

/** 进入详情页时登记（由 detail.vue 调用）。 */
export function showDetailTabs(payload: {
  active: string;
  crumb: DetailCrumbSegment[];
  listPath: string;
  resourceLabel: string;
  switchTab: (name: string) => void;
  tabs: DetailTabItem[];
}): void {
  detailTabsState.active = payload.active;
  detailTabsState.crumb = payload.crumb;
  detailTabsState.listPath = payload.listPath;
  detailTabsState.resourceLabel = payload.resourceLabel;
  detailTabsState.switchTab = payload.switchTab;
  detailTabsState.tabs = payload.tabs;
  detailTabsState.visible = true;
}

/** 离开详情页时清空。 */
export function hideDetailTabs(): void {
  detailTabsState.visible = false;
  detailTabsState.tabs = [];
  detailTabsState.crumb = [];
  detailTabsState.listPath = '';
  detailTabsState.resourceLabel = '';
  detailTabsState.active = '';
  detailTabsState.switchTab = () => undefined;
}
