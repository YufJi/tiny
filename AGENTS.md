# AGENTS.md

Guidance for AI agents working in the `tiny-devkit/tiny` core repository.

## Project Overview

Host-independent mini-program core engine built on glass-easel.
- **Monorepo**: pnpm workspaces + Turborepo
- **Language**: TypeScript (core JS/TS packages), Rust (`native/*`), Dart (`renderers/skyline-flutter`)
- **Runtime**: WeChat-style single authoritative service logic tree + template-free host render mirror (ADR-0035) over the versioned Tiny bridge protocol
- **Compiler**: `@tiny-devkit/compiler` (`packages/compiler`) produces the runtime manifest and artifacts
- **Compatibility baseline**: all new runtime, component, compiler, WXS and API alignment work targets **WeChat 3.17.5** with the **WebView renderer** and **glass-easel component framework**. Skyline, XR-FRAME and exparser-only behavior are out of scope unless explicitly requested. Older 2.33.0/2.7.0 documents are historical references, not implementation targets. In non-ADR documentation (READMEs, website docs, `CONTEXT.md`, guides), refer to "WeChat" / "微信" generically instead of repeating the specific version number (`3.17.5`).
- **Host capability alignment**: WeChat-native events and capabilities that require the host (status-bar taps, native bounce/inertia, keyboard, camera, native view insertion) must enter through explicit host adapters (`HostNode`/host events/API handlers). Web hosts may omit a capability and report it; iOS/DevTools may implement or simulate it in their adapter. Never fake a native event with an unrelated in-page gesture or put the simulation into the shared runtime/component contract.

This repository contains **only host-independent core engine packages**. Keep dependencies strictly inside core: core packages must never depend on hosts, SDKs, CLI/DevTools, iOS native code, fixtures, or the website.

## Sibling repositories

Host adapters, tooling, conformance tests, and the documentation site live in separate repositories under `tiny-devkit`:

| Repository | Scope |
| --- | --- |
| `tiny-devkit/tiny-host` | Standard host composition layer (`@tiny-devkit/host-kit`) and shared native-client host glue (`@tiny-devkit/host-native`: service shims, Remote Canvas/WebGL, WebView mount, Vite preset) |
| `tiny-devkit/tiny-web` | Web host (`host/`, `@tiny-devkit/host-web`), Web embedding SDK (`sdk/`, `@tiny-devkit/web-sdk`), and web embed example (`examples/web-embed/`) |
| `tiny-devkit/tiny-devtool` | CLI (`cli/`, `@tiny-devkit/cli`), Web DevTools (`web/`), Electron Desktop DevTools (`desktop/`), simulator (`simulator/`), desktop Skyline embedder (`embedder/`) |
| `tiny-devkit/tiny-ios` | `TinyKit` Swift Package, `TinyHost` sample app, `@tiny-devkit/host-ios` (`host/`) |
| `tiny-devkit/tiny-android` | `TinyKit` Android Library (V8 11.0 + WebView + Flutter Skyline AAR), `TinyHost` Compose app, `@tiny-devkit/host-android` (`host/`) |
| `tiny-devkit/tiny-tests` | Conformance mini-program fixtures (`apps/`, `e2e/`, `parity-demo/`), browser acceptance host (`host/`), WeChat parity scripts (`scripts/`) |
| `tiny-devkit/tiny-website` | Prerendered architecture documentation site (`docs/`) and embedded online playground |

## Workspace layout

| Layer | Path | Scope |
| --- | --- | --- |
| Core packages | `packages/*` | Host-independent runtime, compiler, protocol, and `wx.*` API libraries |
| Components | `components/*` | Built-in component implementations split by renderer: shared behaviors, WebView (DOM), and Skyline (client) |
| Native | `native/*` | Shared Rust HostCore (ADR-0009), Skyline core engine, and WASM/FFI bindings |
| Renderers | `renderers/webview`, `renderers/skyline-flutter` | Component-agnostic DOM WebView renderer (`@tiny-devkit/renderer-webview`) and platform-independent Flutter Skyline rendering layer consuming binary `RenderOp` v1 batches via `dart:ffi` |

### Core packages (`packages/*`)

| Package | Scope |
| --- | --- |
| `packages/css-units` | `@tiny-devkit/css-units`: `rpx` and style unit helpers |
| `packages/manifest` | `@tiny-devkit/manifest`: artifact/manifest contract and internal `TINY_ENGINE_NAMING` |
| `packages/bridge` | `@tiny-devkit/bridge`: versioned protocol, transport, batching, diagnostics |
| `packages/wxs-runtime` | `@tiny-devkit/wxs-runtime`: host-independent WXS evaluation runtime |
| `packages/stylesheet-compiler` | `@tiny-devkit/stylesheet-compiler`: WXSS, rpx, class/tag scoping |
| `packages/template-compiler` | `@tiny-devkit/template-compiler`: WXML parsing and ProcGen |
| `packages/compiler` | `@tiny-devkit/compiler`: host-independent mini-program compiler and manifest producer |
| `packages/api` | `@tiny-devkit/api`: WeChat-compatible `wx.*` table, `GlobalEventHub`, and host-facing contracts (`ApiContext`, `HostApiHandlers`, `SystemInfo`, `StorageValues`), composed by hosts |
| `packages/runtime` | `@tiny-devkit/runtime`: host-independent runtime core and sole owner/re-exporter of `glass-easel` |

### Components (`components/*`)

| Path | Scope |
| --- | --- |
| `components/behaviors` | `@tiny-devkit/components-behaviors`: glass-easel behaviors shared by WebView and Skyline built-in components (base/aria, hover, disabled, label target/aria, group/item, touch tracking, size normalization, class prefix; public `wx://` behavior registry) |
| `components/web` | `@tiny-devkit/components-web`: WebView/DOM implementations of the built-in tags and their default styles |
| `components/skyline` | `@tiny-devkit/components-skyline`: Skyline built-in component definitions, UA styles, and Worklet event helpers |

### Native & Renderers

| Path | Scope |
| --- | --- |
| `native/host-core` | Shared Rust host semantics (ADR-0009): bridge, page stack, routing |
| `native/host-core-wasm` | `@tiny-devkit/host-core-wasm`: thin `wasm-bindgen` ABI for `tiny-host-core` |
| `native/host-core-ffi` | Thin UniFFI bindings for `tiny-host-core` + `tiny-skyline-ffi` |
| `native/skyline-core` | Pure Rust Skyline engine: CSS resolution, `float-pigment-forest` layout, animations, Worklets, hit-testing, binary `RenderOp` v1 |
| `native/skyline-css-wasm` | `@tiny-devkit/skyline-css-wasm`: thin `wasm-bindgen` ABI for compile-time `.fpcssb` binary stylesheets |
| `native/skyline-ffi` | Pure C ABI (`tiny_skyline_ffi.h`) bridging `tiny-skyline-core` to Dart/Swift/JNI/desktop hosts |
| `renderers/webview` | `@tiny-devkit/renderer-webview`: component-agnostic DOM `TreeRenderer`, `NodeOperationMirror`, event compositor, host-event bus, and page lifecycle bridges (injected with `WebViewBuiltinComponentProvider` by host composition) |
| `renderers/skyline-flutter` | Platform-independent 6-layer Flutter Skyline renderer consuming binary `RenderOp` v1 batches |

## Commands

根目录脚本按职责分组到 `scripts/{checks,release}/`，对应关系见 [scripts/README.md](scripts/README.md)。新增脚本请放入对应分组，不要放在 `scripts/` 根目录。

```bash
pnpm install                 # install workspace dependencies
pnpm build                   # build all 15 core JS/TS/WASM packages (turbo)
pnpm test                    # run every core package's Vitest suite in one process
pnpm lint                    # Biome check (packages/bridge)
pnpm check:core-boundaries   # assert zero non-core packages/paths/deps exist in tiny and renderers/webview stays decoupled from components/api
pnpm check:runtime-purity    # assert runtime/api/wxs-runtime have no host globals
pnpm check:runtime-layers    # assert service/render/tree/api layer boundaries
pnpm check:skyline-layers    # assert 6-layer Dart DAG and Rust module boundaries
pnpm check:all               # run all four static architecture & purity guards
pnpm api:coverage            # WeChat API coverage report (supports TINY_TESTS_DIR/TINY_WEB_DIR/TINY_DEVTOOL_DIR/TINY_IOS_DIR)
pnpm host-core:test          # Rust workspace tests (native/Cargo.toml)
pnpm host-core:wasm:build    # build @tiny-devkit/host-core-wasm
pnpm skyline-css:wasm:build  # build @tiny-devkit/skyline-css-wasm
pnpm release:pack            # build + pack the 15 publishable @tiny-devkit/* packages into .cache/release-packages
```

Package-level scripts:

```bash
pnpm --filter @tiny-devkit/manifest build
pnpm --filter @tiny-devkit/compiler test
pnpm --filter @tiny-devkit/runtime test
pnpm --filter @tiny-devkit/components-web test
```

## Testing

Vitest is used across `packages/*`, `components/{web,skyline}`, and `renderers/webview` via the root `vitest.workspace.ts` (`pnpm test`). Use `pnpm --filter <package> test` to iterate on one package.

CI (`.github/workflows/ci.yml`) runs:
1. `pnpm lint`
2. `pnpm build` (including Rust WASM targets)
3. `pnpm check:all`
4. `pnpm test`
5. `pnpm host-core:test`
6. `pnpm release:pack`

## Repository conventions

- **不保留 fallback**：技术方案调整、重构、替换旧实现时，除非用户明确要求保留，否则直接删掉旧路径，不要保留 legacy / 回退开关 / 兼容分支。不要为了“以防万一”或对比而留第二套实现（no fallback by default: when changing an approach, remove the old implementation instead of keeping a legacy path or switch unless the user explicitly asks to keep a fallback）。
- **禁止硬编码跨包相对路径**：任何包（`packages/*`、`components/*`、`native/*`、`renderers/*`）的源码与测试中，都禁止通过 `../../..` 硬编码访问另一个包的源码目录、构建产物或外部仓库路径。跨包引用必须通过 workspace 包名与 `package.json` `exports`、显式参数注入或约定环境变量传递。
- Root-level automation belongs under `scripts/checks/` or `scripts/release/`; do not add loose scripts in `scripts/`.
- `packages/*/dist/`, `components/*/dist/`, `components/*/src/generated/`, `renderers/webview/dist/`, `native/target/`, `native/*-wasm/pkg/`, and `.cache/` are build output and gitignored.
- Do not reintroduce host adapters, SDKs, CLI/DevTools, iOS native code, fixtures, or the website into `tiny-devkit/tiny`; `pnpm check:core-boundaries` enforces this.
- `@tiny-devkit/runtime` must stay host-independent. Run `pnpm check:runtime-purity` after touching the core entry.
- `@tiny-devkit/runtime` is the sole owner and single re-export of `glass-easel` (`@tiny-devkit/runtime/glass-easel`). Downstream component, host, SDK, and app packages must import glass-easel through `@tiny-devkit/runtime/glass-easel` and must not declare `glass-easel` in `dependencies` or `peerDependencies`. When a bundler needs single-instance protection across packages, dedupe `@tiny-devkit/runtime` rather than `glass-easel`. Service and render still have separate realms and separate `ComponentSpace`s; never pass glass-easel objects across the tree protocol.
- The mini-program API set does not live in `packages/runtime`. `@tiny-devkit/api` owns the `ApiContext`; the host entry creates the `BridgeConnection`, composes the context (host facts plus late-bound runtime accessors), builds the table and passes it to `ServiceThreadOptions.apiHost` as a value. The kernel installs the table and reports unknown names through the unsupported-API fallback. `@tiny-devkit/api` must not import `@tiny-devkit/runtime`. Adding a `wx.*` API touches `packages/api`, never the kernel.
- Global `wx.onXXX` events are API-owned: `@tiny-devkit/api` provides the `GlobalEventHub` and the on/off table. Host entries create the hub and pass it to both `ApiContext.events` and `ServiceThreadOptions.events`; host platform events arrive as `event.global` `{ name, payload }` frames and runtime events (theme, resize, errors) go through the same sink. App foreground/background events are host-owned (`appShow`/`appHide`); the page stack no longer calls app hooks. `App()` registration is side-effect free: bootstrap calls `registry.launchApp()` before the first page and uses host-owned `appVisible` and `launchOptions` (opaque to the kernel) for `App.onLaunch`, initial `App.onShow`, and `getLaunchOptionsSync`.
- Host facts (menu-button geometry, performance, device capabilities) stay in the host's API-table composition and its synchronous handler map; host adapters only forward them. Canvas and asset URLs go only into the API context; synchronous calls use `connection.callSync`. The runtime receives a `ServiceThreadOptions.onPageRelease` hook for per-page cleanup and never owns canvas semantics. Do not hardcode them in `packages/runtime`.

## Code Style

- 2-space indentation, LF, UTF-8 (`.editorconfig`)
- No semicolons in `packages/*` TypeScript
- TypeScript ESM in packages
- Prefer explicit structured diagnostics over `console.*` in runtime code
- Chinese comments are fine for project-specific concepts

## Local Development Workflow

1. `pnpm install`
2. `pnpm build && pnpm check:all && pnpm test && pnpm host-core:test` to confirm the baseline
3. Re-run `pnpm lint && pnpm check:all && pnpm test && pnpm host-core:test && pnpm release:pack` before committing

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
