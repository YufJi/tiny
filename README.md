<p align="center">
  <img src="assets/logo.png" width="112" alt="Tiny logo" />
</p>

# Tiny - 小程序引擎内核

[![CI](https://github.com/tiny-devkit/tiny/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tiny-devkit/tiny/actions/workflows/ci.yml)

基于 [glass-easel](https://github.com/wechat-miniprogram/glass-easel) 的宿主无关小程序引擎内核：service 单权威树 + 无模板宿主渲染镜像（ADR-0035）、版本化 bridge 协议、独立编译器、WebView/Skyline 内置组件，以及 Rust HostCore & Skyline 渲染引擎。

**在线体验**：[Tiny 架构站点](https://tiny-devkit.github.io/tiny-website/) · [Tiny 调试器在线版](https://tiny-devkit.github.io/tiny-website/devtool/index.html)

## 一份代码，多端渲染

同一个小程序编译产物，既可以由 Web 宿主（`tiny-web` / `tiny-devtool`）加载，也可以由 iOS 原生宿主（`tiny-ios`）加载。service 权威树与无模板 render 镜像保持不变，差异只在宿主注入的线程、iframe/WKWebView、Canvas 和系统 API。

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

内核绝对纯粹：`packages/runtime`、`packages/api`、`packages/wxs-runtime` 不依赖任何宿主，Web、iOS 与桌面宿主共享同一份内核，环境能力全部从边界注入。

```text
  源码 (WXML / WXSS / JS / TS)
        │
        ▼
  @tiny-devkit/compiler ──► manifest + service.js + templates.js + styles
        │
        ├───────────────────┬───────────────────┐
        ▼                   ▼                   ▼
  tiny-web              tiny-ios           tiny-devtool
  iframe / port    JSCore / WKWebView     CLI / Web & Desktop DevTools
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

`pnpm check:all` 静态守卫内核边界：从内核入口遍历依赖图，一旦出现 `window`、`document`、`fetch`、`MessageChannel`、跨包相对路径逃逸或任何非核心包依赖即报错。

## 生态仓库

`tiny-devkit/tiny` 只包含宿主无关的核心引擎；宿主适配、开发工具、验收测试和文档站点位于同组织下的独立仓库：

| 仓库 | 范围 |
| --- | --- |
| [`tiny-devkit/workspace`](https://github.com/tiny-devkit/workspace) | 本地 pnpm meta-workspace，一键拉取并链接全量同组织仓库进行跨仓联调 |
| [`tiny-devkit/tiny`](https://github.com/tiny-devkit/tiny) | 核心内核、编译器、内置组件、WebView/Flutter Skyline 渲染层、Rust HostCore & Skyline（本仓库） |
| [`tiny-devkit/tiny-host`](https://github.com/tiny-devkit/tiny-host) | 宿主标准组合层（`@tiny-devkit/host-kit`）与移动端通用原生胶水（`@tiny-devkit/host-native`） |
| [`tiny-devkit/tiny-web`](https://github.com/tiny-devkit/tiny-web) | Web 宿主（`@tiny-devkit/host-web`）、Web 嵌入 SDK（`@tiny-devkit/web-sdk`）与示例 |
| [`tiny-devkit/tiny-ios`](https://github.com/tiny-devkit/tiny-ios) | `TinyKit` Swift Package、`TinyHost` 示例 App 与 `@tiny-devkit/host-ios` |
| [`tiny-devkit/tiny-android`](https://github.com/tiny-devkit/tiny-android) | `TinyKit` Android Library（V8 11.0 + WebView + Flutter Skyline）、`TinyHost` Compose App 与 `@tiny-devkit/host-android` |
| [`tiny-devkit/tiny-devtool`](https://github.com/tiny-devkit/tiny-devtool) | CLI（`@tiny-devkit/cli`）、Web 调试器、Electron 桌面调试器与 Skyline 桌面嵌入器 |
| [`tiny-devkit/tiny-tests`](https://github.com/tiny-devkit/tiny-tests) | 验收小程序 fixtures、浏览器测试宿主与微信对拍脚本 |
| [`tiny-devkit/tiny-website`](https://github.com/tiny-devkit/tiny-website) | 预渲染架构文档站点与在线 Playground |

## 工作区结构

| 层 | 路径 | 作用 |
| --- | --- | --- |
| 核心包 | `packages/*` | 宿主无关的运行时、编译器、协议与 API 库 |
| 内置组件 | `components/*` | 共享 behaviors、WebView（DOM）与 Skyline 内置组件 |
| 渲染器 | `renderers/*` | 组件无关的 WebView DOM 渲染层（`renderers/webview`）与 Flutter Skyline 渲染层（`renderers/skyline-flutter`） |
| 原生核心 | `native/*` | Rust HostCore、Skyline Core 及 WASM/FFI 绑定 |

### 可发布的 15 个核心包

| Package | 路径 | 作用 |
| --- | --- | --- |
| `@tiny-devkit/css-units` | `packages/css-units` | `rpx` 与样式单位工具 |
| `@tiny-devkit/manifest` | `packages/manifest` | 编译产物、manifest 契约与动画样式转换（`animationToStyle`） |
| `@tiny-devkit/bridge` | `packages/bridge` | 版本化协议、transport、同步帧辅助（`answerSyncFrame`）、批处理与诊断边界 |
| `@tiny-devkit/wxs-runtime` | `packages/wxs-runtime` | 宿主无关 WXS 运行时 |
| `@tiny-devkit/stylesheet-compiler` | `packages/stylesheet-compiler` | WXSS 编译、rpx 与 class/tag 作用域 |
| `@tiny-devkit/template-compiler` | `packages/template-compiler` | WXML 解析与 ProcGen |
| `@tiny-devkit/compiler` | `packages/compiler` | 宿主无关小程序项目编译器与 manifest 产出器 |
| `@tiny-devkit/api` | `packages/api` | 微信兼容 `wx.*` API 表与 `GlobalEventHub` |
| `@tiny-devkit/runtime` | `packages/runtime` | runtime 内核（`glass-easel` 唯一拥有者与重导出入口） |
| `@tiny-devkit/components-behaviors` | `components/behaviors` | WebView 与 Skyline 共享的内置组件 behaviors |
| `@tiny-devkit/components-web` | `components/web` | 标准 WebView/DOM 内置组件实现、默认样式与 `createWebBuiltinComponentProvider` |
| `@tiny-devkit/components-skyline` | `components/skyline` | Skyline 内置组件定义、默认样式与 Worklet 事件辅助 |
| `@tiny-devkit/renderer-webview` | `renderers/webview` | 组件无关的 WebView/DOM `TreeRenderer`、事件合成器与页面生命周期桥 |
| `@tiny-devkit/host-core-wasm` | `native/host-core-wasm` | `tiny-host-core` 的 `wasm-bindgen` 封装 |
| `@tiny-devkit/skyline-css-wasm` | `native/skyline-css-wasm` | 编译期 `.fpcssb` 二进制样式编译器的 WASM 封装 |

## 快速开始

环境要求：Node.js ≥ 24、pnpm ≥ 12（已声明 `packageManager`），以及 Rust + `wasm32-unknown-unknown` + `wasm-pack` + `wasm-bindgen-cli`。

```bash
pnpm install
pnpm build           # 构建全部 15 个核心包（含 WASM）
pnpm check:all       # 静态架构边界、内核纯度、runtime/skyline 分层守卫
pnpm test            # 运行全部核心包的 Vitest 单元测试
pnpm host-core:test  # 运行 Rust workspace 单元测试
pnpm release:pack    # 构建并将 15 个核心包打包到 .cache/release-packages
```

更多脚本说明见 [scripts/README.md](scripts/README.md)，本地 tarball 打包分发范围见 [docs/packaging.md](docs/packaging.md)。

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
| `compatibility.globals.*` | `App` / `Page` / ... | 小程序注册和查询全局名 |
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
pnpm build                   # 构建全部核心包与 WASM
pnpm lint                    # Biome 检查
pnpm test                    # 运行全部核心包单元测试（单 Vitest 进程）
pnpm check:all               # 运行全部 4 项静态边界/纯度/分层守卫
pnpm check:core-boundaries   # 校验无非核心包依赖与跨仓路径泄漏
pnpm check:runtime-purity    # 校验 runtime/api/wxs-runtime 无宿主全局依赖
pnpm check:runtime-layers    # 校验 runtime 内部与 @tiny-devkit/api 的单向分层边界
pnpm check:skyline-layers    # 校验 skyline-flutter 与 skyline-core 的模块分层边界
pnpm api:coverage            # 统计微信 API 覆盖率（可配 TINY_TESTS_DIR 等环境变量扩展跨仓扫描）
pnpm host-core:test          # 运行 Rust workspace 测试
pnpm host-core:wasm:build    # 单独构建 @tiny-devkit/host-core-wasm
pnpm skyline-css:wasm:build  # 单独构建 @tiny-devkit/skyline-css-wasm
pnpm release:pack            # 构建并打包 15 个核心包到 .cache/release-packages

pnpm --filter @tiny-devkit/runtime test
pnpm --filter @tiny-devkit/compiler test
pnpm --filter @tiny-devkit/components-web test
```

## 生成物

以下目录是构建产物，不提交：

- `packages/*/dist/`、`components/*/dist/`、`components/*/src/generated/`、`renderers/webview/dist/`
- `native/target/`、`native/host-core-wasm/pkg/`、`native/skyline-css-wasm/pkg/`
- `.cache/release-packages/`

## 文档

- [在线架构站点](https://tiny-devkit.github.io/tiny-website/)
- [文档索引](docs/README.md)：ADR、样式隔离模型、微信对齐度、API 路线图、打包说明
- [上下文地图](CONTEXT-MAP.md)
- [Agent 指南](AGENTS.md)

## 致谢

本项目基于微信小程序团队开源的 [glass-easel](https://github.com/wechat-miniprogram/glass-easel) 构建：
service 线程的逻辑树承载组件注册、模板求值、behavior、observers、relations 和生命周期；
render 线程的宿主渲染树复用 glass-easel 的组件树能力，由外部宿主（如 `tiny-web`、`tiny-ios`）注入渲染镜像与平台能力。

## License

MIT
