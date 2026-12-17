# 发布 Web SDK

发布对象是能够独立安装的公共包闭包，顺序由
`scripts/release-packages.mjs` 维护：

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
@tiny/cli
@tiny/web-sdk
```

`@tiny/host-core-wasm` 不在发布列表中：它的 wasm 已经内嵌进
`@tiny/web-sdk` 的 bundle，外部接入方不需要单独安装或托管 wasm。
`@tiny/host-ios`、devtool 和网站等应用不对外发布。

## 版本与打包

当前版本号跟仓库里的 `package.json` 走；发布前先提升需要发布的包版本，并保证
依赖它们的包使用兼容范围。然后确认工作区干净并构建：

```bash
pnpm install
pnpm release:pack
```

`release:pack` 先执行 `build:glass-easel`，再把公共包逐个 `pnpm pack` 到
`.cache/release-packages/`。打包时会自动把 `workspace:*` 改写成具体版本号。
产物只包含 `files` 中声明的 `dist`（以及 CLI 的 `bin`），源码和测试不进入 tarball。

先检查 tarball 内容，再发布：

```bash
node scripts/release-packages.mjs publish --dry-run
# 确认 registry 和版本无误后
pnpm release:publish
```

## GitHub 发布流水线

`.github/workflows/release.yml` 在推送 `v*` tag 或手动触发时运行。流程：

1. 安装依赖、构建 HostCore wasm；
2. 运行 `SKIP_BROWSER=1 pnpm accept:glass-easel`（构建、内核检查、单测）；
3. 按依赖顺序执行 `scripts/release-packages.mjs publish`。

需要仓库 secret `NPM_TOKEN`（npm automation token）。手动触发时可以填写 npm
dist-tag（默认 `latest`）或勾选 dry run 只做打包校验。tag 触发的发布读取仓库当前
的包版本，因此**先改版本、提交、打 tag**，再让流水线发布。

发布范围由脚本中的包列表决定，不依赖 `pnpm -r publish` 的隐式扫描，避免把
`apps/devtool`、`website` 或 iOS 前端包带进 npm。
