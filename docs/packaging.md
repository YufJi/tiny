# 本地打包与分发

仓库当前不向公共 npm 发布包。`scripts/release/release-packages.mjs` 仍保留为**本地打包**
工具，用来生成 tarball，便于内部归档、私有源或离线分发。

打包对象是能够独立安装的公共包闭包，顺序由脚本维护：

```text
@tiny-devkit/css-units
@tiny-devkit/manifest
@tiny-devkit/bridge
@tiny-devkit/wxs-runtime
@tiny-devkit/stylesheet-compiler
@tiny-devkit/template-compiler
@tiny-devkit/api
@tiny-devkit/runtime
@tiny-devkit/components-web
@tiny-devkit/host-web
@tiny-devkit/web-sdk
@tiny-devkit/cli
```

`@tiny-devkit/host-core-wasm` 不在打包列表中：它的 wasm 已经内嵌进 `@tiny-devkit/web-sdk`，
使用方不需要单独安装或托管 wasm。`@tiny-devkit/host-ios`、devtool 和网站等应用不打包。

## 打包

```bash
pnpm install
pnpm release:pack
```

`release:pack` 先执行 `build:glass-easel`，再把公共包逐个 `pnpm pack` 到
`.cache/release-packages/`。打包时会自动把 `workspace:*` 改写成具体版本号；
产物只包含 `files` 中声明的 `dist`（以及 CLI 的 `bin`），源码和测试不进入 tarball。
当前版本号跟仓库里的 `package.json` 一致，没有自动版本提升。

`build:glass-easel` 也会把完整的 devtool 前端构建到 `tools/cli/dist/devtool-ui`；因此
`@tiny-devkit/cli` tarball 自带该界面，安装后直接运行 `tiny dev <project>` 就能打开完整调试器，
不依赖 monorepo 里的 `apps/devtool` 或 Vite。

要在不经过 npm registry 的情况下验证安装，可以在一个独立项目里用 `file:` 依赖指向
这些 tarball，并给 `@tiny-devkit/*` 依赖配置 pnpm `overrides`，避免解析到 registry。
仓库里的 `examples/web-embed` 只演示运行时接入；它在 workspace 内通过 pnpm 链接使用
本地包。

## iOS

iOS 宿主通过 `ios/TinyKit` Swift Package 消费，不进入上面的 tarball 列表。运行时 JS 资源由
`pnpm ios:assets` 写入 package resources；UniFFI Swift/C 绑定写入包内源码目录。Rust HostCore
的模拟器和真机静态库会打包为 `TinyHostCoreFFI.xcframework`，并在 `Package.swift` 中作为
binary target 被 TinyKit 链接；`ios/TinyHost` 不再手写 Rust 链接参数。

`pnpm release:tinykit` 生成自包含归档：

```text
.cache/release-packages/tinykit-<version>/TinyKit/
.cache/release-packages/tinykit-<version>.zip
.cache/release-packages/tinykit-<version>.zip.sha256
```

归档已包含 FFI 绑定、运行时资源、XCFramework 和 SwiftPM 测试。消费方解压后把 `TinyKit/`
作为本地 package 添加即可，不需要本仓库的构建脚本。验证方式：

```bash
node ios/scripts/test-tinykit.mjs \
  --package .cache/release-packages/tinykit-0.1.0/TinyKit
```

细节见 [ios/TinyKit/README.md](../ios/TinyKit/README.md)。
