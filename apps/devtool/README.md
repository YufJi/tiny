# devtool

Tiny 运行时调试器。

## 启动

```bash
pnpm dev:devtool
# http://localhost:8080/

TINY_DEVTOOL_PORT=8090 pnpm dev:devtool
# http://localhost:8090/（8080 被占用时）
```

`dev:devtool` 会先构建 `@tiny-devkit/web-sdk`，再扫描 `tests/apps/*` 与 `tests/e2e/*`
（要求目录内存在 `app.json`），为每个测试应用启动一个 watcher，把产物写到
`apps/devtool/static/runtime/apps/<app>/generated`，再启动
Vite dev server。首次打开显示测试小程序列表；点击某个应用启动，列表会自动展示已保活/后台
运行的应用。编译完成后进入应用点 `Reload` 重新加载产物。新增或删除任一 fixture 后需要
重启 `dev:devtool`。

也可以一次性编译全部测试应用而不启动服务：

```bash
pnpm compile:devtool:all
```

## 移动端访问

- 通过手机/平板浏览器打开时，面板只显示“请在电脑端访问”的提示页，不加载应用列表或任何 runtime iframe
- 识别依据：`navigator.userAgentData.mobile`、移动端 User-Agent、iPadOS 的 Macintosh + 多点触控组合
- 调试器需要桌面端的大屏、多窗口预览和元素检查能力；手机端不提供降级布局
- 显式加上 `?desktop=1` 可绕过提示页（仅供桌面模式/特殊调试）

## 预览测试应用

默认打开 `http://localhost:8080/` 的测试应用列表；点击应用卡片启动。也支持深链直接启动：

- `http://localhost:8080/?app=demo`：P0 demo
- `http://localhost:8080/?app=mini`：完整示例
- `http://localhost:8080/?app=todo`：Taro 3 产物
- `http://localhost:8080/?app=wechat-demo`：微信官方组件/API 示例子集
- `http://localhost:8080/?app=echarts`：历史 ECharts 示例
- `?app=<app>&path=pages/...`：直接从指定页面启动

调试器还支持供 `tiny dev` 使用的单项目开发模式：

- `?single=1`：自动打开应用列表中的第一个项目，并隐藏 App list、Close app 和返回应用列表的入口。
- `?dev=1`：连接 `/__tiny_dev/events`；编译成功时刷新当前应用的调试会话，编译失败时在页面底部显示构建错误浮层。

应用清单由 `scripts/lib/devtool-apps.mjs` 扫描 `tests/apps` 与 `tests/e2e` 生成到
`static/runtime/apps.json`；目录名就是 `app` 参数。每个应用的首个页面来自其 `app.json`
的 `pages[0]`。

## 界面布局

- 左侧：iPhone X 逻辑尺寸 `375 × 812` 的预览窗口；窗口空间不足时等比缩放并显示缩放比例
- 无前台应用时显示 **Mini programs** 列表：每个 fixture 的状态、当前页面、保活/关闭操作
- 预览内：宿主状态栏、默认导航栏和固定胶囊都从同一份 iPhone X 设备模型派生。导航栏
  读取**当前页面**的标题/背景/文字色，左侧返回按钮调用 `navigate.back`；capsule
  左侧三点打开 Host controls，右侧圆圈把当前应用送入后台并回到列表页
- tab 页底部/顶部显示内置 tabBar（图标、文字、选中色、badge、红点）；点击调用 `switchTab`
- 右上：当前应用、运行状态、页面栈深度（`n / maxPageStack`）、Runtime / Navigation 控制
- 右下：Console / Lifecycle / Elements 调试栏，分别展示结构化诊断、页面生命周期时间线和可展开的组件树（只保留页面 / 用户组件 / 内置组件这些 glass 组件层级，宿主 DOM 包装节点会被折叠）

预览内容区按当前页面是否使用 `navigationStyle: "custom"`、当前 tab 页是否显示 tabBar
动态扣除 `88px` 默认导航栏 / `50px` tabBar，并通过 `runtime.resize` 同步给
`wx.getSystemInfoSync()`、`wx.getWindowInfo()` 和 `onResize`。自定义导航页由页面自绘
导航栏，内容从 `y=0` 开始；状态栏透明覆盖页面背景，原生胶囊固定绘制在
`getMenuButtonBoundingClientRect()` 返回的 `87 × 32` 区域。页面 WXSS 中的
`env(safe-area-inset-*)` / `constant(safe-area-inset-*)` 会按模拟设备解析，不依赖
桌面浏览器自身为 0 的安全区。

## 多应用保活

- 默认列表页不启动任何 runtime；点击应用才创建 service/render iframe
- 圆圈 / `App list` 会先调用 `page.hide`（App/Page `onHide`），隐藏该应用的全部页面帧，
  再回到列表；应用保持运行，重新点击即恢复现场
- 最多保活最近 `MAX_LIVE_APPS = 3` 个应用（含前台）；打开第 4 个时关闭最久未使用的后台应用
- 每个应用拥有独立的 service iframe、页面 render 帧和 DOM surface；最多同时存在 3 套
- 列表里可以关闭任意后台应用，释放全部线程
- `?maxPageStack=<n>` 可覆盖每个应用的页面栈上限，宿主 API 默认 `10`

## 页面 WebView 栈

devtool 采用**一页一 iframe** 的 render 方式，而不是所有页面共用一个 render 帧：

- 线程由 `@tiny-devkit/web-sdk` 启动：service 只有一个 iframe，每个页面各自创建一个 blob render iframe
- `navigateTo` 为新页面创建独立 iframe，页面拥有自己的 glass-easel 组件树、DOM 和滚动容器
- 每个页面 iframe 只注册全局 app 样式（如 `app.wxss`）、当前页面样式和递归组件样式，不加载 manifest 中其他页面的样式
- 旧页面 iframe 不销毁，只隐藏（`data-state="hidden"`）；返回时直接恢复该 iframe，
  不会从 `initialData` 重建页面，因此滚动位置、输入态和组件内部状态都保留
- `navigateBack` 触发被卸载页面的 `onUnload` 后才移除它的 iframe；生命周期顺序由
  service 线程统一驱动
- 把应用送入后台通过 `page.hide` 触发页面生命周期，同时隐藏整组 page frame；从列表恢复时
  通过 `page.show` 恢复

render 线程把 iframe 的真实滚动位置转成 `onPageScroll`，并在触底时发送一次
`onReachBottom`；devtool 的 Lifecycle 时间线记录 `onLoad/onShow/onReady/onHide/onUnload/
onReachBottom/onResize/onTabItemTap`。高频 `onPageScroll` 会送达页面，但不写入时间线，避免刷屏。

## tabBar

- `app.json.tabBar` 的内置配置由 service 解析，状态通过 `RUNTIME_STATE.tabBar` 投影到面板
- tab 页面实例和 iframe 会缓存：切走时只触发 `onHide`，切回时复用页面数据、滚动位置和组件状态
- `wx.switchTab` / tabBar 点击会清理非 tab 页面、显示目标 tab 页，并触发 `onTabItemTap`
- `setTabBarStyle` / `setTabBarItem` / `setTabBarBadge` / `removeTabBarBadge` /
  `showTabBarRedDot` / `hideTabBarRedDot` / `showTabBar` / `hideTabBar` 会即时更新宿主 tabBar
- `custom: true` 时 service 发现 `custom-tab-bar/index` 并挂载独立页级 `tabRoot`，`this.getTabBar()` / `this.getTabBar(callback)` 可取得该实例
- tab 页面外的 `navigateTo` 页面不显示 tabBar；`navigateTo` 到 tab 页面会被拒绝，和微信一致

devtool 是 `apps/` 下的可运行应用，不是核心包；它与 `tests/host` 的区别是：

- `tests/host`：无 UI、单应用、每页独立 render 帧、供开发与 Playwright 验收
- `apps/devtool`：React 面板、多应用切换、多 render 帧、诊断/元素树/生命周期控制

## 结构

```text
src/
├── main.jsx                 # 入口，挂载 RuntimePanel
├── runtimePanel.jsx         # 容器：应用加载、运行时生命周期、布局
├── runtimePanel.css         # 根布局、主题变量、右侧面板
├── config.js                # iPhone X / 宿主 chrome 尺寸常量
├── appRegistry.js           # 应用清单、manifest 导航配置、fetch 工具
├── components/
│   ├── PreviewStage.jsx     # 设备框、缩放、launcher/应用 surface 容器
│   ├── PreviewStage.css
│   ├── AppLauncher.jsx      # 默认测试应用列表 / 保活状态 / 关闭
│   ├── AppLauncher.css
│   ├── HostNavigationBar.jsx # 状态栏 + 页面导航栏 + 返回
│   ├── HostNavigationBar.css
│   ├── HostControlsMenu.jsx # capsule 菜单 + 回列表圆圈
│   ├── HostControlsMenu.css
│   ├── DevtoolToolbar.jsx   # 当前应用、页面 WebView 栈、运行时控制
│   ├── DevtoolToolbar.css
│   ├── HostTabBar.jsx       # 内置 tabBar（图标/选中态/badge/红点）
│   ├── HostTabBar.css
│   ├── DebugPanel.jsx       # Console / Lifecycle / Elements 调试栏
│   ├── DebugPanel.css
│   └── ElementTree.jsx      # 可展开组件树（页面 / 用户组件 / 内置组件）
├── componentTree.ts         # Elements 组件级投影：折叠宿主 DOM 包装节点
├── runtimeClient.ts         # DevtoolRuntimeClient：会话、导航、状态投影
├── host-api.ts              # 调试器专属 navigation/page 宿主 API 覆盖
└── store/
    ├── index.js             # rematch store
    └── models/runtime.js    # 运行时状态投影
```

- 每个应用一个 `DevtoolRuntimeClient`；`RuntimePanel` 管理 LRU 会话池和 DOM surface
- 每个应用通过 `@tiny-devkit/web-sdk` 的 `mountTinyProgram` 启动，SDK 负责线程文档、默认宿主 API、
  页面栈和多 render 帧；调试器只提供导航/页面类 API 覆盖
- 生命周期控制、导航、状态投影和页面状态快照仍在 app 内的 `runtimeClient.ts`
- 面板只通过 client 订阅状态和发送控制命令
- 面板先从 `./runtime/apps.json` 读取应用清单，再从
  `./runtime/apps/<app>/generated` 读取 manifest、templates、styles
- SDK 把设备安全区、胶囊几何和产物目录写进线程配置；render iframe 仍写入
  `data-page-id` / `data-state` 供调试和验收使用
- `static/runtime/apps/*/generated` 和 `static/runtime/apps.json` 是编译产物，已 gitignore

## 部署到子路径

面板和生成产物之间的 URL 都相对当前文档解析，因此同一份构建可以挂在
`http://localhost:8080/`、`/tiny/devtool/` 或任意静态子目录。生产构建使用
Vite 的 `base: './'`，输出的脚本与 CSS URL 都相对当前文档。

两个可选环境变量用于把站点产物和开发期产物隔离：

```bash
TINY_DEVTOOL_RUNTIME_ROOT=/path/to/runtime \
TINY_DEVTOOL_OUT_DIR=/path/to/dist \
pnpm --filter devtool build
```

website 的接入由 `pnpm site:devtool` 完成：它编译 `tests/apps` 与 `tests/e2e` 下全部 fixture
（可用 `TINY_SITE_DEVTOOL_APPS=demo,mini` 取子集）、生成 `apps.json`、调用上面的
生产构建，并把结果复制到 Vite 的 public 目录
`website/.cache/site-public/devtool`。Vite 构建后位于 `website/dist/devtool/`，
站点用同源 iframe `./devtool/index.html` 嵌入，应用列表与本地 devtool 一致。
站点构建会移除生成产物的 source map，避免把十几 MiB 的 `.map` 发布到 Pages。
详见 `website/README.md`。

## 测试

```bash
pnpm --filter devtool test
```

Vitest 覆盖 Elements 的组件级投影：页面根节点保留、宿主 DOM 包装节点折叠、
隐藏 slot 文本不重复、引擎 scope class / 属性隐藏。该步骤已并入
`pnpm accept:glass-easel`。

## 验收

调试器流程已包含在 `pnpm accept:glass-easel`：默认列表页、点击启动、状态投影、首屏 render 帧、
Lifecycle 时间线、导航后旧页面 iframe 仍保留 DOM、返回后只留下首页 iframe、mini tabBar 的
图标/选中态与 `switchTab` 缓存、依次预览每个测试应用（`tests/apps` 与 `tests/e2e`）、最近 3 个保活与 LRU 淘汰、
圆圈回列表、深链启动、`maxPageStack` 限制、Reload/关闭应用、控制台零报错。
