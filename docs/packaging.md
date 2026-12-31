# 本地打包与分发

仓库当前不向公共 npm 发布包。`scripts/release/release-packages.mjs` 仍保留为**本地打包**
工具，用来生成核心包的 tarball 闭包，便于内部归档、私有源或离线分发。

打包对象是 `tiny-devkit/tiny` 中能够独立安装的 15 个核心包闭包，按拓扑依赖顺序由脚本维护：

```text
@tiny-devkit/css-units
@tiny-devkit/manifest
@tiny-devkit/bridge
@tiny-devkit/wxs-runtime
@tiny-devkit/stylesheet-compiler
@tiny-devkit/template-compiler
@tiny-devkit/skyline-css-wasm
@tiny-devkit/compiler
@tiny-devkit/api
@tiny-devkit/runtime
@tiny-devkit/components-behaviors
@tiny-devkit/renderer-webview
@tiny-devkit/components-web
@tiny-devkit/components-skyline
@tiny-devkit/host-core-wasm
```

宿主组合包（`tiny-devkit/tiny-host` 中的 `@tiny-devkit/host-kit`、`@tiny-devkit/host-native`）与各平台宿主/工具包（`tiny-web`、`tiny-ios`、`tiny-android`、`tiny-devtool`）已拆分至独立仓库，不在本仓库核心闭包内。

## 打包

```bash
pnpm install
pnpm release:pack
```

`release:pack` 先执行 `pnpm build`，再把上述 15 个核心包逐个 `pnpm pack` 到
`.cache/release-packages/`。打包时会自动把 `workspace:*` 改写成具体版本号；
产物只包含各包 `files` 中声明的 `dist` 或 `pkg`，源码和测试不进入 tarball。
当前版本号跟仓库里的 `package.json` 一致，没有自动版本提升。

要在不经过 npm registry 的情况下验证安装，可以在一个独立项目里用 `file:` 依赖指向
这些 tarball，并给 `@tiny-devkit/*` 依赖配置 pnpm `overrides`，避免解析到 registry。
跨仓本地联调请使用 [`tiny-devkit/workspace`](https://github.com/tiny-devkit/workspace)。

## 移动端原生产物

iOS 与 Android 原生 SDK 位于独立仓库，不进入上述 npm tarball 闭包：

- **iOS（`tiny-devkit/tiny-ios`）**：根目录即 `TinyKit` Swift Package，包含 Swift 宿主源码、UniFFI 绑定、XCFramework、Flutter Skyline 框架以及由 `@tiny-devkit/host-ios` 构建嵌入的运行时资源。
- **Android（`tiny-devkit/tiny-android`）**：`:tinykit` Android Library 模块，包含 Kotlin 宿主源码、Google V8 11.0 JNI 桥、`libtiny_host_core_ffi.so`、Flutter Skyline AAR 以及由 `@tiny-devkit/host-android` 构建嵌入的运行时资源。
