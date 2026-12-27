# Tiny iOS 宿主

一个可运行的 iOS 小程序宿主：**SwiftUI 原生壳 + 一个 WKWebView 渲染层 + JavaScriptCore 逻辑层**。
可复用部分抽取为 `ios/TinyKit` Swift Package，`ios/TinyHost` 是消费它的示例 App。
TinyKit 复用 `@tiny-devkit/runtime`、`@tiny-devkit/bridge`、`@tiny-devkit/host-web` 的 render entry；
`@tiny-devkit/components-web` 只提供内置组件定义和样式，不复制小程序运行时语义。

当前验证环境：Xcode 27 / iOS 27 Simulator（iPhone 18 Pro）。最低部署版本 iOS 16。

## Skyline 渲染（跨端 Flutter 层 + iOS 宿主）

Dart/Flutter 渲染层在共享的 [`renderers/skyline-flutter`](../renderers/skyline-flutter/README.md)，iOS 只是第一个宿主（`SkylineRenderSurface` 用 FlutterEngine 启动 `skylineLiveMain` 并实现 `tiny.skyline.live` 协议）。Android 接同一模块 + 同一协议。

iOS Skyline 页面（`parity-demo` 等走 `renderer: "skyline"` 的小程序页面）在
`SkylineRenderSurface` 内嵌一个 `FlutterEngine` + `FlutterViewController`（Dart entrypoint
`skylineLiveMain`，MethodChannel `tiny.skyline.live`），每帧把 Rust skyline-core 的 DisplayList JSON
推给 Flutter CustomPainter（Impeller）绘制。UIKit 的 `SkylineCanvasView` 只是一层透明触摸/手势覆盖层
（不绘制）；CoreGraphics 自绘路径已删除。启动时 HostDebug 会打印
`skyline flutter renderer installed page=…` / `skyline flutter ready page=…`。

- `renderers/skyline-flutter/lib/skyline_display_list_painter.dart`：Dart 版 DisplayList 绘制器（drawRect/border/radius/gradient/boxShadow/clip/transform/opacity/drawText/drawRichText/drawImage/drawInput/drawNativeSlot）；
- **scroll-view → Flutter Sliver（层级化）**：Rust `SkylinePage::flutter_sliver_scene_json()` 输出 `{ displayList(去掉所有 scroll-view 子树), scrollViews: [ScrollViewScene] }`；`ScrollViewScene = {id,rect,scrollLeft,scrollTop,scrollX,scrollY,contentWidth,contentHeight,children:[{id,x,y,width,height,commands,scrollViews:[ScrollViewScene]}]}`（子项 `commands` 不含嵌套 scroll-view，嵌套 scroll-view 挂在子项 `scrollViews` 里，由 Dart 在子项 Stack 内按相对坐标递归渲染）。Dart 用 `CustomScrollView(scrollDirection: vertical|horizontal)` + `SliverList` 绘制子项，子项 painter 固定 `scale: 1.0`（item 盒不是页宽，不能按宽度缩放），extent 含 CSS gap + leading padding。滚动偏移经 `scrollTo` (`left` 或 `top`) 回写 `scrollNodeTo` 触发 bindscroll；子项 `Listener` 把 pointerDown/Move/Up/Cancel 经 `pointer*` 通道转发给原生 `handleTouchBegan/Moved(fromFlutter:true)/Ended/Cancelled`（fromFlutter 时不重复滚动），Skyline 的手势仲裁（swiper 横滑、slider 拖动、tap 等）照常工作，滚动仍由 Flutter Scrollable 负责（UIKit `hitTest` 对（含嵌套的）scroll-view 矩形返回 nil，把触摸交给 Flutter；`tapAt` 通道保留给验证钩子）。验证钩子：`-TINY_SKYLINE_FLUTTER_SCROLL_TEST`（滚到 30，页面 sv=30）、`-TINY_SKYLINE_FLUTTER_SCROLL_X_TEST`（嵌套横向 scroll-view 滚 scrollLeft 80）、`-TINY_SKYLINE_FLUTTER_TAP_TEST`（点 sv-item-4，hit4=1）、`-TINY_SKYLINE_FLUTTER_GESTURE_TEST`（Dart 经 GestureBinding 合成 pointer drag，走真实 Scrollable 手势路径）。
- 构建依赖 Flutter SDK 3.50.x（`flutter` 在 PATH 或设置 `FLUTTER_BIN`）。`pnpm ios:assets` 会通过 `ios/scripts/build-flutter-framework.mjs` 同时构建 Debug 与 Release 两套 xcframework 到 gitignored 的 `ios/Vendor/Flutter/{Debug,Release}`：模拟器用 Debug（JIT，含 kernel_blob.bin），真机用 Release AOT（debug FlutterEngine 在真机上从主屏/devicectl 启动会直接 signal 6）。`ios/scripts/sim.mjs` / `device.mjs` 在 xcodebuild 前把 `ios/Vendor/Flutter/Active` 符号链接切到对应 variant，Xcode 工程链接 `Vendor/Flutter/Active/{Flutter,App}.xcframework`。
- 现状：DisplayList 光栅化已走 Flutter Canvas/Impeller；`<scroll-view>` 已映射到 Flutter Sliver（`<list-view>` 尚未），下一步：统一文本测量（SkParagraph）与补齐 `<list-view>`/hover 等。

## 目录

```text
ios/                               iOS 宿主
  TinyKit/                         可嵌入 Swift Package
    Package.swift
    Sources/TinyKit/               TinyProgram、HostCoreRuntime、ServiceEngine、NativeRenderSurface、chrome
    Sources/tiny_host_core_ffiFFI/ 生成 C 头 + C module target
  TinyHost.xcodeproj/              Xcode 工程（iOS + Mac Catalyst 共用一个 target）
  TinyHost/                        示例 Launcher、应用注册表和 smoke 接线
  scripts/build.mjs                构建子包 + 编译 fixture + 生成 TinyKit 资源/Generated app data
  scripts/sim.mjs                  构建、启动模拟器、跑 smoke、截图
  scripts/smoke-service.mjs        macOS jsc 里验证 JSCore engine
  test/service.html                浏览器 smoke 用的 dev service harness（不随 iOS app 发布）
  Generated/                       fixture app 数据（gitignored；service/render 资源在 TinyKit 里）

hosts/ios/                         iOS 的前端标准包（pnpm workspace）
  package.json                     @tiny-devkit/host-ios
  tsconfig.json
  vite.config.ts                   一个配置，两种 --mode
  src/
    service/                       JSCore engine、shims、transport
      entry.ts / start.ts / shims.ts / canvas.ts
    web/                           每页 native render entry + canvas
      render.html                  WKWebView render entry
      render.ts / canvas.ts
  dist/
    service/service-engine.js      vite build --mode service
    web/{render.html,assets}       vite build --mode web
```

`hosts/ios` 是一个标准前端包：`pnpm --filter @tiny-devkit/host-ios build` 会依次构建 service 和 web 两个产物，
也会被根目录的 `pnpm build` 构建。`ios/scripts/build.mjs` 不再自己 bundle JS；它负责编译 fixture、
写出 app-data，并把 `dist/service` 和 `dist/web` 复制到
`TinyKit/Sources/TinyKit/Resources/Runtime`；`ios/Generated` 只保留 app 数据。

## 能力

- API 画廊：`tests/e2e/api-probe` 提供 14 个页面、200+ 个可点击用例，覆盖当前支持的 `wx.*` 面；`pnpm ios:assets` 后在原生 Launcher 打开它即可逐项体验（说明见 `tests/e2e/api-probe/README.md`）。
- 原生 Launcher：自动列出 `tests/apps` 与 `tests/e2e` 下的全部 12 个 fixture，点击进入；最多保活最近 3 个小程序会话。
- 原生导航栏、固定胶囊和 tabBar：标题、返回、返回列表胶囊、tab 图标/选中态/badge/redDot，
  颜色来自页面和 `RUNTIME_STATE`；胶囊 geometry 与 `getMenuButtonBoundingClientRect()` 同源。
- 逻辑层真正跑在 `JSContext`：App/Page/Component、权威 glass-easel 树（ADR-0035）、用户页面/组件 WXML 求值、WXS 表达式、observer/relations/页面栈与 `NodeOperationLedger` 全部在 JSCore。
- 渲染层跑在 WKWebView：每页一个独立 `NativeRenderSurface`，复用 `createGlassRenderEntry` / `createGlassRenderTree`；
  与 browser/devtool 一样作为无用户模板的节点镜像消费 JSCore service 发来的 `nodeOps` 与 `wxsModules`（不再加载 `templates.js`）。隐藏页保留 DOM、滚动位置、定时器和页级 WXSS。
- 每页有独立的 `NativeSameLayerHost`：input/textarea 聚焦时通过 `nativeView.*` 上报
  content frame/style，宿主按 marker 和 frame 找到 WebKit 为 `overflow: scroll` 占位层
  生成的 `WKCompositingView` 内的 `WKChildScrollView`，把原生输入控件直接挂进该滚动子树。
  页面级 overlay 回退已移除；找不到内部视图时重试若干帧，仍失败则让 `showKeyboard` 明确失败。
  该路径依赖 WebKit 内部类，需按 iOS 版本回归。
- 内置 input/textarea 的 DOM 与 iOS 实现分开：共享组件只保留小程序属性、表单和事件语义，
  `dom-host.ts`/`native-host.ts` 各自负责焦点、选区和键盘；iOS 原生模板按微信同层结构组织，
  textarea 的 `native-textarea` 仅用于自动高度测量和原生控件接管前的透明内容层。
- 内置 input/textarea 的 native 模板使用 `overflow: scroll` 占位层触发生成
  `WKCompositingView`；原生侧按 marker/frame 找到 `WKChildScrollView` 后插入
  `UITextField`/`UITextView`。滚动、裁剪、页面转场和滚动位置都由 WebKit 的滚动子树负责，
  不存在第二条 overlay 渲染路径。
- 页面间只走现有 Bridge 协议；service 帧和 render 帧由 Swift `HostCoreSession` 通过原生消息处理器转发。
- 原生存储：启动时把该 app 的 UserDefaults 快照交给 runtime，运行期 `wx.setStorage*` 经宿主 API 落盘。
- 原生系统信息/安全区/菜单按钮几何注入；`getSystemInfoSync`、`getWindowInfo`、
  `getDeviceInfo`、`getAppBaseInfo` 读取同一份实时宿主事实，容器尺寸变化会触发 runtime `resize`。
- 无调试面板；需要时可在 Web host 层接入 vConsole（见“vConsole”）。

## 架构

```text
┌──────────────────────────── TinyHost.app ─────────────────────────────┐
│ SwiftUI Launcher / 3-session LRU / Native chrome (nav, tabBar)        │
│                                                                       │
│  TinyProgram (up to 3, one JSContext each)                           │
│    HostCoreRuntime                                                    │
│      RustHostCore (UniFFI)  ← host orchestration / page stack        │
│      ├─ page WKWebView #1  render.html                       │
│      ├─ page WKWebView #2  ...                                        │
│      └─ native Host API handlers (storage, ...)                       │
│                  ↕ JSON Bridge frames                                 │
│  JSContext (service thread)                                           │
│    TinyRuntimeAssets.runtimeRoot/service-engine.js  (generic engine)  │
│    + __TINY_IOS_APP__: manifest/templates/service/styles              │
│    → @tiny-devkit/runtime bootServiceThread → glass-easel logic tree         │
└───────────────────────────────────────────────────────────────────────┘
```

每页使用一个独立 WKWebView，由 `NativeRenderSurface` 持有。页面 WXSS、滚动容器、
`onPageScroll` / `onReachBottom` / 下拉手势和隐藏页状态都在该 WebView 内；页面间不共享 DOM。
Bridge 帧通过 `WKScriptMessageHandler` 和 `WKWebView.__callAsyncJavaScript` 在两个隔离进程间转发。

service engine 只构建一次通用运行时；原生在求值前注入 `apps/<id>/app-data.json` 的
`globalThis.__TINY_IOS_APP__`，engine 再启动对应 app。`templates.js` 的 ESM 入口在运行时转成
工厂函数求值，不依赖模块加载器。

单独构建前端子包（标准命令）：

```bash
pnpm --filter @tiny-devkit/host-ios build          # service + web
pnpm --filter @tiny-devkit/host-ios build:service  # -> hosts/ios/dist/service/service-engine.js
pnpm --filter @tiny-devkit/host-ios build:web      # -> hosts/ios/dist/web/{render.html,assets}
```

组装 iOS 产物：

```bash
pnpm ios:assets
# 等价于 node ios/scripts/build.mjs（默认两个根目录下的全部 fixture）
# 只组装一个：node ios/scripts/build.mjs demo
```

它会先构建 `@tiny-devkit/host-ios`，再编译 fixture；通用运行时写入 TinyKit 的 Swift Package
资源，fixture app 数据写入 `ios/Generated`：

```text
ios/TinyKit/Sources/TinyKit/Resources/Runtime/
  service-engine.js
  www/
    render.html
    assets/*.js,*.css
ios/Generated/
  apps/
    demo/app-data.json, meta.json, assets/
    mini/...
    todo/...
  apps.json
```

用 Xcode 打开 `ios/TinyHost.xcodeproj`，选择 iPhone 模拟器或真机运行。
同一个 target 也可以构建 Mac Catalyst 版本，用于在没有模拟器时验证 WKWebView/JSCore 链路。

## Rust HostCore (UniFFI)

The native adapter now has a UniFFI-bound Rust HostCore slice:

```bash
pnpm ios:host-core   # build simulator/device XCFramework + generate TinyKit FFI bindings
pnpm ios:tinykit:test # TinyKit SwiftPM tests on iOS Simulator
pnpm ios:sim         # assets + native build + HostCore smoke
pnpm ios:device      # build simulator/device FFI, sign, install and launch on a connected iPhone
pnpm release:tinykit # package a self-contained TinyKit Swift Package archive
```

`TinyKitDiagnostics.hostCoreSmoke()` creates a `RustHostCore` through the generated Swift
bindings, starts the host handshake and returns the smoke result; the sample app writes it
to `host-core-smoke.json`. The simulator gate validates that file and requires `ok: true`.

The native adapter now also has:

- `HostCoreSession`: Swift event/action dispatcher around the UniFFI core.
- `NativeRenderSurface`: one standalone WKWebView per page, `nativeRender` message handler and frame queue.
- `render.html`: native render Bridge entry, independent of iframes/MessagePorts.

`HostCoreRuntime` (inside TinyKit) wires the UniFFI HostCore to the JSCore service and
`NativeRenderSurface` pages. The smoke launches the demo through this native path
`HostCoreRuntime` is the production path; there is no JS-host fallback.

FFI 绑定和 C 头生成到 TinyKit 的源码目录；模拟器和真机 Rust 静态库会打包为
`TinyKit/Vendor/TinyHostCoreFFI.xcframework`，由 `Package.swift` 的 binary target
链接，`TinyHost` target 不再手写 `-ltiny_host_core_ffi` 或静态库搜索路径。
`ios/Generated/` 是示例 app 数据的 folder reference，构建前必须存在。

一条命令验收（推荐）：

```bash
pnpm ios:sim
```

它会：

1. 重新构建 `@tiny-devkit/host-ios` 和 iOS 资源；
2. 用 `xcodebuild` 构建 `TinyHost.app`；
3. 启动可用的 iPhone 模拟器；
4. 安装并依次以 smoke 模式启动 `Generated/apps.json` 里的全部 fixture；
5. 读取 app Documents 里的 `smoke-result.json` 和 `ui-state.json`，失败即退出；
6. 把截图写到 `ios/.artifacts/ios-*.png`，最后回到 Launcher 截一张图。

常用参数：

```bash
node ios/scripts/sim.mjs demo           # 只跑一个 fixture
node ios/scripts/sim.mjs --skip-assets  # 复用已生成的 Generated
node ios/scripts/sim.mjs --skip-build   # 复用已构建的 app
TINY_IOS_DEVICE="iPhone 17" pnpm ios:sim
TINY_IOS_DEVICE="iPhone 14 Pro Max" pnpm ios:device
```

也可以不依赖模拟器做 JS 层验证：

```bash
pnpm ios:smoke:jsc    # 在 macOS jsc 里启动 demo 的真实 service engine + app-data
```

调试启动参数（只影响 debug 流程，不改变 UI）：

```text
-TINY_AUTOLAUNCH <appId>  直接打开某个小程序
-TINY_SMOKE               启动后自动 bootstrap、导航到第二页/切 tab、再返回
-TINY_RUN_ID <id>         写入 smoke-result.json / ui-state.json，供脚本识别本次运行
-TINY_RESULT_DIR <path>   把日志和结果写到指定目录（默认 Documents）
```

## 启动时序

1. `LauncherView` 读取 `Generated/apps.json`，点击某个 app 后全屏打开 `TinyProgramView`。
2. `TinyProgram.makeNativeView()` 创建容器并启动 `HostCoreRuntime`；`TinyProgramView` 只负责宿主 chrome。
3. `HostCoreRuntime` 启动 `ServiceEngine`（JavaScriptCore），从 TinyKit 的运行时资源读取
   `service-engine.js`，从 `apps/<id>/app-data.json` 读取 app 数据；App/Page/Component 注册在 service bundle 内完成。
4. UniFFI `RustHostCore` 启动 host handshake，向 JSCore 发送 `runtime.hello`；service 回复 ready。
5. HostCore bootstrap 创建首屏页面；`createPage` action 创建 `NativeRenderSurface`。
6. render WKWebView 加载 `render.html`，通过 `tinyRender` handler 报告 ready；
   HostCore 发送 render bootstrap 和 `tree.flow`，页面挂载 `GlassRenderTree`。
7. HostCore 发送 `page.ready`、`tree.ready`，service 触发 onReady，宿主激活 page surface。
8. `RUNTIME_STATE` 被 HostCore 投影为 `HostUIState`；SwiftUI chrome 更新标题、返回、tabBar。

## 子包与产物

### `src/service`（`--mode service`）

- Vite lib 模式，单个 IIFE 入口 `src/service/entry.ts`，输出 `dist/service/service-engine.js`。
- 依赖 `@tiny-devkit/runtime`、`@tiny-devkit/bridge`；`@tiny-devkit/runtime` / `@tiny-devkit/host-web` 的 dist 还是 CommonJS，Vite 用 `commonjsOptions` 处理，其他 workspace 包直接走 package exports。
- 提供 JSCore 缺失的 shims：原生定时器、`console`、`queueMicrotask`、`URLSearchParams`、
  `TextEncoder` / `TextDecoder`、`atob` / `btoa`、`structuredClone`、`performance.now`。
- 不提供 `document` / `window` / `fetch`；网络和文件走 `wx.*` 宿主 API。

### `src/web`（`--mode web`）

- Vite MPA，唯一 HTML entry：`render.html`，输出 `dist/web/`。
- `render.html`：`render.ts` 内联 native Bridge，配合 `createGlassRenderEntry`，每页一个独立 WKWebView。
- render 模板由原生在 `documentStart` 注入 `__TINY_NATIVE_TEMPLATES_SOURCE__`，不依赖
  `tinyapp://` 上的 `fetch()`；renderer 先创建 WXS 运行时，再求值模板并开始 mount。
- 通过 `window.webkit.messageHandlers.tinyRender` 发送 Bridge frames，通过
  `window.__tinyRenderReceive` 接收 HostCore frames。
- render page 不依赖 iframe、MessagePort 或 `host.html`。

### 组装脚本

`ios/scripts/build.mjs`：

1. 调 `pnpm --filter @tiny-devkit/host-ios build`（内部先 service 后 web）；
2. 用 `compileMiniProgram` 编译 fixture 到 `ios/.build/<id>/compiled`；
3. 写 `apps/<id>/app-data.json`（manifest、templates 源码、service 源码、全部 WXSS）；
4. 复制 `hosts/ios/dist/web` 和 `hosts/ios/dist/service/service-engine.js` → TinyKit 的
   `Resources/Runtime`；
5. 复制图片/字体资源，写 `meta.json` 和 `apps.json`。

fixture 通过 `scripts/lib/devtool-apps.mjs` 的 `discoverTestApps()` 自动发现；在 `tests/apps/<id>` 或 `tests/e2e/<id>` 新增 `app.json` 后直接跑 `pnpm ios:assets` 即可，展示名可在 `ios/scripts/build.mjs` 的 `APP_LABELS` 里补。

## Bridge 与存储

- `Transport` 两端：
  - service 端在 JSCore：`send(frame) → __tinySend(JSON.stringify(frame))`；Swift `ServiceEngine` 接收。
  - render 端在每页 WKWebView：`send(frame) → tinyRender.postMessage({type:'frame'})`；
    `NativeRenderSurface` 用 `callAsyncJavaScript("window.__tinyRenderReceive(frame)")` 投递。
- 页面 surface 不再使用 iframe 或 MessagePort；HostCore 直接向对应 page 的 WKWebView 转发帧。
- 存储：HostCore `platformCall` 的 `storage.*` 由 `HostCoreRuntime` 处理，值通过 JSON 写入
  `UserDefaults`（前缀 `tiny.storage.<appId>.`），启动时恢复快照。

## 原生 chrome

- 普通页面：原生 nav bar（44pt + 安全区）+ WKWebView + 可选原生 tabBar（50pt + 底部安全区）。
  右上角胶囊固定在 `getMenuButtonBoundingClientRect()` 的 `87 × 32` 区域。
- 宿主 tabBar 只在 `tabBar.visible == true` 且 `custom == false` 的 tab 页渲染；自定义 tabBar
  完全由页面组件绘制，二级页面不保留宿主 tabBar。
- `navigationStyle: "custom"`：隐藏默认 nav bar，WebView 延伸到状态栏下方；系统状态栏仍保留，
  原生胶囊继续覆盖在右上角。胶囊右侧圆环返回 Launcher 并保留会话，左侧菜单提供页面返回和显式关闭。
- 无 tabBar 时 WebView 延伸到屏幕底部，页面背景覆盖 home indicator；有 tabBar 时 tabBar 背景延伸到底部安全区。
- 返回列表：胶囊右侧圆环只 dismiss Launcher，会话继续保活；胶囊菜单里的“关闭当前小程序”才调用
  `TinyProgram.close()`，停止 JSContext、关闭 HostCore 会话并移除所有 native render surface。
- 不做调试面板；Console/Elements/Lifecycle 需要的话后续在 Web host 层接 vConsole 或另做。

## 多应用会话保活

Launcher 持有一个最多 3 个 `TinyProgram` 的 LRU 池（含当前前台会话）：

- 点击应用时复用已有 session；没有则创建。每个 session 独占一个 `JSContext`、HostCore 会话和该小程序的页面 WKWebView。
- 圆环返回 Launcher 时只调用 `setVisible(false)`，保留容器、JSContext、页面栈和渲染 surface；再次点击直接恢复现场并发送 `appShow`。
- 打开第 4 个应用时淘汰最久未使用的后台 session；`UIApplication.didReceiveMemoryWarningNotification` 会关闭除当前前台外的全部 session。
- Launcher 卡片显示“保活中”，头部显示当前 `N/3` 保活数量；胶囊菜单可显式关闭当前小程序。
- 真机或模拟器以 `-TINY_LRU_SMOKE` 启动会运行不启动 runtime 的 LRU 池断言，并写入
  `Documents/session-lru-smoke.json`（复用、淘汰和 live 集合）。

这不是 iOS 进程级后台保活。退到后台后系统仍会挂起进程；通用小程序宿主不应申请长期后台执行权限，
进程被系统终止后仍需依靠 storage/快照恢复。

## 已支持/未支持

已支持：

- `tests/apps` 与 `tests/e2e` 下 12 个 fixture（demo、api-probe、mini、todo、wechat-demo、echarts、custom-tab、vant、weapp-vite、weapp-vite-native、wechat-parity、weui）的启动、首屏、页面导航、tab 切换、返回、原生导航栏/tabBar；
- 每页 native WKWebView 的隐藏/恢复、滚动容器、页面 WXSS 隔离；
- `navigateTo` 的 native push 动画、返回的 pop 动画，以及左边缘右滑交互式返回；
- 5 个路由 API、`RUNTIME_STATE` 投影、UserDefaults storage、系统信息和 SwiftUI 原生导航/tabBar；
- **Canvas 2D**：legacy `createCanvasContext` 与 selector-query canvas node 都通过 service 侧录制、
  render `<canvas>` 回放；`measureText` 走 JSCore → CoreText 同步桥；mini ECharts 柱状图已跑通；
- 无 DOM 的 service 线程（`pnpm check:runtime-purity` 仍通过）。
- WKWebView host event bridge：render 侧 `pageVisibility`、原生键盘高度
  `keyboardheightchange` / `wx.onKeyboardHeightChange`，以及 input/textarea 的
  active-page AutoFocus。
- `input` / `textarea` 使用原生 `UITextField` / `UITextView` 持有 first responder：
  代理视图覆盖到字段矩形以显示原生光标；键盘外观、`type`、`confirm-type`、`confirm-hold`、数字/密码键盘和
  textarea 的 `show-confirm-bar` 均由宿主配置；`keyboardInput` / `keyboardSelection` /
  `keyboardConfirm` / `keyboardBlur` 回写标准 `input`、`selectionchange`、`confirm`、
  `change`、`blur` 事件。`bindinput` 返回的 `{ value, cursor }` / 字符串会回写组件；
  `wx.hideKeyboard()` 会收起原生键盘；`type="idcard"` 使用数字 + X 自定义键盘。
  同类型输入框复用同一个原生输入代理：切换 owner 只更新值、光标和字段矩形，不销毁重建键盘；
  native 模式下 DOM 只保留非焦点的文本显示节点，避免 WKWebView 与原生 first responder 争抢。
  点击输入框外的页面会收起键盘，`hold-keyboard` 除外。

明确不支持（第一版）：

- **Canvas WebGL**：不做远程 WebGL 代理；WebGL 小程序仍会得到空 context。
- **Canvas 同步读回**：`getImageData` / `isPointInPath` / `toDataURL` / `canvasToTempFilePath`
  暂不支持；需要时再补原生 shadow 或异步导出方案。
- **vConsole / 调试面板**：按要求不做；接 vConsole 时在 native render surface 加载即可，不影响 runtime。
- **子包按需加载 / 热更新 / 远程下载**：当前全部产物构建时打进 app bundle。要接 dev server，可在
  `loadMeta` / `loadArtifacts` 前改成 fetch + 缓存，并处理离线/校验。
- **原生网络/登录/媒体 API**：HostCore `platformCall` 目前只完整实现 storage；toast/network/媒体等仍返回占位结果，需要继续补原生 handler。
- **状态栏点击 host event**：真实 iOS 的状态栏点击是系统级 scroll-to-top，不提供可转发的应用事件；目前不伪造 `statusBarTap`。
- **自定义 tabBar / 顶部 tabBar 的完整视觉**：顶部位置有布局分支，但内置 fixture 未覆盖自定义 tabBar。
- **真机签名**：`CODE_SIGNING_ALLOWED=NO` 只用于模拟器；`pnpm ios:device` 使用 Xcode 自动签名，Team 可用 `TINY_IOS_DEVELOPMENT_TEAM` 覆盖。

## 验证记录

在 iPhone 18 Pro / iOS 27 模拟器上：

```text
✅ demo: P0 demo (pages/todos/todos) navigated=true
✅ mini: 自测小程序 (pages/bar/index) navigated=true (legacy canvas + ECharts)
✅ todo: TODO List (pages/index/index) navigated=false (单页)
✅ wechat-demo: 小程序官方组件展示 (page/component/index) navigated=true
✅ echarts: ECharts 图表示例 (pages/index/index) navigated=true
✅ vant: Vant 组件库 (pages/dashboard/index) navigated=true
✅ weui: WeUI for 小程序 (example/index) navigated=true
```

iPhone 14 Pro Max 真机 LRU smoke：

```text
session LRU smoke ok=true reused=true evicted=true live=demo,todo,wechat-demo
```

Canvas smoke 额外采样真实 canvas 像素：

```text
✅ mini pages/todos/todos  canvas=11250 px
✅ mini pages/bar/index    canvas=576548 px（ECharts 柱状图）
```

截图在 `ios/.artifacts/`（不提交）。`pnpm ios:smoke:jsc` 在 macOS 的 `jsc` 里启动真实 `service-engine.js` + app-data，
验证 JSCore 侧的 `runtime.bootstrap`。

## 当前迁移状态

Host orchestration 已抽取到 `ios/TinyKit` Swift Package，`ios/TinyHost` 只保留示例 App：

- `TinyProgram` / `TinyProgramView`：可复用的程序生命周期、状态和默认 SwiftUI chrome
- `TinyRuntimeAssets`：随 Swift Package 分发的 service/render 运行时资源
- `HostCoreRuntime`：UniFFI HostCore ↔ JSCore service ↔ 每页 `NativeRenderSurface`
- `NativeRenderSurface`：独立 WKWebView、`tinyRender` handler、frame queue
- `render.html`：native render Bridge entry
- `TinyHost` 的 LauncherModel：最多 3 个 `TinyProgram` 的 LRU 池、前台选择和内存警告淘汰

后续：

- 更强的 native interaction smoke（tap、scroll、Canvas 操作）
- 真机自动化 smoke（device build/install 已跑通）
- 子包按需加载和真机分发签名

HostCore 已经负责 Bridge 会话、页面栈、路由和 UIState；App/Page/Component、setData、用户 WXML 求值和
权威 glass-easel 树全部留在 JSCore，通过 `nodeOps` 驱动每页无模板 WKWebView 镜像。Swift 只负责页面 surface、宿主 API 和 SwiftUI chrome。
