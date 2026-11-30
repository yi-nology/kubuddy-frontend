# NOTICE

## 上游血统

KuBuddy 前端基于 **[vue-vben-admin](https://github.com/vbenjs/vue-vben-admin) 5.7.0** （MIT License）二次开发。

上游快照以**单个根提交**（`8f1b4e2`，2026-05-21，作者 Jin Mao）入库，因此本仓的历史**不包含**上游的完整提交历史 —— 上游是以压缩快照形式引入的，而非 fork 继承。

本仓的上游引入点：`8f1b4e240acd2951f2dc4153b728d8d279fd0769`。

## 改了什么

| 维度 | 上游 | KuBuddy |
| --- | --- | --- |
| 包命名空间 | `@vben/*`、`@vben-core/*` | `@kubuddy/*`、`@kubuddy-core/*` |
| 应用 | web-antd / web-naive / web-tdesign / playground / docs | 仅 `apps/web-ele` |
| 品牌 | Vben Admin | KuBuddy |
| 版本号 | 5.7.0（跟随上游） | 0.1.0（独立，tag 驱动） |
| 发布流水线 | changesets + release-drafter | tag 驱动 + 自研 CHANGELOG 生成 |
| 运行时外部 CDN | logo/avatar/PWA 图标走 unpkg | 全部本地化，运行时零外部依赖 |

## 刻意保留的上游痕迹

以下内容**不改**，原因是它们只存在于内部实现层，改动收益低于同步成本：

- 组件与类型符号：`VbenAdminLayout`、`VbenForm`、`VbenLayoutProps` 等；
- CSS 变量命名空间：`--vben-*`；
- DOM class 前缀：`vben-link`、`vben-dropdown` 等；
- 工具链目录名：`internal/lint-configs`、`packages/@core/*`。

> 判据：**对外可见的品牌面**必须归 KuBuddy；**内部实现符号**保留上游血统，以便日后与上游同步时冲突面最小。

## 许可

MIT，见 [LICENSE](./LICENSE)。上游版权声明保留在 LICENSE 头部。
