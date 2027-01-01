# ADR-0039: Desktop Companion IDE, Hybrid Electron Host, and Dual-Track Debugger

## Status

Accepted — Active. Extends [ADR-0009](./0009-rust-host-core.md), [ADR-0036](./0036-skyline-render-object-and-ffi.md), [ADR-0037](./0037-perf-dx-pipeline-and-binary-protocol.md), and [ADR-0038](./0038-renderer-component-decoupling-and-host-composition.md); supersedes the desktop WebView `WebContentsView` page surface, `node:vm` Worklet evaluator, polling frame loop, and full-rebuild desktop compiler introduced in ADR-0036 Phase 4.

## Context

ADR-0036 Phase 4 proved headless Skyline offscreen rendering inside Electron (`flutter_embedder.h` `kSoftware` -> `"TSFM"` double-buffered shared memory -> `SkylineWebGLSurface`). However, five structural gaps prevented `@tiny-devkit/devtool-desktop` from functioning as a complete WeChat-class desktop IDE:

1. **Split runtime without a unified Hybrid Host**: `DesktopSkylineWorkerHost` never booted `HostCore` or a mini-program Service thread (only accepting manual `applyScene` calls in smoke tests), while `@tiny-devkit/devtool-web` remained coupled to `@tiny-devkit/web-sdk` browser iframes. Mixed `WebView <-> Skyline` navigation stacks, shared `App()` state, and Skyline touch/scroll/input/Sliver callbacks back to Service could not run end-to-end.
2. **Native `WebContentsView` z-order occlusion on WebView pages**: attaching mini-program WebView pages as top-level `WebContentsView` children of `BrowserWindow.contentView` placed native views above the entire HTML DOM, occluding custom-navigation status bars, the WeChat capsule menu, action/share sheets, build-error overlays, and WXML box-model highlight overlays, while ignoring CSS `transform: scale(...)` and rounded screen masks.
3. **Thread mismatch and polling overhead on Skyline**:
   - `tiny_skyline_worklet_register_eval_callback` executes synchronously on Flutter's `io.flutter.ui` thread, whereas `DesktopWorkletVmEvaluator` (`node:vm`) lived on Node's main thread inside `utilityProcess` and was never wired to the C FFI callback.
   - `skyline-worker.ts` polled the shared-memory header via `setInterval(..., 16)` even when idle, and `preload.cjs` executed synchronous `fs.openSync` / `fs.closeSync` on every rendered frame while duplicating `src/preload/index.ts`.
   - `DesktopCompilerService` ran full `compileMiniProgram` rebuilds instead of `@tiny-devkit/compiler`'s `createIncrementalCompiler` three-tier state-preserving HMR.
4. **Lack of real V8 debugging and mini-program semantic panels**: developers lacked real Chromium V8 breakpoints/SourceMaps/REPL (`Console`, `Sources`, `Memory`) alongside mini-program-specific `WXML + WXSS` dual-renderer picking/live style editing, live `AppData` mutation (`setData`), CORS-free `Network` inspection/mocking, persistent per-project `Storage`/`wxfile://`, `Trace`, and `Sensor` simulation.
5. **Missing Companion IDE workflow and automation**: no project launcher, `project.config.json` / `miniprogramRoot` support, custom compile conditions (`path + query + scene`), external editor (`Cursor` / `VS Code`) `file:line:col` jump, CLI/Agent automation endpoint, or zero-config macOS Flutter runtime discovery and `.app` packaging.

## Decision

We evolve `tiny-devkit/tiny-devtool` (`desktop/`, `embedder/`, `cli/`) into a **macOS-first Companion IDE** focused on high-fidelity dual-renderer simulation, real V8 + mini-program debugging, project lifecycle management, and programmatic CLI/Agent automation—without embedding a heavyweight code editor or modifying core engine purity (`tiny-devkit/tiny` stays 100% host-independent).

---

### 1. Multi-Window Companion IDE & Crash-Isolated Process Topology

1. **Window Model (`LauncherWindow` -> Multi-Window `WorkbenchWindow`)**:
   - `LauncherWindow` (`760×520`, macOS `hiddenInset` titlebar) manages recent projects, local folder import (`app.json`, `project.config.json`, `project.private.config.json`, `miniprogramRoot`, `condition.miniprogram.list`), project creation from templates (`WebView`, `Skyline`, `Hybrid`), workspace fixtures, and preferred external editor settings.
   - Opening a project spawns (or focuses) an independent `WorkbenchWindow` (`1440×920`) backed by an isolated `ProjectSession` in the Main process. Multiple projects run concurrently without port collisions.
   - Application branding derives from canonical `tiny/assets/logo.png` (1:1.57 dual-box ratio): the macOS Dock icon (`desktop/assets/icon.png`) uses a `1024×1024` Apple HIG grid (`824×824` squircle with `100 px` transparent padding) and toolbar/favicon marks use exact-proportion SVG (`favicon.svg` / `logo.svg`).
2. **Zero Native Addons in Electron Main Process**:
   - `ProjectSession` runs Rust `HostCore` via `@tiny-devkit/host-core-wasm` (`WasmHostCore`).
   - All native C/Rust/Flutter code (`@tiny-devkit/desktop-skyline-embedder`, `FlutterEmbedder.framework`, `JavaScriptCore.framework`) executes strictly inside each project's isolated Electron `utilityProcess`. A native crash in Skyline or Flutter never brings down the Electron Main process or sibling project windows.
3. **Partitioned Custom Protocol `tinyapp://app/...`**:
   - Registered on each project's dedicated Chromium session partition (`persist:tiny-project-<hash>`) via `session.protocol.handle('tinyapp', ...)` to serve compiled artifacts, `.map` SourceMaps, `.fpcssb` binary stylesheets, project assets, host runtime bundles (`service.html`, `service-engine.js`, `render.html`), and virtual sandbox files (`wxfile://usr`, `wxfile://tmp`) with zero local HTTP port allocation and full per-project storage/cookie isolation.
   - Standalone Web DevTools (`tiny-devtool/web`) remains a pure browser static build for `tiny-website` and browser `tiny dev`; `desktop/` builds its own native Electron React workbench without iframe nesting.

---

### 2. Unified `@tiny-devkit/host-native` Hybrid Runtime

Desktop aligns 1:1 with `tiny-ios` and `tiny-android` by consuming `@tiny-devkit/host-native` (ADR-0038):

1. **Hidden Service `WebContents` (Plan A)**:
   - Each `ProjectSession` owns a hidden offscreen `WebContents` on the project's `persist:tiny-project-<hash>` partition loading `tinyapp://app/__host__/service.html` + `@tiny-devkit/host-native/service` (`createNativeHostViteConfig`).
   - User `service.js` executes with preserved `sourceURL` / `sourceMappingURL` over `tinyapp://`, enabling native V8 SourceMap resolution of original `.ts`/`.js` files.
   - **Zero-jank synchronous host bridge (`__tinySyncHostCall`)**: `service-preload` serves `system.info` and `system.menuButton` from a live Main-pushed memory snapshot (0 ms IPC), while routing `storage.*Sync` and `fs.*Sync` through `ipcRenderer.sendSync` against Main's in-memory project cache and sandboxed virtual FS.
2. **DOM Guest `<webview>` Page Pool (WebView Renderer)**:
   - Replaces top-level `DesktopWebViewManager` (`WebContentsView`). Each WebView page mounts as a `<webview>` GuestView DOM element inside `SimulatorStage` (`will-attach-webview` locked to `tinyapp://`, `contextIsolation: true`, `nodeIntegration: false`).
   - Loads `@tiny-devkit/host-native/webview` (`mountNativeWebViewPage({ supportPrewarm: true })`) with a 1-slot prewarmed `<webview>` (`?prewarm=1`).
   - Because `<webview>` participates in the Workbench DOM compositor, `SimulatorStage`'s CSS `transform: scale(...)`, rounded bezel clipping, custom-navigation status bar/capsule, share/WeUI wheel picker sheets, GPU Cupertino push/pop page transitions (`DesktopSimulatorPane`), and the unified WXML box-model highlight overlay composite naturally above WebView pages.
   - Desktop WebView guest interaction (`host-runtime/src/web/render.ts`) disables accidental browser text selection by default (respecting inputs and explicit selectable text), adds mouse-hold drag scrolling with exponential-decay inertial fling across Shadow DOM `<tiny-scroll-view>` and page roots, yields downward pulls at `scrollTop === 0` to pull-down refresh, and suppresses post-drag accidental clicks.
3. **Skyline `utilityProcess`, Direct Binary Channel & Hardware Canvas Overlay**:
   - Main creates a `MessageChannelMain` pair linking `service-preload` directly to the project's Skyline `utilityProcess` so `SkylineNativeBackend.applyOperationsBinary` streams raw `TSNO` `Uint8Array` batches without Base64 encoding or Main-process relay.
   - `utilityProcess` implements the complete Skyline render surface contract (`runtime.hello`/`ready`, `runtime.bootstrap`, `tree.flow` with `.fpcssb` bincode loading, `tree.patch`, `tree.animate`, `tree.measure`, `tree.inspectTree`, `SetPageProps` `0x53`, `SetInspectorHighlight` `0x50`) plus `SkylineTouchGestureController` and `SkylineEventTranslator` pumping touch, tap, longpress, gesture, scroll, Sliver lazy mount/unmount, input focus/blur/value, refresher, and page events back to `HostCore`.
   - Local project images resolve via `TINY_SKYLINE_APP_ROOT` / launch query params in `SkylineEngineApp`, and `SkylineCanvasOverlay` replays Skyline Canvas 2D / WebGL 1.0 commands on synchronized HTML `<canvas>` layers aligned to `SkylineCustomPageRoute`'s 300 ms push transition so overlays never flash ahead of incoming pages.
4. **macOS `JavaScriptCore.framework` UI-Thread Worklets & Zero-Syscall `"TSFM"` Frames**:
   - On macOS, `embedder` links system `JavaScriptCore.framework` and registers `tiny_skyline_worklet_register_eval_callback` on each Skyline window, executing UI-thread Worklets synchronously on Flutter's `io.flutter.ui` thread in ~5 µs with zero cross-thread locks and full parity with `tiny-ios`.
   - `embedder/build-addon.mjs` compiles with Cargo `--release` by default (opt-in `--debug`) and signs the `.node` binary ad-hoc on Apple Silicon.
   - `SharedFrameWriter` writes directly into POSIX `mmap(MAP_SHARED)` `"TSFM"` buffers (single-copy, `Release` fence, zero per-frame `seek`/`write` syscalls) and notifies `napi_threadsafe_function` immediately on present; `PersistentShmFrameReader` returns exact-frame-sized slices and `SkylineWebGLSurface` coalesces frame uploads, `wheel`, and drag `pointermove` per `requestAnimationFrame` while dropping idle hover IPC.

---

### 3. Dual-Track Unified Debugger Dock

The Workbench Debugger Dock presents a single unified tab strip combining **Embedded Chromium DevTools** and **Mini-Program Semantic React Panels**:

1. **Embedded Chromium DevTools (`Console` / `Sources` / `Memory`)**:
   - Backed by a managed `WebContentsView` attached via `targetWebContents.setDevToolsWebContents(devtoolsView.webContents)` (defaulting to the Service `WebContents`, switchable to any active WebView page `WebContents`, with 1-click Undock to a standalone window).
   - Shown and positioned via `ResizeObserver` strictly when `Console`, `Sources`, or `Memory` is selected; hidden (`setVisible(false)`, kept warm) when any Mini-Program React tab is active so React popovers and overlays never collide with native view z-order.
   - Attaches `serviceWebContents.debugger` (`Debugger.enable`) to mirror `Debugger.paused` / `Debugger.resumed` into a Simulator stage pause banner (`Resume` / `Step Over`) and auto-focus `Sources`.
2. **Mini-Program Semantic Panels (React)**:
   - **`WXML + WXSS`**: projects the authoritative component tree across both WebView and Skyline with a clean initial state (no auto-selected `<page>` on project load; selection/highlight resets on page change), supports unified top-level box-model highlight strictly during hover or `⌖` click-to-pick (`elementFromPoint` on WebView, `tiny_skyline_page_hit_test_json` on Skyline), displays matched/computed WXSS styles (`getComputedStyle` / `tiny_skyline_page_get_computed_style_json`) with live inline style overrides, exposes `$0` in Service `Console`, and links components to external editors.
   - **`AppData`**: inspects active Page and selected component `data` trees with live JSON edit -> `setData` mutation.
   - **`Network`**: Main-process CORS-free proxy for `wx.request`, `wx.uploadFile`, `wx.downloadFile`, and `wx.connectSocket`, capturing headers/payloads/responses/timings with `urlCheck` domain validation toggle, network throttling (`wifi`/`4g`/`3g`/`offline`), and mock rules.
   - **`Storage`**: visualizes and edits per-project persistent `wx.*Storage` (`storage.json`) and `wxfile://` virtual filesystem entries.
   - **`Trace`**: controls `HostCore` 5-lane Perfetto recording (ingesting Service, HostCore, WebView, and `tiny_skyline_trace_drain_json` spans), persists `.perfetto.json` files to `<project>/.tiny-traces/`, and renders phase/lane summaries.
   - **`Sensor`**: controls simulated geolocation, accelerometer/compass, dark/light theme (`wx.onThemeChange`), network status, and soft-keyboard height.

---

### 4. Incremental HMR, Companion Editor Bridge, CLI Automation & Packaging

- **Incremental HMR & Compile Modes**: `ProjectSession` uses `createIncrementalCompiler` (`@tiny-devkit/compiler`) for L1 style / L2 template / L3 script state-preserving HMR, supports WeChat-style custom compile modes (`path`, `query`, `scene`), and starts `@tiny-devkit/cli`'s LAN QR endpoint on demand for `Tiny Explorer` device preview.
- **External Editor Bridge**: 1-click launch of `Cursor`, `VS Code`, `Zed`, or `WebStorm` at exact `file:line:col` from toolbar, diagnostics, and WXML component headers.
- **CLI & AI Agent Automation Port**: running Desktop IDE writes `~/.tiny-devtool/desktop.json` (`{ pid, port, token }`) exposing local HTTP/JSON RPC (`status`, `open`, `reload`, `navigate`, `back`, `screenshot`, `wxml`, `appdata`, `console`, `network`, `storage`, `tap`, `input`), wired to `tiny open [dir]` and `tiny ide <subcommand>` in `@tiny-devkit/cli`.
- **Zero-Config macOS Skyline Packaging**: `tiny-devtool` discovers/stages `FlutterEmbedder.framework`, `icudtl.dat`, `skyline-flutter` `flutter_assets`, and `tiny_desktop_skyline_embedder.node` automatically in workspace dev and bundles them into `extraResources` via `electron-builder` for standalone `Tiny DevTools.app` distribution.

---

## Retirement (No Fallbacks)

Per repository policy (`AGENTS.md`), superseded paths are removed outright:

1. Delete duplicate root `tiny-devtool/desktop/preload.cjs` in favor of compiled TypeScript preloads (`workbench`, `service`, `webview-render`).
2. Delete `tiny-devtool/desktop/src/utility/worklet-vm.ts` in favor of macOS `JavaScriptCore.framework` FFI inside `embedder`.
3. Delete `tiny-devtool/desktop/src/main/webview-manager.ts` (`WebContentsView` mini-program page host) in favor of DOM Guest `<webview>` page pooling.
4. Delete full-rebuild `tiny-devtool/desktop/src/main/compiler-service.ts` in favor of `createIncrementalCompiler` inside `ProjectSession`.
5. Remove `web/` iframe embedding from `tiny-devtool/desktop/src/renderer/bootstrap.ts`.

## Consequences

- **Positive**:
  - Desktop runs the exact same `@tiny-devkit/host-native` + `HostCore` + `skyline-core` + `skyline-flutter` + `JavaScriptCore` Worklet stack as iOS/Android while adding full Chromium V8 `Sources`/`Console`/`Memory` debugging and unified WebView/Skyline `WXML` inspection.
  - Native C/Rust/Flutter faults are isolated inside per-project `utilityProcess` workers; Main process stays 100% JS/WASM.
  - CLI/Agent automation turns Desktop DevTools into an end-to-end programmable verification oracle for both developers and AI agents.
- **Trade-offs**:
  - Phase 1–4 targets macOS (`JavaScriptCore.framework` + `FlutterEmbedder.framework`); future Windows/Linux ports only need a QuickJS/V8 C Worklet shim in `embedder` and platform `flutter_engine` binaries without changing the Electron host architecture.
