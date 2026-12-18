# 微信 WebView 版功能对齐度分析

> **快照**：2026-11-18（第四十五次同步） · **兼容性目标**：微信开发者工具 / 基础库 **3.17.5**，渲染方式 **WebView**，组件框架 **glass-easel**（不含 Skyline / XR-FRAME / 扩展组件库）
>
> **评分状态**：仍沿用历史 2.33.0 的分母做纵向比较，本轮按当前能力重算约 **61.1%（60–62%）**；3.17.5 的完整分母尚未重算，因此不把这 61.1% 当作目标版本的精确完成度。页面启动率 96.8%（121/125）；生产可替换 < 20%
>
> **维护**：功能完成后更新本文的评分表、覆盖表、实测数据和变更记录

---

## 1. 结论摘要

- 后续所有对齐统一以微信 **3.17.5** 为目标版本；文中 2.33.0 的组件/API 分母仍用于纵向比较，**61.13%** 是按当前能力重算的历史口径分数，3.17.5 完整分母待重算。
- 能力结构仍然偏科：**编译/渲染约 99%，框架约 99%，内置组件约 66%，平台 API 约 14.5%，页面形态约 58%**。
- 自定义组件高级语义已补齐：`behaviors`、`observers`、`relations`、`externalClasses`、`styleIsolation`、`selectComponent`、`generics`（含页面级 `generic:x`）、`definitionFilter`、`pureDataPattern`、trait behaviors 均已落地，Component-as-page 也接入了同一套核心语义；3.17.5 的 9 个 `wx://` behavior 已全部注册（其中 4 个 proxy/translate 是占位 marker），Tiny 的 `style-filter` 标注为扩展；可观察语义放在渲染侧或框架里。剩余缺口主要是 chaining API、app.json 运行时字段和 11 个宿主导向 behavior。
- 内置组件已完成宿主迁移、P0 视觉重写和 P1 内部结构收口：2.33.0 目标的 **39 个标签全部落地**（含 grid-view；20 个平台/开放能力组件按基线不做），采用 Flat DOM + scoped CSS 隔离公开宿主与私有内部实现；checkbox/radio/switch/slider/icon/image/picker/picker-view 的结构按 2.33.0 参考实现重写，其中 switch/checkbox/radio/slider 的主题色已按 3.17.5 模拟器对齐到 `#07c160`；input/textarea/button/form 完成 wrapper/分支/语义补强，scroll-view 接受 native 滚动近似；video/audio/web-view 是浏览器近似实现。
- 仓库内置的微信官方 demo 子集（2023-02 基线，125 页）中，**121 页能启动（96.8%）**，116 页有可见文本；剩余 4 个失败页全部缺平台 API（音频/广告/后台预取），不再是编译或运行时语义问题；启动率仍是“能挂载”，不是“功能对齐”。
- 双侧树已切到 render-owned pageframe：页面和组件 WXML 由 pageframe 执行，service 逻辑树从同一份模板实例化组件、维护 data/observer/relations；只有组件和页面根共享 id，元素由渲染侧分配本地 id（不跨线程）：事件带 render 侧解析好的 target/currentTarget，查询/动画用组件 scope + selector。首屏 flow 默认是 `define` + `ready` + 身份列表（`mount-only` 才带 `tree`），更新只发 `setData` 原始 patch、组件 data 和 `componentFlowDelta`（按 owner 的 `add`/`remove`/`order`），元素树不再跨桥；2000 行页面的单行更新 payload 为首屏的 0.02%，建一个组件为 0.06%。微信 3.17.5 对拍已覆盖 16 个检查点（property 批量更新、嵌套 slot、`wx:if`、keyed reorder/`moved`、lifecycle、relation 顺序等），R1/R2 收尾后重跑仍为 1:1（0 difference）。
- 路由补齐 `redirectTo` / `reLaunch`，页面生命周期补齐下拉刷新、分享和 `onSaveExitState`，应用生命周期补齐 `onError` / `onPageNotFound` / `onUnhandledRejection` / `onThemeChange`。
- 普通业务小程序最依赖的 `wx.login`、`wx.requestPayment`、媒体/文件/定位等平台 API 仍未实现；内置导航栏/tabBar 已在 devtool 宿主落地并接入 `switchTab`，自定义 tabBar 改为独立页级 `tabFrame` root（`getTabBar()` / `getTabBar(callback)`），分享面板和 `showShareMenu`/`hideShareMenu` 已接。
- 一句话：**组件语义、路由、双树 pageframe 和页面 chrome 已经基本补齐；平台 API、原生组件和跨会话冷启动恢复仍是决定“能否替换微信运行时”的主要短板。**

仓库自己的 [Status 页](./site/status.md) 也给出了相同定性判断（“能跑真实示例，还不是完整微信兼容”），本文把它量化，并保留可复测的口径。

---

## 2. 评估口径

### 2.1 历史基准规模（2.33.0）

以下数字是最近一次完整评分使用的历史 2.33.0 分母，不代表新的 3.17.5
目标规模；后续实现、验收和重算统一以微信开发者工具/基础库 3.17.5、
WebView renderer 和 glass-easel component framework 为准。

| 项目 | 微信 WebView 版规模 | 说明 |
| --- | ---: | --- |
| 内置组件 | **60** | 剔除 Skyline 的 23 个组件/手势；含 11 个开放能力组件（web-view/ad/store-* 等），以及 `page-meta`、`navigation-bar` 配置节点 |
| 核心 UI 组件 | **45** | 60 减去 11 个开放组件、`aria-component`、`navigation-bar`、`page-meta`、`functional-page-navigator` |
| wx API 条目 | **502** | API 索引中的 `wx.*` 条目；同步/异步、`on*`/`off*` 分别计数，含少量命名空间入口。分母未逐条剔除 Skyline/云开发/AI 条目，对量级结论影响很小 |
| 页面生命周期 | **14** | onLoad / onShow / onReady / onHide / onUnload / onPullDownRefresh / onReachBottom / onPageScroll / onResize / onTabItemTap / onShareAppMessage / onShareTimeline / onAddToFavorites / onSaveExitState |
| 应用生命周期 | **7** | onLaunch / onShow / onHide / onError / onPageNotFound / onUnhandledRejection / onThemeChange |
| 路由 API | **5** | navigateTo / navigateBack / redirectTo / reLaunch / switchTab |
| app.json 关键字段 | **20+** | pages / window / tabBar / subPackages / usingComponents / style / lazyCodeLoading / permission / sitemapLocation / workers / plugins / renderer / preloadRule 等 |

> Skyline 对结论影响很小：把 Skyline 的 23 个组件算进来，组件覆盖率会从 30% 降到 22%，总分只掉约 1.5 个百分点。**真正拉低分数的是 API 和页面形态，不是 Skyline。**

### 2.2 权重

权重按“普通业务小程序能否跑起来”的主观重要性分配，不是微信官方标准：

| 维度 | 权重 | 说明 |
| --- | ---: | --- |
| 编译/构建 | 10% | WXML/WXSS/JS/TS/WXS、产物、配置 |
| 框架运行时 | 18% | 生命周期、路由、组件语义、setData、事件 |
| 内置组件 | 17% | 标签数量、属性/事件、默认外观 |
| wx API | 20% | 平台能力广度与真实行为 |
| 页面形态 | 12% | 导航栏、tabBar、下拉/触底/滚动、分享、转场 |
| 样式/渲染 | 8% | WXSS 能力、作用域、隔离、canvas |
| 宿主/平台 | 8% | 浏览器/原生宿主、网络/登录/支付等平台层 |
| 开发工具 | 4% | 调试、状态、元素树、网络/存储面板 |
| 质量/验证 | 3% | 单测、浏览器验收、性能/视觉/安全 |

### 2.3 计分方式

- **完成度**：该维度内“已实现且有代码证据的条目 / 微信 WebView 文档条目”，或按关键能力清单打分。
- **加权得分**：`Σ(权重 × 完成度)`。
- **区间**：当前权重下约 61.1%；调整权重会在 60–62% 之间浮动（把 API 权重降到 15%、框架权重升到 20% 约 61.5%），仍受平台 API 和原生组件缺口约束。
- 所有百分比都是**工程估算**，用于判断量级和优先级，不是精确指标。

### 2.4 对齐原则

- **微信行为是契约源**。WXML 属性、组件事件名、`event.detail`、生命周期和错误降级都先对照微信
  3.17.5 WebView + glass-easel，而不是按浏览器现有能力反推。
- **区分 DOM 事件与微信 native event**。微信源码里的 native event 是内置组件 HostNode
  或宿主能力发出的事件，不等同于浏览器 `scroll`/`touch*`。能在组件内用 DOM 语义正确复现的，
  才留在组件实现里。
- **宿主能力必须通过显式适配层注入**。状态栏点击、原生回弹/惯性、键盘、相机、native view
  insertion 等能力，必须走 HostNode、HostEvent 或宿主 API handler；通用 runtime、
  service/render 协议和组件实现不得用无关的页面内手势伪造。例如不能用页面内双击代替微信的
  状态栏点击。
- **能力缺失要显式降级**。Web 宿主可以没有某项 native 能力并报告 unsupported/no-op；
  iOS/DevTools 等宿主按各自能力实现或模拟。模拟必须留在 host/simulator 层，不能改变
  通用组件的事件契约。

---

## 3. 总评分

| 维度 | 权重 | 完成度 | 加权 | 关键依据 |
| --- | ---: | ---: | ---: | --- |
| 编译/构建 | 10% | 99% | 9.90 | WXML/WXSS/WXS 完整；共享 WXS runtime 与 AST transform 已接；app.wxss 规则可作用到页面与内置宿主；package.json → `miniprogram_npm` 的 npm 构建（含 `miniprogram` 字段、传递依赖、预构建树优先）已接；`project.config.json` 支持 `miniprogramRoot`、`compileType` 校验和 `packOptions.ignore`；app.json 校验并用 manifest 携带 `subPackages` 元数据；分包按需拆成 `service.<pkg>.js`，entry 之间用 esbuild code splitting 共享 `chunks/`（跨包模块单实例）；可选 TS 语义检查（tsconfig 自动启用）；`preloadRule`（含 network）归一化进 manifest，`componentPlaceholder` 校验并落 manifest；`theme.json`/`themeLocation` 读取校验、`@变量` 按 light/dark 解析、WXSS `var(--x)` 注入；仍无增量构建 |
| 框架运行时 | 18% | 99% | 17.82 | 14/14 页面生命周期、7/7 应用生命周期、5/5 路由；render-owned pageframe、service-owned component identity、元素 render-local identity、页面级 `generic:x`、9 个 3.17.5 `wx://` behavior + `style-filter` 扩展；trait behaviors、`Behavior.trait()`、`implement()`、trait relation target、`hasBehavior`/`traitBehavior` 已接；`mut-bind` 与嵌套 `event.target`（含组件 shadow）已对齐；`this.animate`/`clearAnimate`、`wx.createIntersectionObserver`、事件合成层与 `target/currentTarget` 几何落地；`pageLifetimes.resize` 与页面 `onResize` 同步下发；分包按需加载（启动/导航前 ensure + 组件定义增量刷新）与 `preloadRule` 预取（`wifi` 需宿主网络事实）；tab 页缓存、group/label/touchtrack/scroller 基础保持；`componentPlaceholder` + glass-easel 占位替换完成异步组件 chunk（主包页面先渲染占位，分包到达后自动替换）；独立分包入口跳过主包 App 且不加载主包 `app.wxss`；chaining API 仍未接 |
| 内置组件 | 17% | 66% | 11.22 | 39/60 标签（2.33.0 目标的 39 个标签全部落地，20 个平台/开放能力组件按基线不做）；P0 视觉完成，P1 内部结构大幅收口；button 默认值与样式、scroll-view refresher/retry、input 原生宿主和键盘配件对齐；事件合成层与 scroll-view 横向/enable-flex 修复落地；`navigator` 走 host action；canvas 2D/WebGL 已接；已统计属性 120/146、事件 44/46 |
| wx API | 20% | 14.5% | 2.91 | 73/502；request/async storage/modal/loading/网络/剪贴板/主题/profile/tabBar/switchTab/redirectTo/reLaunch/下拉刷新/IntersectionObserver（含 `wx.createIntersectionObserver`）等已接或桩 |
| 页面形态 | 12% | 58% | 6.96 | devtool 宿主已实现导航栏/tabBar/页面滚动/触底/tab 页缓存，导航栏运行时标题/颜色/loading 已接，分享面板、`showShareMenu`/`hideShareMenu`、navigateTo/navigateBack 转场、下拉刷新指示器均已接；devtool Reload 保存并恢复页面栈、data、`savedExitState`/`exitState`，普通刷新合并最新快照；`tabBar.custom` 使用独立页级 `tabFrame` root 并支持 `getTabBar()` / `getTabBar(callback)`；iOS 宿主补上原生导航栏/tabBar、push/pop 动画和左边缘返回；cold-start 退出状态落盘、原生组件仍缺 |
| 样式/渲染 | 8% | 76% | 6.08 | WXSS/rpx/作用域强；app.wxss tag/class 规则作用到页面与共享组件；canvas 2D/WebGL/RAF 已接，导出 API 仍缺 |
| 宿主/平台 | 8% | 25% | 2.00 | 浏览器 + iOS 原生宿主（JavaScriptCore service + WKWebView render），iOS 已接原生导航栏/tabBar、3 会话 LRU、input/textarea 原生宿主和键盘配件、host events；仍无原生网络/登录/支付/分享 |
| 开发工具 | 4% | 55% | 2.20 | 抽离可复用的 host-driven simulator；应用列表/3 应用保活、每页 render 帧、生命周期时间线、宿主导航/tabBar、旋转与键盘高度事件、页面栈/data/exitState 恢复；仍不是完整微信开发者工具 |
| 质量/验证 | 3% | 68% | 2.04 | 583 单测 + 80 步浏览器验收 + 125 页探针（121 启动 / 116 可见文本）+ iOS 9 fixture 模拟器 smoke + 真机签名构建/安装；覆盖 npm 构建、project.config/app.json 校验、TS 诊断、fixture 平台约束、页面栈/data/exitState 恢复、微信 pageframe 十六检查点 1:1 trace；仍无性能/安全测试 |
| **合计** | **100%** | — | **61.13%** | |

### 条目覆盖率速览

| 指标 | 微信 WebView | Tiny | 覆盖率 |
| --- | ---: | ---: | ---: |
| 内置组件标签 | 60 | 39 | 65.0% |
| 核心 UI 组件 | 45 | 39 | 86.7% |
| wx API 条目 | 502 | 73 | 14.5% |
| 官方 demo 实际调用 API | 150 | ~36 | ~24% |
| 页面生命周期 | 14 | 14 | 100% |
| 应用生命周期 | 7 | 7 | 100% |
| 路由 API | 5 | 5 | 100% |
| 已统计组件属性 | 146 | 120 | 82.2% |
| 已统计组件事件 | 46 | 44 | 95.7% |
| app.json 关键字段 | 20+ | 4 | ≈20% |

> API 的 71 个 = 69 个 core service API + 2 个宿主扩展（`getMenuButtonBoundingClientRect`、`getPerformance`）；不含命名空间、同步/异步别名去重后的额外条目。
>
> 自定义组件核心语义本次盘点 **11 / 12**：已实现 behaviors、observers、relations、externalClasses、styleIsolation/addGlobalClass、selectComponent/selectAll/selectOwner、multipleSlots/virtualHost、component-export/export、generics（`componentGenerics` + `generic:`，含页面级覆盖）、definitionFilter、pureDataPattern；`componentPlaceholder` 已完成校验、占位渲染和异步替换，核心语义按 12/12 计。该口径只统计核心 12 项，不含 chaining、内置 `wx://form-field`、Component-as-page 等边缘项；trait behaviors 由 service 逻辑树和 glass-easel `TraitBehavior` 独立覆盖；不参与上面的加权总分。

---

## 4. 分项覆盖

### 4.1 内置组件

**39 / 60 = 65%**。2.33.0 的 40 个 WebView 目标（39 标签 + 1 文档页）已全部落地；60 的基线里另有 20 个平台/开放能力组件按基线不做。按分类：

| 分类 | 2.33.0 目标 | 已实现 | 说明 |
| --- | ---: | ---: | --- |
| 视图容器 | 12 | 12 | view、grid-view、scroll-view、swiper、swiper-item、cover-view、cover-image、match-media、page-container、root-portal、movable-area、movable-view |
| 基础内容 | 4 | 4 | icon、text、progress、rich-text |
| 表单 | 14 | 14 | button、checkbox、checkbox-group、radio、radio-group、slider、switch、input、label、picker、picker-view、picker-view-column、form、textarea |
| 导航 | 1 | 1 | navigator |
| 媒体 | 3 | 3 | image、video、audio（video/audio 为浏览器近似） |
| 地图 | 1 | 1 | map |
| 画布 | 1 | 1 | canvas（selector node 与 legacy 均走 OffscreenCanvas） |
| 开放能力 | 1 | 1 | web-view（浏览器 iframe 近似） |
| 无障碍 | 1（文档页） | — | aria-component 不是标签，aria-* 由 base behavior 覆盖 |
| 导航栏 | 1 | 1 | navigation-bar |
| 页面属性 | 1 | 1 | page-meta |
| **合计（39 标签 + 1 文档页）** | **39** | **39** | |

> 20 个按基线不做的平台/开放能力组件：editor、editor-portal、ad、ad-custom、camera、channel-live、channel-video、keyboard-accessory、live-player、live-pusher、official-account、official-account-publish、open-data、store-coupon、store-gift、store-home、store-product、voip-room、reward、functional-page-navigator。

**已实现组件**（[tags.ts](../hosts/web-components/src/tags.ts:1)）：
`view`、`grid-view`、`scroll-view`、`swiper`、`swiper-item`、`cover-view`、`cover-image`、`match-media`、`page-container`、`root-portal`、`movable-area`、`movable-view`、`icon`、`text`、`progress`、`rich-text`、`button`、`checkbox`、`checkbox-group`、`radio`、`radio-group`、`slider`、`switch`、`input`、`label`、`picker`、`picker-view`、`picker-view-column`、`form`、`textarea`、`navigator`、`image`、`video`、`audio`、`map`、`canvas`、`web-view`、`navigation-bar`、`page-meta`。

> 历史组件结构审计见 [archive/component-reference-diff-2.33.0.md](./archive/component-reference-diff-2.33.0.md)；后续组件状态应对照 3.17.5 重新建表。

**属性/事件覆盖**（仅统计 WebView 适用属性；事件按组件文档属性表中的 `bind*`/`catch*` 条目统计，不含 `tap`/`longpress` 等通用事件）：

| 组件 | 文档属性 | 已支持 | 文档事件 | 已支持 | 主要缺口 |
| --- | ---: | ---: | ---: | ---: | --- |
| button | 22 | 22 | 9 | 9 | open-type 事件以失败回调形式触发；真实平台 API 未接 |
| canvas | 3 | 3 | 6 | 6 | 触摸/longtap/error 已接；selector node 与 legacy 均走 OffscreenCanvas；导出 API 仍缺 |
| checkbox-group | 0 | 0 | 1 | 1 | `value` 为只读派生值（`wx-group`/`wx-item` 单向）；组内 tap/aria 仍近似 |
| checkbox | 4 | 4 | 0 | 0 | 自定义视觉已对齐；group 由 item 事件驱动；原生长按/aria 仍近似 |
| icon | 3 | 3 | 0 | 0 | WeUI 字体重写完成；参考本身没有 longpress 事件，type 默认值与版本声明有差异 |
| image | 6 | 6 | 2 | 2 | `#div` + 兄弟 `span>slot` 结构已对齐；`lazyLoad` 已接；longpress 菜单为 contextmenu 近似 |
| input | 26 | 18 | 10 | 8 | keyboardheightchange、nicknamereview；placeholder-style 已接 |
| label | 1 | 1 | 0 | 0 | `for` 已绑定；host tap + label-target 分发，原生 double activation 已移除 |
| progress | 11 | 10 | 1 | 1 | info 节点改 `p[hidden]`、aria-valuenow 带 `%`；active 动画近似 |
| radio-group | 0 | 0 | 1 | 1 | `value` 为只读派生值（last-wins 单选）；组内 tap/aria 仍近似 |
| radio | 4 | 4 | 0 | 0 | 自定义视觉已对齐；label 转发 double-click 已去重；原生长按/取消选择仍近似 |
| scroll-view | 24 | 10 | 10 | 10 | wrap/main/content 三层已对齐；底层 scroller 仍为 native 近似 |
| slider | 12 | 12 | 2 | 2 | 子节点顺序对齐（handle/thumb/track/step）、值用 `span>p`；透明 range 交互层 |
| swiper-item | 2 | 2 | 0 | 0 | 绝对定位 + 100% 尺寸由宿主 CSS 给出，位移由 swiper 逐项写入；`item-id` 已接 |
| swiper | 16 | 15 | 3 | 3 | 层级/逐项位移/`#slides` 边距/多图帧宽已按微信；手势与 circular 仍近似 |
| switch | 4 | 4 | 1 | 1 | 52×32 自定义视觉；`type="checkbox"` 分支已接 |
| text | 4 | 3 | 0 | 0 | raw/main、decode、换行与 space 语义已对齐；`user-select` 仍未单独接 |
| view | 4 | 4 | 0 | 0 | aria-role/aria-label 已写宿主；scrollTop/Left 保存恢复依赖 reload 机制，暂未接 |
| **合计（18 个已统计组件）** | **146** | **120（82.2%）** | **46** | **44（95.7%）** | |

> `textarea` / `form` / `picker` / `picker-view` / `picker-view-column` / `navigator` 等已计入标签数，但属性/事件明细尚未并入上表；因此 146 是这 18 个组件的文档条目之和，不是 39 个组件的全量分母。
>
> 当前剩余项：`input`/`textarea` 的原生键盘属性、`button` 的 native/open-type、`form` 的真实上报、`picker` 的 region；`scroll-view` 接受 native 滚动近似，不再列为待修复。

> 事件覆盖按“事件名已绑定并能触发基础 detail”统计；button open-type 事件和部分 scroll-view refresher 事件目前是失败/模拟回调，不是微信平台 API 的真实成功语义。

**外观保真度**：P0 视觉重写已完成，P1 组件也补齐了 wrapper/结构（input/textarea/button/form/swiper）；`button` 按微信 3.17.5 模拟器 44 组对拍（block 自动宽度、`14px` 横向 padding、`18px/400`、`46px` 行高、`5px` 圆角、`::after` 半像素边框，以及 type/plain/disabled/mini/loading/hover 状态）；switch/checkbox/radio/slider 的主题色已对齐模拟器的 `#07c160`，宿主盒分别为 57×32、29×24.87、29×24.87、315×18。`tests/e2e/wechat-parity/pages/button` 覆盖 44 种组合，`pnpm parity:wechat:button` 会逐项对比微信模拟器与 Tiny 的计算样式。剩余差异主要是原生键盘属性、native/open-type、picker region 和 scroll-view 的 native 滚动。

> 不支持的标签会降级为普通 DOM 元素，只发 `UNSUPPORTED_COMPONENT` warning，不抛错。页面能开，但组件没有行为。

### 4.2 wx API

**73 / 502 ≈ 14.5%；官方 demo 实际用到的 150 个唯一 `wx.*` 中约支持 36–37 个（~24–25%）。**

> 2026-11-19 按实际注入表复测：`createApiHost` 110 个 core 名字 + 5 个宿主扩展（`getWindowInfo`、
> `getDeviceInfo`、`getAppBaseInfo`、`getMenuButtonBoundingClientRect`、`getPerformance`），
> 其中端到端可用 135、半可用 113、纯桩 37（iOS 侧 113 个宿主 handler key 已落地并上报 `canIUse`）；125 页 demo fixture 静态扫出 154 个唯一 `wx.*`，
> 73 个真实微信 API 尚未落地。同日确定范围：按文档分类排除 9 类共 150 个条目，在范围 349 个
> （开放接口里 7 个身份 API 走宿主 Mock，仍算在范围），demo 在范围内的缺口 61 个。分母与口径统一（含本节 73 与 115 的差异）见
> [api-roadmap.md](./api-roadmap.md) §0 与 W0；补齐顺序也在该文。

能力分布：

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| 系统信息 | 部分 | `getSystemInfo` / `getSystemInfoSync` 都真实调用宿主（同步变体走同步通道），不再有运行时快照；字段仍以宿主事实为准，缺完整设备/安全区信息 |
| 数据缓存 | 部分 | sync/async、remove/clear/info 全部真实调用宿主，内核不保存副本；浏览器宿主的存储仍在内存（刷新即丢），持久化由宿主决定；无 batch |
| 路由 | ✅ | navigateTo/navigateBack/switchTab/redirectTo/reLaunch；页面栈、tab 缓存与 render 帧同步 |
| 界面交互 | 部分 | toast/loading/modal/actionSheet 有浏览器 overlay；导航栏/tabBar 在 devtool 宿主可用 |
| 网络 | 部分 | `request` 已接 fetch；upload/download/WebSocket/UDP/TCP 仍无 |
| 登录/账号 | 桩 | `login` 返回宿主 stub code，`checkSession` 成功；无真实会话/getUserProfile |
| 支付/分享/订阅 | 桩 | show/hide/updateShareMenu 成功；无 UI、支付、订阅；tabBar badge/red-dot 已接 |
| 媒体 | 无 | 无 chooseImage/chooseMedia/previewImage/audio/video/recorder/camera |
| 文件 | 桩 | getFileSystemManager 只有可调用的 fail stub；无真实读写/openDocument/saveFile |
| 位置/设备 | 部分 | 网络类型、电池、剪贴板、震动已接；无定位/扫码/电话/蓝牙/NFC |
| 画布 | 部分 | 浏览器宿主把 selector-query 与 legacy canvas 都 handoff 为 OffscreenCanvas，service 侧保留同步 Canvas API；触摸、RAF、createImage、WebGL 已接，导出 API 仍缺 |
| 动画 | 部分 | `createAnimation` 只映射最终态 CSS transform/transition，无多 step 时序与回调 |
| 选择器 | ✅ | service 逻辑树发起 `createSelectorQuery`，render 树按组件 scope + selector 查询真实 DOM 并返回 rect/dataset/scroll；支持组件作用域、`.in(component)`、scoped class；canvas `.node()` 仍走宿主 handoff |
| 观测器 | 部分 | 页面/组件级 `this.createIntersectionObserver` 由 service 逻辑树发起，render 树用原生 IntersectionObserver 回传 entries；支持 thresholds、relativeTo/relativeToViewport、observeAll、disconnect。`wx.createIntersectionObserver(component)` 尚未暴露 |
| 更新/性能/隐私 | 无/桩 | 无 getUpdateManager；getPerformance 为宿主桩；无隐私授权 |
| 编码转换 | ✅ | `base64ToArrayBuffer` / `arrayBufferToBase64` 是纯 service 实现，不经过宿主；解码兼容空白与省略 padding，编码输出标准 base64，二进制与 200KB 级缓冲可往返 |
| 特性检测 | ✅ | `wx.canIUse` 按微信 schema 解析 `${api}.${method}.${param}.${option}`（method 为 return/success/object/callback）、`${class}.${member}` 与 `${component}.${attribute}`；API 名来自真实注入表，系统信息字段通过宿主同步通道读取实时事实，组件属性清单由内置定义生成 |

关键代码入口：

- 服务 API：[api/index.ts](../packages/api/src/index.ts:1)（按 domain 分文件）
- 宿主 API：[api/index.ts](../packages/api/src/index.ts)、[sdks/web/src/handlers.ts](../sdks/web/src/handlers.ts:1)
- 不支持 API 的降级：`wx` Proxy 返回 `undefined` + `UNSUPPORTED_API` warning（[service/api/globals.ts](../packages/runtime/src/service/api/globals.ts:1)）

> 降级策略是“静默 undefined”，不是抛错。页面不会立刻崩，但失败会推迟到调用方 `.then`/属性访问时才暴露，排查成本高。

`wx.canIUse` 的判定依据是**引擎实际实现**而不是 `SDKVersion`，且只声明内核自身能保证的部分：裸 API 名（`canIUse('nextTick')`）看注入的 `wx.*` 表；`return`/`success`/`object` 子路径只覆盖内核驱动的回调和内核读取的参数（`navigateTo.object.url`、`getStorage.object.key`）与内核自己组装的返回（`getLaunchOptionsSync.return.path`）——宿主返回的字段和宿主参数集**不声明**，因为宿主可能只用 `errMsg` stub 响应（iOS 原生目前只实现 `storage.*` 与 `system.info`）；`getSystemInfoSync.return.*` / `getSystemInfo.success.*` 通过宿主同步通道读取实时事实；组件标签与属性来自由内置组件定义生成的清单（[builtin-capabilities.ts](../packages/manifest/src/builtin-capabilities.ts:1)，由 host-web-components 的守卫测试防止漂移），语义是“内置组件定义接受该 WXML 属性”，与微信按组件表回答一致，不承诺逐个属性的视觉完全对齐（后续按 3.17.5 重建组件状态表）；组件属性**选项**（`button.open-type.contact`）暂不跟踪，按保守的 `false` 回答。非字符串 schema 按微信行为抛错。

> 已知边界：`canIUse` 的 API 名来自**注入的 API 表**，宿主若没有实现某个已声明 API 的 host handler（例如 iOS 侧暂无 `request`），canIUse 无法感知；这类差异需要宿主能力上报补齐。

### 4.3 生命周期与路由

页面生命周期 **14 / 14**（[service/boot.ts](../packages/runtime/src/service/boot.ts:1)）：

| 生命周期 | 状态 |
| --- | --- |
| onLoad / onShow / onReady / onHide / onUnload | ✅ |
| onPageScroll / onReachBottom | ✅ 由 render 页面帧的真实滚动容器驱动 |
| onResize | ✅ 宿主窗口快照变化时触发（devtool 导航栏/内容区变化） |
| onTabItemTap | ✅ switchTab / 点击 tabBar 时触发 |
| onPullDownRefresh | ✅ 浏览器宿主下拉手势 + `wx.startPullDownRefresh` |
| onShareAppMessage / onShareTimeline / onAddToFavorites | ✅ 页面回调与宿主 `page.share` 通道；devtool 分享面板和 `showShareMenu`/`hideShareMenu` 已接 |
| onSaveExitState | ✅ 页面隐藏/显式保存时回调并保留返回值 |

应用生命周期 **7 / 7**：

| 生命周期 | 状态 |
| --- | --- |
| onLaunch / onShow / onHide | ✅ |
| onError | ✅ service 捕获的启动/事件错误进入回调 |
| onPageNotFound | ✅ 导航到未声明页面时触发（含入口页） |
| onUnhandledRejection | ✅ 服务线程全局 `unhandledrejection` 接入 |
| onThemeChange | ✅ 宿主 `runtime.themeChange` 同时通知 App 与 `wx.onThemeChange` |

路由 **5 / 5**：

| API | 状态 |
| --- | --- |
| navigateTo / navigateBack | ✅ 含 `events`/`success.eventChannel`；Promise 风格失败 reject、回调风格返回 `undefined` |
| switchTab | ✅ tab 页缓存、tabBar 状态、onTabItemTap |
| redirectTo | ✅ 替换栈顶页面并清理旧 render 帧 |
| reLaunch | ✅ 清空页面栈（含缓存的 tab 页）并重建目标页 |

页面路由对象与页面间通信：

| 能力 | 状态 |
| --- | --- |
| `this.router` / `this.pageRouter` | ✅ 五个方法；相对路径以组件自身/所属页面为基路径（`service/router.ts`） |
| `this.route` / `this.__route__` / `this.options` | ✅ 页面实例与页面级 `this` 都可见 |
| `EventChannel` / `getOpenerEventChannel` | ✅ 双向通道、监听缓存、`on/once/off/emit`；非 `navigateTo` 打开的页面返回空对象 |
| 自定义路由（Skyline `routeType` / `wx.router.*`） | ❌ 不支持：自定义路由依赖 Skyline 渲染器与 worklet UI 线程动画，tiny 不提供 Skyline，因此不实现也不提供 `wx.router` 壳；`navigateTo` 的 `routeType` 字段被忽略（按普通路由跳转） |

### 4.4 app.json 配置

| 字段 | 状态 |
| --- | --- |
| `pages` | ✅ |
| `subPackages` / `subpackages` | ✅ 编译、可直接启动；manifest 携带 `root`/`pages`/`independent`/`service` 元数据；按需加载与 `preloadRule` 预取已接（启动/导航前加载分包 chunk；`wifi` 规则需宿主提供 `preloadNetwork` 事实）；独立分包入口可跳过主包 App 独立启动（`getApp()` 为 null），不继承主包全局组件和主包 `app.wxss`；iOS 使用单个 eager `service.all.js` 保持模块单实例；预下载策略未接 |
| `usingComponents` | ✅ |
| `window` | ⚠️ 只透传到 manifest，运行时不消费 |
| `tabBar` | ✅ 内置 tabBar 配置、颜色/位置/徽标/红点/显隐、`switchTab`；`custom: true` 发现 `custom-tab-bar/index`，由 service 挂载为独立页级 `tabFrame` pageframe root，支持 `getTabBar()` / `getTabBar(callback)` |
| `themeLocation` / `darkmode` | ✅ 编译期读取 `theme.json`、校验 light/dark、解析配置里的 `@变量`（light 写入 `effective`，dark 写入 `darkEffective`），并把变量注入 WXSS `:root`（暗色用 `prefers-color-scheme`）；devtool 导航栏按系统主题读取 `darkEffective` |
| `style` / `lazyCodeLoading` / `permission` / `sitemapLocation` / `workers` / `plugins` | ❌（`lazyCodeLoading` 仅校验） |
| `renderer` / `rendererOptions` / `resizable` / `requiredPrivateInfos` | ⚠️ 只实现 WebView；页面/组件声明其他 renderer 时保留配置并输出 `PAGE_RENDERER_UNSUPPORTED` warning，不模拟 Skyline |

`project.config.json` 读取 `miniprogramRoot`、`compileType` 和 `packOptions.ignore`。编译器既接受微信工具生成的预构建 `miniprogram_npm/`，也会从 `package.json#dependencies` 构建它（不做 `npm install`）：`usingComponents: "@vant/weapp/button/index"` 会解析到 `miniprogram_npm/@vant/weapp/button/index`。

### 4.5 自定义组件语义

2026-10-24 已完成核心语义（[component/component-definition.ts](../packages/runtime/src/component/component-definition.ts:1)）：

```text
properties / data / methods / lifetimes / pageLifetimes / slots
behaviors / observers / relations / externalClasses
options: multipleSlots / virtualHost / styleIsolation / addGlobalClass
selectComponent / selectAllComponents / selectOwnerComponent / getRelationNodes
hasBehavior / export / wx://component-export
```

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| `behaviors` | ✅ | 嵌套合并、去重、环检测、组件覆盖、生命周期/observers 顺序；`wx://` 内置 behavior 支持 3.17.5 的 9 个（form-field / form-field-group / form-field-button / label-target / proxy-swiper / proxy-swiper-item / proxy-scroll-view / component-export / translate），另保留 Tiny 扩展 `style-filter`；`functional-page-behavior` / `request-filter` / `request-sender` 按基线不做 |
| `observers` | ✅ | `observers` 块 + 属性级 `observer`；支持多字段、`arr[12]`、`some.field.**`、`**`；本地 `setData` 同步，父级属性变化异步一个 bridge 往返 |
| `relations` / `getRelationNodes` | ✅ | parent/child/ancestor/descendant；双向声明校验；`linked` / `unlinked` / `linkChanged` / `linkFailed`；按节点树顺序返回；page 根节点关系在 render shadow tree 上按 target path 解析 |
| `externalClasses` | ✅ | 父级 class 可在组件模板内解析，参与样式作用域 |
| `styleIsolation` / `addGlobalClass` | ✅ | `isolated` / `apply-shared` / `shared`；`shared` 组件样式回写 page scope；`:host` 已接入 low-priority CSS；component-as-page 显式 isolation 生效，普通 Page 根固定 shared；内置组件宿主公开、内部私有 |
| `selectComponent` / `selectAllComponents` / `selectOwnerComponent` | ✅ | 页面/组件作用域；ID/class/tag、子代/后代/`>>>`/并集；普通选择器不跨组件边界 |
| `multipleSlots` / `virtualHost` | ✅ | 按 options 映射；`multipleSlots` 默认 false |
| `wx://component-export` / `export` | ✅ | `selectComponent` 返回 `export()` 结果，异常回退实例 |
| `generics` | ✅ | `componentGenerics` + `generic:` 已接通，支持默认实现路径与内置组件默认值；页面级 `generic:x` 通过页面的 `usingComponents`（flow 里的 `pageUsing`）解析 |
| `definitionFilter` | ✅ | Behavior 声明时按引用链执行，`definitionFilterArr` 会补全嵌套过滤器；Component 级写法仍发诊断 |
| `pureDataPattern` | ✅ | JS RegExp 与组件 JSON 字符串均已映射到 service 逻辑树；属性 observer 不触发 |
| `componentPlaceholder` | ✅ | 编译期校验并写入 manifest；逻辑树把 `componentPlaceholder` 传给 glass-easel（页面/组件两级），缺少定义时渲染占位组件；分包 chunk 到达后注册定义，glass-easel 自动替换占位；渲染线程保留内置标签兜底 |
| `trait behaviors` | ✅ | `Behavior.trait()`、`implement()`、trait relation target、`hasBehavior`/`traitBehavior` 已接入 service 逻辑树 |
| `chaining API` | ❌ | `BehaviorBuilder` 的完整链式扩展未暴露 |
| Component-as-page 全套语义 | ✅ | query→properties、methods 页面生命周期、behaviors/observers/relations/styleIsolation/selectComponent/getRelationNodes/hasBehavior 已接入；generics/definitionFilter/pureDataPattern 与普通组件一致，分享/下拉刷新/退出状态回调随页面生命周期接入 |
| `wx://form-field` / `wx://form-field-group` / `wx://form-field-button` | ✅ | 表单字段/分组/按钮语义与 WeChat 对齐；service 侧 behavior 为占位 marker，按钮变体的 formSubmit/formReset 重发在渲染侧 behavior |

> 这使 Vant Weapp、TDesign 等组件库的**核心语义障碍**基本移除；`tests/apps/vant` 与 `tests/apps/weui` 作为回归样例。剩余限制主要是 npm 安装/构建、宿主侧 `wx-*` 内置 behaviors 和异步占位组件。

### 4.6 样式作用域与内置组件边界

Tiny 当前对齐 WebView 渲染模型，采用 Flat DOM + scoped CSS，不使用真实
Shadow DOM：

- `app.wxss` 保持在全局作用域，但每个 compound 都以应用节点的通用 marker
  锚定；class、tag、`*`、id 和裸伪类规则不能通过全局 CSS 穿透页面外节点。
- 页面和自定义组件的 class/tag 由 page/component scope 加 marker class 重写。
  普通 Page 根固定 `shared`；Component-as-page 仅在显式配置时读取
  `styleIsolation`，否则仍为 `shared`。
- `apply-shared` / `shared` 组件额外获得当前 page scope，因此能收到页面规则和
  经 page-scope 模板展开的 app 规则；`isolated` 组件不会获得该 scope。
- 内置组件的 `tiny-*` 宿主是公开样式边界，可用 app/page/component 规则定制。
  其余内部 DOM 由独立的 `tiny-builtin-<tag>` stylesheet scope 保护，外部选择器
  不能直接命中；继承属性、CSS 变量和声明的 `externalClasses` 仍可进入内部。
- `input` / `textarea` 的 `placeholder-class` 通过 `externalClasses` 受控穿透，
  而不是通过取消整个组件的样式隔离实现。

当前仍不等同于浏览器原生 Shadow DOM：宿主 DOM 是扁平树，隔离依赖编译期 marker
和 glass-easel scope 前缀；动态写入且绕过编译器的 CSS 不在保证范围内。

### 4.7 页面形态与宿主

| 能力 | 状态 |
| --- | --- |
| 导航栏（标题/返回/背景色/`navigationStyle: custom`） | ✅ devtool 宿主实现；`wx.setNavigationBarTitle` / `setNavigationBarColor` / `show|hideNavigationBarLoading` 已接 |
| tabBar（内置、`switchTab`、badge/red-dot、show/hide） | ✅ 内置 tabBar 由 devtool 宿主实现；`custom: true` 时 service 为每个 tab 页挂载独立 `tabFrame`，render 挂到页面内容之外，通过 `getTabBar()` / `getTabBar(callback)` 选择（每页一个实例，非宿主级单例） |
| 下拉刷新 | ✅ `enablePullDownRefresh` 才启用下拉手势，`onReachBottomDistance` 控制触底距离（默认 50）；`wx.startPullDownRefresh` 显示指示器，`wx.stopPullDownRefresh` 立即收起 |
| 触底、页面滚动事件 | ✅ devtool 页面帧驱动 |
| 分享菜单/转发/朋友圈 | ✅ `wx.showShareMenu` / `hideShareMenu` 控制 devtool Share 菜单项；分享面板可触发 `onShareAppMessage` / `onShareTimeline` / `onAddToFavorites`；页面无回调时显示未处理 |
| 页面转场动画 | ✅ devtool 页面帧 forward/back/replace 淡入（navigateTo / navigateBack / tab 切换） |
| 页面栈恢复 | ⚠️ devtool Reload 会保存并恢复页面栈、data、`savedExitState`/`exitState`，首屏 `onLoad` 可读 `this.exitState`；普通刷新会合并最新快照。跨会话/原生冷启动的落盘策略仍由宿主决定 |
| 原生组件（video/map/camera/live-player 等） | ❌ |
| 浏览器宿主 | ✅ |
| 原生/JSCore 宿主 | ✅（MVP）iOS：JavaScriptCore service + 每页 WKWebView render，原生导航栏/tabBar、3 会话 LRU、input/textarea 宿主和键盘配件；WebGL/同步读回未接 |
| iframe sandbox / origin 校验 | ❌ |
| 能力协商（capabilities） | ❌ 基本未使用 |

---

## 5. 实测证据

### 5.1 验收门禁

2026-11-18 本地跑 `pnpm accept:glass-easel`，全部通过（45.9s）：

- 编译器/运行时/宿主目标构建（含 fixture 平台约束检查）
- **583 个单元测试**（runtime、host-web-components、template-compiler、stylesheet-compiler、cli、wxs-runtime、bridge、api、manifest、css-units、devtool、simulator）
- 5 段浏览器验收：P0 demo、mini、Taro 3、微信 demo 子集、运行时调试器
- **80 个浏览器步骤**全部通过；P0 覆盖组件语义/样式隔离/button/relations/selectComponent、真实滚动触发的 onPageScroll，WeChat demo 覆盖 swiper autoplay 开关、radio 点击与 WeUI 勾选结构、navigator 点击跳转、WXS 拖拽，devtool 覆盖列表/保活/LRU/tabBar/页面栈上限/每页 render 帧，canvas 覆盖 2D/WebGL/legacy/ECharts
- 2026-11-11 用微信 3.17.5 自动化 fixture 对照 WXS scope：页面模板按页隔离；同页两个组件实例共用同一模块实例，B 页和 A 页重入各自新建模块实例。`wcc` 生成码的 `f_ = __WXML_GLOBAL__.modules` 与 `nv_require` 缓存给出同一结论；Tiny 的 service 页级 runtime、render 每页 runtime 和事件状态回放都按这一边界实现
- 同一对照组里，微信 WXS 事件 handler 把模块变量从 `peek:0` 增到 `peek:1` 后，页面表达式在同一页重渲染时读到 `peek:1`；Tiny 的 render pageframe handler 只执行一次，pageframe 重渲染读取同一模块实例。跨树 `tree.wxsHandler` 回放已移除；service 逻辑模板快照不参与最终渲染，保留独立表达式 runtime 与微信 service 的 compiled template 结构一致
- 2026-12-18 correction: those WXS scope observations were taken while the fixture was still running exparser (missing `glassEaselWebview`). With the real glass-easel runtime, service-side WXS module state is shared across pages and component instances, while WXS handlers run in a separate render-side runtime (their counters are not visible to page template expressions). The service-owned path now implements this; the legacy pageframe path retains the old per-page behavior
- 门禁覆盖的 5 段流程无 console/page error（125 页探针的 pageerror 见 5.2）

这说明现有能力是**真实可运行**的，不是纸面设计。

### 5.2 官方 demo 逐页启动探针

对 `tests/apps/wechat-demo`（125 页，2023-02 基线，已剔除 Skyline/AR/聊天工具）全量编译，用 headless Chrome 逐页 `?path=` 启动：

| 指标 | 结果 |
| --- | --- |
| 成功挂载 | **121 / 125（96.8%）** |
| 有可见文本 | 116 / 125 |
| 页面级报错/崩溃 | 4 页（全部为平台能力缺口） |
| console error | 2（均来自 web-view 嵌入外部文档站点的 `frame-ancestors` CSP 拦截，与运行时无关） |

**探针方法**：`pnpm parity:probe`（已固化为脚本，替代此前的手工步骤）。2026-11-18 复跑结果保持不变：121/125 启动、116 可见、4 个平台 API 失败、2 个 web-view CSP console error。

1. `pnpm compile:wechat-demo` 生成产物到 `tests/host/generated/apps/wechat-demo/generated`（脚本自动执行；`TINY_PROBE_BASE_URL` 可复用已启动的宿主，跳过编译与启服）。
2. 在 5198 端口启动 `tests/host` Vite 服务（`TINY_PROBE_PORT` 可改）。
3. Playwright 逐页打开 `/?app=wechat-demo&path=<page>`，等待 `window.__tinyRuntime`，再 settle 350ms。
4. 收集 `pageerror`、`console.error`、`window.__tinyRuntime.host.diagnostics`，以及 active render iframe `#app` 的子节点/文本（浏览器宿主固定每页一个 render 帧；帧被重建时重取）。
5. 判定：`__tinyRuntime` 出现、`#app` 有子节点、无 pageerror、无 `BOOTSTRAP_ERROR` = booted；否则归类为 `NO_RUNTIME` / `SERVICE_BOOTSTRAP_ERROR` / `RENDER_BOOTSTRAP_ERROR` / `PAGE_ERROR`。
6. 报告写入 `tests/host/generated/parity-report.json`：每页的 `booted` / `hasVisibleText` / `failureClass` / 诊断码 / 耗时，便于和下一次探针对比。

**结果解读**：

- 96.8% 是“能挂载”，不是“功能对齐”。
- 121 页能启动，很大程度是因为不支持的组件降级成普通 DOM、不支持的 API 返回 `undefined` 且只发 warning、很多调用发生在点击之后。
- 4 页失败（`NO_RUNTIME`）的根因**全部是平台能力缺口**，且都发生在首屏 bootstrap：广告实验参数（`ad`）、录音/音频上下文（`voice`）、背景音频管理器（`background-audio`）、后台预取数据（`get-background-prefetch-data`）。明细见附录 A。
- `audio`、`worker`、`ai/mobilenet` 等页在 `onReady`/异步回调里访问缺失的平台对象，会被记为页面错误但仍可挂载；不计入上表的 4 页失败。
- WXS 语义、`this.animate`、`wx.createIntersectionObserver` 造成的失败已清零：`scroll-view`、`bluetooth`、`intersection-observer`、`wxs/movable`、`wxs/sidebar` 全部可挂载。
- 2026-10-26 第十三次探针（旧 117 页基线）：canvas 2D/WebGL handoff 后从 100/117 提升到 108/117；仍保持 0 console error。

### 5.3 官方 demo API 覆盖

从 `tests/apps/wechat-demo`（2023-02 基线）源码中提取到 **148 个唯一 `wx.*` 调用**，其中引擎约支持 **37 个（25%）**；服务 API 总面 73/502：

```text
getSystemInfo / getSystemInfoSync / getStorageSync / setStorageSync
navigateTo / navigateBack / request / getNetworkType / getBatteryInfo
showToast / showLoading / hideLoading / showModal / showActionSheet
setClipboardData / getClipboardData / vibrateShort / vibrateLong
getSetting / login / canIUse / createIntersectionObserver
switchTab / setTabBarStyle / setTabBarItem / setTabBarBadge / showTabBar / hideTabBar
onThemeChange / offThemeChange / hideToast / getFileSystemManager
createAnimation / createCanvasContext / createSelectorQuery
getMenuButtonBoundingClientRect / getPerformance
```

其中 `login` 只是宿主 stub code，`openSetting/authorize` 还没有真实权限模型；`createCanvasContext` 已接 OffscreenCanvas handoff；`createSelectorQuery` 已支持页面/组件作用域、节点 rect/dataset 和 canvas node；`createIntersectionObserver` 的页面/组件 `this.*` 与 `wx.*` 入口都已接通 service→render（`wx.createIntersectionObserver(component?, options?)` 会解析到同一个 page/component 作用域的 observer）；`createAnimation` 只映射最终态；`getFileSystemManager` 只有 fail stub。真正“能用”的核心 API 约 20–24 个。

### 5.4 为什么“96.8% 启动”和“61.1% 对齐”不矛盾

| 口径 | 回答的问题 | 结果 |
| --- | --- | --- |
| 启动率 | 页面能不能挂载？ | 96.8% |
| 功能对齐 | 页面上的功能是否按微信语义工作？ | ~61.1% |
| 生产可替换 | 普通业务小程序能否直接上线？ | < 20% |

启动率高，是因为引擎“尽量不崩”；功能对齐仍只有约 61.1%，是因为平台 API、原生组件和剩余组件属性/事件仍有大量缺口；组件语义、路由、双树 pageframe 和页面 chrome 补齐只把框架与页面维度的短板抬了一部分。

---

## 6. 已经对齐的部分

这些是实打实的能力，不是占位：

### 6.1 WXML 编译器

- `wx:if` / `wx:elif` / `wx:else` / `wx:for` / `wx:for-item` / `wx:for-index` / `wx:key`
- `template` / `import` / `include`、命名模板、递归模板
- `slot` / 作用域插槽、`generic:`、`model:` 双向绑定
- `wxs` / `sjs`、`bind` / `catch` / `capture-bind` / `mut-bind`
- 表达式、注释、HTML 实体、`data-*`、`mark:*`
- 源码 7,241 行，基本是 glass-easel 编译器的完整移植
- npm 构建：`package.json#dependencies` 递归解析 `node_modules`，支持 `miniprogram` 字段、`miniprogram_dist` 约定、pnpm 符号链接、传递依赖和 `miniprogram_npm` 预构建树优先
- 配置校验：`app.json` 的页面/分包/tabBar/`lazyCodeLoading`，`project.config.json` 的 `miniprogramRoot`、`compileType`、`packOptions.ignore`
- 主题变量：`themeLocation`/`darkmode` → `theme.json` 读取校验，`window`/`tabBar`/页面窗口字段的 `@变量` 按 light/dark 解析，WXSS 注入 `--变量`
- TS 语义检查：`tsconfig.json` 存在时自动运行，缺失时注入小程序全局声明；也可用 `CompileOptions.typecheck` 显式开关

### 6.2 WXSS 编译器

- `rpx`、`@import`、`@media`、`@supports`、`@keyframes`、`:host`
- class/tag 作用域、source map
- 850 行，行为接近 glass-easel 的 Rust 版 transformer

### 6.3 双侧树运行时与 bridge

- service 线程运行权威的 glass-easel 树（数据、属性、observer、relations、生命周期与用户页面/组件 WXML 求值）；render 线程不再加载或求值用户模板，仅作为无模板节点镜像，负责内置组件、slot 投影、样式、布局、手势、WXS handler 执行、查询和动画（ADR-0035）
- 身份与协议：service 可见节点（页根、组件、元素、文本、virtual/fragment）均使用共享 service id；首屏 `tree.flow` 发送无模板组件壳 `define`、`ready`、初始 `nodeOps`、样式、`wxsModules` 与可选 `tabFrame`；后续 `tree.patch` 仅发增量 `nodeOps`、懒分包新 `definitions`、`componentData` 和 `ack`；事件走 `tree.event`，selector query / IntersectionObserver 走 `query.*`，动画走 `tree.animate`
- 后端模式预留：`LogicTreeAdapterOptions.selectBackend` 支持按页选择后端上下文（WebView 默认 Shadow 通道 `mode = 1`，预留未来 Skyline 的 `BackendMode.Composed` `mode = 2` 原生后端）
- devtool 为每页创建独立 render 帧；service / render 不直接通信，由 host + MessageChannel 转发
- 握手、超时、批处理、JSON-safe 校验
- 结构化诊断：compile / transport / service / render / host；新增 `TREE_COMPONENT_DESYNC`、`UNSUPPORTED_COMPONENT_GENERIC`
- 跨线程只走版本化消息，不直接读 iframe 全局

### 6.4 框架基本功

- App / Page / Component 注册
- 页面栈、页面 query、`getCurrentPages`、`getApp`
- `setData` 支持 `a.b[0]` 路径
- 事件冒泡/捕获、`dataset`、`target`/`currentTarget`、自定义事件
- `event.target`/`currentTarget` 带 `offsetLeft`/`offsetTop`/`offsetWidth`/`offsetHeight`；render 线程直接解析最内层 target 的 id/dataset，页级和组件 shadow 内的嵌套元素都不再需要 service 侧回查
- 自定义组件 properties/data/methods/lifetimes/pageLifetimes/slots
- `behaviors` / `observers` / `relations` / `externalClasses` / `definitionFilter`
- `styleIsolation` / `addGlobalClass` / `shared`、`selectComponent` / `selectAllComponents` / `selectOwnerComponent`
- `generics`（`componentGenerics` + `generic:`）、`pureDataPattern`
- 路由 `navigateTo` / `navigateBack` / `switchTab` / `redirectTo` / `reLaunch`
- 页面生命周期 14 项（含 `pageLifetimes.resize`）、应用生命周期 7 项
- Component-as-page：query→properties、`methods` 页面生命周期、behaviors/observers/relations/styleIsolation
- 组件定义/关系/生命周期在 service 逻辑树；render 按组件 id 挂载并按同一份模板求值 shadow tree，不持有 app data、observer 或 relations
- 页面/组件 `this.createSelectorQuery` 与 `this.createIntersectionObserver` 已接入逻辑树；query/intersection 由 render 树解析
- 子包页面直接启动（编译为独立 service chunk，按需加载）

### 6.5 真实兼容证据

- Taro 3 React 产物（todo）能跑：`webpackJsonp`、递归模板、外部 WXS、Redux 列表均通过
- 微信官方 demo 子集（2023-02 基线）121/125 页能挂载，116 页有可见文本
- ECharts 通过 service 离屏 canvas → PNG 帧 → render `drawImage` 跑通
- 内置组件、页面样式、`app.wxss` 作用域在验收中有真实断言
- P0 新增 5 步组件语义验收：Behavior/observer、styleIsolation 矩阵、externalClasses、relations、selectComponent
- WeChat demo 覆盖 swiper autoplay 开关、radio 点击与 WeUI 勾选结构（label 转发去重后单选/自动播放）
- 页面/组件级 IntersectionObserver 已有 service→host→render 集成用例

### 6.6 调试器

- 运行时状态、诊断、元素树
- 测试应用列表 / 3 应用保活 / Navigate / Back / Reload / Close app / `maxPageStack`
- 对“运行时级调试”够用，但不是完整微信开发者工具

---

## 7. 关键缺口与优先级

> 本节是缺口与优先级的唯一清单，不再维护单独的第 10 节“进度清单”勾选表：
> 完成度看第 3 节，变更记录看第 9.4 节，避免同一批状态在多个地方重复且过期。

### P0：不补就跑不了普通业务小程序

| 缺口 | 影响 | 建议 |
| --- | --- | --- |
| `wx.uploadFile` / `downloadFile` | `request` 已接 fetch，但上传/下载缺失 | 基于宿主网络桥补 upload/download |
| storage 持久化 + batch | 异步/remove/clear/info 已接，但只存在宿主内存快照，刷新即丢 | 持久化到 localStorage/IndexedDB，补 batch |
| 登录/支付 | 商业化能力缺失 | P0 末或 P1 初 |

### P1：组件与页面语义

**已完成**：`behaviors` / `observers` / `relations` / `externalClasses` / `styleIsolation` / `addGlobalClass` / `selectComponent` / `generics` / `definitionFilter` / `pureDataPattern` / trait behaviors。剩余：

| 缺口 | 影响 |
| --- | --- |
| `chaining API` | `BehaviorBuilder` 的完整链式扩展仍不可用 |

| scroll-view/input/swiper/button 属性与事件补全 | 已实现组件“形似神不似” |
| `canvasToTempFilePath` / `wx.createOffscreenCanvas` / node 事件 | selector-query 2D/WebGL 动画、图片与触摸已可用；导出、独立离屏画布与 node 事件仍缺 |
| animation 多 step / 回调 | 复杂动画不可用 |
| 预下载策略 | `preloadRule`、独立分包入口与异步组件 chunk 已接；按网络/时机的预下载策略仍缺 |
| npm 安装 | 构建已支持 `node_modules` → `miniprogram_npm`；仍不执行 `npm install`，依赖需由用户/CI 预先安装 |
| 内置组件默认样式剩余项 | button/scroll-view/input 已对齐；剩余长尾属性/视觉仍不完全一致 |

### P2：平台能力与生产化

| 缺口 | 影响 |
| --- | --- |
| 生产级原生宿主 | iOS MVP 已跑通；Android、原生网络/媒体能力和上架级稳定性仍缺 |
| 原生网络桥、媒体、地图、视频、文件、Worker、订阅消息/客服等平台扩展 | 平台能力缺失 |
| 性能基线（启动/首屏/setData/内存/长时运行） | 无法回归 |
| 视觉回归、安全测试、原生测试 | 生产质量不可控 |
| iframe sandbox / origin 校验 / 能力协商 | 部署安全与多宿主适配 |

---

## 8. 补齐路线与预期

以下百分比是按同一权重表的估算，不是承诺：

| 阶段 | 补齐内容 | 预计完整度 |
| --- | --- | --- |
| **P0：能跑常见业务** | 真实登录/支付、上传/下载；navigator、redirectTo/reLaunch、下拉刷新、分享面板、picker/textarea/form 已补 | **~61%** |
| **P1：组件与页面语义** | chaining；补全常用组件属性事件；canvas 2D/交互；animation 多 step；预下载策略 | **~65–70%** |
| **P2：平台能力与生产化** | 原生宿主、网络桥、登录/支付/分享、媒体/地图/视频、文件系统、Worker；性能/视觉/安全基线 | **~80%+** |

**最短路径**：组件语义、路由、生命周期、双树 pageframe 和页面 chrome 已补齐；下一步优先补真实平台 API、原生组件和跨会话冷启动恢复。浏览器 devtool 与 iOS 已复用同一套页面 chrome 语义，继续打磨编译器的收益已经很小。

---

## 9. 维护指南

### 9.1 复测命令

```bash
# 完整门禁（构建 + 单测 + 5 段浏览器验收）
pnpm accept:glass-easel

# 只跑单测
pnpm --filter @tiny/runtime test
pnpm --filter @tiny/cli test

# 编译微信官方 demo 子集
pnpm compile:wechat-demo

# 125 页探针（编译 + 启服 + 逐页 headless Chrome）
pnpm parity:probe

# 启动测试宿主（默认 P0 demo；微信 demo 可用 ?path= 指定页面）
pnpm --filter @tiny/cli exec vite --config ../../tests/host/vite.config.ts --port 5174
```

### 9.2 更新本文的步骤

1. **跑门禁**：确认单测/浏览器验收仍通过；记录测试数量与步骤数。
2. **重数组件与组件语义**：对照[微信组件文档](https://developers.weixin.qq.com/miniprogram/dev/component/)与 [tags.ts](../hosts/web-components/src/tags.ts:1)，更新 39/60、分类表、属性/事件表；同时按第 4.5 节更新 behaviors/observers/relations/styleIsolation/selectComponent 状态。
3. **重数 API**：对照[微信 API 索引](https://developers.weixin.qq.com/miniprogram/dev/api/)与 [api](../packages/api/src/index.ts:1) + [sdks/web/src/threads/service.ts](../sdks/web/src/threads/service.ts:1) 的 `apiExtensions`，更新 73/502、能力表。
4. **重数生命周期/路由/配置**：对照第 4.3、4.4 节逐项打勾。
5. **重跑 125 页探针**：`pnpm parity:probe`，按 `tests/host/generated/parity-report.json` 更新启动率、可见文本与失败明细。
6. **重算总分**：更新第 3 节表格的完成度/加权分；如果权重调整，在变更记录中说明。
7. **更新变更记录**：日期、变更摘要、新的总分。

### 9.3 探针口径说明

- 探针使用 `tests/apps/wechat-demo` 的 125 个页面（app.json 的 `pages` + subpackage）。
- “booted”只代表 `window.__tinyRuntime` 出现、render `#app` 有子节点、无 pageerror；不代表页面功能正确。
- 不支持的组件/API 的 warning 不计入失败；这也是启动率偏高的原因。
- 如果后续补了原生组件/网络能力，探针应增加“关键页面交互”断言，而不是只看启动。

### 9.4 口径变更记录

| 日期 | 变更 | 完整度 |
| --- | --- | --- |
| 2026-12-18 | 完成 ADR-0035 / #65 对齐与切流：微信 3.17.5 WebView 真实切到 glass-easel（`glassEaselWebview: true` + `setting.useGlassEaselForWxml: true`，`check:fixture-platform` 强制两者）；service-owned 节点树成为唯一默认路径，render 与 iOS WKWebView 不再加载用户模板；移除旧 pageframe/`renderHints`/`componentFlow`/`templateEvent` 结构协议；补齐 `setClassAlias`、动态 WXS binding 增删、service-owned custom tabBar、增量 slot 更新与按页 Shadow/Composed 后端选择；默认路径 `pnpm parity:wechat:compare` 16 checkpoints 1:1，完整 6 阶段门禁与 `sdk:web:check` / `tiny:dev:check` 全绿 | **61.13%（口径未变）** |
| 2026-11-18 | 第四十五次校准：双树 pageframe 按微信 3.17.5 对拍 16 个检查点；trait/mut-bind 收口；button/scroll-view/input 组件对齐；devtool 抽离 host-driven simulator；页面栈/data/`savedExitState`/`exitState` 恢复；自定义 tabBar 改为独立页级 `tabFrame`；iOS 原生页面 chrome、3 会话 LRU、input/keyboard 宿主。583 单测 / 80 步 / 9 fixture；页面形态 45→58、宿主 18→25、开发工具 47→55、质量 62→68，总分 58.34→61.13 | **61.13%** |
| 2026-11-12 | 事件与 trait 收口：`mut-bind` 将 `MutLevel` 传入 render listener；`tree.event`/`tree.templateEvent` 携带最内层 target locator，覆盖页级与组件 shadow；`Behavior.trait()`、`implement()`、trait relation target、`hasBehavior`/`traitBehavior` 接入 service 逻辑树。532 单测；P0 浏览器验收通过 | **61.13%（第 45 次统一校准）** |
| 2026-11-12 | WXS descriptor 与 3.17.5 对齐：移除官方不存在的 `getData()` 扩展，fixture 改用 `getDataset()`；530 单测和五段浏览器门禁通过 | **61.13%（第 45 次统一校准）** |
| 2026-10-24 | 初始快照：WebView 基准、117 页探针、加权评分 | **31.3%** |
| 2026-10-24 | 第二次同步：补齐自定义组件高级语义（behaviors/observers/relations/externalClasses/styleIsolation/selectComponent）；框架 42→58、样式 62→68；115 单测 + 45 浏览器步骤 | **34.77%** |
| 2026-10-24 | 第三次同步：Component-as-page 核心语义接入（query properties、methods 生命周期、behaviors/observers/relations/styleIsolation）；框架 58→60；116 单测 | **35.13%** |
| 2026-10-24 | 第四次同步：button 对齐 2.7.0 核心属性/默认样式，内置共享 wx-base/wx-hover/wx-label-target；内置组件 30→32；120 单测 / 46 步 | **35.47%** |
| 2026-10-24 | 第五次同步：内置组件属性/默认样式与事件面成批对齐（canvas 触摸/longtap、input 组合/选区、button open-type 失败回调、scroll-view refresher/drag/scroll 边界）；属性 119/146、事件 44/46 | **36.18%** |
| 2026-10-25 | 第六次校准：重新跑完整门禁；148 单测（runtime 56） / 46 浏览器步骤；修正文档中的事件覆盖与测试计数 | **36.18%** |
| 2026-10-25 | 第七次同步：补齐 request、异步 storage、网络/电池/剪贴板/震动、modal/loading/actionSheet、login stub、share menu、canIUse/nextTick；API 8%；150 单测 | **36.58%** |
| 2026-10-25 | 第八次同步：新增 textarea/form/picker 三个常用内置标签（form 收集、picker selector/date/time、textarea 事件）；内置组件 36→38；151 单测 | **36.92%** |
| 2026-10-25 | 第九次同步：补主题/键盘监听、getUserProfile/getUserInfo、tabBar/导航栏/pageScrollTo、hideToast、getFileSystemManager 等高频 API 面；API 8→12%；151 单测 | **37.72%** |
| 2026-10-25 | 第十次同步：新增 picker-view / picker-view-column（滚动列、columnchange、value 数组）；格式化 WXML 模板；内置组件 38→39；152 单测 | **37.89%** |
| 2026-10-25 | 审计与方案：新增 [内置组件参考差异与修复方案（归档）](./archive/component-reference-history.md)，逐项对照微信 2.7.0 的结构/逻辑/CSS，并给出目标模板/CSS/TS 改造与验收清单 | **37.89%** |
| 2026-10-25 | 修复：virtualHost 内置组件丢失 `data-*` 属性；WeChat demo 的 `[data-weui-theme]` 重新生效，深色系统下恢复浅色主题变量；新增 dark color-scheme 验收 | **37.89%** |
| 2026-10-25 | 文档维护：移除重复且长期未同步的“进度清单”章节；缺口统一看第 7 节，变更看第 9.4 节 | **37.89%** |
| 2026-10-25 | 宿主迁移：23 个内置组件从 `virtualHost` + 内层根迁移为真实 `tiny-*` 宿主；`class`/`style`/`id`/`data-*`/`hidden` 与属性反射落到宿主，根级 `.tiny-*` 样式上移；新增宿主事件监听与 group 子项回传；P0 + mini 浏览器验收保持通过 | **37.89%** |
| 2026-10-25 | 视觉结构重写：checkbox/radio 改为 22×22 自定义控件，switch 改为 52×32 轨道+滑块，slider 改为自定义 track/thumb + 透明 range 交互层；保留视觉隐藏原生 input 与既有属性/事件/表单语义；新增尺寸/结构浏览器断言 | **37.89%** |
| 2026-10-25 | 全局标签选择器映射：`app.wxss` 的 `view`/`button`/`input`/`canvas` 等 tag 规则编译为 `tiny-*` 宿主选择器；scoped 页面/组件继续使用 marker class；修复后代选择器中的 tag 未 scoped 的问题 | **37.89%** |
| 2026-10-25 | icon 对齐 WeUI 字体实现：内嵌 `@font-face`、15 种 type 的 `::before` 字形与参考颜色表；`i` 宿主内渲染并支持 `size`/`color`/`aria`；补浏览器 fontFamily/伪元素断言 | **37.89%** |
| 2026-10-25 | image 对齐参考结构：`div` 背景图 + 隐藏 probe `<img>` + fallback slot，补 320×240/inline-block、各 mode 的 background-size/position、widthFix/heightFix 比例计算与 load/error 宽高 | **37.89%** |
| 2026-10-25 | picker-view / picker-view-column 对齐参考结构：mask/indicator 下放到 column，`translateY` 吸附滚动、点击定位、value 同步、columnchange/pickstart/pickend；内置模板内部统一改用原生 `div`/`span` | **37.89%** |
| 2026-10-25 | picker 采用参考 wrapper + slot 结构，原生 select/date/time 改为透明覆盖层；slot 当前值恢复展示，change/disabled 语义保持 | **37.89%** |
| 2026-10-25 | picker 自绘浮层：wrapper + slot + toolbar + picker-view 列，支持 selector/multiSelector/date/time 的 cancel/confirm/columnchange；region 仍缺 | **37.89%** |
| 2026-10-25 | picker-view-column 补 pointer 鼠标拖动（与 touch 共用吸附逻辑）；修正 content 居中方式，避免百分比 padding 按宽度计算 | **37.89%** |
| 2026-10-26 | devtool 页面栈改为每页独立 render iframe（隐藏页保留 DOM/滚动位置，返回不再重建）；补 `onPageScroll`/`onReachBottom`/`onResize` 与 Lifecycle 时间线；页面生命周期 5→8/14；运行时测试 62 条，完整浏览器门禁通过（总分未重算） | **37.89%** |
| 2026-10-26 | 内置 tabBar：app.json 配置解析、tab 页缓存、`switchTab`、`onTabItemTap`、badge/red-dot/show/hide/style/item API；devtool 渲染 tabBar 并按可用高度调整页面帧；页面生命周期 8→9/14、路由 2→3/5；mini 验收新增 tab 切换 | **37.89%** |
| 2026-10-26 | Devtool 多应用工作台：默认测试应用列表、点击启动、最近 3 个应用保活/LRU、圆圈回列表、每个应用独立线程组；runtime 页面栈默认上限 10，宿主可通过 `maxPageStack` 配置；168 单测 + 48 步浏览器验收 | **41.91%** |
| 2026-10-26 | `app.wxss` 类选择器生效：页面组件增加全局 extra style scope，页面元素同时保留无前缀类名，全局 `.container` 等规则不再失效；编译输出 page-scope 模板，render 线程按页面 scope 展开并按 app → 页面 → 组件顺序注册，`apply-shared`/`shared` 组件内部也能收到全局 app class，`isolated` 不受影响；P0 验收新增全局 class 颜色断言 | **41.91%** |
| 2026-10-26 | 第十一次校准：按当前 HEAD 重数——23/60 标签、65/502 API、9/14 页面生命周期、3/5 路由、167 单测；P0 组件视觉重写完成，页面形态按 devtool 宿主保守计 25%；总分 37.89→41.91 | **41.91%** |
| 2026-10-26 | 第十二次校准：P1 组件收口（input/textarea wrapper、button native/longtap、form-field/reportSubmit、swiper 绝对布局、scroll-view 三层、progress ARIA/动画）、app.wxss class 规则作用域修复；180 单测 / 47 步；总分 41.91→44.23 | **44.23%** |
| 2026-10-26 | Devtool 移动端设备识别：手机/平板浏览器显示“请在电脑端访问”提示页，不加载 launcher/runtime；桌面端行为不变；`?desktop=1` 保留显式绕过；devtool 验收新增移动端 UA 步骤，总步数 48 | **44.23%** |
| 2026-10-26 | 第十三次校准：canvas 2D/WebGL 通过 OffscreenCanvas handoff 接入真实同步 context；117 页探针 100→108 启动、104 可见、9 失败；51 步浏览器验收；总分 44.23→44.67 | **44.67%** |
| 2026-10-27 | 样式边界收口：app 全局规则按应用 marker 锚定，page-scope 模板同步保护 `*`/tag/id/裸伪类；内置组件拆分公开 host 样式与独立 `tiny-builtin-<tag>` 私有样式，降低 app/page/component 规则对内部 DOM 的穿透；`placeholder-class` 改为 external class；P0 增加全局泄漏与受控穿透断言，总分暂未重算 | **44.67%** |
| 2026-10-27 | 第十四次同步：`generics`（componentGenerics + generic:）、`definitionFilter`、`pureDataPattern` 落地；`redirectTo`/`reLaunch`、下拉刷新、分享/收藏/退出状态回调、`onError`/`onPageNotFound`/`onUnhandledRejection`/`onThemeChange` 接入；页面生命周期 9→14/14、应用生命周期 3→7/7、路由 3→5/5、组件语义 8→11/12；runtime 83 单测，总分 44.67→48.80 | **48.80%** |
| 2026-10-28 | 第十五次校准：IntersectionObserver 桥接、split-tree 运行路径、Vant/WeUI fixture；修正已实现但未记录的项（group 受控 value、switch type=checkbox、input placeholder-style、image lazyLoad、radio label 点击去重、页面级 query/intersection）；221 单测 / 53 步；117 页探针保持 108 启动、104 可见、9 失败；总分保持 48.90 | **48.90%** |
| 2026-10-28 | 阶段 2 起步：`navigator` 落地为真实 `tiny-navigator` 宿主（复用 hover 行为，`hover-class`/`hover-start-time`/`hover-stay-time` 按 WeChat 默认值），点击经新协议 `tree.hostAction` 交给宿主的 5 个路由 API，`target="miniProgram"`/非法 `open-type`/空 `url` 发结构化诊断；内置标签 23→24/60，wechat-demo 验收新增“点击 navigator 跳转”步骤，243 单测 / 54 步；总分 49.16→49.33 | **49.33%** |
| 2026-10-28 | WXS 交互打通：`Q.C` 事件包装器给 WXS handler 传 ComponentDescriptor（`selectComponent`/`selectAllComponents`/`getDataset`/`getData`/`setStyle`/`callMethod`，并兼容旧式 `event.instance`），非 WXS 监听保持 glass-easel 默认的 method caller 绑定；`setStyle` 合并内联样式并触发 `tree.patch`；logic backend 记录 element↔node 反向映射、shadow root 增加 host 指针（顺带修正组件作用域 selector/intersection/animate 的根解析）；触摸事件把 `touches`/`changedTouches` 挂到事件对象并物化坐标；`wxs/movable` 拖拽进入 wechat-demo 验收；246 单测 / 55 步；总分未重算 | **49.33%** |
| 2026-10-28 | 宿主去掉隐式“当前页”：`inspectTree` / `pullDownRefresh` / `share` / `saveExitState` / `setTheme` 改为显式 `pageId`，runtime 不再持有 `activePageId` 或猜页；未连接页的 tree 消息仍按页暂存（service 在 bootstrap 内就会发首帧 flow，协议上必须缓冲），打开时投递、关闭时丢弃，超过 16 页上限或无 pageId 的页面级消息报 `RENDER_SESSION_MISSING`；帧可见性仍由宿主 connector 持有 | **49.33%** |
| 2026-10-28 | 宿主收敛为单一 render 连接方式：删除 `renderTransport` / `primaryRender` 单连接模式，`RuntimeHostOptions` 只接受 `renderConnector`；25 处 runtime 单测改用内存 connector（`connect`/`activate`/`disconnect` 从此进单测，覆盖与浏览器宿主相同拓扑）；同时清掉 render bootstrap 的死 payload（`manifest`/`initialData`/`styleMode`/`componentSchemas`/`pageComponents`）、恒空的 `components` 回传链、`flushRenderEvents` 的 canvas 重复分支与过宽的 `domain` 联合、`getRenderConnection` 的插入序兜底；245 单测 / 54 步 | **49.33%** |
| 2026-10-28 | 第十六次校准：内核收尾——WXS 改为宽松求值（`Q.S` + `Function`，修掉 ESM 严格模式下的隐式全局 `ReferenceError` 与内联 `<wxs>` 的 `D is not a function`）、`this.animate`/`clearAnimate`、`wx.createIntersectionObserver`、`tree.event` 的 target/currentTarget 几何；117 页探针固化为 `pnpm parity:probe`；117 页 108 启动、108 可见、9 失败（全部平台 API），WXS/animate/intersection 失败清零；237 单测 / 53 步；总分 48.90→49.16 | **49.16%** |
| 2026-10-28 | 第十七次校准：WXS ComponentDescriptor、connector-only render 连接、显式 pageId 宿主动作、死代码清理；117 页探针复跑 108 启动、108 可见、9 失败（全部平台 API）；246 单测 / 55 步；总分保持 49.33 | **49.33%** |
| 2026-10-28 | 第十八次校准：恢复渲染树到页面生命周期的链路——render 入口重新安装滚动容器桥，宿主把 `page.scroll` / `reachBottom` / `pullDownRefresh` 从 render 连接转发给 service，`onPageScroll` / `onReachBottom` 重新由真实滚动驱动；清掉 `data.setData`、`page.getInitialData` 和 render 侧 `page.*` ack 桩；247 单测 / 56 步；P0 新增滚动页面与 onPageScroll 验收步骤；总分保持 49.33 | **49.33%** |
| 2026-10-29 | 第十九次校准：WXS 共享 runtime/事件本地执行、事件合成层（tap/longpress 以触摸为主）、scroll-view 横向滚动与 enable-flex、Vant popup external class、devtool 迁移 Vite；288 单测 / 58 步；117 页探针保持 108 启动、108 可见、9 失败（全部平台 API）；总分 49.33→49.92 | **49.92%** |
| 2026-10-29 | 第二十次校准：iOS 宿主 MVP（SwiftUI + WKWebView + JavaScriptCore，全部 7 个 fixture 模拟器 smoke，真机签名构建/安装）；宿主/平台 15→18、页面形态 25→28、质量/验证 60→61；117 页探针保持 108 启动、108 可见、9 失败、0 console error；总分 49.92→50.55 | **50.55%** |
| 2026-11-04 | 第二十一次校准：微信官方 demo 子集切到 2023-02-23 基线（`7189b9c`，111 页）；修复该基线遗留的 88 页 `common` 模板引用（少一层 `../`）与导航栏 `system` 缺失；WeChat demo 验收改为 swiper autoplay 开关 + radio 视觉两步（61 步）；111 页探针 107 启动、102 可见、4 失败（全部平台能力）、0 console error；加权分保持 50.55 | **50.55%** |
| 2026-11-05 | 第二十二次校准（2.33.0 口径）：双侧树切到两次求值模型（`define`/`tree`/`ready`，组件模板两侧各自求值），元素 id 下沉为渲染侧本地 id + 组件作用域 locator，`wx://` behaviors 改为 6 个 service 侧占位 marker（functional-page 按基线不做），页面级 `generic:x` 与表单节点 props 收集落地；组件口径按 2.33.0 重算为 39/60（40 个目标全落地）；388 单测 / 61 步；125 页探针 121 启动、116 可见、4 失败（全部平台能力）、2 条 console error（web-view 的 CSP frame-ancestors，非运行时错误）；框架 88→90、内置组件 57→65、质量 61→62，总分 50.55→52.30 | **52.30%** |
| 2026-11-06 | 新增 `base64ToArrayBuffer` / `arrayBufferToBase64`（纯 service 实现，支持空白/省略 padding、二进制与大缓冲；API 71→73，wx API 14.1%→14.5%，总分 52.30→52.38） | **52.38%** |
| 2026-11-10 | 第二十三次同步：npm 构建（传递依赖/`miniprogram` 字段/预构建树）、`project.config.json` 的 `miniprogramRoot`/`compileType`/`packOptions.ignore`、app.json 分包与 tabBar/`lazyCodeLoading` 校验、manifest `subPackages` 元数据、TS 语义检查、页面/组件路径式注册（编译注入 hint + registry 按路径绑定）；481 单测 / 66 步；编译/构建 76→88，总分 52.38→53.58 | **53.58%** |
| 2026-11-10 | 第二十四次校准：补齐 `pageLifetimes.resize`（page root + 逻辑树组件 + `onResize` 同帧下发）；483 单测；框架 90→91，总分 53.58→53.76 | **53.76%** |
| 2026-11-10 | 第二十五次同步：分包按需加载落地（组件归属计算、`subPackages[].service`、`service.<pkg>.js` 拆分、启动/导航前 ensure、组件定义增量刷新；浏览器/iOS 宿主接入 `loadSubPackage`）；483 单测 / 66 步；编译/构建 88→95、框架 91→94，总分 53.76→55.00 | **55.00%** |
| 2026-11-10 | 第二十六次同步：`preloadRule` 编译校验 + manifest 归一化 + 运行时页面进入后预取（并发去重、失败不影响页面；迷你 fixture 增加预取用例，实测主页面加载会请求 `service.packageA.js`）；483 单测 / 66 步；编译/构建 95→97、框架 94→96，总分 55.00→55.56 | **55.56%** |
| 2026-11-10 | 第二十七次同步：`preloadRule.network` 门控（`wifi` 需宿主 `preloadNetwork`，缺省不预取）+ `componentPlaceholder` 编译校验与 manifest 归一化（tag/目标校验，只接受内置占位标签）；485 单测；编译/构建 97→98、框架 96→97，总分 55.56→55.84 | **55.84%** |
| 2026-11-10 | 第二十八次同步：`componentPlaceholder` 渲染落地——渲染线程 mount 前把没有 `define` 的组件节点替换成内置占位标签（保留子节点/属性），service flow 携带 manifest 解析好的占位表（含 flow 级单测）；490 单测；框架 97→98，总分 55.84→56.02 | **56.02%** |
| 2026-11-10 | 第二十九次同步：项目主题变量落地——`themeLocation`/`darkmode` 读取 `theme.json`，校验 light/dark 并检查变量类型；`window`/`tabBar`/页面窗口字段的 `@变量` 分别解析为 `effective`（light）与 `darkEffective`（dark）；WXSS 注入 `:root{--name:...}` 与 `prefers-color-scheme: dark` 覆盖；492 单测；编译/构建 98→99，总分 56.02→56.12 | **56.12%** |
| 2026-11-10 | 第三十次同步：独立分包入口运行时落地——主包 App 不加载、`getApp()` 为 null、独立分包不能导航到主包/其他分包、全局 `usingComponents` 不注入独立分包；新增浏览器验收步骤。异步组件 chunk 经实测被逻辑树“无定义降级为普通元素”挡住，未强行改造。494 单测 / 67 步；框架 98→99，总分 56.12→56.30 | **56.30%** |
| 2026-11-10 | 第三十一次同步：逻辑树接入 glass-easel 原生 `placeholders`（页面/组件两级），缺少定义时输出占位组件边界；实测晚注册仍未触发自动替换，异步 chunk 继续挂起。495 单测；分数不变 | **56.30%** |
| 2026-11-10 | 第三十二次同步：异步组件 chunk 打通——未注册组件的 using 目标改为绝对路径（glass-easel 按 owner 相对解析曾导致 waiting key 不匹配），逻辑树 placeholders + 晚注册自动替换；编译器把带 `componentPlaceholder` 的跨包组件留在分包并记录 `asyncSubPackages`，页面挂载后异步加载并自动替换；mini 验收新增“占位→真实组件”步骤。495 单测 / 68 步；分数不变（仍缺 trait/chaining、增量构建） | **56.30%** |
| 2026-11-10 | 第三十三次同步：边界修正——service entries 用 esbuild `splitting` 共享 `chunks/`，跨包模块单实例；iOS 改用 eager `service.all.js`（JSCore 无 ESM loader）；独立分包页面跳主包 `app.wxss`，验收增加 computed style 断言。495 单测 / 68 步；分数不变 | **56.30%** |
| 2026-11-10 | 第四十二次同步：页面栈恢复补 query——runtime state 的 page 详情携带 query，devtool 保存 `{path,query}` 并在刷新后按完整路由重建；验收断言 `?from=restore` 恢复。497 单测 / 74 步；页面形态 44→45，总分 58.22→58.34 | **58.34%** |
| 2026-11-10 | 第四十一次同步：分享菜单可见性——`wx.showShareMenu`/`hideShareMenu` 经 host API 同步 chrome 菜单项，`updateShareMenu` 继续透传；新增 devtools 验收。497 单测 / 74 步；分数不变 | **58.22%** |
| 2026-11-10 | 第四十次同步：自定义 tabBar——`tabBar.custom` 发现 `custom-tab-bar/index`，注入 tab 页模板并注册为页面组件；`this.getTabBar()` 返回页面内实例；`wx.switchTab` 切换；新增 custom-tab fixture 和 devtools 验收。497 单测 / 73 步；页面形态 40→44，总分 57.74→58.22 | **58.22%** |
| 2026-11-11 | 双树页级收口：`PageTreeManager` 持有页根、component data 基线和页内组件实例表；组件实例编号按页重置；custom tabBar 改为独立页级 `tabRoot`，flow 增加 `tabRoot`，patch 增加 `tabPatches`，编译器不再向 tab 页模板注入 `<custom-tab-bar />`；`getTabBar(callback)` 支持延迟解析。511 单测；完整 P0 浏览器门禁通过 | **61.13%（第 45 次统一校准）** |
| 2026-11-11 | 页面恢复收口：HostCore/WebHost 新增 `initialExitState`，首屏 `onLoad` 可读 `this.exitState`；`onSaveExitState` 改为在 `onHide` 后保存；`snapshotState`/`restoreState` 携带 `savedExitState` 与 `exitState`；devtool Reload 持久化整栈 data，普通刷新按页面身份合并快照，避免 runtime state 覆盖保存值；新增启动页 exitState 与刷新回归。521 单测；完整 P0 浏览器门禁通过 | **61.13%（第 45 次统一校准）** |
| 2026-11-11 | 组件定义页级收口：`PageComponentManager` 改为按页面 `usingComponents` 的传递闭包（含 generic 默认组件）维护可见 schema；首屏 flow 只发送该页可见的 `define`，lazy 组件只进入声明它的页面，不再把全局 definition 表广播给所有页面。522 单测；完整 P0 浏览器门禁通过 | **61.13%（第 45 次统一校准）** |
| 2026-11-11 | WXS 页级状态收口：依据 `wcc -d -ds` 的 `__WXML_GLOBAL__.modules`/`nv_require` 实现，service 和 render 都按 page tree 维护模块表，页面模板、组件模板和同页组件实例共享，页面卸载释放；模板每次求值从当前页 runtime 取 exports。随后验证并移除了 `tree.wxsHandler` 跨树回放（包括 `input`/`textarea` WXS `bindinput`）。新增双页、同页更新、组件实例、重入和 render-local handler 回归。530 单测；完整 P0 浏览器门禁通过 | **61.13%（第 45 次统一校准）** |
| 2026-11-19 | R4 cover/match/portal：cover-image 的 scoped `#image` 选择器匹配不到原生 img（改用模板内联尺寸，宿主补 100%）；match-media 补 WeChat 的 `display:block`（此前 matched 内容 inline 64px）；root-portal 内容移出 `<body>` 后继承浏览器 Times，给 html/body 补平台字体（宽度/x 已对齐，行盒仍受字体引擎影响）。新增 parity/demo cover-batch 与 gate 断言 | **61.13%（口径未变）** |
| 2026-11-19 | R4 静态/交互批次：新增 `wechat-parity/pages/visual-batch` 与 `pages/container`，截图对比确认 progress（30%、6px、30% 信息）、rich-text（绿色内联 + `<b>`）、movable-view（200×120 区域内 x=30/y=20）、swiper（100px、3 dots、current=1）和 page-container（0.7 遮罩、底部圆角面板）均已与模拟器一致，无组件代码改动；P0 新增两条 gate 断言锁定这些值 | **61.13%（口径未变）** |
| 2026-11-19 | R4 icon/image + navigation chrome：内嵌 weuiv2 字形并让 icon 使用它，颜色对齐 3.17.5（success/download/info_circle #07c160、warn/cancel #fa5151、search/clear #7f7f7f）；image 的 `ready` 阶段重新捕获作者内联尺寸，aspectFill/aspectFit 不再回退 320×240（parity 页 boxes 320×240/120×80/120×80/120×120）。新增 page-meta+navigation-bar demo 与 gate 断言（title/loading dataset、#112233 页面背景、#07c160/#ffffff navbar vars）；picker 弹层明确不在范围内 | **61.13%（口径未变）** |
| 2026-11-19 | R4 picker-view：新增 `wechat-parity/pages/picker-view`（双列、选中 `[1, 2]`）。修复 wheel 塌陷：flex wrapper 补 `height:100%`；`_getPickerHeight` 只在布局高度非 0 时缓存，`_initColumns` 16ms 有界重试，同时先 seed 每列 current/translate。P0 Timing 新增 picker-view 断言（宿主/列高 200、padding/indicator 83、item 34、选中行居中 100） | **61.13%（口径未变）** |
| 2026-11-19 | R4 input/textarea：新增 `wechat-parity/pages/inputs`（placeholder/value/password/disabled/placeholder-style，textarea value/auto-height/disabled），实测模拟器宿主盒（input 351×22.39、textarea 300×150、auto-height 20）。修复 textarea 三处差异：宿主 `overflow:hidden`、auto-height 由 1.4em 改为 1.25em 且原生 textarea `rows=1`、DOM host 同步 `textarea.value` 属性（此前初始/`setData` 值不显示）。P0 Timing 增 input/textarea 断言 | **61.13%（口径未变）** |
| 2026-11-19 | R4 form 控件组：在 `wechat-parity` 新增 `pages/form-controls`（switch/checkbox/radio/slider 的 basic/checked/disabled），用 `createSelectorQuery` 实测模拟器宿主盒（switch 57×32、checkbox/radio 29×24.87、slider 315×18），并按截图把四种控件的主题绿统一到 **#07c160**（移除 2.33 的 #04be02/#09bb07/#1aad19）。P0 Timing 新增四个控件的 computed-color 断言 | **61.13%（口径未变）** |
| 2026-11-19 | R4 第一刀：补齐 3.17.5 的 4 个 `wx://` marker behavior（proxy-swiper / proxy-swiper-item / proxy-scroll-view / translate），`style-filter` 标注为 Tiny 扩展，运行/渲染两侧 registry 与测试同步。另复核 button：微信 3.17.5 模拟器 44 组 `parity:wechat:button` 的真实值是 18px / 14px 横向 padding / 5px 圆角 / `#f8f8f8`（与现有实现一致），`WAWebview.css` 的 17px/184px 口径不能代表模拟器，故不改 button | **61.13%（口径未变）** |
| 2026-11-19 | R5：未知 `wx.*` 改为 `undefined`（Proxy 的 `has`/`getOwnPropertyDescriptor` 一致，首次访问仍报 `UNSUPPORTED_API`）；`STUB_APIS`（authorize/checkSession/login/getUserProfile/getUserInfo/getFileSystemManager/createCanvasContext/worklet/reportAnalytics/getRecorderManager/getBackgroundAudioManager/createInnerAudioContext）在 `canIUse` 中回答 false；`wx.worklet` 与 `reportAnalytics` 保留调用形状（官方 demo 会无条件调用），`applyAnimatedStyle` 为空实现；test host/devtool/iOS 的 `SDKVersion` 统一为 **3.17.5**。单测 620，gate 五阶段全绿，125 页探针 **124/125 booted、119/125 visible**（仅原生广告页 `ad` 无运行时），16 checkpoint 仍 1:1 | **61.13%（口径未变）** |
| 2026-11-19 | P0-4：iOS `HostCoreRuntime.platformCall` 的默认分支不再返回 `<method>:ok`，改为 `<method>:fail not implemented`；`runApi` 把 resolved 结果里的 `errMsg:...:fail...` 也路由到 `fail`/`complete`（rejection 路径不变）。`pnpm ios:sim demo` 通过（UniFFI/native render/app smoke），`host-payload` 增补 resolved-fail 用例 | **61.13%（口径未变）** |
| 2026-11-19 | P0-11 / P0-12：`createAnimation().export()` 改为微信 `{actions:[{animates,option}]}`，`animation="{{...}}"` 由模板编译器序列化成 `wx-tiny-animation`，render 侧按 `animationToStyle` 逐 action 执行（transitionend + 定时兜底），CLI 不再把 animation 拼进 style；`virtualHost` 组件 service 侧保留逻辑宿主（事件绑定在宿主），render 侧从 shadow 内容识别虚拟组件并补齐 id/数据/事件，DOM 仍无宿主元素。Timing 增 animation 断言，Virtual host fixture 验证摊平与自定义事件 | **61.13%（口径未变）** |
| 2026-11-19 | P0-9 / P0-10：数据归属改为 `dataDeepCopy: "simple"` 语义——`cloneDataValue` 在初始 data 与 `setData` 边界递归拷贝（循环检测、克隆 Date、保留函数），调用方之后改对象不再影响 `this.data`；页面数据在实例与逻辑树之间保持同一对象（glass data 工厂可能多次求值）。`groupSetData(callback)` 在页面实例、glass method caller、组件方法三条路径都以调用者为 `this`，回调内更新共享一次 microtask 批量；错误走诊断而不抛给事件分发。Timing 页新增 copy/group 断言 | **61.13%（口径未变）** |
| 2026-11-18 | P0-7 / P0-8：`mark:` 经 glass `setMark` 收集后随 `tree.templateEvent` 下发（`event.mark` 取目标祖先链、最近优先，页面/组件 handler 一致）；长按改为「目标链有 `longpress`/`longtap` 绑定才在 350ms 发 `longtap`+`longpress` 并吞 tap」，无监听时慢点击仍发 tap。编译器为绑定元素生成 `wx-tiny-longpress` 标记，compositor 按 DOM 祖先链判定。Timing 页新增 mark 继承、慢点击、长按三条断言 | **61.13%（口径未变）** |
| 2026-11-18 | P0-5 / P0-6：WXML 内联 `rpx` 在模板求值边界转换——`style="width:100rpx"`、`style="width:{{w}}rpx"`、`style:width="{{w}}rpx"` 都生成 `__tinyRpx` 包装（静态串编译期转换）；`convertRpx` 改为 tokenizer，`url("/a-10rpx.png")`、`content:"100rpx"`、注释保持原样。新增 `inline-rpx` 单测；Timing 页断言三种内联样式 computed width = innerWidth/7.5 且 url 未被改写 | **61.13%（口径未变）** |
| 2026-11-18 | P0-1 / P0-2 时序收口：`TreeRenderer.whenRendered`（browser 用 `glassEasel.triggerRender`）让 `tree.ack` 等 glass 的 render pass 之后再发，`setData(cb)` 里的 selector query 能看到新布局；首挂载组件 `ready` 改由 pageframe 的 `tree.pageReady`（mount 渲染完成）触发，并经过 completion 队列等待 `onLoad`/`onShow` 的更新，`onLoad` 内看到 `readyCount: 0`、`ready` 内量到非零布局。host core 的 `tree.ready` 保持原语义（重发 flow 让晚注册定义生效），async placeholder 步骤回归通过。新增 `Timing` fixture + 浏览器验收步骤；16 checkpoint 对拍仍 1:1 | **61.13%（口径未变）** |
| 2026-11-18 | 微信 CLI 16 checkpoint 对拍在 R1/P0-1/R2 全部落地后重跑：**1:1，0 difference**。覆盖 A 首屏、双组件 property 批量更新、WXS 事件、B 导航/返回、reLaunch、`toFlow` 宿主/模板/slot 子组件创建销毁、keyed `wx:for` reverse/rotate（含 `moved` 顺序），以及事件 target/dataset 与 setData 完成顺序；Tiny 测试宿主 5199 + 微信开发者工具 CLI 各自采集，原始/规范化报告在 `tests/host/generated/parity/` | **61.13%（口径未变）** |
| 2026-11-18 | R2 收尾：元素身份彻底 render-local——service 删除每帧重建的 locator 表（`renderLocators`/`locatorNodes`/per-snapshot walk），`findByViewId` 只解析共享组件/页根 id；`tree.wxsBinding` RPC 与 render 侧 binding 表删除（WXS handler 由 pageframe 按编译模板执行，service 只保留 event-name gate 给 `tree.customEvent` 用）；新增 `Reorder` fixture 和浏览器验收步骤（keyed `wx:for` 旋转后再次点击同一元素，断言 `event.target.id/dataset` 与新的 `currentTarget.dataset.index`）。ADR-0020 记录决策 | **61.13%（口径未变）** |
| 2026-11-18 | R1 Phase B：首屏 flow 不再发元素树——`messages` 只有 `define`+`ready`，组件身份改由 `componentFlow` + `componentOwners`（按 owner 的有序实例列表）承载；`treeProtocol.renderHints` 默认 `'never'`，`mount-only`/`always` 保留为回滚。移除快照后补上两处 render 侧身份来源：组件 `change:prop` 绑定进身份载荷（`wxsProps`），WXS `callMethod`/`triggerEvent` 用绑定元素的 DOM id 解析 owner（组件宿主优先于页根兜底）。2000 行/4001 节点首屏 payload 从 415,647 降到 58,478（-86%），单行更新 93；五阶段浏览器门禁与 125 页探针（121 启动/116 可见）通过 | **61.13%（口径未变）** |
| 2026-11-18 | Phase B 前置：组件身份（`componentFlow` / `componentFlowDelta.add` / 嵌套 `componentInstances`）携带实例级 `wxsProps`（`change:prop` 原始绑定）；host 新增 `wxsPropsByComponent`，`applyComponentDataToNodes` 优先从身份载荷驱动 WXS 属性观察器，mount 快照只作旧路径兜底。为 mount 不再发元素树扫清最后一条活依赖 | **61.13%（口径未变）** |
| 2026-11-18 | P0-1 回调桥：`@tiny/api` 的 `callHost`/`callHostSync` 在过桥前统一剥离 `success`/`fail`/`complete` 与顶层函数（此前带回调的宿主 API 会因 `assertJsonSafe` 拒绝函数而整体失败，`wx.request` 请求根本发不出）；回调仍在本 realm 由 `runApi` 执行。新增 `host-payload` 回归（payload 可过 `assertJsonSafe`、成功/失败/complete 顺序、request task 形状） | **61.13%（口径未变）** |
| 2026-11-18 | R1 数据-only 增量：`tree.patch` 不再携带元素树与全量组件身份，改为原始 `setData` patch + 组件 data + 按 owner 的 `componentFlowDelta`（`add`/`remove`/`order`/`define`）；页根 `setData` 的 patch 在 glass 包装层捕获（页面方法直调 glass，原先会退化成全量 pageData）。2000 行/4001 渲染节点基准：首屏 415,647 字符，单行更新 93（0.02%），`wx:if` 新建一个组件 247（0.06%），旧 `renderHints` 路径同场景 357,746（86%）。新增 `tree-payload-budget` 单测与 `componentFlowDelta` 单测；`treeProtocol.renderHints='always'` 保留回滚 | **61.13%（口径未变）** |
| 2026-11-11 | 双树 pageframe 收口：页面/组件 WXML 由 render pageframe 执行；service 生成组件创建身份，宿主 shadow tree 内的模板子组件变化以 `component-instances` 结构补丁同步，禁止按 DOM 顺序猜身份；component `ready` 按 shadow descendants → host → light/slot descendants 触发，并覆盖动态重入。微信 3.17.5 CLI 对拍增加双组件 property 更新、嵌套 slot、宿主模板子组件、`wx:if` 创建/销毁、keyed reorder/`moved`、lifecycle，以及 relation linked/unlinked/linkFailed 顺序，十六检查点 1:1。browser/devtool/iOS 全部固定走 pageframe，iOS 9 fixture smoke 通过；530 单测；完整 P0 浏览器门禁通过 | **61.13%（第 45 次统一校准）** |
| 2026-11-10 | 第三十九次同步：devtool 页面栈恢复——按 app 保存 pageStack 路径到 sessionStorage，带 `restore=1` 的刷新在 launch 时重建栈（最多到 maxPageStack），关闭应用清理；验收覆盖刷新后回到 add-todo 且栈长度 2。497 单测 / 72 步；页面形态 38→40，总分 57.50→57.74 | **57.74%** |
| 2026-11-10 | 第三十八次同步：页面形态配置下沉到宿主——`pageBehaviorOf(manifest,pagePath)` 解析 `enablePullDownRefresh`/`onReachBottomDistance`，通过 render iframe URL 传入，service/kernel 不再读取页面形态配置；下拉手势按配置启用，触底距离默认 50，`stopPullDownRefresh` 发 host diagnostic 立即收起指示器；转场改 opacity 避免 iframe 坐标错位。497 单测 / 71 步；页面形态 36→38，总分 57.26→57.50 | **57.50%** |
| 2026-11-10 | 第三十七次同步：devtool 页面转场——按 page stack 深度区分 navigateTo/navigateBack/replace，给每页 iframe 加 push/pop/fade 动画，验收断言 `data-transition=forward|back`。497 单测 / 70 步；页面形态 34→36，总分 57.02→57.26 | **57.26%** |
| 2026-11-10 | 第三十六次同步：devtool 分享面板——HostCore `share` 命令触发 `page.share`，页面 `onShareAppMessage`/`onShareTimeline`/`onAddToFavorites` 在 service 执行；chrome 菜单打开分享面板并展示回调结果；补 Rust command、host-web 命令等待和 devtool 验收。497 单测 / 70 步；页面形态 30→34，总分 56.54→57.02 | **57.02%** |
| 2026-11-10 | 第三十五次同步：导航栏运行时形态——`wx.setNavigationBarTitle`/`setNavigationBarColor`/`showNavigationBarLoading`/`hideNavigationBarLoading` 经 host API 更新 devtool 导航栏（按页面保存覆盖，返回时恢复）；新增 devtool 验收步骤。497 单测 / 69 步；页面形态 28→30，总分 56.30→56.54 | **56.54%** |
| 2026-11-10 | 第三十四次同步：修复渲染侧组件定义携带 `dataset`/`id` 等元素保留属性导致 glass `replaceDataOnPath` 崩溃（Vant button 页空白）；496 单测；分数不变 | **56.30%** |

---

## 附录 A：125 页失败明细

口径来自 `pnpm parity:probe`（`tests/host/generated/parity-report.json`，2026-11-05 第二十二次校准，demo 基线 2023-02）。`NO_RUNTIME` 是探针的归类名，指 `window.__tinyRuntime` 没有出现：首屏 bootstrap 抛 `BOOTSTRAP_ERROR` 时宿主不会再挂载 runtime。

| 页面 | 失败类 | 报错 | 缺失能力 |
| --- | --- | --- | --- |
| `packageComponent/pages/open/ad/ad` | NO_RUNTIME | `wx.getExptInfoSync()` 返回 `undefined`，`onLoad` 读 `expt_args_2` 抛错 | 实验参数接口（激励视频广告页依赖） |
| `packageAPI/pages/media/voice/voice` | NO_RUNTIME | `wx.getRecorderManager()` / `wx.createInnerAudioContext()` 返回 `undefined`，`onLoad` 注册监听时抛错 | 录音/音频上下文 |
| `packageAPI/pages/media/background-audio/background-audio` | NO_RUNTIME | `wx.getBackgroundAudioManager()` 返回 `undefined`，`onShow` 读 `paused` 抛错 | `getBackgroundAudioManager` |
| `packageAPI/pages/storage/get-background-prefetch-data/get-background-prefetch-data` | NO_RUNTIME | `app.globalData.backgroundFetchData` 为空，`onShow` 解构 `fetchedData` 抛错 | `getBackgroundFetchData` / 后台预取数据 |

失败类别汇总（全部是平台能力，不再有编译/运行时语义问题）：

| 类别 | 页数 | 缺失能力 |
| --- | ---: | --- |
| 音频/录音 | 2 | 录音/音频上下文、`getBackgroundAudioManager` |
| 广告/实验参数 | 1 | `getExptInfoSync` 与激励视频广告 |
| 后台预取 | 1 | `getBackgroundFetchData` |

其余 121 页可挂载（116 页有可见文本）；其中 `on-accelerometer-change`、`audio`、`worker`、`ai/mobilenet/index` 在 `onReady` 里访问缺失的平台对象，记 `PAGE_READY_ERROR` 诊断但仍能挂载（`wx.createContext`、`createInnerAudioContext`、`createCameraContext().onCameraFrame`）。这些页面级错误只进诊断，不计入启动失败。

---

## 附录 B：WebView 组件清单（40）

> 组件清单已更新到 **39/39 个标签**（2026-11-05：参考 2.33.0，新增 grid-view；selection 不属于该版本；20 个暂不支持组件已移除；媒体/开放能力为浏览器近似或宿主 stub；`aria-component` 是文档页不是标签）；第 3 节的评分已按 39/60 重算。

| 分类 | 组件（✅ 已实现 / ❌ 未实现） |
| --- | --- |
| 视图容器（12） | ✅ view、grid-view、scroll-view、swiper、swiper-item、cover-view、cover-image、match-media、page-container、root-portal、movable-area、movable-view |
| 基础内容（4） | ✅ icon、text、progress、rich-text |
| 表单（14） | ✅ button、checkbox、checkbox-group、radio、radio-group、slider、switch、input、label、picker、picker-view、picker-view-column、form、textarea |
| 导航（1） | ✅ navigator |
| 媒体（3） | ✅ image、video、audio |
| 地图（1） | ✅ map |
| 画布（1） | ✅ canvas（部分） |
| 开放能力（1） | ✅ web-view |
| 无障碍 | `aria-component` 是文档页，不是标签；aria-* 由 base behavior 覆盖 |
| 导航栏（1） | ✅ navigation-bar |
| 页面属性（1） | ✅ page-meta |

> 统计口径：WebView 文档中除 Skyline 专属、XR-FRAME 与 `native-component` 说明页之外的组件。`canvas` 计入已实现；selector-query 2D node 与 legacy CanvasContext 都通过 OffscreenCanvas handoff 使用真实同步 context。RAF、createImage 与 WebGL 已接，导出 API 仍不完整。

---

## 附录 C：关键代码索引

| 主题 | 位置 |
| --- | --- |
| 内置组件标签清单 | [tags.ts](../hosts/web-components/src/tags.ts:1) |
| 内置组件默认样式 | [styles/index.css](../hosts/web-components/src/styles/index.css:1) |
| service API 宿主 | [api/index.ts](../packages/api/src/index.ts:1) |
| 不支持 API 的降级 | [service/api/globals.ts](../packages/runtime/src/service/api/globals.ts) |
| 宿主 API（toast/storage/navigate） | [api/index.ts](../packages/api/src/index.ts) |
| 组件 schema（data/properties/using + semantics metadata） | [service/render-bridge/component-schema.ts](../packages/runtime/src/service/render-bridge/component-schema.ts) |
| Behavior 合并 / 组件定义规范化 | [component/component-definition.ts](../packages/runtime/src/component/component-definition.ts) |
| 组件树与选择器 | [service/logic-tree/query.ts](../packages/runtime/src/service/logic-tree/query.ts)、[service/logic-tree/adapter.ts](../packages/runtime/src/service/logic-tree/adapter.ts) |
| observers 匹配与调用 | [component/observers.ts](../packages/runtime/src/component/observers.ts) |
| relations 链接管理 | [component/definition/relations.ts](../packages/runtime/src/component/definition/relations.ts)、[service/logic-tree/glass/adapter.ts](../packages/runtime/src/service/logic-tree/glass/adapter.ts) |
| 组件注册（properties/externalClasses/options/observers/lifetimes/generics/pureDataPattern） | [service/logic-tree/glass/adapter.ts](../packages/runtime/src/service/logic-tree/glass/adapter.ts) |
| definitionFilter / pureDataPattern 归一化 | [component/definition/filters.ts](../packages/runtime/src/component/definition/filters.ts)、[component/definition/pure-data.ts](../packages/runtime/src/component/definition/pure-data.ts) |
| componentGenerics / pureDataPattern schema | [service/render-bridge/component-schema.ts](../packages/runtime/src/service/render-bridge/component-schema.ts) |
| 路由与页面/应用生命周期 | [service/page/stack.ts](../packages/runtime/src/service/page/stack.ts)、[service/page/navigation.ts](../packages/runtime/src/service/page/navigation.ts)、[service/boot.ts](../packages/runtime/src/service/boot.ts) |
| 分享/下拉刷新/主题宿主通道 | [service/page/navigation.ts](../packages/runtime/src/service/page/navigation.ts)、[service/boot.ts](../packages/runtime/src/service/boot.ts) |
| 下拉手势桥 | [page-lifecycle.ts](../hosts/web/src/page-lifecycle.ts:1) |
| generics / pure data / 生命周期验收 | [component-generics.test.ts](../packages/runtime/tests/component-generics.test.ts:1)、[pure-data.test.ts](../packages/runtime/tests/pure-data.test.ts:1)、[framework-lifecycle.test.ts](../packages/runtime/tests/framework-lifecycle.test.ts:1) |
| 组件语义验收 fixture | [semantics.js](../tests/e2e/demo/pages/semantics/semantics.js:1) |
| Component-as-page 实例 | [service/page/instance.ts](../packages/runtime/src/service/page/instance.ts:1) |
| Component-as-page 测试 | [component-page.test.ts](../packages/runtime/tests/component-page.test.ts:1) |
| 内置组件共享 behaviors | [behaviors/](../hosts/web-components/src/behaviors/index.ts:1) |
| runtime 内置 behaviors | [behaviors/](../packages/runtime/src/component/behaviors/index.ts:1) |
| button 组件 | [button/index.ts](../hosts/web-components/src/components/button/index.ts:1) |
| 页面/子包/app.json 解析 | [project.ts](../tools/cli/src/compiler/project.ts:75) |
| 单/多 render 帧宿主 | [wasm-host.ts](../hosts/web/src/wasm-host.ts:1) |
| 页面滚动生命周期桥 | [page-lifecycle.ts](../hosts/web/src/page-lifecycle.ts:1) |
| tabBar 配置与页面栈 | [service/app/tab-bar.ts](../packages/runtime/src/service/app/tab-bar.ts)、[service/page/stack.ts](../packages/runtime/src/service/page/stack.ts) |
| tabBar 宿主 UI | [HostTabBar.jsx](../apps/devtool/src/components/HostTabBar.jsx:1) |
| tabBar 验收 | [glass-easel-browser.mjs](../scripts/gate/glass-easel-browser.mjs:1120) |
| 页面栈上限（默认 10，宿主可配） | [service/page/stack.ts](../packages/runtime/src/service/page/stack.ts)、[service/page/navigation.ts](../packages/runtime/src/service/page/navigation.ts) |
| Devtool 应用列表 / 3 应用保活 | [runtimePanel.jsx](../apps/devtool/src/runtimePanel.jsx:1) |
| 多 iframe 页面栈验收 | [glass-easel-browser.mjs](../scripts/gate/glass-easel-browser.mjs:941) |
| 官方 demo 子集 | [app.json](../tests/apps/wechat-demo/app.json:1) |
| 125 页探针 | [parity-probe.mjs](../scripts/tests/parity/parity-probe.mjs:1) |
| WXS 宽松求值（`Q.S`） | [group.ts](../packages/template-compiler/src/group.ts:77) |
| `this.animate` keyframes 归一化 | [animation.ts](../packages/runtime/src/tree-protocol/animation.ts:1) |
| 动画下载/播放（WAAPI） | [render-tree.ts](../hosts/web/src/render/tree.ts:629) |
| 事件 target/currentTarget 几何 | [render-tree.ts](../hosts/web/src/render/tree.ts:252) |
| `wx.createIntersectionObserver` | [api/query.ts](../packages/api/src/query.ts:1) |
