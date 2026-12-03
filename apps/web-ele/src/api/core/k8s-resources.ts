import { requestClient } from '#/api/request';

/**
 * 「禁用 K8s 资源」的三条端点（对应上游 K8sResourceController）。
 *
 * 上游真相源：
 *   - cn/kuboard/systemconfig/K8sResourceController.java
 *     （disableable / menu-tree / PUT disabled）；
 *   - 原版 bundle ConfigResourceDisable-D20yMS_c.js —— 页面用的是 **menu-tree**
 *     加 **PUT disabled** 这一对；disableable 在**原版前端只有 SDK 定义、
 *     没有任何页面调用**（全仓 dist 仅出现在 index-BKoGh5c-.js 的生成层），
 *     这里按「复刻要覆盖全部后端能力」接入，用来给页面提供可禁用/核心资源
 *     的原始对账数据；
 *   - 落库位置：ConfigMenu.disabledResources（系统配置 uid 见 CONFIG_MENU_UID）。
 *
 * 语义要点：
 *   - disabled 的键是 '<apiGroup>/<resource>'（core 组的 apiGroup 是空串，
 *     所以形如 '/pods'）；
 *   - PUT 是**整体替换**（不是增量），后端会把数组按 Java HashSet 桶序重排后落库；
 *   - 传核心资源（不可禁用）⇒ 422「包含核心资源（不可禁用）」；
 *     传未知键 ⇒ 422「包含未知资源」。
 */

/** 可禁用资源清单（disableable 响应）。 */
export interface DisableableResources {
  /** 全部资源数（含核心资源）。 */
  total?: number;
  /** 核心资源（不可禁用，没有 title/parentPath）。 */
  coreResources?: {
    apiGroup?: string;
    namespaced?: boolean;
    resource?: string;
  }[];
  /** 可禁用资源条数。 */
  disableableTotal?: number;
  /** 可禁用资源（带标题与菜单挂载路径）。 */
  resources?: {
    apiGroup?: string;
    disabled?: boolean;
    namespaced?: boolean;
    parentPath?: string;
    resource?: string;
    title?: string;
    titleEn?: string;
  }[];
}

/** 菜单树节点（menu-tree 响应）。 */
export interface ResourceMenuNode {
  /** 分类：K8S_RESOURCE / K8S_PARENT / NON_K8S。 */
  category?: string;
  children?: ResourceMenuNode[];
  coreResource?: boolean;
  disableable?: boolean;
  disabled?: boolean;
  hidden?: boolean;
  icon?: string;
  level?: number;
  name?: string;
  path: string;
  /** 落库用的键（'<apiGroup>/<resource>'）。 */
  resourceKey?: string;
  svgicon?: string;
  title?: string;
  titleEn?: string;
}

/** ConfigMenu 的系统配置 uid。 */
export const CONFIG_MENU_UID = '00000000200';

/** 可禁用资源清单（GET …/k8s-resources/disableable）。 */
export function getDisableableResources() {
  return requestClient.get<DisableableResources>(
    '/api/system-config.kubuddy.cn/v4/k8s-resources/disableable',
  );
}

/** 菜单树 + 禁用状态（GET …/k8s-resources/menu-tree）。 */
export function getResourceMenuTree() {
  return requestClient.get<ResourceMenuNode[]>(
    '/api/system-config.kubuddy.cn/v4/k8s-resources/menu-tree',
  );
}

/**
 * 保存禁用清单（PUT …/k8s-resources/disabled）。
 *
 * @param disabled '<apiGroup>/<resource>' 键的**全量**列表（不是增量）
 */
export function updateDisabledResources(disabled: string[]) {
  return requestClient.put<{ timestamp?: string; updated?: number }>(
    '/api/system-config.kubuddy.cn/v4/k8s-resources/disabled',
    { disabled },
  );
}
