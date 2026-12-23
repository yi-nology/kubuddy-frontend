<div align="center">

# KuBuddy 前端

**KuBuddy** 是 Kubernetes 多集群管控平台的 Web 控制台。

本仓是 KuBuddy 的前端工程：Vue 3 + Vite + TypeScript + Element Plus，对接 [kubuddy-service](https://github.com/yi-nology/kubuddy-service) 的路由、菜单与资源模型。

[官网与文档](https://yi-nology.github.io/kubuddy/) · [版本发布记录](https://yi-nology.github.io/kubuddy/changelog/) · [服务端仓库](https://github.com/yi-nology/kubuddy-service)

</div>

## 这是什么

| 仓 | 内容 |
| --- | --- |
| [yi-nology/kubuddy-service](https://github.com/yi-nology/kubuddy-service) | Go 服务端（Hertz），菜单/路由下发、集群接入、资源模型 |
| **yi-nology/kubuddy-frontend**（本仓） | 控制台前端 |
| [yi-nology/kubuddy](https://github.com/yi-nology/kubuddy) | 官网 · 文档 · 版本页 · K8s 部署清单 |

服务端、控制台和官网使用相同的发布标签。当前版本见[版本发布记录](https://yi-nology.github.io/kubuddy/changelog/)。

## 快速开始

```bash
corepack enable
pnpm install
pnpm dev:ele            # http://localhost:5666
```

环境要求：Node `.node-version`（22.x）、pnpm `packageManager` 声明的版本。

## 目录结构

```
apps/web-ele/        控制台应用（唯一交付的应用）
packages/@core/      基础层（设计系统、UI 套件、偏好）
packages/effects/    业务效果层（布局、请求、插件、通用 UI）
packages/            通用能力（stores / locales / types / utils …）
internal/            构建与规范配置（vite / eslint / tsconfig / tailwind）
scripts/             仓内工具（vsh、turbo-run）与版本脚本
```

## 门禁

提交前本地跑通这四条：

```bash
pnpm lint              # oxlint + oxfmt + stylelint
pnpm check:type        # vue-tsc 全量类型检查
pnpm run build:ele     # 生产构建
pnpm run check:version # 版本号一致性（tag ↔ package.json ↔ CHANGELOG）
```

CI（`.github/workflows/ci.yml`）跑的就是这四条 + 单元测试。

## 版本与发布

**版本号只有一个真相源：git tag。**

```bash
# 1. 把所有 package.json 的 version 改成同一个值
# 2. 校验
pnpm run check:version
# 3. 生成 CHANGELOG（从 tag + Conventional Commits 推导）
pnpm run gen:changelog
# 4. 打 tag 触发发布
git tag v0.2.0 && git push origin v0.2.0
```

发 tag 后 `.github/workflows/release.yml` 会构建、校验版本一致性、并创建 GitHub Release。

产品版本号在登录页右上角与「关于」页可见。**上游 Kuboard v4 基线版本**（`v4.3.3.0`）是本版对齐的上游发布，属发布元数据 —— 官网版本页的「上游基线」字段与版本清单 `data/releases.json` 的 `upstreamBaseline` 承载它，服务端接口**不再**下发（对外只报产品版本），两者语义分离、互不混淆。

## 上游血统

基于 [vue-vben-admin](https://github.com/vbenjs/vue-vben-admin) 5.7.0（MIT）二次开发。命名空间、发布流水线、构建元数据注入均已重写为 KuBuddy 口径；内部组件符号保留上游原样。详见 [NOTICE.md](./NOTICE.md)。

## 许可

MIT，见 [LICENSE](./LICENSE)。
