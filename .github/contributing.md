# 贡献指南

感谢参与 KuBuddy。

## 环境

| 依赖    | 版本                            |
| ------- | ------------------------------- |
| Node.js | `.node-version`（22.x）         |
| pnpm    | `packageManager` 字段声明的版本 |

```bash
corepack enable
pnpm install
pnpm dev:ele
```

## 提交前的门禁

```bash
pnpm lint          # oxlint + oxfmt + stylelint
pnpm check:type    # vue-tsc 全量类型检查
pnpm run build:ele # 生产构建
pnpm run check:version  # 版本号一致性
```

四个门禁全绿才能提交。pre-commit 钩子会自动跑其中一部分。

## 提交信息

遵循 [Conventional Commits](https://www.conventionalcommits.org/)：

```
feat(@kubuddy/web-ele): 新增集群导入向导
fix(@kubuddy/request): 修复列表分页 total 丢失
chore(deploy): 更新 k8s 清单镜像 tag
```

scope 用工作区包名（`@kubuddy/web-ele`、`@kubuddy-core/shared` …），允许值由 `internal/lint-configs/commitlint-config` 从工作区动态推导。

## 版本号

版本号由 **tag 决定**，不在提交里手改。发布流程：

```bash
# 1. 把所有 package.json 的 version 改成同一个值
pnpm run check:version        # 校验一致性

# 2. 提交这次版本号变更
git commit -am "chore(project): bump to v0.2.0"

# 3. 打 tag，生成 CHANGELOG，并把它并入本次提交
#    （CHANGELOG 是 tag 的纯函数，所以必须先有 tag 才有该版本的条目；
#      amend 不改提交信息 ⇒ 重新生成的内容不变 ⇒ tag 可以安全重定位到 amend 后的提交）
git tag v0.2.0
pnpm run gen:changelog
git add CHANGELOG.md
git commit --amend --no-edit
git tag -f v0.2.0

# 4. 推
git push origin main --follow-tags
```

`pnpm run gen:changelog --check` 校验已提交的 CHANGELOG 与 tag 一致；不一致时 CI 会红。

## 上游血统

本仓基于 [vue-vben-admin](https://github.com/vbenjs/vue-vben-admin) 5.7.0（MIT）。内部包命名空间已从 `@vben/*` 迁到 `@kubuddy/*`，但组件符号（`Vben*`）与 CSS 变量命名空间（`--vben-*`）保留上游原样，以降低与上游同步的成本。详见仓库根的 `NOTICE.md`。
