<p align="center">
  <img src="assets/logo.png" width="112" alt="Tiny logo" />
</p>

# Tiny - 小程序引擎

[![CI](https://github.com/tiny-devkit/tiny/actions/workflows/ci.yml/badge.svg?branch=next)](https://github.com/tiny-devkit/tiny/actions/workflows/ci.yml)

基于 [glass-easel](https://github.com/wechat-miniprogram/glass-easel) 的小程序引擎：service 单权威树 + 无模板宿主渲染镜像（ADR-0035）、版本化 bridge 协议、独立编译器，以及浏览器调试器。

**在线体验**：[Tiny 调试器在线版](https://tiny-devkit.github.io/tiny/devtool/index.html)，无需本地构建，可直接选择 `tests/apps` / `tests/e2e` 下的示例应用运行。

## 一份代码，多端渲染

同一个 `tests/apps/wechat-demo` 编译产物，既可以在 Web Devtool 中运行，也可以由 iOS
原生宿主加载。service 权威树与无模板 render 镜像不变，差异只在宿主注入的线程、iframe/WKWebView、
Canvas 和系统 API。

<table>
  <tr>
    <th align="center">Web Devtool</th>
    <th align="center">iPhone 14 Pro Max</th>
  </tr>
  <tr>
    <td align="center">
      <img src="assets/readme/web-devtool-wechat-demo.png" width="320" alt="Web Devtool running the WeChat demo" />
    </td>
    <td align="center">
      <img src="assets/readme/ios-wechat-demo.png" width="320" alt="iPhone 14 Pro Max running the same WeChat demo" />
    </td>
  </tr>
</table>

## 架构

内核绝对纯粹：`packages/runtime` 不依赖任何宿主，浏览器、iOS 和测试宿主共享同一份内核，环境能力全部从边界注入。

```text
  源码 (WXML / WXSS / JS / TS)
        │
        ▼
  tools/cli ──► manifest + service.js + templates.js + styles
        │
        ├───────────────────┬───────────────────┐
        ▼                   ▼                   ▼
  browser host          iOS host            test host
  iframe / port    JSCore / WKWebView  in-memory transport
        └───────────────────┼───────────────────┘
                            │ 注入：transport / canvas / renderer / API / 资源
  ==========================+==================================================
                            ▼
  packages/runtime（纯内核，无宿主全局）
  ├─ service 线程：App / Page / Component + 权威 glass-easel 树（WXML 求值 + nodeOps）
  ├─ tree 协议：组件壳定义 / 初始与增量 nodeOps / tree.event
  └─ render 线程：无模板 TreeRenderer 契约，节点镜像与内置组件由宿主注入
                            │ 只依赖
                            ▼
  @tiny-devkit/manifest / @tiny-devkit/bridge / @tiny-devkit/wxs-runtime / glass-easel
```

`pnpm check:runtime-purity` 从内核入口遍历依赖图，出现 window、document、fetch、MessageChannel 或 `@tiny-devkit/host-*` 导入就失败。`apps/devtool` 和 `tests/host` 是这套内核的消费者：前者通过 `DevtoolRuntimeClient`、后者通过 `@tiny-devkit/web-sdk` 控制线程、读取诊断和元素树，不进入内核。

## 工作区分层

| 层 | 路径 | 作用 |
| --- | --- | --- |
| 核心引擎 | `packages/*` | 与宿主无关的库 |
| 宿主适配 | `hosts/*` | 浏览器等环境适配，不属于内核 |
| 工具 | `tools/*` | 编译器 / 构建工具 |
| 应用 | `apps/*` | 可独立运行的调试器 |
| 测试 | `tests/*` | 浏览器测试宿主 + 测试小程序（非 workspace 包） |

### 核心包

| Package | 作用 |
| --- | --- |
| `packages/manifest` | 编译产物 / manifest 契约 |
| `packages/template-compiler` | WXML 解析与 ProcGen |
| `packages/stylesheet-compiler` | WXSS、rpx、class/tag 作用域 |
| `packages/runtime` | runtime 内核（service 权威树 + `nodeOps` 同步协议 + 无模板 `TreeRenderer` 契约，无宿主依赖） |
| `packages/bridge` | 版本化协议、transport、序列化与诊断边界 |

### 工具与应用

| Package | 作用 |
| --- | --- |
| `tools/cli` | 编译器：小程序源码 → glass-easel 产物与 manifest |
| `apps/devtool` | 浏览器调试器 |
| `hosts/web` | 通用 Web 宿主：iframe、MessageChannel、DOM 渲染树、Canvas、资源与生命周期桥 |
| `components/web` | 内置组件的 Web/DOM 实现（view/text/input/swiper/canvas 等）与默认样式 |
| `sdks/web` | `@tiny-devkit/web-sdk`：Web 嵌入 SDK，封装线程装配、默认宿主 API、产物加载与能力查询 |
| `ios/TinyKit` | iOS 嵌入 SDK（Swift Package）：JSCore service、每页 WKWebView render、默认原生 chrome 与 `TinyProgram` |
| `ios/TinyHost` | TinyKit 的示例 App：Launcher、fixture 注册表和原生 smoke |

### 测试

| Path | 作用 |
| --- | --- |
| `tests/host` | 浏览器测试宿主（Vite，加载编译产物） |
| `tests/e2e/demo` | P0 验收 demo（保留在门禁中，不再展示于 devtool） |
| `tests/e2e/api-probe` | 新增 API 的端到端验收（storage/fs/worker/canvas/media/audio/map） |
| `tests/e2e/wechat-parity` | WXS / 组件语义 parity fixture |
| `tests/apps/mini` | 完整示例（todos / add-todo / bar ECharts / 子包） |
| `tests/apps/todo` | Taro 3 预编译产物 |
| `tests/apps/wechat-demo` | 微信官方组件/API 示例子集 |
| `tests/apps/echarts` | 历史参考示例 |
| `tests/apps/vant` | Vant Weapp 组件库示例（`miniprogram_npm` 预构建包） |
| `tests/apps/weui` | WeUI 官方样式库示例（54 个页面，无自定义组件） |

`tests/host` 与 `apps/devtool` 都通过 `@tiny-devkit/web-sdk` 使用 `@tiny-devkit/host-web` 的 `WasmBrowserHost`（Rust HostCore + wasm），浏览器宿主固定为每页一个 render iframe。前者是无 UI 的测试宿主，通过 SDK 挂载产物（按 fixture 存放在 `tests/host/generated/apps/<id>`，用 `?app=<id>` 切换）；后者通过 `DevtoolRuntimeClient` 提供测试应用列表、最近 3 个应用保活/LRU、面板、诊断、生命周期时间线、元素树和内置 tabBar。每个应用页面栈默认最多 10 层，宿主可通过 `maxPageStack` 配置。network/clipboard/toast/modal 等宿主 API handler 默认来自 SDK，devtool 只覆盖导航/页面类 API；两者都不在 `host-web` 内实现。

## 快速开始

环境要求：Node.js ≥ 22（见 `.nvmrc`）与 pnpm 9（仓库已声明 `packageManager`，可执行 `corepack enable`）。

```bash
pnpm install
pnpm accept:glass-easel      # 构建 + 单测 + 六段并行浏览器验收
```

根目录脚本按职责分组在 `scripts/gate`（门禁）、`scripts/tests`（smoke/对拍）、`scripts/checks`（检查）、`scripts/build`、`scripts/dev`、`scripts/release` 和 `scripts/lib`；命令与文件的对应关系见 [scripts/README.md](scripts/README.md)。

本地调试：

```bash
pnpm dev:glass-easel         # 编译 tests/e2e/demo 并启动测试宿主：http://localhost:5173
pnpm dev:devtool             # 调试器：http://localhost:8080（可切换两个根目录的全部 fixture）
node tools/cli/bin/tiny.js dev tests/e2e/demo  # 完整 devtool 单项目模式：http://localhost:5189
```

`tiny dev <project>` 编译项目并启动随 `@tiny-devkit/cli` 分发的完整 Tiny devtool，自动打开当前
项目的单项目调试会话；保存后自动重建并刷新当前调试会话。

调试器会扫描 `tests/apps/*` 与 `tests/e2e/*` 的全部测试应用并为每个应用生成产物与 watcher；
可以通过 App list 打开应用，也支持 `http://localhost:8080/?app=wechat-demo` 这样的深链。

### 嵌入 Web 页面（SDK）

`@tiny-devkit/web-sdk` 把编译产物加载、两个运行时线程、HostCore wasm 和默认宿主 API 收成一个入口；`tests/host` 已经由它挂载测试应用：

```bash
pnpm build
node tools/cli/bin/tiny.js build ./my-miniprogram --out public/miniprogram
```

```ts
import { mountTinyProgram } from '@tiny-devkit/web-sdk'

const program = await mountTinyProgram({
  container: document.getElementById('app')!,
  source: '/miniprogram',
})
await program.navigateTo('/pages/detail/detail?id=1')
```

`source` 指向 `tiny build` 的产物目录。默认提供 storage/network/文件系统/媒体/toast/modal 等 Web 宿主 API，`api.handlers` 可按 handler key 覆盖，`program.capabilities.apis` 可查询当前宿主实际支持的能力。SDK 自带 service/render 线程文档与 wasm，宿主页不需要另写 `service.html` / `render.html`；严格 CSP 页面可传 `threads: { baseUrl }` 改用 SDK 构建输出的静态同源线程文档。细节见 [sdks/web/README.md](sdks/web/README.md)。

最小运行时嵌入示例在 [examples/web-embed](examples/web-embed)：仓库内运行 `pnpm example:web`（`:5188`）。
公共包的本地 tarball 打包与分发范围见 [docs/packaging.md](docs/packaging.md)；仓库不发布公共 npm。

### 嵌入 iOS App（TinyKit）

[TinyKit](ios/TinyKit/README.md) 是可嵌入的 Swift Package。运行时 service/render 资源随包分发，
宿主提供 app 数据目录；`TinyHost` 示例 App 只负责 Launcher 和 fixture 状态。

```swift
import TinyKit

let program = TinyProgram(app: app, appRoot: generatedRoot)
let view = TinyProgramView(program: program) {
  // 用户关闭当前小程序
}
```

Rust HostCore 会被打包为 `TinyHostCoreFFI.xcframework` 并由 Swift Package 的 binary target
链接；`pnpm release:tinykit` 生成不依赖 monorepo 的自包含 Swift Package 归档。
具体说明见 [ios/TinyKit/README.md](ios/TinyKit/README.md)。

## 兼容输入与内部命名

接入侧的小程序格式通过 `tiny.config.json` 的 `compatibility` 配置；未填写字段按微信规则解析。Tiny 编译产物和运行时内部名称始终使用固定的 `tiny-*` 命名，不受接入侧配置影响。

```json
{
  "compatibility": {
    "extensions": {
      "script": [".js", ".ts"],
      "template": [".wxml"],
      "style": [".wxss"],
      "templateScript": [".wxs", ".sjs"],
      "config": [".json"]
    },
    "files": {
      "appConfig": "app.json",
      "projectConfig": "project.config.json"
    },
    "directiveNamespace": "wx",
    "api": {
      "global": "wx",
      "aliases": []
    },
    "globals": {
      "app": "App",
      "page": "Page",
      "component": "Component",
      "behavior": "Behavior",
      "getApp": "getApp",
      "getCurrentPages": "getCurrentPages"
    },
    "behaviorScheme": "wx://"
  }
}
```

| 配置项 | 默认值 | 影响 |
| --- | --- | --- |
| `compatibility.extensions.*` | 微信扩展名 | 脚本、模板、样式、模板脚本和配置文件的发现规则 |
| `compatibility.files.*` | `app.json` / `project.config.json` | 小程序入口配置与项目配置文件 |
| `compatibility.directiveNamespace` | `wx` | 模板指令命名空间：`wx:if` |
| `compatibility.api.global` | `wx` | service 线程 API 全局对象 |
| `compatibility.api.aliases` | `[]` | 额外安装的 API 全局别名，便于第三方库过渡 |
| `compatibility.globals.*` | `App` / `Page` / ... | 最小程序注册和查询全局名 |
| `compatibility.behaviorScheme` | `wx://` | 组件 behavior 的接入侧 URI scheme |
| `compatibility.opaqueGlobals` | `__wxConfig` 等 | 第三方兼容代码会探测、但不应生成不支持 API 的全局名 |

兼容配置只影响输入解析和运行期兼容全局。除 glass-easel 当前仍硬编码的两个属性外，编译产物和执行时内部名称统一使用 Tiny 命名：

| 内部对象 | 当前内部名称 |
| --- | --- |
| page/component host tag | `tiny-page`、`tiny-add-button` |
| 内置组件 host tag | `tiny-view`、`tiny-button` |
| 内置 glass-easel definition | `tiny-builtin:view` |
| style scope | `tiny-<path>` |
| tag marker | `tiny-tag-button` |
| scope marker | `tiny-scope` |
| host attribute | `wx-host`（临时同步 glass-easel） |
| style scope attribute | `wx-style-scope`（临时同步 glass-easel） |
| 内置 behavior | `tiny-base`、`tiny-item` 等 |
| 内置 behavior scheme | `tiny://` |

编译器会把运行时仍需要的兼容信息写入 `manifest.json` 的 `runtimeCompatibility`；内部 Tiny 名称由 `@tiny-devkit/manifest` 的 `TINY_ENGINE_NAMING` 统一提供。当前 manifest schema 为 `2`。`compileMiniProgram({ compatibility })` 可覆盖配置文件中的同名字段。

`glass-easel@1.1.0` 没有公开配置 host/style scope 属性名的 API。当前不使用 patch，也不在 runtime 观察或改写 DOM，而是让 `TINY_ENGINE_NAMING.hostAttribute` / `styleScopeAttribute` 暂时同步为 `wx-host` / `wx-style-scope`。后续处理见 [known issue](docs/known-issues/glass-easel-naming.md)。

## 常用命令

```bash
pnpm build                   # 构建全部 workspace 包（含 CLI 内置 devtool UI）
pnpm build:devtool-ui        # 只重建 CLI 的 devtool 界面
pnpm lint                    # Biome
pnpm site:dev                # 构建内嵌 devtool 并本地预览：http://localhost:4173
pnpm site:devtool            # 只重建 website/.cache/site-public/devtool
pnpm site:build              # 构建内嵌 devtool + website/dist
pnpm site:check              # 构建并检查产物资源（含 dist/devtool）
pnpm test                    # 全部包的单元测试（一个 Vitest 进程）
pnpm compile:glass-easel     # tests/e2e/demo -> tests/host/generated/apps/demo
pnpm compile:devtool:all     # 全部 fixture -> devtool 静态目录
pnpm compile:wechat-demo     # 微信官方组件/API 示例 -> tests/host/generated/apps/wechat-demo
pnpm check:fixture-platform  # 校验所有测试小程序都是 webview + glass-easel + libVersion 3.17.5
pnpm check:runtime-purity    # 校验 runtime 内核无宿主全局依赖
pnpm check:runtime-layers    # 校验 runtime 的 shared/tree-protocol/component/service/render 分层边界
pnpm dev:wechat-demo         # 微信示例宿主：http://127.0.0.1:5174/?path=page/component/index

pnpm --filter @tiny-devkit/runtime test
pnpm --filter @tiny-devkit/cli test
pnpm --filter @tiny-devkit/components-web test
pnpm --filter @tiny-devkit/host-web test
```

## 生成物

以下目录是构建产物，不提交：

- `tests/host/generated/`
- `components/web/src/generated/`
- `apps/devtool/static/`
- `ios/Generated/`
- `ios/TinyKit/Sources/TinyKit/HostCoreGenerated/`
- `ios/TinyKit/Sources/tiny_host_core_ffiFFI/include/*.h`
- `ios/TinyKit/Sources/TinyKit/Resources/Runtime/`

## 文档

- [在线架构站点](https://tiny-devkit.github.io/tiny/)
- [文档索引](docs/README.md)：验收指南、微信对齐度、组件对齐状态、ADR
- [上下文地图](CONTEXT-MAP.md)
- [Agent 指南](AGENTS.md)
- [网站源码](website/README.md)

## 致谢

本项目基于微信小程序团队开源的 [glass-easel](https://github.com/wechat-miniprogram/glass-easel) 构建：
service 线程的逻辑树承载组件注册、模板求值、behavior、observers、relations 和生命周期；
render 线程的宿主渲染树复用 glass-easel 的组件树能力：`hosts/web` 提供 DOM 渲染树和线程入口，`components/web` 提供其中的内置组件实现。

## License

MIT
