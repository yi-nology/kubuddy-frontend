# Changelog

本文件由 `pnpm run gen:changelog` 自动生成，请勿手工编辑。版本号真相源是 git tag：发 `vX.Y.Z` tag 后重新生成。

## v0.3.1

### 杂项

- **release** · 前端版本号同步到 0.3.1（39 个 package.json 对齐版本门禁）

### 修复

- **lint** · 修 CI 门禁红——lint 四个面全绿 + CodeMirror 依赖 catalog 化
- **resource** · 每页条数回退为 10 —— 原版实测就是 10，此前改成 20 是误判
- **resource** · 列表每页条数对齐原版 20（常量误为 10，同页只渲染 10 行）

### 文档

- **comments** · 注释里指向服务端的路径随仓名改为 kubuddy-service
- **changelog** · 生成 v0.3.0 段

> 发布日期：2026-12-06

## v0.3.0

### 杂项

- **release** · 前端版本号同步到 0.3.0（39 个 package.json 对齐版本门禁）
- **release** · 前端版本号同步到 0.2.1

### 修复

- **relation** · Deployment 锚点列内次序对齐原版（PVC 在 ReplicaSet 之上）
- **relation** · Service 锚点按原版整列补齐历史 ReplicaSet（按归属过滤）
- **resource-map** · 修正 ELK 摊平丢顶层散节点（关系图恢复正式布局）
- **detail** · 删除成功后只提示一次（弹窗已提示，页面不再重复）
- **resource-map** · 默认分组不再写进 URL（差异 F，对齐原版四个键）
- **resource** · 缓存状态面板与 namespaced 兜底口径对齐原版（差异 D/E）
- **resource** · 缓存族请求参数与空列表分页对齐原版
- **@kubuddy/web-ele** · 资源列表页按原版口径排序（orderBy=name）
- **@kubuddy/web-ele** · 资源列表页取数在飞去重，避免同一份大包被并发拉 2–3 次
- **tools** · 门禁的标签扫描只取 <template> 块
- **tools** · 门禁的标签扫描限定在 .vue 模板，避免 .ts 字符串误报
- **web-ele** · 补齐 Element Plus 按需样式缺口并接线门禁，健康页视觉度量与原版对齐

### 新增

- **relation** · 关系图深度口径按原版复刻（默认 3 / 这五类 4、范围 1–5、记忆 + 提示条）
- **relation** · 复刻原版 relations 取数与深度语义（同 Pod 深度 2 由 19 收敛到 7）
- **relation** · 关系图节点布局改用原版口径（跳数分列 + 固定网格），放弃 ELK
- **detail** · 关联资源改为关系图 + YAML 页签换成 CodeMirror 只读编辑器
- **detail** · 详情页对齐原版三态视图 + 删除弹窗；资源图 URL 键名对齐 group/node/status\n\n详情页（apps/web-ele/src/views/k8s/resource/detail.vue 重写）：\n- 面包屑 容器组 / 容器组详情（原版 .el-breadcrumb + span.breadcrumb-title）\n- 三态切换改成按钮组（原版激活 el-button--primary、未激活 --default is-plain），\n  状态落在 URL 参数 kb-tab-name=detail|yaml|relation，非法值回落 detail\n- 身份块字段与原版同序同标签：集群 / 名称空间 / 名称 / 创建时间（相对时间）/ 类型\n- 容器组专属块：所在节点 / 容器组IP / 状态 / 重启策略\n- 结构化区块：容器（含初始化/临时）、状态条件、存储卷\n- 归属链接逐层上溯到最顶层（Pod 显示「查看归属的 deployments X」而不是 replicasets），\n  关联资源页签展示完整归属链 + 选择器命中的容器组 + 所在节点\n- YAML 只读视图（yaml stringify，缩进 2），对应原版 js-yaml dump\n- 事件区块按原版放在身份块下方，四列「原因 / 时间 / 次数 / 信息」，\n  空态文案「没有与 <name> 关联的事件」\n\n删除入口（components/DeleteK8sObjectDialog.vue）：\n- 字段口径照原版 HandleDeleteDialog：Api Version / Resource / 所属集群ID /\n  所属集群名称 / 所属名称空间 / 对象名称 / 请输入对象名称 / GracePeriod / 波及策略\n- 二次确认输入对象名；GracePeriod =0 显示 N/A，>0 显示「秒」；波及策略可清空\n- DeleteOptions 走 **query**（原版 params = {...params, propagationPolicy, gracePeriodSeconds}），\n  新增 api/core/k8s.ts 的 k8sDeleteObjectPath\n\n资源图 URL（差异 G，原版 index-BaWU9BgG.js 的 l() 实证）：\n- 写 group（仅非默认分组）/ node / status，不再写 groupBy / selectedNodeId（读侧仍兼容旧链接）\n\n单测：detailHelpers.test.ts 30 条（路由反解、页签、YAML、结构化区块、\n归属链、事件 fieldSelector、删除参数），vue-tsc 干净
- **resource** · 表单化创建页与复制对象对话框入仓
- 列表取数按原版分成两族并对齐各自口径
- 范围（scope）交互深度复刻并对齐原版行为
- **@kubuddy/web-ele** · 补齐集群导入、YAML 高亮与系统配置字段编辑等前端能力
- **styles** · 移植原版 --kb-* 基线中的度量规则（表格三档 / 控件高度 / 空态内边距）
- **@kubuddy/web-ele** · 健康页补容器文件传输自检面板
- **@kubuddy/web-ele** · 资源全景图分组可折叠，对齐上游 collapsed 语义
- **@kubuddy/web-ele** · 资源列表导入作用域树与检索列，样式按仓库规范重排
- **@kubuddy/web-ele** · 集群列表/详情补能力面板，Addon 市场页增强
- **@kubuddy/web-ele** · 健康与系统配置页接入请求体量/资源禁用面板
- **@kubuddy/web-ele** · 首页改版为 Kb* 组件族并补集群问题面板
- **@kubuddy/web-ele** · 补 OIDC 回调与诊断/能力/资源三类 api/core 接口
- **@kubuddy/web-ele** · Pod/Service 详情页接线容器文件与端口代理
- **@kubuddy/web-ele** · Pod 容器文件对话框（下载/上传）落地
- **@kubuddy/web-ele** · 资源全景图深链对齐原版并修点击打断重建
- **@kubuddy/web-ele** · 引入 elkjs 复合布局模块并补齐 lockfile
- **@kubuddy/web-ele** · 品牌配置入口（anonymous/branding）落地登录页与标题
- **@kubuddy/web-ele** · 补齐 ⑦ 诊断动作与反向代理探测入口
- **@kubuddy/web-ele** · 补 ISSUE-127 两处入口（作用域绑定 + 节点选择）
- **@kubuddy/web-ele** · 补齐 ISSUE-122 ⑨ 密钥与账号的 9 条入口
- **@kubuddy/web-ele** · 补齐通用资源页支撑的 7 条 cluster-cache 端点
- **@kubuddy/web-ele** · 补上 OIDC 的配置面（ConfigLogin 编辑 + 回调地址展示）
- 补齐 ISSUE-122 五组前端入口（①②③④⑥）

### 构建

- **deps** · bump unplugin-vue from 7.2.0 to 8.0.1 (#8)
- **deps** · bump dotenv from 17.4.2 to 18.0.10 (#7)
- **deps** · bump stylelint-config-recommended from 18.0.0 to 19.1.0 (#6)
- **deps** · bump chalk from 5.6.2 to 6.0.1 (#5)
- **deps** · bump actions/checkout from 6 to 7 (#3)
- **deps** · bump actions/upload-artifact from 4 to 7 (#2)
- **deps** · bump github/codeql-action from 3 to 4 (#1)
- **deps** · bump unplugin-vue from 7.2.0 to 8.0.1
- **deps** · bump dotenv from 17.4.2 to 18.0.10
- **deps** · bump stylelint-config-recommended from 18.0.0 to 19.1.0
- **deps** · bump chalk from 5.6.2 to 6.0.1
- **deps** · bump actions/checkout from 6 to 7
- **deps** · bump actions/upload-artifact from 4 to 7
- **deps** · bump github/codeql-action from 3 to 4

### 重构

- **project** · 内部命名从 kuboard 收敛到 kubuddy（契约取值与上游事实不动）

> 发布日期：2026-12-06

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
