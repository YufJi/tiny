# 本地打包与分发

仓库当前不向公共 npm 发布包。`scripts/release-packages.mjs` 仍保留为**本地打包**
工具，用来生成 tarball，便于内部归档、私有源或离线分发。

打包对象是能够独立安装的公共包闭包，顺序由脚本维护：

```text
@tiny/css-units
@tiny/manifest
@tiny/bridge
@tiny/wxs-runtime
@tiny/stylesheet-compiler
@tiny/template-compiler
@tiny/api
@tiny/runtime
@tiny/host-web-components
@tiny/host-web
@tiny/web-sdk
@tiny/cli
```

`@tiny/host-core-wasm` 不在打包列表中：它的 wasm 已经内嵌进 `@tiny/web-sdk`，
使用方不需要单独安装或托管 wasm。`@tiny/host-ios`、devtool 和网站等应用不打包。

## 打包

```bash
pnpm install
pnpm release:pack
```

`release:pack` 先执行 `build:glass-easel`，再把公共包逐个 `pnpm pack` 到
`.cache/release-packages/`。打包时会自动把 `workspace:*` 改写成具体版本号；
产物只包含 `files` 中声明的 `dist`（以及 CLI 的 `bin`），源码和测试不进入 tarball。
当前版本号跟仓库里的 `package.json` 一致，没有自动版本提升。

要在不经过 npm registry 的情况下验证安装，可以在一个独立项目里用 `file:` 依赖指向
这些 tarball，并给 `@tiny/*` 依赖配置 pnpm `overrides`，避免解析到 registry。
仓库里的 `examples/web-embed` 只演示运行时接入；它在 workspace 内通过 pnpm 链接使用
本地包。

## iOS

iOS 宿主通过 `ios/TinyKit` Swift Package 消费，不进入上面的 tarball 列表。运行时 JS 资源由
`pnpm ios:assets` 写入 package resources；UniFFI Swift/C 绑定写入包内源码目录。Rust HostCore
静态库目前由宿主 Xcode target 链接，后续再打包为 XCFramework binary target，步骤见
[ios/TinyKit/README.md](../ios/TinyKit/README.md)。
