# Changelog

本文件由 `pnpm run gen:changelog` 自动生成，请勿手工编辑。版本号真相源是 git tag：发 `vX.Y.Z` tag 后重新生成。

## v0.1.2

### 杂项

- **project** · bump to v0.1.2

> 发布日期：2026-12-01

## v0.1.1

### 杂项

- **project** · bump to v0.1.1

### 文档

- **project** · README 版本语义表述对齐新口径（上游基线改由发布元数据承载）
- **@kubuddy/web-ele** · 登录页注释澄清「底部链接」指向本站而非上游

### 修复

- **project** · 修站点链接 /kubuddy/kubuddy/ 404，登录页门禁断言对齐品牌

### 重构

- **project** · 站点地址随仓库改名切到 yi-nology.github.io/kubuddy/

### 持续集成

- **project** · CodeQL 补 security-events 权限（否则 SARIF 上传被拒判红）

> 发布日期：2026-12-01

## v0.1.0

### 重构

- **project** · KuBuddy 品牌重塑与独立发版链路
- **workflow** · 优化发布工作流配置

### 新增

- **@vben/web-ele** · 品牌改 KuBuddy，API 路径切 kubuddy.cn
- **@vben/web-ele** · 新增流式通道深度探针（正控+负控+鲁棒性）
- **@vben/web-ele** · KuBuddy vben 重写前端入库 + 修复流式端口推导

> 发布日期：2026-12-01
