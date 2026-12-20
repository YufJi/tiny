# 脚本目录

根目录的 `scripts/` 按职责分组。`package.json` 里的 pnpm 命令保持不变，本目录只放实现；新增脚本时请放进对应分组，不要再平铺到 `scripts/` 根目录。

`hosts/*/scripts`、`sdks/web/scripts`、`website/scripts` 等包内脚本仍由所属包维护，不属于本目录。

## 分组

| 目录 | 角色 | 适合放什么 |
| --- | --- | --- |
| `gate/` | 门禁 | 一次跑完构建、检查、单测、fixture 编译和浏览器验收的总入口，以及浏览器验收阶段实现 |
| `tests/smoke/` | 定向浏览器测试 | 针对 Web SDK、CLI 等具体入口的冒烟测试 |
| `tests/parity/` | 对拍与探针 | 微信开发者工具对拍、页面探针和 trace 比较 |
| `checks/` | 检查 | 内核边界、fixture 配置、API 画廊、API 覆盖率和站点产物检查 |
| `build/` | 构建 | fixture 批量编译、单项目编译 worker、站点 devtool 构建 |
| `dev/` | 开发工具 | 长运行的本地开发进程和文件监听 |
| `release/` | 发布 | 本地 tarball 等分发产物打包 |
| `lib/` | 共享模块 | 只导出函数、不直接作为命令运行的 helper |

## 按用途找命令

| 用途 | 命令 |
| --- | --- |
| 完整门禁 | `pnpm accept:glass-easel` |
| 单元测试 | `pnpm test`、`pnpm host-core:test` |
| 浏览器 smoke | `pnpm sdk:web:check`、`pnpm skyline:check`、`pnpm skyline:real-apps`、`pnpm tiny:dev:check` |
| 静态检查 | `pnpm check:fixture-platform`、`pnpm check:gallery`、`pnpm check:runtime-purity`、`pnpm check:runtime-layers`、`pnpm api:coverage` |
| 微信对拍与探针 | `pnpm parity:probe`、`pnpm parity:wechat:trace`、`pnpm parity:wechat:oracle`、`pnpm parity:wechat:compare`、`pnpm parity:wechat:button` |
| 开发调试 | `pnpm dev:glass-easel`、`pnpm dev:devtool`、`pnpm dev:wechat-demo` |
| CLI 调试器 | `node tools/cli/bin/tiny.js dev <project>` |
| SDK 嵌入示例 | `pnpm example:web` |
| 页面编译 | `pnpm compile:glass-easel`、`pnpm compile:devtool`、`pnpm compile:wechat-demo`、`pnpm compile:wechat-parity` |
| 站点 | `pnpm site:dev`、`pnpm site:devtool`、`pnpm site:build`、`pnpm site:check`、`pnpm site:preview` |
| 构建辅助 | `pnpm build:devtool-ui`（把完整 devtool 界面嵌入 CLI 包） |
| iOS | `pnpm ios:assets`、`pnpm ios:sim`、`pnpm ios:device`、`pnpm ios:tinykit:test` 等 |
| 发布 | `pnpm release:pack`、`pnpm release:tinykit` |

## 文件入口

### 门禁

- `gate/accept-glass-easel.mjs`：完整门禁入口；按顺序运行检查、构建、单测、fixture 编译和浏览器阶段。
- `gate/glass-easel-browser.mjs`：门禁的浏览器阶段实现，被 `accept-glass-easel.mjs` 导入。
- 单独调试浏览器阶段：`pnpm dev:glass-easel` 和 `pnpm dev:devtool`；不要修改门禁脚本里的测试步骤来临时运行单个用例。

### 定向测试

- `tests/smoke/sdk-web-smoke.mjs`：严格 CSP 下验证 `@tiny/web-sdk/browser`、静态线程文档和宿主消息契约。
- `tests/smoke/skyline-view-smoke.mjs`：端到端验证 Skyline `<view>` 核心渲染链路（`@tiny/cli` Worklet/WXSS 编译、`glass-easel` Composed Backend、Rust `tiny-skyline-core` WASM 布局与 Canvas2D 渲染、点击命中与 `setData`、`wx.worklet` + `applyAnimatedStyle` 以及 Skyline ↔ WebView 混合页面导航）。
- `tests/smoke/skyline-real-apps-smoke.mjs`：以 Skyline 渲染模式编译并验证真实业务示例 `tests/e2e/demo`（8 页含交互输入）与 `tests/apps/wechat-demo` 核心组件页（29 页），确认 0 DOM `<view>` 且无报错。
- `tests/parity/skyline-oracle-diff.mjs`（`pnpm skyline:oracle:diff`）：读取 `.cache/skyline-oracle/shots/` 下 `oracle-<slug>.png`（微信开发者工具 Skyline 模拟器截图）与 `tiny-<slug>.png`（Tiny Skyline Canvas2D 同宽截图）成对图片，屏蔽原生状态栏/胶囊/Home Indicator 后做逐页对齐与 MAE 对拍，输出 `compare-<slug>.png` 和 `oracle-metrics.json`（当前 10 页 mean MAE ≈ 2.5）。
- `tests/smoke/tiny-dev-smoke.mjs`：启动 `tiny dev`，验证完整 devtool 单项目模式、源码修改后的重建和会话刷新。
- `tests/parity/parity-probe.mjs`：逐页启动 WeChat demo 并记录运行状态。
- `tests/parity/wechat-parity-trace.mjs`：采集 Tiny 侧对拍 trace。
- `tests/parity/wechat-parity-oracle.mjs`：通过 `wechatide` 采集微信侧 trace。
- `tests/parity/wechat-parity-compare.mjs`：对比两侧 trace。
- `tests/parity/wechat-parity-button-compare.mjs`：对比 button 样式。
- `tests/parity/parity-trace-normalize.mjs`：对拍 trace 规范化 helper。

对拍通常依赖已启动的宿主和微信开发者工具，不属于 `accept:glass-easel` 门禁；`parity-probe` 只在需要重新生成报告时运行。

### 检查

- `checks/check-fixture-platform.mjs`：校验 fixture 的 WebView/glass-easel/3.17.5 基线。
- `checks/check-gallery-coverage.mjs`：校验 API 画廊覆盖已支持的 API。
- `checks/check-runtime-purity.mjs`：校验内核不泄漏宿主全局。
- `checks/check-runtime-layers.mjs`：校验 runtime 的分层依赖。
- `checks/check-website.mjs`：校验站点产物和嵌入 devtool。
- `checks/api-coverage.mjs`：生成 API 覆盖率报告；`--check` 可用于回归门禁。

### 构建与开发

- `build/compile-apps.mjs`：批量编译 fixture；门禁和 `compile:*` 命令的入口。
- `build/compile-mini.mjs`：单项目编译 worker，由 `compile-apps.mjs` 启动。
- `build/build-site-devtool.mjs`：为站点打包嵌入式 devtool。
- `build/build-devtool-ui.mjs`：为 `@tiny/cli` 构建无 fixture runtime 的 devtool 壳；根 `build` 和 `build:glass-easel` 会自动调用它。
- `dev/dev-devtool.mjs`：同时启动调试器和每个 fixture 的 watcher。
- `dev/watch-mini.mjs`：被 `dev-devtool.mjs` 启动的单项目 watcher。

### 发布与共享

- `release/release-packages.mjs`：把公共包闭包打包成本地 tarball。
- `lib/devtool-apps.mjs`：fixture 发现、registry 路径和写入等共享逻辑；供构建、检查、开发和 iOS 构建脚本使用，不是命令入口。

## 路径约定

脚本位于不同深度时，根目录按自身位置计算：`gate/`、`checks/`、`build/`、`dev/`、`release/`、`lib/` 是 `../..`，`tests/*/` 是 `../../..`。跨脚本启动子进程时优先使用与当前模块相邻的绝对路径，避免依赖调用者 cwd。
