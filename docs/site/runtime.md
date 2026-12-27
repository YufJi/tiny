---
title: 'service 跑权威树，'
highlight: '宿主做节点镜像'
eyebrow: '运行时'
lede: >-
  packages/runtime 是 Tiny 的小程序内核，不引用 window、document 或 iframe。按 ADR-0035，service 线程用 glass-easel 维护用户 WXML 的唯一权威树，负责 App/Page/Component、WXML 求值、页面栈、setData、observer、relations 并通过 backend ledger 产出节点操作流（`nodeOps`）；render 线程不再加载用户模板，只作为节点镜像承载内置组件、WXS handler、样式、布局和 DOM。两侧通过 `tree.flow`、`tree.patch` 和 `tree.event` 同步。
stats:
  - ['1', 'WXML 权威树']
  - ['39', '内置组件']
  - ['7', '消息域']
  - ['5', '组件生命周期']
pills:
  - ['单权威树 + 节点镜像', 'good']
  - ['service 拥有 WXML 树', 'good']
  - ['render 无用户模板镜像', 'good']
  - ['nodeOps 增量同步', 'good']
description: '小程序内核：service 逻辑树与宿主渲染树的分工、tree 协议、setData、组件语义、样式、查询和 canvas。'
name: '运行时'
pageTitle: '小程序内核与运行时 · Tiny'
order: 4
---

## 一棵权威树，一侧节点镜像 {#overview kicker="总览"}

按 ADR-0035（对齐微信 3.17.5 WebView + glass-easel），service 线程的 glass-easel 树是用户页面与组件 WXML 的唯一权威树；render 线程不再加载或求值用户模板，只作为宿主侧的节点镜像承载内置组件、无模板组件壳、slot 投影、样式、布局、手势和独立 WXS handler runtime。两个线程不共享内存，所有 service 可见节点统一使用共享 service 节点 id，通过 `tree.flow` / `tree.patch` 传输的 `nodeOps` 单向增量同步。

```text
service thread                              render thread (one root per page)
+-------------------------------+           +-------------------------------+
| App / Page / Component        |           | host TreeRenderer             |
| glass-easel authoritative     |   tree    | template-less component shells|
| WXML eval -> NodeOperation    | <-------> | real built-in components      |
| data / observers / relations  | flow/patch| DOM / layout / styles         |
| shared node ids (Shadow/Comp) |   event   | WXS handlers / no user tmpl   |
+-------------------------------+           +-------------------------------+
```

::::split
:::card{tag="service" title="权威树和业务状态"}
glass-easel ComponentSpace 在 service 中运行，页面与自定义组件都是完整实例，拥有 data、properties、observers、relations、lifetimes、用户 WXML 求值、WXS 表达式求值、带类型的 dataset 和共享节点 id。`LogicBackendContext` + `NodeOperationLedger` 按页记录节点操作流（WebView 默认 Shadow 模式 `mode = 1`，`selectBackend` 钩子已预留未来 Skyline 的 Composed 模式 `mode = 2`）。
:::

:::card{tag="render" tone="violet" title="无模板镜像、内置组件和 DOM"}
每个页面有一个 render root。宿主的 `TreeRenderer` 根据 `nodeOps` 镜像页面节点，创建真实 `tiny-*` 内置组件、无模板组件壳、slot 投影、shadow root、样式和布局，并在独立 `wxsRuntime` 上直接执行 WXS 事件 handler 与 `change:prop`。render 不加载用户 `templates.js`，不执行 app methods、observer 或 relations。
:::
::::

:::callout{title="统一共享 service 节点 id，增量同步 nodeOps"}
所有 service 可见节点（页根、自定义组件、内置元素、文本、virtual/fragment）均由 service 分配稳定的共享节点 id。首屏 `tree.flow` 发送无模板组件壳 `define`、`ready`、初始 `nodeOps`、样式、`wxsModules` 与可选 `tabFrame` 根元数据；后续 `tree.patch` 只发送增量 `nodeOps`（文本、属性、样式、class、`setClassAlias`、`addWxsBinding`/`removeWxsBinding`、子列表与 slot 增量更新）、懒分包新 `definitions` 和用于 WXS `change:prop`/诊断的 `componentData`。custom tabBar 直接复用同一 `nodeOps` 流挂载与增量更新，不再依赖 render 侧模板求值。
:::

:::callout{title="每页树状态已收口，组件空间仍共享"}
service 为每个 pageId 维护页级树状态：页面根、可选独立 tab 组件根、组件实例表、`NodeOperationLedger` 节点操作账本、component data 基线、relations、页面 router、后端上下文（WebView Shadow / 预留 Skyline Composed）和页内组件实例计数。页级状态随页面卸载销毁；每页按 `usingComponents`（含 generic 默认组件）维护可见 schema 闭包，首屏 flow 只发送该页可见的 `define`。`ComponentSpace`、底层组件 definition 和样式 scope 仍是应用级共享，避免为每个页面复制一套 glass-easel realm。
:::

## service 线程：逻辑树和页面栈 {#service kicker="service 线程"}

service 是“小程序应用”真正运行的地方，由 bootServiceThread 一次性装配。

:::sequence
| title | detail | code |
| --- | --- | --- |
| 安装兼容全局 | 按 runtimeCompatibility 写入 App/Page/Component、getApp/getCurrentPages 等全局；API 对象安装到配置的 namespace 和 aliases。未实现的 API 返回 undefined，并产生 UNSUPPORTED_API 警告。 | installMiniProgramGlobals(registry, apiHost) |
| 注册 App | service.js 被导入时执行 App(...)，registerApp 会立即调用 onLaunch 和 onShow。此时页面还没有创建。 | registerApp(options) |
| 整理 Page 和 Component 定义 | Page() 按顺序绑定到 manifest 里的页面路径；Component() 执行 normalizeComponentDefinition，合并 behaviors、observers、relations、options 和 externalClasses。 | registerComponent(options) |
| bootstrap 创建逻辑树 | 等待 loadArtifacts，加载 templates 和 styles，构建组件 schema，创建 LogicTreeAdapter，挂载首屏逻辑树并触发 onLoad/onShow。 | control('runtime', 'bootstrap') |
| render 就绪后同步首屏 | host core 在页面完成后发 `tree.ready`，service 重发 `tree.flow`（让晚注册的组件定义生效）；render 挂载并完成首帧后发 `tree.pageReady`，service 才按 host → shadow → light 顺序 flush 组件 `ready`。 | sendEvent('tree', 'pageReady', { pageId }) |
:::

| 页面操作 | service 逻辑树 | render 渲染树 |
| --- | --- | --- |
| `page.navigateTo` | 当前页 onHide；创建 pageId；挂载新页逻辑树；onLoad → onShow | 宿主创建新的 render root，应用新页 flow |
| `page.navigateBack` | 移除页面；倒序触发 onHide → onUnload；恢复页 onShow | 销毁被移除页的 render root，保留目标页的 DOM、滚动位置和定时器 |
| `page.redirectTo` / `reLaunch` | 销毁旧页，创建目标页；执行对应生命周期 | 关闭不再使用的 render root，挂载新页 |
| `page.switchTab` | 复用 tab 页缓存，更新 tabBar 状态 | 切换可见 root，关闭已卸载页 |
| `page.hide` / `page.show` | `hide` 先分发 `onHide`，再执行 `onSaveExitState`；显隐都分发 pageLifetimes | 只切换可见性，不销毁渲染树 |
| `page.unload` | onUnload；组件 detached；清理逻辑树和 relations | 关闭 render root |

::::split
:::card{title="页面实例和组件型页面"}
普通页面保留 pageId、path、query、data、methods 和生命周期记录。组件型页面由运行时注册判定（`Component()` 注册的声明页面）并使用整理后的组件定义：URL query 会按 property 类型转换，并执行 created/attached/ready/detached。

页面根节点也会进入逻辑树（`page:<pageId>`），所以 relations 和 selectComponent 能识别页面边界。
:::

:::card{title="Taro 兼容仍然保留"}
普通页面会把顶层函数（包括生命周期）绑定到实例，兼容 Taro 读取 `this.onReady.called` 的写法；组件型页面走标准 Component 定义。

这是兼容路径，并不等于完整还原了微信的页面语义。
:::
::::

:::callout{title="每个页面都有自己的 render root"}
浏览器宿主固定为每页一个 render iframe，iOS 为每页一个 WKWebView。`navigateBack` 只销毁被移除页面的 surface，保留页的 DOM、滚动位置和定时器继续存在；`switchTab` 复用缓存的 tab 页。
:::

## 兼容输入可配，Tiny 内部名固定 {#naming kicker="命名边界" nav="命名"}

runtimeCompatibility 只决定应用需要哪些兼容全局和 behavior scheme；逻辑树和渲染树的内部名称由 TINY_ENGINE_NAMING 统一提供。

:::::split
```json
// tiny.config.json
{
  "compatibility": {
    "api": { "global": "my", "aliases": ["wx"] },
    "globals": {
      "app": "HostApp",
      "page": "HostPage",
      "component": "HostComponent"
    },
    "behaviorScheme": "my://"
  }
}

// manifest.runtimeCompatibility
{
  "api": { "global": "my", "aliases": ["wx"] },
  "globals": { "app": "HostApp", "page": "HostPage", ... },
  "behaviorScheme": "my://",
  "opaqueGlobals": ["webpackJsonp", "cloud", "env", "__wxConfig", "__wxAppCode__", "__wxAppData"]
}

// 固定内部命名
{
  "hostTag": "tiny-add-button",
  "hostAttribute": "wx-host", // 临时同步 glass-easel
  "styleScopeAttribute": "wx-style-scope",
  "scopeMarkerClass": "tiny-scope",
  "tagClassPrefix": "tiny-tag-",
  "behaviorPrefix": "tiny-",
  "behaviorScheme": "tiny://"
}
```

::::stack
:::card{tag="service" title="兼容全局与 API"}
`installMiniProgramGlobals()` 按 runtimeCompatibility 安装配置的 App/Page/Component/Behavior/getApp/getCurrentPages，以及 API namespace 和 aliases。

`canIUse()` 以注入的 `wx.*` 表、内置组件清单和能力声明为准（不看 `SDKVersion`）；未知 `wx.*` 名称读出 `undefined`（`typeof`/`in` 一致，首次访问仍报 `UNSUPPORTED_API`），桩 API（`authorize`/`checkSession`/`login`/文件系统/legacy canvas 等）即使可调用也回答 false。所有宿主统一报 `SDKVersion: "3.17.5"`。
:::

:::card{tag="render" title="Tiny 内部命名"}
逻辑树和渲染树使用 `tiny-*` host node；scope marker、tag marker 和内置 behavior 都从 `TINY_ENGINE_NAMING` 读取。

glass-easel 尚未公开 host/style scope 属性配置，因此 `TINY_ENGINE_NAMING` 暂时同步其 `wx-host` / `wx-style-scope`；runtime 不做 DOM 观察或属性改写。
:::
::::
:::::

| 名称 | 输入侧配置 | 当前内部值 | 生效位置 |
| --- | --- | --- | --- |
| 模板指令 | `wx:if / directive:if` | 编译期消除 | TmplGroup directivePrefix |
| API 全局 | `wx / my` | 不参与内部命名 | installMiniProgramGlobals |
| 组件宿主 | `add-button` | `tiny-add-button` | ComponentSpace hostNodeTagName |
| 宿主属性 | `—` | `wx-host`（临时） | render tree / 样式编译器 |
| style scope attribute | `—` | `wx-style-scope`（临时） | glass-easel DOM |
| 内置 behavior | `my://component-export` | `tiny-base / tiny-item` | runtime + web-components |
| tag / scope marker | `—` | `tiny-tag-* / tiny-scope` | 模板注入 + WXSS |

:::callout{title="输入兼容不等于内部命名"}
切换 API 或指令 namespace 不会改变 DOM、CSS scope 或内部 behavior。要支持第三方微信库时只增加 `api.aliases: ["wx"]`。当前唯一例外是 glass-easel 尚未配置化的 host/style scope 属性名。
:::

## setData 走权威树，更新走增量 nodeOps {#data kicker="数据同步" nav="setData 与 nodeOps"}

页面和组件的 setData 只改 service 的权威树。glass-easel 重新求值模板时直接向 `LogicBackendContext` 发出细粒度后端操作，`NodeOperationLedger` 按页归集后随 `tree.patch` 发送增量 `nodeOps`。

:::sequence
| title | detail | code |
| --- | --- | --- |
| 写入逻辑树 | 页面或组件调用 setData 时，先做 cloneJsonSafe，再按 a.b、list[0] 这样的路径写入 service 的 data。 | cloneJsonSafe(patch) · applyDataPatch(data, patch) |
| 执行 observer | service 侧的 observers 和 property observer 按变更路径匹配执行；property observer 会收到旧值。 | runObservers(instance, observers, changedPaths, oldData) |
| 重新求值模板并录制 nodeOps | 逻辑树里的 glass-easel 更新视图节点，backend 实时向 `NodeOperationLedger` 录制增量 `NodeOperation`（如单条 `setText` / `setAttribute` / 列表重排 / slot 增删），同一 microtask 内按页合批。 | nodeOperationLedger.take(pageId) |
| 渲染树就地应用 nodeOps | 宿主 `TreeRenderer.applyNodeOperations` 更新本地 `NodeOperationMirror`，仅把本批实际触碰的属性/文本/样式/绑定/子列表变化就地应用到真实组件与 DOM（保护内置组件如 `radio`/`input` 的本地交互态）；带 completion 的批次同时携带 ack token，渲染完成后回 `tree.ack`。 | tree.patch · tree.ack |
| 数据拷贝 | 页面/组件的初始 data 与每次 `setData` 都走 WeChat `dataDeepCopy: "simple"` 语义：递归拷贝普通对象/数组、检测循环、克隆 Date、保留函数；调用方之后改对象不再影响视图。 | cloneDataValue(value) |
| 分组更新 | `this.groupSetData(callback)` 以页面/组件为 `this` 执行回调；回调内同步 setData 共享一次 microtask 批量更新。 | groupSetData(callback) |
| 执行完成回调 | `setData(patch, cb)` 的 `cb` 不在数据写入时执行：batch 在 renderer 的 render pass 完成后才回 `tree.ack`，回调再按调用顺序执行；回调异常走 `SET_DATA_CALLBACK_ERROR` 诊断。 | completeAfterRender(pageId, cb) |
:::

:::::split
::::group
```js
Component({
  properties: {
    value: { type: String, value: '', observer: 'onValue' },
  },
  observers: {
    value(value) { this.setData({ derived: value.toUpperCase() }) },
    'a, b'(a, b) { this.setData({ sum: a + b }) },
    '**'(data) { /* 任意变化 */ },
  },
  methods: {
    onValue(value, oldValue) {
      this.setData({ changed: value !== oldValue })
    },
  },
})
```
::::

::::stack
:::card{title="没有 render 侧 data 镜像"}
组件 data、observer 和 property 都只在 service 逻辑树里。render 只收到节点 props 和 patch，不保存第二份小程序 data。
:::

:::card{title="observer 只在 service 执行"}
render 发现 DOM 事件后把所属组件 id、render 侧解析的 target/currentTarget、宿主已归一化的 detail 和几何发回 service；事件处理、setData、observer 和逻辑树模板求值都在 service 完成。
:::

:::card{title="completion 等 render 确认"}
`setData(patch, cb)` 的 data 写入是同步的，且写入的是 patch 的**拷贝**（`cloneDataValue`）：调用方之后修改传入对象不会影响 `this.data`，Date 保留原型、函数保留引用；`cb` 要等对应批次在渲染树应用、且 renderer 的 render pass 完成后才执行。同一 microtask 内的多次 setData 合批、按调用顺序回调；回调里再 setData 会进入下一批。没有可渲染变化时，回调在本次 flush 末尾执行。首挂载组件的 `ready` 也走同一套等待：`onLoad`/`onShow` 先跑，render 挂载并完成首帧后发 `tree.pageReady`，service 再按 host → shadow → light 顺序 flush `ready`，因此 `ready` 里能测量到真实布局。
:::

:::card{title="递归和异常都有诊断" tone="warn"}
observer 递归深度上限是 20，超过会产生 `OBSERVER_RECURSION_LIMIT`；observer 抛错会产生 `OBSERVER_ERROR`，不会影响其他逻辑。
:::
::::
:::::

## 事件从渲染树回到逻辑树 {#events kicker="事件"}

`virtualHost` 组件在 **view 树** 没有宿主元素，但 service 逻辑树保留宿主节点（事件绑定/组件 id 挂在这里）；render 侧从 shadow 内容的 `ownerShadowRoot` 识别这类组件并补上身份、数据与事件绑定。

渲染树把真实 DOM 事件转成 `tree.event`：带共享节点 id / 最内层 `targetId`、事件名、宿主已归一化的 detail、touches 和 target/currentTarget 几何。长按在 350ms 时检查目标链上是否有 `longpress`/`longtap` 绑定：有则依次发 `longtap`、`longpress` 并吞掉 tap，没有则保持 tap 候选。WXS 事件 handler 由 render 侧按 service 下发的 `addWxsBinding`/`removeWxsBinding` 元数据直接本地执行，普通 JS handler 由 service 在共享节点上沿 glass-easel 树分发。

:::sequence
| title | detail | code |
| --- | --- | --- |
| 渲染树收到原生事件 | 宿主内置组件和 DOM 监听器先处理点击、输入、滚动、触摸等原生事件，并归一化 detail。 | host event listener |
| 发送视图事件 | 渲染树带共享节点 id、最内层 `targetId` 与 target/currentTarget 几何发出 `tree.event`；WXS 绑定直接在 render 本地执行。 | sendEvent('tree', 'event', payload) |
| service 逻辑树分发 | service 按共享节点 id 定位逻辑节点，写入几何并沿 glass-easel 树触发捕获/冒泡事件。 | logicTree.dispatchViewEvent(payload) |
| 调用页面或组件方法 | 逻辑树在页面/组件 methodCaller 上执行监听器；抛错会转成 EVENT_HANDLER_ERROR 诊断。 | glassEasel.Event.triggerEvent(...) |
:::

:::::split
::::stack
:::card{tag="事件对象" title="service 收到的内容"}
```js
{
  id: 'view-5',
  targetId: 'view-7',
  name: 'tap',
  detail: { ... },
  touches: [ ... ],
  changedTouches: [ ... ],
  target: { viewId: 'view-7', offsetLeft: 12, offsetTop: 8, offsetWidth: 80, offsetHeight: 32 },
  currentTarget: { viewId: 'view-5', offsetLeft: 0, offsetTop: 0, offsetWidth: 375, offsetHeight: 120 }
}
```
:::

:::callout{title="handler 对不上也会出诊断"}
`EVENT_HANDLER_MISSING` 和 `EVENT_PAGE_NOT_FOUND` 都是 warning，不会影响其他事件。
:::
::::

::::stack
:::card{tag="组件事件" title="triggerEvent 留在逻辑树"}
自定义组件的 `triggerEvent` 在 service 的逻辑树内部完成捕获和冒泡，不会为了一个自定义事件再走一次 render 往返。
:::

:::card{tag="内置组件" title="detail 由宿主归一化"}
button、input、scroll-view、swiper、canvas 等内置组件把原生字段归一化成小程序 detail；service 只负责分发，不按 tag 合成领域事件。
:::
::::
:::::

## WXS：表达式在 service，事件与观察器在 render {#wxs kicker="WXS"}

微信官方的 WXS 是运行在视图层的脚本语言，支持模块、受限 globals、`getRegExp` / `getDate`、事件处理和 `change:prop`。参考：[WXS 概述](https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxs/)、[WXS 事件](https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxs/06event.html)、[WXS 观察](https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxs/08observation.html)。

按 ADR-0035 与真实微信 3.17.5 WebView + glass-easel 实测语义，WXS 分为两侧运行：模板表达式随 WXML 在 **service** 线程求值（线程共享模块状态），而事件 handler 与 `change:prop` 仍在 **render** 线程独立的 `wxsRuntime` 上直接本地执行（零跨线程往返）。首屏 `tree.flow` 携带 `wxsModules` 表下发到 render，节点绑定通过 `nodeOps` 的 `addWxsBinding` / `removeWxsBinding` 动态同步：

| 用途 | 执行侧 | 说明 |
| --- | --- | --- |
| WXML 表达式 | service | `{{wxs.fn()}}`、class/style 条件、`wx:if` / `wx:for` 随 WXML 在 service 权威树求值；结果通过 `nodeOps` 同步给 render |
| 静态 WXS 事件 | render（所有标签） | 静态 `{{wxs.tap}}` 由 service 解析后通过 `addWxsBinding` 下发 `(moduleId, exportPath, capture/catch/mutLevel)`，render 直接本地调用 `wxsRuntime.invoke` |
| 动态 WXS | render（动态切换由 service 驱动） | 如 `bindtap="{{useWxs ? t.fn : 'jsMethod'}}"`：service 在求值时决定发出 `addWxsBinding` 或 `removeWxsBinding`，render 原地重绑监听器；自定义组件事件按登记决定是否转发 `tree.customEvent` |
| 自定义组件事件 | render | service 的 `triggerEvent` 已跑完 JS listener 后转发 `tree.customEvent`；只有页面上存在该事件的 WXS binding 才转发 |
| `change:prop`（内置组件） | render | 节点 props 变化驱动，旧值 / 新值 / ownerInstance / instance |
| `change:prop`（自定义组件） | render | 组件 `props` + `componentData` 变化驱动（编译器产出 `wx-tiny-wxs-props` 属性） |
| WXS module state | 两侧分离 | service 侧模板表达式共享线程级模块表（对齐真实 3.17.5 glass-easel 实测）；render 侧每页维护独立 `wxsRuntime` 模块表，事件 handler 的模块变量不会回流到 service 模板表达式 |

WXS 代码在编译期完成：

- `Math` / `JSON` 等 globals 改写；
- `getRegExp` / `getDate` 映射；
- `.constructor` 值语义转换；
- 外部 / 内联模块表生成。

事件执行对齐微信的主要边界：

- WXS handler / `change:prop` 对内置组件和自定义组件都在 render 执行，包括 `input` / `textarea` 的 WXS `bindinput`；
- 自定义组件事件先由 service 分发 JS listener，再转发 render 派发 WXS handler；WXS `catch` 只影响 render 侧冒泡；
- `input` / `textarea` 的普通 JS `bindinput` 走 service `tree.event` 派发；一旦值是 WXS 函数，handler 直接在 render 侧执行，并使用 render descriptor（含 `getState` / `getComputedStyle`）；
- `catch` / `capture-bind` / `capture-catch` / `return false` 生效；
- 本地 handler 执行后，只有路径上存在 service listener 才回传；
- `mut-bind` 使用 glass-easel 的 `MutLevel`：首个 mut handler 执行后标记事件，后续 mut handler 跳过，普通 `bind`/`catch` 仍按原路径传播。

render 侧 `ComponentDescriptor` 已覆盖 `selectComponent`、`getDataset`、`getState`、`setStyle`、class 方法、`getComputedStyle`、`getBoundingClientRect`、timers / RAF、`callMethod`、`triggerEvent`；service 侧 descriptor 覆盖 `selectComponent`、`getDataset`、`setStyle`、`callMethod`、`triggerEvent`，只用于承接 render WXS handler 的 `callMethod` / `triggerEvent` effect，不执行 WXS handler 本身。`getState` 按 descriptor 元素存储，使 `change:prop` 观察器与后续事件 handler 看到同一份 state；`setStyle` 的 rpx 固定按 750 转成 vw。微信 3.17.5 的 WXS descriptor 不包含 `getData()`，WXS 通过 `getDataset()` 或事件的 `target` / `currentTarget` 读取渲染数据。

当前明确的限制：

- WXS source map 已随 `wxsModules` 进入 `templates.js`，但 devtool/调试器尚未消费它；
- 2026-12-18 在真实开启 `glassEaselWebview: true` + `setting.useGlassEaselForWxml: true` 的微信 3.17.5 环境下重新采集 oracle：确认模板表达式 WXS 跑在 service（线程共享模块状态），而 WXS 事件 handler（含 `input`/`textarea` `bindinput`）跑在 render 独立运行时（模块计数与模板表达式隔离）；Tiny 的默认 service-owned 路径与该行为 16 checkpoints 1:1；
- `input` / `textarea` 的普通 JS `bindinput` 仍由 service 侧 `PAGE_EVENT` 语义派发；WXS `bindinput` 在 render 侧执行，使用 render descriptor 的 `getState` / `getComputedStyle`；
- 无法通过 origin 识别的 WXS 函数（例如闭包、`bind()` 后的新函数）不注册 handler，需用模块导出形式；
- `callMethod` / `triggerEvent` 是跨线程 RPC，返回值不是同步语义。

## 组件定义、observer、relation 都在逻辑树 {#components kicker="组件语义"}

service 侧维护完整的组件定义、逻辑树和关系图。render 只保留组件容器和真实节点。

| 能力 | 实现 | 关键行为 |
| --- | --- | --- |
| Behavior | `normalizeComponentDefinition` | 嵌套 behaviors 去重并检测循环；执行顺序是被引用 behavior → 引用者 → 组件；组件覆盖 properties/methods/data |
| component-export | `wx://component-export`（scheme 可配置）+ export() | selectComponent 返回 export() 的结果，而不是组件实例 |
| observers | `observers` / property observer | 支持对象/数组写法、逗号分隔的多路径、** 和 .** 通配；property observer 收到旧值；递归上限 20 |
| relations | `normalizeComponentDefinition` + glass-easel relation builder + `ComponentTree` | parent / child / ancestor / descendant；双方都声明才会建立；支持 linked / unlinked / linkChanged / linkFailed |
| 选择器 | `selectComponent` / `selectAllComponents` / `selectOwnerComponent` | 默认不穿透组件边界；>>> 可以显式穿透；结果按逻辑树顺序返回 |
| 组件型页面 | `MiniProgramPageInstance` + 整理后的定义 | query 按 property 类型转换；执行 created/attached/ready/detached；页面根也会进入逻辑树 |

:::::split
::::stack
:::card{tag="behaviors" title="合并顺序和限制"}
每个 behavior 的 properties/data/methods/lifetimes/pageLifetimes/observers/relations/externalClasses/options 都会被收集；重复引用只执行一次。

内置 behavior id（默认 `wx://...`）支持 `component-export`、`form-field`、`form-field-button`、`form-field-group`、`label-target` 和 `style-filter`，其余会报 `UNSUPPORTED_BEHAVIOR`。Behavior 的 definitionFilter 已按引用链执行；写在 Component 上的 definitionFilter 仍会报诊断。
:::

:::card{tag="relations" title="双方声明才会建立关系"}
父组件声明 `child` 时，子组件也要声明对应的 `parent`；祖先和后代同理。只声明一侧不会连上。

attached 触发 linked，detached 触发 unlinked，移动时触发 linkChanged；父级或祖先找不到目标时触发 linkFailed。组件型页面的 relations 会按 page shadow tree 的 target path 匹配，并手动触发两端的 linked/unlinked。
:::
::::

::::stack
:::card{tag="tree" title="逻辑树和渲染树共享 service 节点 id"}
逻辑树为每个页面根、组件、元素和文本分配稳定的共享 service id 并通过 `nodeOps` 同步；渲染树维护 `NodeOperationMirror` 与节点 id 到真实 glass-easel / DOM 节点的映射，不保存组件业务 data 或 observer。
:::

:::card{tag="页面生命周期" tone="warn" title="按实例分发"}
page.show/hide 会遍历 service 里的所有组件实例，逐个调用 pageLifetimes。render 没有 componentPageLifetime 回路，避免重复执行。

generics（含页面级 `generic:x` 覆盖）、definitionFilter、pureDataPattern、分包按需加载、`preloadRule` 预取、独立分包入口和异步组件 chunk 已接入：占位组件先渲染，分包定义到达后由 glass-easel 自动替换。独立分包页面不继承主包 `app.wxss`；跨包共享模块由 `chunks/` 单实例加载。
:::

:::card{tag="样式" title="组件配置进入 flow"}
`multipleSlots`、`virtualHost`、`styleIsolation`、`addGlobalClass` 和 `externalClasses` 会随 component schema/flow 下发给渲染树，渲染树用它们创建组件容器和作用域。
:::
::::
:::::

## 渲染树：宿主实现无模板镜像与内置组件 {#render kicker="渲染树"}

渲染树由宿主实现。runtime 只定义 `TreeRenderer` 契约：根据 service 发来的初始与增量 `nodeOps` 挂载并更新页面、安装无模板组件壳定义、接收 `wxsModules` 与 `componentData`、回传事件/宿主回调，并提供查询、测量、inspectTree、动画、组件命令和相交观测。渲染树不再加载用户 `templates.js`，也不执行 app methods 或 observer。

```ts
export type TreeRenderer = {
  mountServicePage(request: ServicePageMount & { nodeOps: NodeOperation[] }): void
  applyNodeOperations?(operations: NodeOperation[]): void
  mountTabBarPage?(request: ServicePageMount): void
  // 首屏/更新所需的组件壳定义、WXS 模块与组件数据
  setComponentDefinitions?(definitions: Record<string, ComponentDefinitionPayload>): void
  setComponentData?(data: Record<string, Record<string, unknown>>): void
  setWxsModules?(table: WxsModuleTable): void
  // 事件和宿主回调
  setEventSink?(sink: (event: TreeEventPayload) => void): void
  setWxsEffectSink?(sink: (effect: WxsRenderEffect) => void): void
  setHostActionSink?(sink: (action: RenderHostAction) => void): void
  setHostRequestSink?(sink: (method: string, payload: unknown) => Promise<unknown>): void
  // 查询、测量、样式、命令和收尾
  applyStyles?(styles: string[]): void
  query?(selector: string, all: boolean, scopeId?: string): unknown[]
  measure?(ids: string[]): Record<string, unknown>
  measureCanvas?(selector: string, canvasId: string): unknown
  inspectTree?(): unknown
  observeIntersection?(request, emit): (() => void) | undefined
  playAnimation?(request: RenderAnimationRequest): void
  clearAnimation?(request: RenderClearAnimationRequest): void
  invokeComponent?(request: ComponentCommandRequest): ComponentCommandResult | Promise<ComponentCommandResult>
  whenRendered?(pageId?: string): Promise<void>
  dispose?(): void
}
```

完整签名和可选字段见 `packages/runtime/src/render/thread.ts`。

::::cards{layout="three"}
:::card{tag="Web" title="createGlassRenderTree"}
`@tiny-devkit/host-web` 的 DOM 渲染树注册真实 `tiny-*` 内置组件，维护 slot、shadow root、class/scope、样式和 DOM；`createGlassRenderTree` 负责创建它，`bootRenderEntry` / `createGlassRenderEntry` 负责安装基础 CSS。内置组件定义和默认样式来自 `@tiny-devkit/components-web`。
:::

:::card{tag="iOS" title="WKWebView render root"}
iOS 与 browser 复用同一套无模板节点镜像：每个页面一个 render WKWebView，不再加载 `templates.js`，由 `createGlassRenderEntry` 消费 JSCore service 发来的 `nodeOps` 构建 DOM 渲染树。
:::

:::card{tag="Test" title="headless TreeRenderer / NodeOperationMirror"}
runtime 单测用内存 `TreeRenderer` 与 `NodeOperationMirror` 验证首屏 `nodeOps`、增量 patch、负载预算和事件回传，不需要 iframe 或 DOM。
:::
::::

:::::split
::::stack
:::card{title="首屏：tree.flow"}
service 把无模板组件壳定义（`define`）、`ready`、初始 `nodeOps`、样式和 `wxsModules` 编成 `tree.flow`；render 安装组件壳定义与 WXS 模块后按 `nodeOps` 挂载页面根与内置组件。
:::

:::card{title="更新：tree.patch"}
service 发送增量 `nodeOps`（文本、属性、样式、class、`setClassAlias`、WXS 绑定增删、子列表和 slot 更新）、懒分包新组件壳 `definitions` 和 `componentData`。更新按 pageId 在同一 microtask 内合批，保持页面内顺序。
:::
::::

:::card{tag="元素树" title="inspectTree"}
渲染树按自己的真实组件树返回 `InspectNode`，包括 tag、attributes、className、style 和 children；宿主和 devtool 通过 `runtime.inspectTree` 读取。
:::
:::::

:::callout{title="render 不负责业务路由"}
渲染树不保存页面栈，也不决定页面切换。它只响应宿主转发的 `tree.flow`/`tree.patch`、query/canvas 控制和 `inspectTree`，并把事件按共享节点 id 和最内层 `targetId` 回传 service。
:::

## 39 个内置组件由宿主提供 {#builtins kicker="内置组件"}

内置组件不是 service 里的 glass 组件，也不是用户 WXML；service 只输出语义 tag，宿主把它们映射成真实内置组件。

::::cards{layout="three"}
:::card{tag="AOT" title="模板和样式"}
`build-templates.mjs` 把 39 个 `template.wxml` 编成一个模板 group；`build-styles.mjs` 合成基础样式加 39 份组件样式。

生成物在 `components/web/src/generated`，不提交到仓库。
:::

:::card{tag="host-owned" title="Web 内置组件"}
`@tiny-devkit/components-web` 用真实 `tiny-*` 自定义元素实现 view/button/input/textarea/picker 等组件，并维护 behaviors、默认 CSS、事件归一化和 canvas surface。
:::

:::card{tag="semantic" title="service 只发语义 tag"}
逻辑树里的内置节点是语义虚拟节点，不带 Web/native 实现。无论宿主是 Web 还是原生，service 发出的是 `view`、`button`、`checkbox-group` 这类小程序 tag。
:::
::::

| 组件组 | 当前支持 | 实现方式 |
| --- | --- | --- |
| view / text / label / image / icon | hover、inline、selectable、decode、space、aria；label for；图片 mode/background | 真实 tiny-* 宿主 + slot；默认 CSS |
| button | type/size/plain/loading/disabled、formType、openType 事件映射、hover 时序 | tiny-button + 宿主 tap；form/hover behaviors |
| input / textarea / picker | value、focus、confirm、selection、composition；picker 列和值 | 原生输入 / 自定义 picker surface |
| checkbox / radio / switch / slider | checked/disabled/value/color；change/checkboxstate；group change | 自定义 22×22 等结构 + 隐藏原生输入 |
| scroll-view / swiper | scrollX/Y、scrollTop/Left、refresher、drag/scroll；swiper change/transition | CSS overflow / transform + touch/scroll 监听 |
| progress / canvas | percent/showInfo/active；canvas-id、2D/WebGL、rAF、createImage、touch | tiny-progress；canvas surface + OffscreenCanvas handoff |

:::callout{title="不是完整微信组件库" tone="warn"}
2.33.0 的 39 个 WebView 目标标签都已落地，但 video/audio/web-view 是浏览器近似；open-type 的真实平台能力、表单上报、无障碍细节和 Skyline 语义仍不完整。
:::

## 样式：service 算 scope，render 应用 {#styles kicker="样式隔离"}

样式表按 cascade role 分类（builtin / low-priority / app / page / component / page-scope / shared）。service 过滤并计算 scope，渲染树把样式应用到真实组件树；内置 CSS 始终归宿主。

| 配置 | 生效范围 | 行为 |
| --- | --- | --- |
| 页面 isolation | 页面根 + 子组件 | 默认 shared；显式 isolated/apply-shared/shared 优先 |
| 组件 isolated | 组件自身 | 默认值；不接收页面样式 |
| apply-shared | 组件自身 | 页面样式可以影响组件；组件样式不影响页面 |
| shared | 组件自身 + 页面 | 组件样式按页面 scope 重新生成一份 |
| addGlobalClass | 组件自身 | 等价 apply-shared；可由 JSON 或 options 设置 |
| externalClasses | 组件根节点 | 把外部 class 透传到组件内部 |

::::split
:::card{title="逻辑树负责"}
- 读取 manifest.styles 的 role 和 scope
- 注册 glass-easel 逻辑树样式
- 在 tree.flow 里带页面/组件样式文本和 fallback app 样式
:::

:::card{title="渲染树负责"}
- 应用 flow 里的样式
- 维护真实组件的 scope 和 class marker
- 用样式作用域渲染内置组件和自定义组件容器
:::
::::

:::callout{title="低优先级 CSS 先于页面样式" tone="good"}
页面/组件的 `:host` 规则编译进 `*.low.css`，runtime 按 role 先追加 low-priority，再追加 app、page-scope 和 page/component，宿主默认样式因此总可以被覆盖。app 样式没有 scope，它的 low-priority 输出通常为空。
:::

## Canvas、查询和相交观测 {#canvas kicker="Canvas 与查询"}

canvas 已经从核心 runtime 移出。浏览器宿主的 service 通过 `ServiceCanvasAdapter` 取得 OffscreenCanvas 控制面；iOS 的 service 通过命令录制把 display-list 交给 render WKWebView 回放。selector query 和 IntersectionObserver 通过渲染树的 `query` / `observeIntersection` 回到真实 DOM。

:::::split
::::stack
:::card{tag="Canvas handoff" title="浏览器：2D / WebGL / RAF"}
浏览器宿主把 render iframe 的 OffscreenCanvas 通过 postMessage 中继给 service；之后 service 直接持有控制面，支持 2D、WebGL、requestAnimationFrame 和 `createImage`。
:::

:::card{tag="SelectorQuery" title="在渲染树里查节点"}
`createSelectorQuery` 把 selector、page/component 作用域和 all 发给渲染树；宿主返回 rect、dataset 和 scroll。`.node()` 仍走 canvas handoff，并支持组件作用域下的样式 class。
:::
::::

::::stack
:::card{tag="IntersectionObserver" title="observe / disconnect"}
service 把 observe 请求和 view id 发给渲染树；Web 宿主用原生 IntersectionObserver，entry 通过 `query.intersection` 事件回到逻辑树。
:::

:::card{tag="Native Canvas" title="iOS：display-list 回放"}
iOS 没有 OffscreenCanvas。service 侧记录 Canvas 2D 调用，native 渲染层在每页 WKWebView 的真实 `<canvas>` 上回放；`measureText` 走 CoreText 同步桥，WebGL 和同步读回仍未接。
:::
::::
:::::

:::callout{title="两套 animation API" tone="warn"}
`this.animate` / `clearAnimate` 会把 keyframes 归一化后走 `tree.animate`，Web 宿主用 Web Animations API 播放，支持多 step 和 scroll-driven 时序；scroll 模式目前不回传完成回调。

`wx.createAnimation().export()` 返回微信的 `{actions}`，编译器把 WXML `animation` 序列化成宿主属性，render 侧按 `animationToStyle` 逐个 action 应用 CSS transition（`transitionend` + 定时兜底）；`bindtransitionend` 事件暂未映射。
:::

## 当前限制 {#limits kicker="限制"}

service 权威树与无模板渲染镜像已经接管全部默认宿主，但下面这些仍是明确缺口。

::::cards


:::card{tag="事件" tone="good" title="target 语义已对齐"}
`tree.event` 携带共享节点 id 与最内层 `targetId` 及几何；service 直接在共享节点上沿 glass-easel 树分发事件，页级和组件 shadow 内的嵌套元素都能准确区分 `event.target` 与 `currentTarget`。
:::

:::card{tag="tabBar" tone="good" title="自定义 tabBar 已纳入 service 节点流"}
页面根和自定义 tabBar 都已由 service 权威树驱动。custom tabBar 通过 `tabFrame` 根元数据与同一 `nodeOps` 流挂载并增量更新，无需在 render 侧加载或求值用户模板。
:::

:::card{tag="组件" tone="warn" title="chaining 和平台组件仍有缺口"}
trait behaviors 已接入；chaining API 和 20 个平台/开放能力组件仍未实现。componentPlaceholder、generics、definitionFilter、pureDataPattern 和 6 个 `wx://` behavior 已接入。
:::

:::card{tag="页面" tone="warn" title="页面形态仍以 devtool 宿主为主"}
14 项页面生命周期和 5 个路由 API 已接，分享回调、下拉刷新和退出状态可用；devtool 已有分享面板、forward/back/replace 页面转场、页面栈 + data 恢复、首屏 `this.exitState` 和独立页级 custom tabBar `tabFrame`。跨宿主冷启动时的退出状态落盘仍由宿主决定；通用 `host-web` 的页面 chrome 和预下载策略仍是缺口。
:::

:::card{tag="API" tone="warn" title="API 覆盖有限"}
已支持 storage、导航、system、request、toast/modal/loading/actionSheet、network/battery、剪贴板、振动、base64/ArrayBuffer 转换、canvas、selector query 和 IntersectionObserver；媒体、真实文件系统、位置、WebSocket 和真实账号授权还没有。
:::
::::

:::callout{title="继续阅读"}
这些问题在宿主侧怎么处理，可以看 [宿主适配](#/hosts)；现有测试覆盖到哪里，可以看 [测试与验收](#/testing)。
:::
