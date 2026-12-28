# AGENTS.md

Guidance for AI agents working in the `tiny` repository.

## Project Overview

A mini-program engine built on glass-easel.
- **Monorepo**: pnpm workspaces + Turborepo
- **Language**: TypeScript (core packages and tools), JavaScript/JSX (`apps/devtool`, `website`)
- **Runtime**: WeChat-style split trees — service logic tree + host render tree — over the versioned Tiny bridge protocol
- **Compiler**: `tools/cli` produces the runtime manifest and artifacts
- **Compatibility baseline**: all new runtime, component, compiler, WXS, CLI
  and acceptance alignment work targets **WeChat 3.17.5** with the **WebView
  renderer** and **glass-easel component framework**. Skyline, XR-FRAME and
  exparser-only behavior are out of scope unless explicitly requested. Older
  2.33.0/2.7.0 documents are historical references, not implementation targets.
- **Host capability alignment**: WeChat-native events and capabilities that
  require the host (status-bar taps, native bounce/inertia, keyboard, camera,
  native view insertion) must enter through explicit host adapters
  (`HostNode`/host events/API handlers). Web hosts may omit a capability and
  report it; iOS/DevTools may implement or simulate it in their adapter. Never
  fake a native event with an unrelated in-page gesture or put the simulation
  into the shared runtime/component contract.

The workspace is split by role. Keep dependencies pointing inward: core packages
must not depend on tools, apps, hosts, or tests.

## Workspace layout

| Layer | Path | Scope |
| --- | --- | --- |
| Core | `packages/*` | Libraries consumed by runtime/tools/apps |
| Components | `components/*` | Built-in component implementations split by renderer: shared behaviors, WebView (DOM) and Skyline (client) |
| Tools | `tools/*` | Compiler/build tooling |
| Apps | `apps/*` | Runnable applications (debugger) |
| iOS | `ios` | Native TinyKit Swift Package, TinyHost sample app, Xcode project, build/sim scripts |
| Hosts | `hosts/*` | Browser/environment adapters (not core); `hosts/ios` is a standard Vite package |
| SDKs | `sdks/*` | Public embedding SDKs; depend on hosts and are consumed by apps/tests |
| Examples | `examples/*` | Runnable consumer examples that use the public SDK packages |
| Native | `native/*` | Shared Rust core (ADR-0009); platform adapters own WebView/JS engine/UI |
| Tests | `tests/*` | Browser host + mini-program fixtures (not workspace packages) |
| Website | `website` | React + Vite architecture site (workspace app) |

### Core packages

| Package | Scope |
| --- | --- |
| `packages/manifest` | Artifact/manifest contract shared by compiler and runtime |
| `packages/template-compiler` | WXML parsing and ProcGen |
| `packages/stylesheet-compiler` | WXSS, rpx, class/tag scoping |
| `packages/runtime` | Host-independent runtime core |
| `packages/api` | `@tiny-devkit/api`: the WeChat-compatible `wx.*` table and host-facing contracts (`ApiContext`, `HostApiHandlers`, `SystemInfo`, `StorageValues`), composed by hosts |
| `packages/bridge` | Protocol, transport, batching, diagnostics |

### Components

| Path | Scope |
| --- | --- |
| `components/behaviors` | `@tiny-devkit/components-behaviors`: glass-easel behaviors shared by WebView and Skyline built-in components (base/aria, hover, disabled, label target/aria, group/item, touch tracking, size normalization, class prefix; public `wx://` behavior registry). |
| `components/web` | `@tiny-devkit/components-web`: WebView/DOM implementations of the built-in tags and their default styles. |
| `components/skyline` | `@tiny-devkit/components-skyline`: Skyline built-in component definitions for client hosts (glass-easel templates, state classes, default UA styles). Injected into the client service thread via `bootServiceThread({ builtinComponents })` (iOS: `hosts/ios/src/service/start.ts`); rendering stays in Rust `skyline-core` + Flutter. |

### Tools and apps

| Path | Scope |
| --- | --- |
| `tools/cli` | Active compiler and manifest producer |
| `apps/devtool` | Browser debugger UI and debugger session client |

### Tests

- `tests/host`: standalone Vite host used for development and Playwright acceptance.
  It mounts every fixture through `@tiny-devkit/web-sdk` and keeps only the test harness
  surfaces (`window.__tinyRuntime`). It has no mini-program source; each fixture is compiled to
  `tests/host/generated/apps/<id>/generated` and selected with `?app=<id>`
  (`generated/apps.json` lists what has been compiled).
- `tests/apps/*`: mini-program fixtures derived from upstream demos (`mini`, `todo`,
  `wechat-demo`, `echarts`, `vant`, `weui`, `custom-tab`, `weapp-vite*`).
- `tests/e2e/*`: local end-to-end fixtures (`demo` is the P0 demo, `wechat-parity`
  backs the parity scripts, `api-probe` exercises the API surface). The compiler,
  discovery and `check:fixture-platform` scan both roots; ids must stay unique.

### Hosts

| Path | Scope |
| --- | --- |
| `hosts/web` | `@tiny-devkit/host-web`: iframes, message ports, DOM canvas, DOM render tree, WebView entries |
| `hosts/ios` | `@tiny-devkit/host-ios`: native adapter; `src/service` builds the JSCore engine, `src/web` builds the WKWebView transport/canvas entry on top of `@tiny-devkit/host-web` |


### SDK packages

| Path | Scope |
| --- | --- |
| `sdks/web` | `@tiny-devkit/web-sdk`: the public Web embedding facade. Owns program lifecycle, default Web host API handlers, artifact loading, capabilities and the embedded service/render thread documents. Built on `@tiny-devkit/host-web`; it must not implement runtime semantics itself. |
| `renderers/skyline-flutter` | Platform-independent Flutter rendering layer for Skyline: Dart DisplayList painter + Flutter Sliver scroll-view scene. Host contract: `skylineLiveMain` entrypoint + MethodChannel `tiny.skyline.live`, scene JSON from Rust `flutter_sliver_scene_json()`. iOS is the first host (`ios/TinyKit` `SkylineRenderSurface`); other Flutter hosts reuse the same module. |
| `ios/TinyKit` | `TinyKit`: the embeddable iOS Swift Package. Owns `TinyProgram` / `TinyProgramView`, the HostCore runtime, JSCore service, per-page WKWebView render surfaces and default native host APIs. Runtime JS assets are package resources; Rust HostCore is a generated XCFramework binary target. |

## Commands

根目录脚本已按职责分组到 `scripts/{gate,tests,checks,build,dev,release,lib}/`，命令与文件的对应关系见 [scripts/README.md](scripts/README.md)。pnpm 命令名保持不变；新增脚本请放入对应分组，不要继续放在 `scripts/` 根目录。

```bash
pnpm install                 # install workspace dependencies
pnpm build                   # build all workspace packages + bundled devtool UI
pnpm build:devtool-ui        # refresh only the devtool shell embedded in @tiny-devkit/cli
pnpm accept:glass-easel      # full gate: build, unit tests, 6 browser stages
pnpm example:web             # run examples/web-embed on :5188 with the local packages
pnpm release:pack            # build + pack the public package closure into .cache/release-packages
pnpm dev:glass-easel         # compile tests/e2e/demo + host on :5173
node tools/cli/bin/tiny.js dev tests/e2e/demo  # tiny dev debugger on :5189, reload on save
pnpm dev:devtool             # debugger on :8080 (watches every fixture in both roots)
pnpm test                    # every package's vitest suite in one process
pnpm compile:glass-easel     # compile tests/e2e/demo -> tests/host/generated/apps/demo
pnpm compile:devtool:all     # compile every fixture (tests/apps + tests/e2e)
pnpm compile:wechat-demo     # compile the WeChat component/API subset
pnpm parity:probe            # compile tests/apps/wechat-demo and probe every page in headless Chrome
pnpm dev:wechat-demo         # WeChat demo host on :5174
pnpm check:runtime-purity    # assert the core runtime has no host globals
pnpm check:runtime-layers    # assert the service/render/tree layer boundaries
pnpm check:fixture-platform  # assert every test fixture is WebView + glass-easel on 3.17.5
pnpm ios:assets              # build @tiny-devkit/host-ios + fixtures + TinyKit runtime/FFI artifacts
pnpm ios:tinykit:test        # run TinyKit SwiftPM tests on the iOS Simulator
pnpm ios:sim                 # build and smoke-test TinyHost on an iOS Simulator
pnpm ios:device              # build, sign, install and launch on a connected iPhone
pnpm release:tinykit         # package a self-contained TinyKit Swift Package archive
pnpm sdk:web:check           # strict-CSP browser smoke for @tiny-devkit/web-sdk/browser + threads
pnpm tiny:dev:check          # browser smoke for tiny dev debugger, rebuild and reload
pnpm host-core:test          # Rust HostCore protocol/state tests
pnpm ios:smoke:jsc           # boot the demo engine + app-data in macOS jsc
pnpm lint                    # Biome (bridge only is configured today)
pnpm site:dev                # build embedded devtool + preview website on :4173
pnpm site:devtool            # rebuild only website/.cache/site-public/devtool
pnpm site:check              # build and validate the site output
```

Package-level scripts:

```bash
pnpm --filter @tiny-devkit/manifest build
pnpm --filter @tiny-devkit/cli test
pnpm --filter @tiny-devkit/runtime test
pnpm --filter @tiny-devkit/runtime build
pnpm --filter devtool build
pnpm --filter @tiny-devkit/website build
```

## Testing

Vitest is used by `api`, `bridge`, `css-units`, `manifest`, `runtime`,
`stylesheet-compiler`, `template-compiler`, `wxs-runtime`, `host-web`,
`components-web`, `cli`, `devtool` and `web-sdk`. The root `vitest.workspace.ts` runs
every package config in one process (`pnpm test`); use
`pnpm --filter <package> test` to iterate on one package.

The iOS host has its own simulator gate, `pnpm ios:sim`; it requires an installed
iOS Simulator runtime and is not part of `pnpm accept:glass-easel`.

TinyKit also has a standalone distribution gate: `pnpm release:tinykit` builds a
self-contained archive, and `node ios/scripts/test-tinykit.mjs --package <dir>`
runs its SwiftPM tests. CI runs that package test in a macOS job. The Web SDK browser
smokes (`pnpm sdk:web:check`, `pnpm tiny:dev:check`) run in the browser CI job,
including Firefox and WebKit.

The end-to-end gate is `pnpm accept:glass-easel`:

1. build of the compiler/runtime/host targets and the bundled devtool shell in `build:glass-easel` (turbo, cached)
2. core runtime purity and service/render/tree layer boundary checks
3. unit tests for all packages in one Vitest process
4. one concurrent compile of every fixture into `tests/host/generated/apps/<id>`
5. six browser stages, run concurrently against one browser and two dev servers:
   P0 demo (`tests/e2e/demo`), `tests/apps/mini`, Taro 3 (`tests/apps/todo`),
   WeChat demo (`tests/apps/wechat-demo`), the API probe (`tests/e2e/api-probe`)
   and the runtime debugger (which previews the same artifact tree instead of
   recompiling it)

`SKIP_BROWSER=1`, `TINY_ACCEPT_PORT`, `TINY_DEVTOOL_PORT`, and `HEADED=1`
control the gate. `SKIP_BROWSER=1` stops after the unit tests (it does not
compile fixtures). The gate requires a Chromium browser (`playwright-core` with
system Chrome, or `PLAYWRIGHT_CHROMIUM_PATH`).

`pnpm parity:probe` (117 pages) is a separate diagnostic, not part of the gate:
it compiles `tests/apps/wechat-demo`, serves `tests/host` on port 5198 and
records boot state, visible text, page errors and diagnostics per page into
`tests/host/generated/parity-report.json`. It compiles that fixture under
`tests/host/generated/apps/wechat-demo/generated` and selects it with `?app=`.
Reuse a running host with
`TINY_PROBE_BASE_URL=...`; `--limit`/`--only` narrow the run. It rewrites
`tests/host/generated`, so never run it alongside the gate.

## Repository conventions

- **不保留 fallback**：技术方案调整、重构、替换旧实现时，除非用户明确要求保留，否则直接删掉旧路径，不要保留 legacy / 回退开关 / 兼容分支。不要为了“以防万一”或对比而留第二套实现（no fallback by default: when changing an approach, remove the old implementation instead of keeping a legacy path or switch unless the user explicitly asks to keep a fallback）。
- **禁止硬编码跨包相对路径**：任何包/应用/工具/SDK（`packages/*`、`components/*`、`tools/*`、`apps/*`、`hosts/*`、`sdks/*`、`native/*`）的源码与测试中，都禁止通过 `../../..` 硬编码访问另一个包的源码目录或构建产物（例如 `../../../native/target/...`）。跨包引用必须通过 workspace 包名与 `package.json` `exports`（如 `@tiny-devkit/host-core-wasm`、`@tiny-devkit/desktop-skyline-embedder`）、显式参数注入或约定环境变量传递；只有仓库级编排脚本（`scripts/*`、`ios/scripts/*`）允许以仓库根目录为基准协调多个包。
- Root-level automation belongs under `scripts/gate/`（门禁）、`scripts/tests/{smoke,parity}/`（定向测试与对拍）、`scripts/checks/`（检查）、`scripts/build/`、`scripts/dev/`、`scripts/release/` 或 `scripts/lib/`（共享 helper）；不要在 `scripts/` 根目录新增脚本。
- `components/web/src/generated/`, `tests/host/generated/`,
  `apps/devtool/static/`, `ios/Generated/`, and `hosts/ios/dist/` are build output
  and gitignored.
- `ios/TinyKit/Sources/TinyKit/HostCoreGenerated/`,
  `ios/TinyKit/Sources/tiny_host_core_ffiFFI/include/*.h`, and
  `ios/TinyKit/Sources/TinyKit/Resources/Runtime/` are generated TinyKit build output
  as well; run `pnpm ios:assets` before building the package. The generated
  `ios/TinyKit/Vendor/TinyHostCoreFFI.xcframework` is the package's Rust binary target.
- `sdks/web/src/generated/` is build output too: embedded thread bundles and wasm
  are produced from `sdks/web/src/threads/**` by
  `sdks/web/scripts/build-runtime-assets.mjs`.
- `examples/web-embed/public/miniprogram/` is compiled example output and gitignored.
- `tests/apps/*` and `tests/e2e/*` are complete mini-program fixtures; `tests/apps/todo`
  is the Taro 3 compatibility target and `tests/apps/echarts` is historical reference
  only. Fixtures that only serve local e2e live under `tests/e2e/`.
- Every fixture in both roots must declare `renderer: "webview"`,
  `componentFramework: "glass-easel"` and `glassEaselWebview: true` in `app.json`,
  must enable `setting.useGlassEaselForWxml: true` in `project.config.json`, must
  not override the renderer to Skyline in page/component configs, and must use
  `libVersion: "3.17.5"`. On WeChat 3.17.5 WebView, `componentFramework` alone
  selects the glass-easel WXML compiler but not the glass-easel runtime;
  `glassEaselWebview` is required for the runtime, and the DevTools WXML compiler
  setting is needed for its simulator to switch frameworks. Run
  `pnpm check:fixture-platform`; the acceptance gate runs it before building.
- Site page content lives in `docs/site/*.md` (contract:
  `docs/site/CONTEXT.md`). The filename is the route, `name`/`order` drive the
  navigation, and the build fails on syntax outside the contract; do not add
  page prose back into JSX.
- The site is prerendered (`website/scripts/prerender.mjs`): every route becomes a
  static `dist/<route>/index.html` plus a `.md` mirror, `llms.txt`,
  `llms-full.txt` and `sitemap.xml`. Build it with `TINY_SITE_BASE=/tiny/` to
  reproduce the GitHub Pages prefix; `devtool` and `assets` are reserved route
  names.
- `website` is a React + Vite app; `pnpm site:build` writes `dist/` including
  the embedded devtool (`dist/devtool/`) built from `.cache/site-devtool/` and
  staged through `website/.cache/site-public/`, and
  `.github/workflows/pages.yml` deploys it.
- Do not reintroduce the legacy `packages/base`, `packages/compiler`, or the old
  devtool shell; no JSBridge/`executeJavaScript`-based code in the browser host or
  devtool. The iOS native host under `ios/` is the one exception: JSCore and
  WKWebView cannot share memory, so it uses `WKScriptMessageHandler` plus
  `callAsyncJavaScript` for the Bridge/host-control relay. Keep that code in
  `ios/` and do not copy it into browser paths.
- `@tiny-devkit/runtime` must stay host-independent. Web host modules live in
  `@tiny-devkit/host-web`; built-in tag implementations live in
  `@tiny-devkit/components-web` and are mounted by the web render tree
  (`createGlassRenderEntry` / `createGlassRenderTree`). Run
  `pnpm check:runtime-purity` after touching the core entry.
- `@tiny-devkit/runtime` is the sole owner and single re-export of `glass-easel`
  (`@tiny-devkit/runtime/glass-easel`). Downstream component, host, SDK, and app
  packages must import glass-easel through `@tiny-devkit/runtime/glass-easel`
  and must not declare `glass-easel` in `dependencies` or `peerDependencies`.
  When a bundler needs single-instance protection across packages, dedupe
  `@tiny-devkit/runtime` rather than `glass-easel`. Service and render still
  have separate realms and separate `ComponentSpace`s; never pass glass-easel
  objects across the tree protocol.
- The mini-program API set does not live in `packages/runtime`. `@tiny-devkit/api`
  owns the `ApiContext`; the host entry creates the `BridgeConnection`,
  composes the context (host facts plus late-bound runtime accessors), builds
  the table and passes it to `ServiceThreadOptions.apiHost` as a value. The
  kernel installs the table and reports unknown names through the
  unsupported-API fallback. `@tiny-devkit/api` must not import `@tiny-devkit/runtime`.
  Adding a `wx.*` API touches `packages/api`, never the kernel.
- Global `wx.onXXX` events are API-owned: `@tiny-devkit/api` provides the
  `GlobalEventHub` and the on/off table. Host entries create the hub and pass it
  to both `ApiContext.events` and `ServiceThreadOptions.events`; host platform
  events arrive as `event.global` `{ name, payload }` frames and runtime events
  (theme, resize, errors) go through the same sink. App foreground/background
  events are host-owned: the browser reports `visibilitychange` and iOS reports
  `scenePhase`, both as `appShow`/`appHide`; the page stack no longer calls the
  app hooks. `App()` registration is side-effect free: bootstrap calls
  `registry.launchApp()` (App.onLaunch) before the first page and uses the
  host's initial `appVisible` and host-owned `launchOptions` (opaque to the
  kernel) for App.onLaunch and the initial App.onShow. `getLaunchOptionsSync`
  returns the same host-owned value.
- Host facts (menu-button geometry, performance, device capabilities) stay in
  the host's API-table composition and its synchronous handler map
  (`WasmHostOptions.syncApiHandlers`); host adapters only forward them. Canvas,
  asset URLs go only into the API context; synchronous calls use
  `connection.callSync`, backed by the host-injected
  `globalThis.__TINY_HOST_BRIDGE__` handle (`sendSync`). The runtime
  receives a `ServiceThreadOptions.onPageRelease` hook for per-page cleanup
  (canvas nodes, …) and never owns canvas semantics. Do not hardcode
  them in `packages/runtime`.
- The browser test host and devtool both consume `@tiny-devkit/web-sdk`, which uses
  `@tiny-devkit/host-web`’s `WasmBrowserHost` over `@tiny-devkit/host-core-wasm`; devtool's
  `DevtoolRuntimeClient` (`apps/devtool/src/runtimeClient.ts`) adds multi-app
  session/LRU policy, preview device facts and navigation/page API overrides,
  plus lifecycle control, state projection, and element-tree inspection. Host
  packages stay platform glue: debugger session policy belongs to the app that
  owns the panel, and the host reports state/diagnostics through `onState` /
  `onDiagnostic` instead of retaining collections. Test-only history lives in
  `tests/host/src/host.ts`. Do not make the test host or the SDK depend on the
  devtool app.

## Code Style

- 2-space indentation, LF, UTF-8 (`.editorconfig`)
- No semicolons in `packages/*` and `tools/cli` TypeScript; devtool JS follows its existing style
- TypeScript ESM in packages/tools; bundler configs are ESM (`apps/devtool/vite.config.mjs`, `website/vite.config.js`)
- Prefer explicit structured diagnostics over `console.*` in runtime code
- Chinese comments are fine for project-specific concepts

## Local Development Workflow

1. `pnpm install`
2. `pnpm accept:glass-easel` to confirm the baseline
3. `pnpm dev:glass-easel` for the demo, `pnpm dev:devtool` for the debugger
4. Re-run the gate before committing

## Agent Skills

### Issue tracker

Issues live in GitHub Issues for `tiny-devkit/tiny` and are managed with the `gh` CLI.
See `docs/agents/issue-tracker.md`.

### Triage labels

The tracker uses the five default canonical triage labels. See
`docs/agents/triage-labels.md`.

### Domain docs

The repo uses a multi-context layout rooted at `CONTEXT-MAP.md`, with
package-scoped contexts. See `docs/agents/domain.md`.

The docs tree is indexed in `docs/README.md` (ADRs, acceptance, parity,
known issues, archive). Delete stale docs instead of keeping a second copy of
what the code or `CONTEXT.md` already says.
