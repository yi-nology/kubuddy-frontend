import type { Component } from 'vue';

import type { RouteRecordStringComponent } from '@kubuddy/types';

import type { MenuMeta, MenuNode } from '#/api/core/menu';

import { Square } from '@kubuddy/icons';

import {
  EpDataAnalysis,
  EpDownload,
  EpEdit,
  EpFirstAidKit,
  EpFolderOpened,
  EpHomeFilled,
  EpLock,
  EpMedal,
  EpMonitor,
  EpSetting,
  EpSetUp,
  EpShare,
  EpStar,
  EpTickets,
  EpUpload,
  EpUserOutline,
} from '#/components/epIcons';

/**
 * Element Plus 图标名 → **本地** Element Plus 实心图标组件（逐字取自 30895 DOM）。
 *
 * ⚠️ 历史坑：最早映射成 'lucide:chart-line' 字符串 ⇒ iconify 离线拉不到；
 * 之后改为本地 lucide 组件虽然零网络，但字形是 viewBox 24 的描边图标，
 * 与原版侧栏 1024 viewBox 的 EP 实心图标一眼不同（ISSUE-186）。
 * 现在直接用本地 epIcons 组件，形状与原版逐个 path 一致，仍零网络。
 */
const EL_ICON_MAP: Record<string, Component> = {
  ElIconDataAnalysis: EpDataAnalysis,
  ElIconDownload: EpDownload,
  ElIconEdit: EpEdit,
  ElIconFirstAidKit: EpFirstAidKit,
  ElIconFolderOpened: EpFolderOpened,
  ElIconHomeFilled: EpHomeFilled,
  ElIconLock: EpLock,
  ElIconMedal: EpMedal,
  ElIconMonitor: EpMonitor,
  ElIconSetUp: EpSetUp,
  ElIconSetting: EpSetting,
  ElIconShare: EpShare,
  ElIconStar: EpStar,
  ElIconTickets: EpTickets,
  ElIconUpload: EpUpload,
  ElIconUser: EpUserOutline,
};

/**
 * 已从 KuBuddy 原版 sprite 提取成 vben 自定义图标的 svgicon 名单（**只保留会被打包的**）。
 *
 * 原版 /svg/sprite.svg 共 63 个 symbol，但后端菜单（kubuddy/pkg/resources/menu/*.yaml，
 * 静态固定）**实际只引用 42 个** ⇒ 其余 21 个不可达。
 *
 * ⚠️ 名单必须与「实际打包进产物的 svg 文件」严格一致：
 * 白名单里有、产物里没有 ⇒ 菜单图标渲染成空白（假绿）；
 * 产物里有、白名单里没有 ⇒ 白白下载图标（死重量）。
 * 两边对账由 tools/kb_icon_registry_check.mjs 在构建前把关。
 * 未被打包的 21 个符号保留在 packages/icons/src/svg/icons-unused/ 备查。
 */
const KB_SVG_ICONS = new Set([
  'ai-change-plans',
  'c-role',
  'cluster-resource',
  'cm',
  'configMap',
  'crb',
  'crd',
  'cronjob',
  'custom-resource',
  'custom-user',
  'deploy',
  'ds',
  'ep',
  'gateway',
  'helm',
  'hpa',
  'ing',
  'job',
  'kubernetes',
  'limits',
  'menu_events',
  'namespace',
  'netpol',
  'nodes',
  'ns',
  'pod',
  'psp',
  'pv',
  'pvc',
  'quota',
  'rb',
  'role',
  'sa',
  'sc',
  'secret',
  'service',
  'Storage',
  'sts',
  'svc',
  'usergroup',
  'vol',
  'workload',
]);

/** 菜单图标解析：svgicon 优先（KuBuddy 专有图标），其次 Element Plus 图标名。 */
export function resolveMenuIcon(
  meta?: MenuMeta,
): Component | string | undefined {
  if (!meta) {
    return undefined;
  }
  if (meta.svgicon && KB_SVG_ICONS.has(meta.svgicon)) {
    return `svg:kb-${meta.svgicon}`;
  }
  if (meta.icon) {
    return EL_ICON_MAP[meta.icon] ?? Square;
  }
  if (meta.svgicon) {
    return Square;
  }
  return undefined;
}

/**
 * 组件路径解析：K8s 资源类路由统一落到「通用资源页」。
 *
 * 原版每个 K8s 资源有独立组件（/k8s/api/nodes/index …），
 * vben 化后收敛成一套 schema 驱动的通用页（list / detail / edit），
 * 覆盖 100+ 资源类型 ⇒ 菜单里所有 /k8s/** 组件都指到它。
 *
 * ⚠️ 非 /k8s/** 的业务页保持后端下发的 component 路径原样
 *    （页面文件路径必须与后端 component 一致，否则 vben 回落 404）。
 */
/**
 * 已实现页面的组件清单（views 目录的静态 glob）。
 *
 * ⚠️ 后端菜单里有一批 component 虽然以 /k8s/ 开头，但**不是 k8s 资源列表页**：
 *    Helm 面（/k8s/helm/**）、Pod 终端与日志（/k8s/api/pods/terminal/**）、资源全景图
 *    （/k8s/resourceMap/index）…… 若一律改写成通用资源页 ⇒ 语义错（helm 列表页会变成
 *    「资源表」）。⇒ 命中已实现页面时保持原 component 路径不变。
 */
const VIEW_GLOB = import.meta.glob('../views/**/*.vue');

function hasDedicatedPage(component: string): boolean {
  return Object.keys(VIEW_GLOB).includes(`../views${component}.vue`);
}

export function resolveComponentPath(component: string, path: string): string {
  if (!component.startsWith('/k8s/')) {
    return component;
  }
  // 已有专门实现页面 ⇒ 保持原路径（Helm / 终端 / 资源全景图等）
  if (hasDedicatedPage(component)) {
    return component;
  }
  // 后端 menu.go 为详情/编辑/新增子路由生成的组件末段固定是
  // view/index / edit/index / create/index；新增路由的 **path** 以资源名结尾
  // （没有 /create 后缀），只按 path 判断会落到列表页 ⇒ 先按组件末段判。
  if (component.endsWith('/view/index')) {
    return '/k8s/resource/detail';
  }
  if (component.endsWith('/create/index')) {
    return '/k8s/resource/create';
  }
  if (/\/edit(\/|$)/.test(path)) {
    return '/k8s/resource/edit';
  }
  // 可从编辑页创建（add 路由复用 edit/index）⇒ 同样落到创建页；
  // 真正的编辑详情路由 path 带 `/:name/edit`，已被上一条截走。
  if (component.endsWith('/edit/index')) {
    return '/k8s/resource/create';
  }
  if (/\/:name(\/|$)/.test(path)) {
    return '/k8s/resource/detail';
  }
  if (/\/(add|new|create)(\/|$)/.test(path)) {
    return '/k8s/resource/create';
  }
  return '/k8s/resource/index';
}

/** 收集整棵树里「带 component 的节点」的 path 集合。 */
function collectPagePaths(nodes: MenuNode[], acc = new Set<string>()) {
  for (const node of nodes ?? []) {
    if (node?.component) {
      acc.add(node.path);
    }
    if (node?.children?.length) {
      collectPagePaths(node.children, acc);
    }
  }
  return acc;
}

/**
 * KuBuddy 菜单树 → vben 路由记录（RouteRecordStringComponent）。
 *
 * vben 的 backend 权限模式期望的格式与 KuBuddy 菜单**几乎同构**
 * （path / name / component 字符串 / meta / children）⇒ 这里只做三处语义翻译：
 *
 * ① **同路径归并**（沿用旧前端的既定口径）：后端菜单里同一个 path 可能同时有
 *    「菜单分组」（无 component）与「页面」（有 component）两个节点
 *    （例：/k8s/api/nodes 既是「节点与运行时」分组，又是「节点」资源页）。
 *    vue-router 同路径先注册者胜 ⇒ 分组会遮蔽页面（实测：页面渲染成空白/404）。
 *    ⇒ 保留**带 component 的那个**，丢弃同路径的分组节点（其子页面挪到同级）。
 *
 * ② **页面节点的 children 拍平成同级**：vben 的 generateAccessible 会给
 *    「有 children 的路由」自动加 redirect = 第一个子路由，而 KuBuddy 的页面节点
 *    自己挂着详情/编辑子路由 ⇒ 访问列表页会被劫持到详情路由
 *    （实测 /k8s/api/nodes → /k8s/:clusterId/api/:version/nodes/:name）。
 *    后端菜单里这 59 个页面节点的 children **全部 isHide**（详情/编辑页），
 *    拍平后可见菜单结构不变 ⇒ 副作用为零。
 *
 * ③ **单可见子项的分组折叠**（B7，对齐原版侧栏）：只有一个可见子项的分组
 *    用该子项替换自己（分组路由不再注册）；隐藏子项同级保留以免丢详情/编辑路由。
 */
/**
 * 原版为整屏页（不套主布局）的站内路径。
 *
 * 资源全景图在原版 Kuboard 中是 fullscreen 路由（无左侧主菜单与顶部栏），
 * 画布占满整屏；后端菜单没有把它的 isFull 标成 true，这里按路径补齐。
 */
const FULLSCREEN_PATHS = new Set(['/k8s/resource-map']);

export function convertKubuddyMenu(
  nodes: MenuNode[] = [],
): RouteRecordStringComponent[] {
  const pagePaths = collectPagePaths(nodes);

  const convert = (list: MenuNode[]): RouteRecordStringComponent[] => {
    const out: RouteRecordStringComponent[] = [];

    for (const node of list) {
      // ⚠️ 后端菜单里**存在没有 name 的节点**（菜单分组、以及 /config/systemconfigs、
      // /config/license 这类页）。早前这里写的是 `if (!node?.path || !node?.name) continue;`
      // ⇒ 无名节点被**整棵跳过**（连它的 children 都不再递归），
      // 后果是 namespaced 类资源页（namespaces/limitranges/resourcequotas/serviceaccounts，
      // 它们挂在无名分组 `/k8s/api/namespaces` 下）与 config 页**根本没有注册路由** ⇒ 访问即 404。
      // ⇒ 现在只要求 path；name 缺失时按路径生成稳定名。
      if (!node?.path) continue;
      const routeName =
        node.name || `kb-${node.path.replaceAll(/[^a-zA-Z0-9]+/g, '-')}`;

      // ① 同路径归并：这个分组路径已有真正的页面 ⇒ 分组让位
      if (!node.component && pagePaths.has(node.path)) {
        if (node.children?.length) {
          out.push(...convert(node.children));
        }
        continue;
      }

      const meta = node.meta ?? {};
      const route: RouteRecordStringComponent = {
        meta: {
          activeMenu: meta.activeMenu,
          hideInBreadcrumb: meta.isHide === true,
          hideInMenu: meta.isHide === true,
          hideInTab: meta.isHide === true,
          icon: resolveMenuIcon(meta),
          keepAlive: meta.isKeepAlive === true,
          // isFull（原版语义：整屏页不套主布局）⇒ vben 的 noBasicLayout：
          // generateAccessible 见到 noBasicLayout 会把该路由作为**顶层路由**挂载，
          // 不进 BasicLayout（Pod 终端 / 日志页需要整屏高度）。
          noBasicLayout:
            meta.isFull === true ||
            FULLSCREEN_PATHS.has(node.path.replace(/\/+$/, '')),
          order: meta.level,
          title: meta.title ?? node.name,
          titleEn: meta.titleEn,
        },
        component: node.component ?? '',
        name: routeName,
        path: node.path,
      } as RouteRecordStringComponent;

      if (node.component) {
        route.component = resolveComponentPath(node.component, node.path);
        // 详情页的页签切换只改 query（kb-tab-name）⇒ RouterView 的 tab key 必须按
        // path 而非 fullPath，否则每次切页签都会销毁并重建整个详情页（重发全部请求）。
        if (route.component === '/k8s/resource/detail') {
          (route.meta as Record<string, any>).fullPathKey = false;
        }

        // ② 页面节点的 children 拍平成同级
        if (node.children?.length) {
          out.push(route, ...convert(node.children));
          continue;
        }
      } else if (node.children?.length) {
        const children = convert(node.children);
        const visible = children.filter((c) => c.meta?.hideInMenu !== true);
        const only = visible[0];
        if (visible.length === 1 && only) {
          // ③ 单可见子项的分组 ⇒ 用该子项替换自己（原版侧栏口径，B7）：
          //    「集群资源」(仅可见子项「集群 RBAC」) 顶层直接显示「集群 RBAC」，
          //    「节点与运行时」⇒「节点」，「定制资源」⇒「定制资源定义」。
          //    隐藏子项（详情/编辑路由）仍要注册，只是菜单里看不到 ⇒ 同级保留。
          //
          // ⚠️ 排序口径（2026-12-19）：vben 的 generateMenus 按 meta.order 升序
          // （sortTree 的 (a.order ?? 999) - (b.order ?? 999)）。子项后端 level=1，
          // 若原样上提，会被排到所有 level=0 顶层分组之后 ⇒ 侧栏「集群 RBAC」
          // 掉到最底部（原版与「配置与存储」相邻、在「定制资源」之前）。
          // ⇒ 上提时继承父分组的 level/order。
          only.meta = {
            ...only.meta,
            order: meta.level ?? only.meta?.order,
          } as RouteRecordStringComponent['meta'];
          out.push(
            only,
            ...children.filter((c) => c.meta?.hideInMenu === true),
          );
          continue;
        }
        // ④ **带路径参数的子路由必须排在最后**（2026-12-14 页面回归实测）：
        //    vben 的 generateAccessible 会给「有 children 的分组路由」自动加
        //    redirect = 第一个子路由。而 KuBuddy 的分组（如 /k8s/workload）前几个
        //    子路由恰恰是隐藏的参数页（/k8s/:clusterId/.../pods/:name/log、/exec）。
        //    redirect 到参数模板路径 ⇒ 浏览器把 ":clusterId" 当**字面量**段
        //    ⇒ 详情页拿到 clusterId=":clusterId" 去请求
        //    GET /api/cluster.kubuddy.cn/v4/cluster/:clusterId ⇒ 404，
        //    控制台还会多两条 404（实测 /k8s/workload 命中）。
        //    ⇒ 把参数路由沉到末尾，让自动 redirect 落在真实可访问的页面上。
        //    （旧前端 registerMenuRoutes 同口径：落点选取跳过带路径参数的子页。）
        const isParamRoute = (r: RouteRecordStringComponent) =>
          typeof r.path === 'string' && r.path.includes(':');
        route.children = [
          ...children.filter((c) => !isParamRoute(c)),
          ...children.filter((c) => isParamRoute(c)),
        ];
      }

      out.push(route);
    }

    return out;
  };

  const converted = convert(nodes);

  /**
   * 把 noBasicLayout 的整屏页从分组 children 里提为顶层路由。
   *
   * generateAccessible 只检查**顶层** route.meta.noBasicLayout；留在分组 children 里
   * 仍会套 BasicLayout（资源全景图挂在「运维与可观测」分组下，实测侧栏与顶栏都还在）。
   */
  const hoistFullscreen = (
    list: RouteRecordStringComponent[],
  ): {
    full: RouteRecordStringComponent[];
    stay: RouteRecordStringComponent[];
  } => {
    const stay: RouteRecordStringComponent[] = [];
    const full: RouteRecordStringComponent[] = [];
    for (const route of list) {
      // 整屏 + 隐藏（终端 / 日志）：提为顶层，避免被分组包裹；菜单里本来就看不到。
      // 整屏 + 可见（资源全景图）：保留在分组 children 里（原版在「运维与可观测」下），
      // 由 BasicLayout 检测 route.meta.noBasicLayout 后只渲染 <RouterView/> 实现整屏。
      if (
        route.meta?.noBasicLayout === true &&
        route.meta?.hideInMenu === true
      ) {
        full.push(route);
        continue;
      }
      if (route.children?.length) {
        const res = hoistFullscreen(route.children);
        route.children = res.stay;
        full.push(...res.full);
      }
      stay.push(route);
    }
    return { full, stay };
  };

  const { full, stay } = hoistFullscreen(converted);
  return [...stay, ...full];
}
