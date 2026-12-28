# @tiny-devkit/components-skyline

Skyline **内置组件定义层**（平台无关）：glass-easel 组件模板、属性/状态类、默认 UA 样式。它不负责绘制，也没有 Web 渲染实现；渲染由客户端链路完成：

- Rust `native/skyline-core` + `native/skyline-ffi`：CSS/布局/二进制 `RenderOp` v1 与纯 C ABI（ADR-0036）
- `renderers/skyline-flutter`：Flutter/Dart 持久化 `RenderObject` 绘制与手势
- `tiny-ios`：`@tiny-devkit/host-ios`（`host/src/service/start.ts`）+ `TinyKit`（iOS 客户端宿主）
- `tiny-devtool`：`@tiny-devkit/desktop-skyline-embedder` + `@tiny-devkit/devtool-desktop`（桌面端 Skyline 嵌入器）

iOS 的 service 启动时以 `createSkylineBuiltinComponentProvider()` 注入 `bootServiceThread`（`bootServiceThread({ builtinComponents })`），未来的其它 Skyline 客户端同样复用它。

## WeChat 内置组件分层（3.17.5 逆向结论）

产物：`WARenderContext.js`（Skyline 渲染上下文）、`WAWebview.js`（WebView 渲染上下文）、`WASkylineStyle.css`（Skyline UA 样式）。两者都基于 glass-easel，但**内置组件定义各自实现**：

| 维度 | WebView（`WAWebview.js`） | Skyline（`WARenderContext.js`） |
| --- | --- | --- |
| 组件注册方式 | `wx-*` 组件（如 `wx-button`），虚拟 DOM 模板 + `.behavior(...)` 链 + `.registerComponent()` | `E("tag")` 定义（button/view/... 共 75 个），`.behavior(fn)` 链 + `.definition(...)`；模板（如 button）可以只是 slot |
| 共享的 wx-* 行为 | `wx-base`（hidden/aria...）、`wx-hover`、`wx-disabled`、`wx-touchtrack`、`wx-form-field*`、`wx-label-target`、`wx-native` 等 | 同一套行为概念（hover/disabled/form/label/open-type/touch），但打包在 Skyline 上下文里单独实现 |
| button 模板 | DOM 结构：`slot` / `native` 时 `wx-cover-view` wrapper；`_setAria("button")` | 纯 `slot`（`template.content` 只有 `a("")`），无 wrapper |
| button 状态 | DOM class / 属性；`type` 默认 `"default"`；`hoverClass` 默认 `""`；另有 `native/phoneNumber/smsType` | `wx-button-type-none|default|primary|warn`、`wx-button-size-normal|mini`、`wx-button-plain/loading/disabled`；属性 observer 用 `toggleNodeClass(..., StyleSegmentIndex.TEMP_EXTRA)` 切换；`type` 默认 `""`，无 native/phone/sms 属性；`_defaultHoverClass = "button-hover"` |
| 样式来源 | WebView/WeUI 样式（DOM） | `WASkylineStyle.css`：`button`、`button.wx-button-*`、`.button-hover.*`、`button.wx-button-loading:before`（18px SVG 12 格 sprite + `@keyframes ... steps(12)`） |
| 其它 | 原生表单/输入相关（`wx-ios-input` / `wx-android-input`、`wx-native-*`） | 额外组件：grid/list/sticky/ad/live/...（`grid-view`、`list-view`、`sticky-header`、`ad-*` 等 75 个） |

共享的是 **glass-easel 组件模型/行为语义**（属性、observer、lifetime、behavior、事件、模板编译）；**渲染器相关的模板、状态类、样式和原生属性各自一套**。WebView 的 DOM/native 属性（如 button 的 `native`/`phoneNumber`）不会出现在 Skyline；Skyline 的状态类和 UA 样式也不会出现在 WebView。

## Tiny 的对应分层

| 层 | Tiny 位置 | 对应 WeChat |
| --- | --- | --- |
| WebView 内置组件（DOM 模板/行为/样式） | `components/web` | `WAWebview.js` |
| Skyline 内置组件定义（本包） | `components/skyline` | `WARenderContext.js` 的 `E("...")` 定义 |
| 共享 behaviors（base/hover/disabled/label/...） | `components/behaviors`（WebView 与 Skyline 共用） | 两个上下文里同语义的 wx-* behavior |
| Skyline UA 样式 | 本包 `src/styles.ts` → service 以 `defaultStyles` 交给 Rust skyline-core | `WASkylineStyle.css` |
| Skyline 绘制 | `native/skyline-core` + `native/skyline-ffi` + `renderers/skyline-flutter` + `tiny-ios` / `tiny-devtool` | Flutter `package:skyline/*` |

之前的 Web 侧 Skyline 渲染试验路径与 `native/skyline-wasm` 已删除：浏览器只保留 WebView 渲染；Skyline 只在原生/桌面端客户端渲染。

## button 对齐状态

已移植（`src/form-controls.ts` + `src/styles.ts`）：

- `type` 默认 `""` → `wx-button-type-none`；`size` defaults → `wx-button-size-*`；`plain/loading/disabled` 状态类
- 属性 observer + `toggleNodeClass(..., TEMP_EXTRA)`；hover 挂在 button 宿主（`hover-class=button-hover`，start 20/stay 70）
- 逐条抄 `WASkylineStyle.css` 的 `button.wx-button-*` / `.button-hover.*` 规则
- 缺失的 Skyline 属性默认值（openType/appParameter/sessionFrom/...）补齐
- 已切回微信 3.17.5 纯 `<slot/>` 模板，删掉临时 `.sky-btn-inner` / `.sky-btn-spinner` wrapper：loading 图标由 `native/skyline-core` + `skyline_flutter` 通过 `button.wx-button-loading::before`、`background-image: url(data:image/svg+xml,...)` 和 `@keyframes ... steps(12, end)` 原生渲染。

## 测试

- `pnpm --filter @tiny-devkit/components-skyline test`：button/switch/checkbox/... 通过 service thread + glass-easel 的行为测试。
- iOS 客户端验证：在 `tiny-ios` 仓库执行 `TINY_CORE_DIR=../tiny TINY_TESTS_DIR=../tiny-tests pnpm ios:assets` / `pnpm ios:sim`，并用 iOS 截图与微信 oracle 对拍（button 页）。
