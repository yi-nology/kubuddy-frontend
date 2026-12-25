# Changelog

本文件由 `pnpm run gen:changelog` 自动生成，请勿手工编辑。版本号真相源是 git tag：发 `vX.Y.Z` tag 后重新生成。

## v0.5.3

### 杂项

- **project** · 发布 v0.5.3 并同步 39 个工作区包的版本
- **deps** · bump the non-breaking-changes group across 1 directory with 13 updates
- **deps** · bump js-yaml from 4.3.3 to 5.6.1

> 发布日期：2026-12-25

## v0.5.2

### 杂项

- **project** · 发布 v0.5.2 并同步 39 个工作区包的版本

> 发布日期：2026-12-25

## v0.5.1

### 杂项

- **project** · 发布 v0.5.1 并同步 39 个工作区包的版本

### 修复

- **@kubuddy/web-ele** · detailHelpers 正则字面量加 cspell 忽略词，消除 CI cspell 失败
- **@kubuddy/web-ele** · 审计修复：集群配置/导入导出、用户组角色、Helm 与全局搜索
- **@kubuddy/web-ele** · 审计修复：审计策略规则模型、系统配置字段与配置备份
- **@kubuddy/web-ele** · 审计修复：k8s 资源列表/详情/副本/刷新与 Pod 终端日志
- **@kubuddy/web-ele** · 审计修复：登录 MFA 绑定跳转、登出回跳与登录页重置

### 新增

- **ui** · 审计事件页会话视图用户 ID 改为原版双下拉
- **ui** · 审计事件页 /audit/event 视觉规格对齐原版
- **ui** · 个人中心 /profile 视觉规格对齐原版

> 发布日期：2026-12-25

## v0.5.0

### 杂项

- **project** · 发布 v0.5.0 并同步 39 个工作区包的版本
- **project** · 工作区 39 个 package.json 抬到 0.3.19（修复版本锁轨门禁）

### 修复

- **ui** · 平台健康诊断页视觉规格对齐原版

> 发布日期：2026-12-24

## v0.3.18

### 杂项

- **project** · 发布 v0.3.18 并同步工作区版本
- **project** · 图标库从 lucide-vue-next 迁移到 @lucide/vue
- **project** · 消除 unicorn 自动修复引入的两条 oxlint 告警
- **project** · 升级 eslint-plugin-unicorn 到 v81 并收敛规则、修复违规
- **project** · 全量升级前端 catalog 依赖并适配 execa 10 / vitest 5 / sass 2
- **deps** · bump the non-breaking-changes group across 1 directory with 19 updates
- **deps** · bump happy-dom from 20.9.0 to 21.0.4
- **deps** · bump @types/node from 25.9.1 to 26.6.12
- **tools** · oxfmt 格式化 ISSUE-166 探针
- **tools** · 新增 ISSUE-166 取证探针（cluster-cache 原文 / direct 原文 / 触发全量重同步）
- **@kubuddy/web-ele** · 删除 34 个零引用导出符号及连带类型
- **@kubuddy/web-ele** · 删除 3 个零引用残留页面
- **@kubuddy/web-ele** · 删除 3 个零引用的 views 下组件
- **deps** · bump eslint-plugin-unicorn from 64.0.0 to 80.0.0
- **deps** · bump eslint-plugin-command from 3.5.2 to 4.0.0

### 修复

- **@kubuddy/web-ele** · 修正多集群资源操作、登录回跳与 Helm 会话跟踪
- **@kubuddy/web-ele** · 主题设置色点拆出静态 class 属性，修复 eslint vue/prefer-separate-static-class
- **ui** · 主题设置抽屉暗色阴影/色板边框/色点描边/accent 色点对齐原版
- **ui** · 全局搜索弹窗暗色主题与 ⌘K 徽标/范围条对齐原版
- **ui** · 列表页 is-link 链接按钮配色与字重对齐原版
- **layout** · 顶栏按钮图标尺寸与悬停/暗色配色对齐原版
- **layout** · 暗色侧栏/折叠态与侧栏多余按钮对齐原版
- **layout** · 侧栏菜单悬停配色/图标缩放与子列表间距对齐原版
- **layout** · 侧栏子菜单展开箭头/右内距/标题省略对齐原版（EP ArrowDown 12×12）
- **layout** · 无图标子菜单分组不再渲染默认列表图标（CRD 分组行对齐原版）
- **layout** · 侧栏菜单 Element Plus 图标形状对齐原版（16 项 EP 实心 path）
- **lint** · cspell 词表补 kbpub/Consolas/Menlo/Btuz
- **k8s** · 版本过滤提示条按原版 pods-notice 重做（含「没有读取到容器组」空态说明）
- **k8s** · StatefulSet 右栏版本过滤条「仅显示版本 #xxxxxx 的容器组 | 显示全部」对齐原版
- **k8s** · 发布版本面板默认选中当前版本（事件区恢复显示）、去掉 notice 图标
- **lint** · cspell 词表补 KHWUX/TMYF（原版产物文件名哈希 token）
- **detail** · 事件表头改原版 primary 底/白字，空态与详情圆角对齐原版 CSS
- **detail** · 发布版本内嵌事件区接真实事件 + 点版本行切换 + 全部/仅看告警/详情展开（ISSUE-182）
- **popper** · 全局 Element Plus 弹层圆角/边框/box-sizing 对齐原版（ISSUE-181）
- **sidebar** · 侧栏品牌区/菜单项/子项/激活态对齐原版（ISSUE-180）
- **header** · 侧栏菜单顺序/资源全景图归属 + 全局搜索首次引导浮层（ISSUE-178）
- **ci** · cspell 词表补 passwrod —— 主干 CI Lint 面拉绿
- **auth** · 重置密码加确认框（对齐原版二次确认）+ 角色描述改必填单行；记档全景图组标题悬停提示取舍
- **auth-list** · 对齐原版三个权限页表格——表头底色/文字色 13px 600、行底色与 44px 行高、users 页展开列在勾选列之前
- **ci** · cspell 收口 mult/kuboardkb —— 主干 CI Lint 面拉绿
- **login** · 对齐原版登录页外壳——左右架构全景 6 张卡 + 连接线、卡片 520/44-40-36/16px、EP 图标、右上工具条三态主题、深色、600px 断点
- **resource-map** · 去掉节点 SVG <title> 子节点（消除 Service 节点文字前缀重复）；OIDC 静默续期后写 tokenRefreshTime
- **ci** · cspell 词表补 IPIP/kcbc/qcgc —— 主干 CI Lint 面拉绿
- **resource-detail** · 页签栏移至顶栏上下文条 + Pod 容器卡片 + 发布版本内嵌事件 + ConfigMap/Secret 条目区 + 双侧抽样修正
- **ci** · cspell 词表补 chartrepo（详情页注释里的测试 Pod 名）—— 主干 CI Lint 面拉绿
- **resource-detail** · 对齐原版详情页剩余差异（发布版本区/状态条件/去掉原版无的按钮块与块）
- **resource-detail** · Service 后端地址容器组只认 targetRef.kind=Pod（kubelet 指向 Node 显示 -）
- **layout** · 对齐原版视口固定高度/响应式页脚与侧栏断点/首页盒模型
- **theme** · 深色主题对齐原版（令牌/表格/创建页/资源全景图/登录页）
- **resource-detail** · objectYaml 剔除 status/managedFields 对齐原版 YAML 视图
- **resource-map** · 节点悬停 title/aria-label 对齐原版（Kind / namespace）
- **resource-map** · ISSUE-169 命名空间筛选下推 cluster-cache（含集群级资源），去掉集群级逆向补偿/直连兜底
- **resource-map** · ISSUE-170 详情抽屉 YAML 不再前端重排键序（后端已按原版 Java HashMap 迭代序输出）
- **resource-map** · 抽屉「复制」YAML 文本改用 js-yaml 默认 dump 对齐原版（ISSUE-167）
- **other** · 资源全景图抽屉 YAML 复制按钮对齐原版（ISSUE-165）
- **other** · 资源全景图详情抽屉 YAML 键序对齐原版 Java HashMap 桶序（ISSUE-163）
- **ci** · cspell 词表补 lezer（新增 yamlThemes.ts 引入 @lezer/highlight）
- **other** · 资源全景图适应屏幕对齐原版 fitView 包围盒口径
- **other** · 补齐资源列表页深度测试问题（筛选条图标 / 行内提示 / 筛选间距 / CR 文档链接）
- **other** · 资源列表页对齐原版（布局 / 范围树 / 筛选 / 表格 / 分页）
- **other** · 资源全景图对齐原版（缩略图外框 / YAML 主题 / Node Shell 右键）
- **other** · 资源全景图跟原版对齐（悬停速览 / 分组口径 / 相关页方向 / 编辑入口 / 小地图遮罩）
- **other** · 资源全景图详情抽屉对齐原版 DetailsDrawer（元数据/状态/YAML/相关）

### 新增

- **k8s** · StatefulSet 版本详情抽屉（RevisionDetailDrawer，420px rtl）对齐 v4.3.7.3（ISSUE-185 残留）
- **k8s** · 工作负载详情「发布版本」面板按 v4.3.7.3 三态分栏重写（ISSUE-185）
- **api** · 对齐原版全局 HTTP 错误提示层（uv/ra/DB/zxe）+ 局部认领防双弹
- **resource** · #741 就绪列按发布阶段四色标签 + 悬浮提示（ISSUE-179）
- **header** · 顶栏/全局搜索/头像菜单/控件尺寸对齐原版 v4.3.7.3（ISSUE-176）
- **v4.3.7.2 对齐** · 403 结构化权限提示 warning toast + 登录失败分级内联提示（原版槽位 / 文案逐字）
- **resource-list** · 筛选/每页条数写地址栏（name/createTime/pageSize）+ 深链回填，对齐原版实测
- **resource-detail** · Prometheus 折线图按原版 canvas 重绘 + 节点清空节点(排空节点)对话框与驱逐流程
- **resource-detail** · 节点详情五块与头部按钮 + StatefulSet 版本视图卡 + DaemonSet/Job pods-root 容器组卡 + CronJob 任务区 + Ingress 详情
- **resource-detail** · Service 详情补齐概览卡/端口表/后端地址三块
- **theme** · 顶部主题设置抽屉对齐原版（调色板/自定义主色/暗色模式/重置/界面开关/页脚）
- **@kubuddy/web-ele** · 补充资源全景图抽屉状态摘要模块与单测

### 测试

- **other** · 新增 fitMetrics 单测与适应屏幕 A/B 探针
- **other** · 新增资源全景图悬停速览与分组框 A/B 探针；抽屉探针支持自定义 sources/relCats
- **other** · 新增资源全景图详情抽屉 A/B 探针（按名字点同一个节点，逐页签采头部/尺寸/文本/控件）

> 发布日期：2026-12-23

## v0.3.16

### 文档

- **project** · 生成 v0.3.16 段
- **changelog** · 生成 v0.3.1 段

### 修复

- **lint** · 词表补 UAVF（原版产物 chunk 名 hash）—— 主干 Spellcheck 面拉绿
- **lint** · 测试标题改为小写开头——主干 CI Lint 面拉绿
- **other** · 集群导入编辑页时区选择器改用原版 KbTimeZonePicker
- **other** · 采集器归一节点页工具栏资源占用指标口径
- **other** · 对拍采集器支持 namespace 作用域与 vxe 固定右列动作
- **other** · ConfigMap 列表大小列对齐原版 UTF-8 字节与 1024 进制
- **other** · 对齐 auth 列表弹性列最小宽与用户页列宽
- **other** · 角色列表更新时间列按原版宽度预算自适应显隐
- **dev** · 门禁/eslint/vitest 不再扫 .worktrees/（本地三处误报）
- **@kubuddy/web-ele** · 失联集群不再预载名称空间 —— 列表页没了无谓的 401
- **@kubuddy/web-ele** · 修 43 环境页面回归暴露的两处缺陷
- **@kubuddy/web-ele** · 非专属资源的导出 CSV 改回原版的前端拼档 —— 修现网导出 400
- **@kubuddy/web-ele** · 四处原版对拍差异（r16：排序链、auth 更新时间列、筛选收起、导出标签） (#37)
- **@kubuddy/web-ele** · 非专属资源的导出列按原版口径推导 —— 表格列 + 跳过取不到值的列
- **cspell** · 词表补 Cdudr（原版产物 chunk 名 hash）—— 主干 Spellcheck 面拉绿
- **@kubuddy/web-ele** · 对齐原版 CSV 导出入口 —— 按钮三要素 + 服务端两档锁定 + 非专属资源用表格列
- **@kubuddy/web-ele** · 补原版「自适应列」—— 工作负载镜像/策略、RBAC 操作范围
- **@kubuddy/web-ele** · 范围卡树单集群时不渲染集群父节点 —— 对齐原版（台账差异 6）
- **@kubuddy/web-ele** · 补回表单标签全角冒号 —— 纠正族0 §3.5.1 的误判回归
- **@kubuddy/web-ele** · helm Release 列表补表头三圆钮 + 列设置抽屉，筛选区对齐原版
- **@kubuddy/web-ele** · helm Release 列表补页面标题行 / 展开钮 / 表头右侧搜索钮
- **@kubuddy/web-ele** · helm 两页的入口按钮位置对齐原版
- **@kubuddy/web-ele** · 账号列表入口条对齐原版 —— 入口进表格卡片 + 补「仅看不可用」开关
- **@kubuddy/web-ele** · 审计事件页补「列设置」弹窗 —— 对齐原版的列名/显示/排序三段结构
- **@kubuddy/web-ele** · 导出 CSV 对话框按原版重做 —— 四档范围 + 导出列名逐字对齐
- **@kubuddy/web-ele** · ?clusterId= 的范围派生对齐原版 —— 不再擅自放大成「全命名空间」
- **@kubuddy/web-ele** · 范围卡样式修复 —— 22 条规则带失效的 [data-v-*] 选择器导致分段控件裸奔
- **@kubuddy/web-ele** · 账号权限族交互对齐原版 —— 编辑改抽屉 / 补只读行 / 时间按原版口径渲染
- **@kubuddy/web-ele** · 弹窗标签与按钮文案对齐原版 —— 修全站性差异（标签冒号 / 按钮空格 / 主按钮用词 / ID 标签）
- **@kubuddy/web-ele** · 闭环剩余 6 项页面差异（原版取证）
- **@kubuddy/layouts** · 语言钮改原版 Language 组件形态（纯图标 + 下拉置灰当前项）
- **web-ele** · 配置备份导入支持 YAML（对齐原版 Oe）—— 修「导出 YAML 无法导入」断环 + 补 r12 现网交互实测
- **web-ele** · r12 对齐 backup 页 140px 表单/alert 与 modify-version 名称列排序 —— 两页复采差异清零；探针补 push 超时
- **@kubuddy/web-ele** · 资源全景图 graphSize 改回原版递归口径 —— 大图不再误显「全部展开」
- **web-ele** · r11 现网复采对齐 4 处确凿差异 —— helm 恒不渲染分页器 + 去掉「仓库管理」+ audit 请求编号改 el-link + events 关联对象改 tag+可点 link
- **@kubuddy-core/form-ui** · 自研 vee-validate 的 zod typed schema 适配层
- **release** · 发布 tag 必须存在且指向本次提交、不得覆盖既有 Release
- **web-ele** · 版本比较纯函数拆到零依赖模块 —— 修 CI 的 element-plus CSS 加载失败
- **web-ele** · 资源全景图 —— graphSize 口径改「渲染后的图」+ 工具条两段结构
- **web-ele** · 资源全景图空态对齐原版五种分支 + 跨实现语义探针
- **@kubuddy-core/form-ui** · zod schema 判断兼容 zod3/zod4 并补单测
- **@kubuddy/web-ele** · 顶栏高度对齐原版 56px + 目标集群拒绝型 403 收敛成静默
- **@kubuddy/web-ele** · 范围树失败集只记一次，不再承诺不可达的展开重试
- **@kubuddy/web-ele** · 集群代理失败收敛成静默 —— 不再刷控制台 error
- **@kubuddy/web-ele** · 顶部导航对齐原版 —— 关闭标签页栏 + 面包屑只留当前页
- **@kubuddy/web-ele** · 资源全景图全量对齐原版（连通分量分组 + 真实 Kind 图标 + 整卡状态着色）
- **web-ele** · 节点页资源占用条对齐原版（进表头工具条 + 全集群口径 + 口径标注）
- **lint** · 适配 stylelint 18 生态 —— 配套包升到 18 兼容版 + 两条新规则豁免
- **build** · 适配 archiver 8 / stylelint 18 的破坏性变更
- **web-ele** · 集群列表页对齐原版（默认收起 + 导入集群位置）+ 主色对齐原版 #395A8F
- **web-ele** · 去掉搜索项累计 span 里的非空断言（CI Lint 门）
- **web-ele** · 资源列表筛选区按原版 ProTable 口径收口（折叠可见数 / 按钮出现条件 / 占位符）
- **@kubuddy/web-ele** · 资源列表展开按钮不渲染 —— 展开列去掉 fixed:left
- **web-ele** · auth/audit 筛选区默认响应式收起 + 断点口径改为窗口宽 xl=1920
- **web-ele** · 直连族 24 页移除原版没有的「创建时间」排序控件
- **web-ele** · swagger-ui 用 configUrl 加载分组配置（url 会被当成单文档解析）
- **web-ele** · 集群列表筛选默认展开，6 项回归常驻（对齐 43 原版）
- **web-ele** · 恢复列表页筛选口径 + 批量打标签 + 缺失对象错误页；回退致运行时崩溃的依赖批次
- **web-ele** · 资源页对齐原版 —— 高级筛选默认收起 / Pod 就绪按 spec 容器算 / 移除节点页「批量打标签」
- **build** · 保住 dependabot 升级批次——tsdown 0.23 用 neverBundle:true 外置依赖
- **web-ele** · helm Release 列表 0 行不渲染页脚（对齐 43 原版）
- **ui-kit** · 修 dependabot 升级后的 12 个 shared 包类型错
- **build** · 回退 dependabot 版本批次并加固 tsdown 配置，恢复可构建
- **web-ele** · 删掉节点页原版没有的汇总面板，只留原版那三条资源占用条
- **web-ele** · 节点页工具条/筛选表单与原版逐项一致 + HPA 状态悬浮提示 + 计数次级色
- **web-ele** · PVC 容量改原版两段布局 + 补原版单元格的排版类
- **web-ele** · 通用资源页单元格按原版改成标签形态 + HPA 状态改按 conditions 判定
- **web-ele** · 对齐 20 环境活体原版的 17 处取值口径（逐页对拍实测）
- **web-ele** · 补齐集群列表 4 项筛选 + 修 PATCH 两处真 bug（步进器点了不动）
- **web-ele** · 筛选区默认展开对齐 43 原版（auth 三页 + 审计事件页）
- **web-ele** · 集群侧 401 不再踢出控制台会话（一个坏集群凭据把全站打回登录页）
- **web-ele** · 修资源页三处布局间隙 + 页面滚动条占位（对齐原版）
- **web-ele** · 操作列宽按原版时序取 fallback，勾选列 fixed:left 修列序
- **web-ele** · 按 20 环境原版实测对齐资源页渲染（就绪/状态/重启/列宽/侧栏/分页）
- **web-ele** · 紧凑形态下图标改固定 14px（font-size:0 会把 1em 压成 0，图标会消失）
- **web-ele** · 按原版实测断点（视口 < 1920）触发行内动作紧凑态，中文下与原版一致
- **web-ele** · 删除按钮改用 wrapper，对齐原版「编辑/重置密码相邻、删除被包裹」的结构（间距 12/0）
- **web-ele** · 重置密码按钮用独立 wrapper，对齐原版 KbButtonRefresh 组件结构（后随按钮无相邻 margin）
- **web-ele** · 删掉上一轮遗留的 margin 清零规则，让行内动作间距回到 EP 原生 12px
- **web-ele** · 行内动作放不下时换行（原版 flex-wrap），修 compact 判定的宽度缓存
- **web-ele** · 行内动作补原版紧凑形态（.kb-op-actions--compact）+ auth 删除按钮对齐
- **web-ele** · 消除 C 类最后 3 条残差（排序控件形态 + 行内动作形态/间距）
- **web-ele** · 排序箭头用 MutationObserver 持续保持高亮（vxe 重绘会重置 class）
- **web-ele** · 排序箭头按页面三态点亮（vxe 服务端排序不维护 column.order）
- **web-ele** · 前移操作列宽声明，修 useVbenVxeGrid 初始化时的 TDZ 白屏
- **web-ele** · 收口 C 类残差（排序箭头/动作组类名/操作列宽/高级筛选默认展开）
- **web-ele** · 资源页 aria-sort 按页面三态写入（vxe 服务端排序不点亮图标）
- **web-ele** · 资源页列重建后恢复 vxe 排序态（箭头与 aria-sort 不再恒空）
- **web-ele** · 资源页补 toggleRowExpand ⇒ 展开后 aria-label 翻为「收起当前行」
- **web-ele** · vxe 表头补 aria-sort（对齐原版 EP）
- **web-ele** · 补 C3 遗漏的三处标签 DOM（集群/审计筛选区、系统设置字段面板）
- **web-ele** · 修 C 类形态差异（名称组件/排序与展开 aria/标签 DOM/系统设置页签/动作间距）
- **web-ele** · 补齐 B 类真缺口（行展开/高级筛选/编号跳转/Helm/侧栏/HPA）
- **web-ele** · 集群页表头排序改为服务端口径，并修三态机「换列」边界
- **@kubuddy/web-ele** · 三态排序改查表避开 oxfmt/eslint 冲突，伸缩用例补 happy-dom 环境
- **@kubuddy/web-ele** · Pod 详情容器行加日志入口，日志按 container 取
- **@kubuddy/web-ele** · 资源全景图 body 运行时限制到视口内（小地图/控件被裁在视口外点不到）
- **@kubuddy/web-ele** · 左树行被 el-tree 固定行高挤成一行，标签与 kind 徽标互相压字
- **@kubuddy/web-ele** · 资源全景图 canvasAspect 声明上移，修 setup 期 TDZ 崩溃
- **@kubuddy/web-ele** · 资源全景图自动适配按可读下限 80% 起步（原为 14% 糊图）
- **@kubuddy/web-ele** · 展开块日期口径与原版逐字对齐
- **@kubuddy/web-ele** · F2 的可用性原因按真实字段收敛，不编造锁定细节
- **@kubuddy/web-ele** · auth 列表按对拍结果对齐原版（F1–F5）
- **other** · kb_ab_capture 在活体原版上可用（--exe / 登录 / 落页 / 动作 / 工具栏）
- **@kubuddy/web-ele** · auth 三页改服务端分页，并修掉四个「假筛选」
- **create** · ConfigMap 标签页模式的「新增条目」放进 tab-bar 槽位
- **@kubuddy/web-ele** · 伸缩弹窗首次打开预填真实副本数（immediate + 回归测试）
- **create** · 收掉纵向 +1/+3 偏移（卡片 1px、内联行盒、空键值区）
- **create** · 键值区右内边距按原版取 33px，新增按钮宽度回到 1153/1121
- **create** · ConfigMap 基本信息按原版改平铺表单项，键值区行距回落 72
- **helm** · Chart 详情接口容忍 code:0，修复 README 与字段全空
- **create** · 折叠分区按资源类型区分（四类资源实测）
- **helm** · 修 README 渲染的属性注入面，消除两处门禁 warning
- **create** · 折叠分区蓝条文字改回白色
- **create** · 部署策略展开即见控件，包含与否只影响落库
- **lint** · 修主干 CI 门禁红——lint 四个面（oxfmt/stylelint/eslint/oxlint）全绿
- **observability** · 重试不再重入拦截器链，补齐续期/脱敏回归
- **lint** · 跟上主干新提交带来的 3 处非空断言
- **lint** · 修掉 oxlint 42 条 —— 主干 CI 的 Lint 面被新功能提交顶红

### 杂项

- **project** · 前端版本号同步到 0.3.16（39 个 package.json 对齐版本门禁）
- **ci** · 加版本锁轨门禁——前端版本不得落后于 kubuddy-service
- **other** · 清一次性探针脚本 + 订正 bindGroupRole 的过期缺口注释
- **other** · 巡检行数口径修正 + 43 环境验证探针入库
- **project** · 前端版本号同步到 0.3.8（39 个 package.json 对齐版本门禁）
- **deps** · bump @stylistic/stylelint-plugin from 5.1.0 to 6.0.2
- **deps** · bump @vueuse/core from 14.3.0 to 15.1.0
- **deps** · bump ora from 9.4.0 to 10.0.0
- **deps** · bump pinia from 3.0.4 to 4.1.0
- **deps** · bump the non-breaking-changes group with 10 updates
- **project** · 补提交导出 CSV 内容比对与诊断探针（4 个）
- **project** · 补提交原版导出对话框采集探针（与复刻同口径对照）
- **project** · 补提交本轮导出与自适应列的取证探针（15 个）
- **project** · 补提交历史遗留的取证探针（tools/ 下 9 个未跟踪文件）
- **lint** · 采集器两处口径修正 —— 登录态只认路由 + 硬导航模式
- **lint** · 采集器异常重试加固 —— 采集中被导航掉不再直接判该页失败
- **project** · 补 CSV 导出覆盖范围的取证探针
- **lint** · 冻结差报口径 KB-DIFF-CALIBER/2026-12-13 —— 双口径差报器 + r14 合并采集器
- **lint** · 交互采集器表头采集过滤隐藏元素 —— 核销「缓存列文案」假阳性
- **lint** · 交互采集器加会话重建与逐页落盘 —— 修长跑采集中断
- **lint** · 新增交互级 A/B 对拍器 —— 补齐「页面交互」维度的复刻验收
- **lint** · cspell 补产物哈希片段 Tmcc/dlnnb —— 修 CI Spellcheck
- **lint** · 把 **/*.vue 纳入 cspell 门禁扫描范围
- **deps** · 清理 catalog 里 4 条已无 package.json 引用的条目 —— 修 CI Lint 前置校验
- **project** · 清 cspell 词典 + 移除 4 个未使用的依赖
- **project** · 补深度验证脚本 —— 全页面走查 + r11 对齐点断言 + 原版对拍
- **tools** · 语义探针支持任意页面（--path）+ 新增工具条 DOM 勘察探针
- **tools** · 资源全景图对拍探针工具集 + 慢链路容错加固
- **deps** · bump zod from 3.25.76 to 4.6.7
- **project** · zod 暂缓升到 4.x，zod-defaults 回退 0.1.3
- **deps** · bump stylelint-order from 8.1.1 to 9.0.0
- **deps** · bump zod from 3.25.76 to 4.6.7
- **deps** · bump vite-plugin-pwa from 1.3.0 to 2.0.0
- **deps** · bump postcss-html from 1.8.1 to 2.0.1
- **deps** · bump the non-breaking-changes group with 30 updates
- **tools** · 新增 kb_probe_ns_filter —— namespaces 筛选两态/占位符 A/B 探针（支持视口宽度与慢链路重载重试）
- **lint** · 移除 use-viewed-row 里失效的 eslint-disable
- **deps** · bump oxlint-tsgolint from 0.23.0 to 7.0.2009
- **deps** · bump stylelint from 17.11.1 to 18.2.0
- **deps** · bump lucide-vue-next from 0.577.0 to 1.0.0
- **deps** · bump archiver and @types/archiver
- **deps** · bump the non-breaking-changes group with 26 updates
- **deps** · bump the non-breaking-changes group across 1 directory with 89 updates
- **lint** · 消除测试里两处无用 eslint-disable

### 样式

- 修 oxfmt 格式违规（main CI Lint 红的根因）
- **lint** · cspell.json 词条按 ASCII 升序排列 —— 修 eslint jsonc/sort-array-values
- **tools** · oxfmt 格式化新版本提示截图脚本 —— 修 CI Lint
- **project** · 按 oxfmt 0.82 重新格式化 5 个文件
- **tools** · 修 1c04fe39 引入的 kb_probe_ns_filter.mjs oxfmt 格式违规——主干 CI Lint 面拉绿
- **web-ele** · 修 e419bace 引入的两处 oxfmt 格式违规——主干 CI Lint 面拉绿
- **lint** · 补齐变基后远端新增文件的 oxfmt/eslint 漂移
- **lint** · 全仓 oxfmt 格式化 + stylelint/oxlint/eslint 清零，pre-commit 恢复绿
- **web-ele** · eslint 门回到 0 error（集群列表两处 + 资源列表 import 排序）
- **web-ele** · 修资源列表页 import 排序（eslint sort-imports）
- **web-ele** · 补 helm upgrade 的 import 排序（eslint 门遗漏项）
- **web-ele** · eslint 门清零（120 errors → 0）并修图标门默认路径
- **web-ele** · 修 deb3cad 引入的两处 oxfmt 格式违规——主干 CI Lint 面拉绿
- **web-ele** · 修 helm-loose-codes 测试的 oxfmt / oxlint 红
- **create** · 收 Service/ConfigMap/CronJob 的 px 级残差
- **create** · 更新分区行按原版字面补「秒」后缀
- **create** · Job/CronJob 行内控件定宽 220px（原版 402→622）
- **create** · 说明文字行盒与单选行高对齐原版
- **create** · 第三轮视觉收口——容器区按原版三栏结构重建
- **create** · 第二轮视觉收口——页签卡片化/说明行内灰字/按钮定宽

### 持续集成

- **lint** · 把 cspell 门禁接进 CI —— .vue 纳入扫描才有约束力

### tools

- **verify** · r11 截图脚本补首链单次跳转与未知 kind 兜底实测
- **verify** · 补 r11 三页双侧截图与 events 关联对象跳转验证脚本
- **verify** · 新版本提示探针补可证伪记录 + 路径排除验证（/logs/、/console/ 不发版本请求）
- **verify** · 补「检测到新版本」提示的截图目检脚本 —— 与语义探针双轨

### 测试

- **@kubuddy-core/form-ui** · 补 zod 适配层的 vee-validate 集成用例
- **preferences** · 更新默认偏好快照 —— 主色改为原版 #395A8F
- **tools** · 探针等待加大 —— 部署后分包冷加载在慢链路上要 30s+，登录跳转需 4s 避开首跳被重定向
- **tools** · kb_rm_403_check.mjs —— 受限集群上的 403 无权限横幅活体断言
- **tools** · kb_rm_check 扩五条 P2 断言（能力探测/v1beta1/状态摘要/右键/403）
- **tools** · 资源全景图活体探针 kb_rm_check.mjs（视口/小地图/树/节点密度/重排 五项断言）

### 新增

- **web-ele** · 补「检测到新版本」提示（对齐原版 App setup 形态）
- **@kubuddy/web-ele** · 逐页深对齐原版 + 用户可见品牌统一为 KuBuddy
- **@kubuddy/layouts** · 面包屑支持 onlyCurrent —— 只显示当前页名
- **web-ele** · events 页补齐「失效时间 / 类型」搜索项 + 折叠规则改按累计 span
- **web-ele** · 资源列表筛选区对齐原版折叠口径（namespaces 走缓存族 UI）
- **web-ele** · 资源列表补「列设置」抽屉（对齐 43 原版节点页第 3 个圆钮）
- **web-ele** · audit 筛选区补齐原版 15 项结构（顺序/类型/占位/选项）+ first-N 收起
- **web-ele** · MCP Server 配置页补端点提示
- **web-ele** · 访问密钥页补「复制 MCP 配置」弹窗，Agent 预设对齐上游 14 种
- **web-ele** · 打包 swagger-ui 静态资源（/swagger-ui/index.html）
- **@kubuddy/web-ele** · 资源全景图节点卡对齐原版（白卡/六边形徽标/eyebrow）
- **web-ele** · 集群列表筛选区响应式收起 + 空态圆形图标（对齐原版）
- **@kubuddy/web-ele** · 资源全景图折叠分组渲染 Kind chips 并补级别副标题
- **web-ele** · 登录页语言下拉 + 修语言偏好刷新回退
- **@kubuddy/web-ele** · 资源全景图未缓存标记改按 Kind 查 cache-status
- **web-ele** · 集群列表页对齐原版 —— 三个圆形按钮 + 列设置抽屉 + 自适应可选列
- **web-ele** · 节点页补齐原版「添加筛选」与紧凑资源占用
- **web-ele** · 对齐原版四处能力（副本数步进器 / 更多徽标 / YAML 对比确认 / 节点批量打标签）
- **web-ele** · 详情页补齐工作负载/容器组原版能力（发布状态·版本历史·网络关系·批量执行·YAML 编辑）
- **web-ele** · 对拍驱动的修复——新增组/角色表单、403 页、全站列排序
- **@kubuddy/web-ele** · 资源全景图对齐原版视口与密度（P0+P1）
- **@kubuddy/web-ele** · KuBuddy 品牌图标体系 + 侧栏品牌块（ISSUE-129）
- **@kubuddy/web-ele** · auth 三页补展开列，列数对齐原版 11/9/10
- **@kubuddy/web-ele** · 用户可访问状态按原版真实字段渲染锁定/到期明细
- **@kubuddy/web-ele** · resource-map 右键菜单·抽屉操作·数据源计数·伸缩，并修列表与 auth 页的取值与形态
- **create** · 基本信息分区化 + Service/ConfigMap 尺寸与文案对齐
- **create** · 补齐 StatefulSet 服务名提示行与更新分区行
- **create** · 部署策略改为原版折叠分区，键值区默认展开
- **create** · 原地 URL 落点与三个收尾项
- **create** · 创建密文对话框补 docker login 提示与复制
- **create** · PVC 快捷创建、resourceFieldRef 与 GPU 限制
- **observability** · Secret 载荷脱敏与全局兜底回归
- **observability** · 统一日志、请求中间件与全局错误兜底
- **create** · 快捷密文支持标签与注解
- **create** · 镜像仓库密文快捷创建
- **create** · 数据卷 items mode、projected 与 subPathExpr
- **create** · 环境变量导入（envFrom）与容器头部标识
- **create** · 容器编辑器按原版分区并补生命周期/安全上下文
- **create** · 容器编辑字段补齐
- **create** · 容器组模板的数据卷页签
- **create** · 六类资源表单化创建页对齐原版

### 重构

- **@kubuddy/web-ele** · auth 列表请求组装收成一个函数，补翻页行为断言

### 构建

- **deps** · bump softprops/action-gh-release from 2 to 3

> 发布日期：2026-12-16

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
