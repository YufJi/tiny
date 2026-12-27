# @tiny-devkit/web-sdk

把小程序的编译产物嵌进 Web 页面。SDK 负责创建 service/render 线程、初始化
HostCore wasm、组装宿主 API、加载 manifest 与资源；接入方只提供容器和产物目录。

当前不发布公共 npm；该包在 monorepo 内通过 workspace 消费，本地打包与 tarball
分发见仓库的 `docs/packaging.md`。

包还提供一个把全部依赖打包进单文件的 ESM 入口 `@tiny-devkit/web-sdk/browser`，
供直接以 `<script type="module">` 引用的静态页面或无需再打包 SDK 的宿主使用。
本地开发请使用 `tiny dev`，它启动的是随 CLI 分发的完整 devtool。

## 使用

先用 `@tiny-devkit/cli` 编译小程序：

```bash
tiny build ./my-miniprogram --out public/miniprogram
```

然后挂载：

```ts
import { mountTinyProgram } from '@tiny-devkit/web-sdk'

const program = await mountTinyProgram({
  container: document.getElementById('app')!,
  source: '/miniprogram',
})

await program.navigateTo('/pages/detail/detail?id=1')
program.onDiagnostic((diagnostic) => console.warn(diagnostic.code, diagnostic.message))

// 卸载时：
await program.destroy()
```

产物目录必须能被浏览器 HTTP 访问；`source` 指向包含 `manifest.json` 的目录。
service 线程通过同步通道读取宿主事实（系统信息、存储），因此嵌入页需要能执行
WebAssembly，并允许 SDK 创建的 blob 线程文档运行内联脚本。

### 严格 CSP

默认线程是带内联配置的 blob 文档。页面若禁止 `blob:` 或内联脚本，可把 SDK 生成的
`dist/threads/{service,render}.{html,js}` 复制到同源静态目录，再使用静态线程模式：

```ts
await mountTinyProgram({
  container,
  source: '/miniprogram',
  threads: { baseUrl: '/tiny-threads' },
})
```

静态文档通过 URL fragment（`#tiny-thread-config=<base64url>`）接收线程配置，不再需要
内联配置脚本。宿主 CSP 可保持 `script-src 'self'`（WebAssembly 仍需
`'wasm-unsafe-eval'`）、`frame-src 'self'`；线程内的动态样式仍需要
`style-src 'unsafe-inline'`。线程文档必须和宿主页同源。静态线程模式由
`pnpm sdk:web:check` 在严格 CSP 下验证。

## API

```ts
type TinyProgramOptions = {
  container: HTMLElement
  source: string | { baseUrl: string }
  appId?: string
  initialPath?: string
  initialExitState?: unknown
  maxPageStack?: number
  device?: {
    systemInfo?: Partial<SystemInfo>
    appBaseInfo?: Partial<TinyWebAppBaseInfo>
    /** 模拟 env(safe-area-inset-*)；用于非 WebView 的设备预览。 */
    safeAreaInset?: TinyWebSafeAreaInset
    /** 显式指定胶囊矩形，默认由窗口尺寸推算。 */
    menuButton?: TinyWebMenuButtonRect
  }
  /**
   * 使用同源静态线程文档，而不是默认的 blob 文档。baseUrl 指向包含
   * `service.html` / `render.html` 及对应 JS 的目录。
   */
  threads?: { baseUrl: string }
  storage?: StorageValues
  onStorageChange?: () => void
  api?: {
    handlers?: Partial<HostApiHandlers>
    syncHandlers?: Partial<SyncApiHandlers>
    identity?: TinyWebIdentity
    onNavigationTitle?: (title: string) => void
  }
  onState?: (state: unknown) => void
  onDiagnostic?: (diagnostic: RuntimeDiagnostic) => void
  onHostRequest?: (
    method: string,
    payload: unknown,
    context: { pageId?: string },
  ) => Promise<unknown>
  hostCoreFactory?: WasmHostCoreFactory
}

const program = await mountTinyProgram(options)
program.capabilities.apis           // 当前宿主真正能处理的 API handler key
program.activePage
program.storage
await program.navigateTo(url)
await program.redirectTo(url)
await program.reLaunch(url)
await program.switchTab(url, index?)
await program.navigateBack(delta)
await program.snapshotPageState()
await program.restorePageState(snapshot)
await program.setPageVisible(visible)
await program.share(type?)
await program.inspectTree(pageId?)
await program.resize(width, height)
program.emitGlobalEvent(name, payload)
program.sendHostEvent(name, payload?, pageId?)
const off = program.onDiagnostic(listener)
await program.destroy()
```

`source` 是一个目录 URL；相对路径按当前页面解析。窗口尺寸、pixelRatio 等系统事实
默认取 `container` 的实时几何，不会跟随整页浏览器视口变化。

`device.safeAreaInset` 会替换编译产物 WXSS 里的 `env(safe-area-inset-*)` /
`constant(...)`，并在 render 文档设置内置组件的安全区变量；`device.menuButton`
决定 `wx.getMenuButtonBoundingClientRect()` 的返回值。`onHostRequest` 承接
render 内置组件发出的宿主请求（例如模拟器 picker）。快照、页面可见性和分享接口
主要供调试器一类需要重建会话或驱动页面生命周期的宿主使用。

## 默认宿主能力

不传 `api.handlers` 时，SDK 提供：

- `system.info`、`account.info`、`storage.*`
- DOM 上的 `toast`、`loading`、`modal`、`actionSheet`
- `request`、文件系统、媒体选择、音频、socket、worker、传感器、扫码等
  `@tiny-devkit/host-web` 已实现的 Web 适配
- `page.scrollTo`（基于活动页 iframe 滚动）

`wx.login` 和 `wx.getUserProfile` 默认返回可覆盖的 mock 数据，方便联调；生产接入
应通过 `api.handlers` 换成自己的实现。页面导航栏、tabBar 等宿主 chrome 不在
SDK 内，`wx.setNavigationBarTitle` 只有传入 `api.onNavigationTitle` 时才会对外声明。

按 API handler key 覆盖默认实现：

```ts
const program = await mountTinyProgram({
  container,
  source: '/miniprogram',
  api: {
    handlers: {
      'network.request': (params) => myRequest(params),
      'login': async () => ({ code: await myLoginCode(), errMsg: 'login:ok' }),
    },
    syncHandlers: {
      'system.info': () => mySystemInfo,
    },
  },
})
```

覆盖后的 handler key 会进入 `program.capabilities.apis`，`wx.canIUse` 也随之变化。

## 设计取舍

- 默认的 service/render 线程由 SDK 生成 blob 文档，线程脚本在 SDK 构建时打进 bundle；
  接入方不需要复制 `service.html`、`render.html` 或配置线程资源路径。
- 严格 CSP 页面可以改用 `threads.baseUrl`，由 SDK 生成的静态同源文档承载线程；
  配置通过 URL fragment 传递。默认模式仍保留，兼容零配置嵌入。
- HostCore wasm 以 base64 内嵌在 SDK bundle 里，不依赖额外的 `.wasm` 静态资源。
- 产物加载统一走 `manifest.entries`、`manifest.styles`、`manifest.assets`；SDK 不
  假设 `templates.js` / `service.js` 的文件名。
- 宿主能力只由实际安装的 handler 派生，不在 SDK 里伪造 `:ok`。
- 错误使用 `TinyWebSdkError`，带稳定的 `code` 和可执行的 `hint`；线程启动失败会
  在 `mountTinyProgram` 的 rejection 里给出原因，而不是只等 15 秒超时。
- 线程文档和宿主页同源。产物目录可以放到 CDN（需要 CORS 与模块 MIME），但同步
  通道依赖同源 iframe，因此默认线程文档不能跨源部署。

## 验证

```bash
pnpm sdk:web:check    # 严格 CSP 下的 browser.js + 静态线程浏览器 smoke
pnpm tiny:dev:check   # tiny dev 完整调试器、构建错误和会话刷新的浏览器 smoke
```

`sdk:web:check` 支持 `--browser chromium|firefox|webkit`；CI 在 Linux 上运行这三个
browser，其中 Chromium 使用系统 Chrome，Firefox/WebKit 使用 Playwright browser。
本地使用 Firefox/WebKit 前先下载对应 browser：

```bash
node node_modules/playwright-core/cli.js install firefox webkit
```
