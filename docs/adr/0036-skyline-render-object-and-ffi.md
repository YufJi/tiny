# ADR-0036: Skyline persistent RenderObject tree, binary RenderOp, and C FFI contract

## Status

Accepted and implemented (Phases 0–4 & P0/P1 complete) — Amended by [ADR-0037](./0037-perf-dx-pipeline-and-binary-protocol.md), [ADR-0039](./0039-desktop-companion-ide-and-hybrid-host.md), and the multi-repository split (`#68`).

> **Post-split & ADR-0037 updates:**
> - **Repository paths:** `sdks/flutter/skyline_flutter` → `renderers/skyline-flutter`; `native/desktop-skyline-embedder` → `tiny-devkit/tiny-devtool/embedder`; `apps/devtool-desktop` → `tiny-devkit/tiny-devtool/desktop`; `ios/TinyKit` → `tiny-devkit/tiny-ios`. `native/Cargo.toml` now holds the 6 core crates (`host-core`, `host-core-ffi`, `host-core-wasm`, `skyline-core`, `skyline-css-wasm`, `skyline-ffi`).
> - **`.fpcssb` compilation:** moved from `@tiny-devkit/desktop-skyline-embedder` to pure-WASM `@tiny-devkit/skyline-css-wasm` (`native/skyline-css-wasm`), invoked directly by `@tiny-devkit/compiler` (`packages/compiler/src/compiler/styles.ts`).
> - **`SkylineNativeBackend`:** upgraded by ADR-0037 Phase 2B from JS `NodeOperation[]` / `apply_ops_json` to zero-copy binary `TSNO` v1 (`applyOperationsBinary` → `tiny_skyline_page_apply_ops_binary`); `apply_ops_json` has been deleted.

Superseded DisplayList JSON, `MethodChannel`, CoreText text measurement, and transparent UIKit touch overlay paths have been deleted without fallbacks. P2 items (desktop GPU/Metal offscreen backend, Android host, cross-platform screenshot parity CI) remain open for follow-up.

## Context

Tiny's initial Skyline client pipeline on iOS runs:

```text
JS ComposedLogicBackendElement -> JSON NodeOperation -> HostCore Bridge ->
Swift SkylineRenderSurface -> Rust SkylinePage::flutter_sliver_scene_json() ->
MethodChannel("tiny.skyline.live") -> Dart CustomPaint + top-level SliverList
```

While this proved end-to-end Flutter rendering on iOS, it has six structural limits
compared with WeChat 3.17.5's Skyline engine (verified against WeChat DevTools
`skyline/1.4.23` and base library `3.17.5`):

1. **Per-frame whole-page DisplayList JSON**: every mutation re-serializes the whole
   page into JSON over `MethodChannel`, preventing Flutter `Layer` caching, incremental
   repaints, and lazy `list-builder` / `grid-builder` virtualization.
2. **Split text measurement and painting**: Rust measures text through CoreText while
   Flutter paints with Skia/Impeller `TextPainter`, causing single-line wrap drift and
   platform-specific layout divergence.
3. **One `FlutterEngine` per Skyline page**: memory grows linearly with stack depth
   and cross-page `<share-element>` (`Hero`) / gesture-driven `CustomRoute` transitions
   cannot operate across separate Flutter engines.
4. **Transparent UIKit touch overlay**: splitting hit-testing between UIKit and Flutter
   `CustomScrollView` cannot scale to nested scroll, horizontal `swiper`,
   `draggable-sheet`, and simultaneous/wait-for gesture arbitration.
5. **Service-thread `setTimeout` Worklet simulation**: `wx.worklet` animations stall
   whenever the JS logic thread is busy instead of executing on the UI thread at VSync.
6. **No desktop Skyline surface**: browser hosts intentionally omit Skyline, leaving
   desktop DevTools without a faithful Skyline renderer.

WeChat solves these with a five-layer architecture: single-thread `glass-easel`
Composed backend -> native JS binding -> C++/Rust ShadowTree + `float-pigment` ->
bidirectional C FFI table -> persistent Dart `RenderObject` tree (`package:skyline`) ->
customized Flutter Engine (and a headless Flutter Embedder + shared memory -> WebGL
canvas inside Electron DevTools).

Tiny adopts the same five-layer topology **without forking upstream Flutter Engine**.
Using Rust (`native/skyline-core`), a thin pure C ABI crate (`native/skyline-ffi`),
standard `dart:ffi`, persistent Flutter `RenderObject`s (`sdks/flutter/skyline_flutter`),
and Flutter's public `flutter_embedder.h` C API on desktop captures the architectural
gains while staying upgradeable on stock Flutter releases.

## Decision

### 1. Crate and module boundaries

| Layer | Path | Responsibility |
| --- | --- | --- |
| Core engine | `native/skyline-core` | Platform-neutral ShadowTree (`u32` `NodeId`), `float-pigment-css` style engine (`.fpcssb` bincode + source), `float-pigment-forest` layout, CSS `::before`/`::after`, `@keyframes` & implicit `transition`, `backdrop-filter`, UI-thread Worklet reactive/physics core (`ShareableValue`, `MapperRegistry`, sync UI events), binary `RenderOp` v1 codec |
| Pure C ABI | `native/skyline-ffi` | `extern "C"` ABI shared by Dart `dart:ffi` on iOS (`DynamicLibrary.process()`), Android, and Desktop (`DynamicLibrary.open(...)`). Owns window/page registry, thread-safe route command queue, `SkylineDartFfiTable` dispatch, and `tiny_skyline_worklet_*` ABI. Linked into `TinyHostCoreFFI.xcframework` with umbrella header export |
| Flutter renderer | `sdks/flutter/skyline_flutter` | Persistent `RenderSkylineBox` tree, `RenderOpDecoder`, `dart:ffi` bindings, `ui.ParagraphBuilder` unified text measurement/painting, general SVG data-URI painter, Sliver family (`list-builder` virtualizer, `swiper`, `draggable-sheet`, `Bouncing`/`Clamping` inertial scroll, page-level scroll, refresher, nested scroll handoff), `GestureArena` arbitrator, single-engine `SkylinePageStack` (`CustomRoute`/`DismissiblePage`/`Hero`), `BackdropFilterLayer`, `TextureLayer`, `<snapshot>` PNG export, `SkylineInput`, `DomHighLighter` |
| Desktop embedder & CLI addon | `native/desktop-skyline-embedder` (`@tiny-devkit/desktop-skyline-embedder`) + `apps/devtool-desktop` (`@tiny-devkit/devtool-desktop`) | Workspace package exporting zero-dependency Node-API v8 `.node` bindings (`pkg/tiny_desktop_skyline_embedder.node`) for `@tiny-devkit/cli` `.fpcssb` compilation and Electron `utilityProcess` (`flutter_embedder.h` headless offscreen -> double-buffered `"TSFM"` shared memory -> WebGL `<canvas>`, 1×1 IME shim, `node:vm` Worklet evaluator, hybrid `WebContentsView` + Skyline `DesktopHybridRuntimePort`) |

`packages/runtime` remains host-independent. In Phase 3 it exposes an optional
`SkylineNativeBackend` contract so native hosts bind `glass-easel` Composed mutations
directly to `skyline-core` without serializing JSON `nodeOps` through `HostCore`.
`HostCore` continues to own app lifecycle, mixed WebView/Skyline route arbitration,
tabBar state, `wx.*` platform calls, and diagnostics.

### 2. Compact integer identity (`NodeId`)

Every Skyline render node uses a compact `u32` `NodeId` (`0` is reserved as invalid /
null handle). JS bindings hold opaque integer handles; Rust stores nodes in indexed
tables; Dart stores `RenderObject`s in an indexed list (`List<SkylineNode?>`) for
O(1) lookup with zero per-op string hashing.

### 3. Binary `RenderOp` v1 wire format

All incremental tree, style, layout-metadata, route, and inspector updates from Rust
to Dart are packed into a single little-endian byte buffer per VSync commit, prefixed
by an 8-byte header:

```text
Header (8 bytes):
  magic:   [u8; 4] = b"TSRO"  (Tiny Skyline RenderOp)
  version: u16     = 1
  flags:   u16     = 0
  op_count: u32    (immediately follows header -> total prefix 12 bytes)

Strings:
  byte_len: u32, followed by UTF-8 bytes (no NUL terminator)
Color:
  [r: u8, g: u8, b: u8, a: u8]
```

Frozen v1 opcodes (`u8`):

| Range | Opcode | Name | Payload |
| --- | --- | --- | --- |
| Lifecycle | `0x01` | `CreateNode` | `node_id: u32`, `kind: u8` (`RenderNodeKind`) |
| | `0x02` | `DisposeNode` | `node_id: u32` |
| | `0x03` | `SetRoot` | `node_id: u32` |
| Tree | `0x10` | `AppendChild` | `parent: u32`, `child: u32` |
| | `0x11` | `InsertBefore` | `parent: u32`, `child: u32`, `before: u32` (`0` = append) |
| | `0x12` | `RemoveChild` | `parent: u32`, `child: u32` |
| | `0x13` | `MoveChild` | `parent: u32`, `child: u32`, `before: u32` |
| Visual / Fast-path | `0x20` | `MarkLayoutDirty` | `node_id: u32` |
| | `0x21` | `SetVisibility` | `node_id: u32`, `visible: u8`, `pointer_events: u8` |
| | `0x22` | `SetOpacity` | `node_id: u32`, `opacity: f32` |
| | `0x23` | `SetTransform` | `node_id: u32`, `matrix: [f32; 6]` (2D affine `[a,b,c,d,e,f]`) |
| | `0x24` | `SetBackgroundColor` | `node_id: u32`, `rgba: [u8; 4]` |
| | `0x25` | `SetBorderRadius` | `node_id: u32`, `radii: [f32; 4]` (`[tl, tr, br, bl]`) |
| | `0x26` | `SetBorders` | `node_id: u32`, 4 edges × (`width: f32`, `style: u8`, `rgba: [u8; 4]`) |
| | `0x27` | `SetClip` | `node_id: u32`, `clip_overflow: u8` |
| | `0x28` | `SetZIndex` | `node_id: u32`, `z_index: i32`, `has_z_index: u8` |
| | `0x29` | `SetLinearGradient` | `node_id: u32`, `angle_deg: f32`, `stop_count: u16`, stops × (`rgba: [u8; 4]`, `has_pos: u8`, `pos: f32`) |
| | `0x2A` | `SetBoxShadows` | `node_id: u32`, `count: u16`, shadows × (`inset: u8`, `ox: f32`, `oy: f32`, `blur: f32`, `spread: f32`, `rgba: [u8; 4]`) |
| | `0x2B` | `SetBackgroundImage` | `node_id: u32`, `url: str` (`data:image/svg+xml,...` or image path/URL) |
| | `0x2C` | `SetBackdropFilter` | `node_id: u32`, `blur_sigma: f32` |
| Content | `0x30` | `SetTextContent` | `node_id: u32`, `text: str`, `font_size: f32`, `line_height: f32`, `font_weight: u16`, `font_style: u8`, `text_align: u8`, `flags: u8` (bit0=ellipsis, bit1=nowrap, bits2..4=text_decoration), `max_lines: u32` (`0`=unbounded), `rgba: [u8; 4]`, `font_family: str`, `padding[4]: f32` (L/T/R/B) |
| | `0x31` | `SetImageProps` | `node_id: u32`, `src: str`, `mode: u8` |
| | `0x32` | `SetInputProps` | `node_id: u32`, `value: str`, `placeholder: str`, `flags: u8` (bit0=multiline, bit1=password, bit2=disabled, bit3=focused, bit4=autoHeight, bit5=adjustPosition), `input_type: u8`, `confirm_type: u8`, `max_length: i32`, `font_size: f32`, `line_height: f32`, `rgba: [u8; 4]`, `placeholder_rgba: [u8; 4]`, `padding[4]: f32` (L/T/R/B) |
| | `0x33` | `SetRichTextContent` | `node_id: u32`, `run_count: u16`, runs × (`text: str`, `rgba: [u8; 4]`, `font_size: f32`, `font_weight: u16`, `font_style: u8`, `font_family: str`, `text_decoration: u8`), `line_height: f32`, `text_align: u8`, `flags: u8`, `max_lines: u32`, `padding[4]: f32` (L/T/R/B) |
| Scroll / Sliver | `0x40` | `SetScrollProps` | `node_id: u32`, `flags: u8` (bit0=scrollX, bit1=scrollY, bit2=bounces, bit3=showScrollbar, bit4=refresherEnabled), `scroll_left: f32`, `scroll_top: f32`, `cache_extent: f32` |
| | `0x41` | `SetListBuilderProps` | `node_id: u32`, `child_count: u32`, `default_item_extent: f32` |
| | `0x42` | `SetGridProps` | `node_id: u32`, `grid_type: u8` (0=aligned, 1=masonry), `cross_axis_count: u32`, `main_axis_gap: f32`, `cross_axis_gap: f32` |
| | `0x43` | `SetStickyHeaderProps` | `node_id: u32`, `offset_top: f32`, `allow_overlapping: u8` |
| | `0x44` | `SetSwiperProps` | `node_id: u32`, `current: u32`, `flags: u8` (bit0=vertical, bit1=circular, bit2=autoplay, bit3=indicatorDots), `interval_ms: u32` |
| | `0x45` | `SetDraggableSheetProps` | `node_id: u32`, `initial_child_size: f32`, `min_child_size: f32`, `max_child_size: f32`, `snap: u8` |
| | `0x46` | `SetHeroProps` | `node_id: u32`, `tag: str` |
| Inspector / Special | `0x50` | `SetInspectorHighlight` | `node_id: u32`, `visible: u8` |
| | `0x51` | `TakeSnapshot` | `node_id: u32`, `request_id: u64` |
| | `0x52` | `SetTextureId` | `node_id: u32`, `texture_id: i64` |

`SetOpacity` and `SetTransform` are intentionally separate fast-path opcodes so CSS
animations and UI-thread Worklet mappers update Flutter `OpacityLayer` /
`TransformLayer` without marking layout dirty.

### 4. Bidirectional C ABI (`native/skyline-ffi`)

`SkylineDartFfiTable` is registered once per `SkylineWindow` from Dart's UI isolate
via `tiny_skyline_register_dart_table`:

```c
#define TINY_SKYLINE_FFI_ABI_VERSION 1u

typedef struct SkylineDartFfiTable {
  uint32_t abi_version;
  void (*apply_render_ops)(uint32_t window_id, uint32_t page_id,
                           const uint8_t* ptr, size_t len);
  void (*measure_text)(uint32_t window_id, uint32_t page_id, uint32_t node_id,
                       float max_width, float max_height,
                       float* out_width, float* out_height, float* out_baseline);
  void (*push_page_route)(uint32_t window_id, uint32_t page_id,
                          const uint8_t* config_ptr, size_t config_len);
  void (*pop_page_route)(uint32_t window_id, uint32_t delta, uint8_t animated);
  void (*set_inspector_highlight)(uint32_t window_id, uint32_t page_id,
                                  uint32_t node_id, uint8_t visible);
  void (*take_snapshot)(uint32_t window_id, uint32_t page_id,
                        uint32_t node_id, uint64_t request_id);
  void (*schedule_frame)(uint32_t window_id);
} SkylineDartFfiTable;
```

Key threading invariant: `tiny_skyline_begin_frame` and `tiny_skyline_calculate_layout`
are invoked strictly on the **Flutter UI thread** (the Dart isolate mutator thread).
Therefore `apply_render_ops` and `measure_text` execute synchronously on the same
thread with zero cross-thread locks, allowing `RenderSkylineBox.performLayout` to call
Rust `float-pigment-forest` and receive exact `ui.Paragraph` measurements inline.

Cross-thread safety rules (verified on iOS Simulator):

- `schedule_frame` **must** be registered with Dart `NativeCallable.listener` (never
  `isolateLocal`), because host/UIKit/JSCore threads call `schedule_frame_if_registered`
  after applying ops, resizing, or enqueuing route commands. It is the **only** Dart
  callback ever invoked from non-Flutter threads.
- `tiny_skyline_window_push_page_route` and `tiny_skyline_window_pop_page_route` never
  call `isolateLocal` Dart trampolines directly; they enqueue `PendingRouteCommand`s on
  `SkylineFfiWindow` and wake Dart via `schedule_frame`, draining inside
  `tiny_skyline_begin_frame` on the Flutter UI thread.
- `tiny_skyline_begin_frame` never advances `RenderCommitTracker` diffs while
  `dart_table` is unregistered, guaranteeing initial full-tree `CreateNode`/`SetRoot`
  ops are never lost during async Flutter engine startup.
- `tiny_skyline_unregister_dart_table` clears the window's table before Dart closes its
  `NativeCallable` handles on teardown.
- `tiny_skyline_page_set_scroll_top` syncs page-root scroll offset from Flutter back to
  Rust so `hit_test` and `measure` stay aligned after vertical page scrolling.

### 5. Pre-compiled binary stylesheets (`.fpcssb`)

`native/skyline-core` exposes `compile_stylesheet_bincode(path, source)` using
`float-pigment-css`'s native `consistent-bincode` serializer and
`StyleEngine::append_style_sheet_bincode(...)` using `StyleSheetResource::add_bincode`.
`@tiny-devkit/cli` consumes `@tiny-devkit/desktop-skyline-embedder` (via workspace package dependency,
never hardcoded cross-package paths) to emit `.fpcssb` files and record
`StyleArtifact.bincodeOutputPath` in `@tiny-devkit/manifest`; iOS `SkylineRenderSurface`
loads `.fpcssb` ahead of source WXSS when present.

### 6. Implementation status & remaining P2 work

#### Completed (Phases 0–4 & P0/P1)

- **Phase 0 — Wire & FFI contracts**: `"TSRO"` v1 binary `RenderOp` encoder/decoder
  (Rust + Dart golden byte-parity), `.fpcssb` bincode serialization, `native/skyline-ffi`
  pure C ABI, and zero-dependency `dart:ffi` bindings.
- **Phase 1 — Persistent `RenderObject` tree & legacy deletion**:
  - `RenderSkylineBox` + `RenderSkylineRootBox` + `SkylineNodeRegistry`, unified
    `ui.ParagraphBuilder` measurement/paint, `SkylineImageCache` (`tinyapp://`, local
    `appRoot`/`appId`, HTTP/S, base64, general SVG data-URI vector parser), CSS
    `::before`/`::after`, `@keyframes` (`steps(N)`, `cubic-bezier`, `infinite`,
    `forwards`), implicit `transition`, `backdrop-filter: blur(...)`, `SkylineInput`,
    and `DomHighLighter`.
  - Restored WeChat 3.17.5 pure `<slot/>` `<button>` template in `@tiny-devkit/components-skyline`
    using `button.wx-button-loading::before` SVG spinner + `@keyframes`.
  - **Deleted** `native/skyline-core/src/display_list.rs`, `flutter_sliver_scene_json()`,
    `sdks/flutter/skyline_flutter/lib/skyline_display_list_painter.dart`,
    `MethodChannel('tiny.skyline.live')`, UniFFI `RustSkylinePage` / `SkylineTextMeasurer`,
    `SkylineCoreTextMeasurer`, and transparent UIKit touch/`UITextField` overlays.
- **Phase 2 — Slivers, physics, gestures, single-engine multi-page routing & same-layer**:
  - `list-builder` / `grid-builder` lazy virtualizer wired end-to-end (Flutter `SkylineSliverVirtualizer` -> Rust `tiny_skyline_mount/unmount_sliver_child` -> iOS `SkylineRenderSurface` `slivermount`/`sliverunmount` & Desktop `drainSliverRequestsJson` -> `@tiny-devkit/components-skyline` `bind:itemmount`/`bind:itemunmount`), masonry `grid-view`, `sticky-header`,
    `swiper`, `draggable-sheet` (live visual `sheetTranslateY` + hit-test sync), `BouncingScrollSimulation`/`ClampingScrollSimulation`
    inertial scrolling (both `<scroll-view>` and page-root scrolling), pull-to-refresh
    `refresher` (`refresherrefresh`), nested scroll handoff, `<snapshot>` PNG export (`snapshotready`), `TextureLayer`
    (`SetTextureIdOp` + `tiny_skyline_page_set_texture_id` + iOS `SkylineRenderSurface.receiveCanvas` -> `CVPixelBuffer` -> `SkylineTextureHost`), and `SkylineGestureArbitrator` (axis lock, multi-pointer pinch `scale`, `double-tap`, `simultaneousHandlers`, dynamic `canEdgeSwipeBack`).
  - Single-engine `SkylinePageStack` (`CustomRoute`, `DismissiblePage` swipe-back, `Hero` with `_SkylineHeroVisualProxy` flight rendering)
    + iOS `SkylineEnginePool` (`FlutterEngineGroup` + shared `SkylineWindowSession` +
    `SkylineSessionHostView` viewport resize + `SkylineTextureHost` `FlutterTexture` &
    `SkylineMapPlatformViewFactory` `MKMapView`).
  - Dual-slice (`ios-arm64` + `ios-arm64-simulator`) `TinyHostCoreFFI.xcframework` and
    `Flutter` `.binaryTarget` in `ios/TinyKit/Package.swift` (single source of truth for
    both `TinyKitTests` and `TinyHost.app`).
- **Phase 3 — Zero-JSON `SkylineNativeBackend` & UI-thread Worklet engine**:
  - Host-independent `SkylineNativeBackend` wired into `@tiny-devkit/runtime`
    `bootServiceThread` / `ServiceRenderBridge` (bypassing JSON `nodeOps` patches on
    Skyline pages) and iOS JSCore (`ServiceEngine.swift` with pre-mount op queueing).
  - `native/skyline-core/src/worklet/` (`ShareableValue`, native VSync
    `Timing`/`Spring`/`Decay`/`Delay`/`Repeat`/`Sequence`, `MapperRegistry`, sync UI
    `worklet:onscrollupdate`/`worklet:ongesture` dispatch + C ABI `tiny_skyline_worklet_register/unregister_event_binding`), `NativeWorkletHost` in
    `@tiny-devkit/api`, `@tiny-devkit/components-skyline` `workletChange` + native element `onWorkletAttribute` (`R.wl`) event registration, iOS UI-thread `SkylineWorkletJSCoreEngine`, Android UI-thread `SkylineWorkletV8Engine` (`tiny_v8_worklet.cpp`, dedicated `v8::Isolate` + `v8::Locker` + pure C ABI trampoline `tiny_v8_worklet_eval_trampoline` with zero per-frame JNI overhead), and desktop `node:vm`
    Worklet evaluator (all supporting reactive `__tinySharedId` `.value` setter proxies returning `{ sharedUpdates }` and exact `pageId -> (windowId, numericPageId)` route resolution).
  - Compile-time `.fpcssb` emission integrated into `@tiny-devkit/cli` and `@tiny-devkit/manifest`.
- **Phase 4 — Desktop Electron DevTools & Headless Flutter Embedder**:
  - `@tiny-devkit/desktop-skyline-embedder` (`native/desktop-skyline-embedder`): official
    `flutter_embedder.h` dynamic loader (`kSoftware` offscreen -> 24-byte `"TSFM"`
    double-buffered ping-pong shared memory) + zero-dependency Node-API v8 `.node` addon.
  - `@tiny-devkit/devtool-desktop` (`apps/devtool-desktop`): Main process + `@tiny-devkit/cli`
    compiler/watcher + `DesktopWebViewManager` (`WebContentsView`) + `preload.cjs`
    V8-sandbox-safe `copyLatestFrame` returning `pixels: Uint8Array` across `contextBridge` + isolated Electron `utilityProcess` (`DesktopSkylineWorkerHost`) +
    `SkylineWebGLSurface` (`texImage2D`, pointer/wheel, 1×1 IME shim) + unified hybrid
    `DesktopHybridRuntimePort`.
  - Real Electron 45.8.2 + official macOS `FlutterEmbedder.framework` (`libflutter_engine`) end-to-end smoke verified (`pnpm desktop:skyline:smoke`, `.cache/desktop-skyline-smoke.png`).

#### Remaining P2 work

- Desktop hardware-accelerated offscreen rendering (`kMetal` / `IOSurface` on macOS,
  `kOpenGL` / ANGLE on Windows/Linux) and `electron-builder` packaging bundling
  upstream `libflutter_engine` + `skyline_flutter` assets.
- Android Kotlin `FlutterEngineGroup` host reusing `native/skyline-ffi` +
  `sdks/flutter/skyline_flutter`.
- Automated three-way screenshot parity CI (Desktop DevTools vs iOS Simulator vs WeChat
  3.17.5 oracle).

## Alternatives considered

### Fork Flutter Engine (WeChat's exact path)

Forking Flutter Engine to add `skyline_ext` C++ canvas/paragraph/image hooks gives the
last few percent of memory and latency optimization, but creates a permanent engine
build, patch-rebase, and multi-platform binary distribution burden disproportionate to
Tiny's team size. Standard `dart:ffi` + persistent `RenderObject`s + upstream
`flutter_embedder.h` captures the same architectural properties without a fork.

### Keep whole-page DisplayList JSON + `CustomPaint`

Simpler initially, but structurally unable to support lazy Sliver builders, unified
Skia/Impeller text measurement during CSS layout, layer-backed 120fps Worklet
animations, or multi-page shared-element transitions. Rejected.

### Use Flutter Web for desktop DevTools Skyline

Faster to prototype, but introduces a divergent web runtime (WASM/CanvasKit, no native
`dart:ffi` to Rust `skyline-core`, different font/IME/lifecycle semantics). Using
upstream `flutter_embedder.h` in an Electron `utilityProcess` executes the exact same
Rust + Dart AOT stack as mobile hosts.

## Consequences

- `native/Cargo.toml` hosts `skyline-ffi` (pure C ABI) and `desktop-skyline-embedder`
  (also registered as pnpm workspace package `@tiny-devkit/desktop-skyline-embedder`);
  `apps/devtool-desktop` is registered as `@tiny-devkit/devtool-desktop`.
- Cross-package relative path hardcoding is banned (`AGENTS.md`); consumers resolve
  native bindings strictly through workspace package exports (`@tiny-devkit/desktop-skyline-embedder`)
  or explicit environment variables.
- Verified end-to-end across all stacks:
  - Rust workspace (6 crates): `cargo test --workspace` — **65 passed, 0 failed** (including `SetTextureId`, Sliver drain, and UI-thread Worklet `onscrollupdate` -> `SharedValue` -> fast-path `SetTransform`).
  - Flutter (`sdks/flutter/skyline_flutter`): `TINY_SKYLINE_FFI_LIB=... flutter test` — **15 passed, 0 skipped, 0 failed** (including live arm64 `dart:ffi` `ffi_contract_test.dart`);
    `flutter analyze` — **No issues found**.
  - Desktop Electron + `FlutterEmbedder.framework` smoke (`pnpm desktop:skyline:smoke`): real Electron 45.8.2 `BrowserWindow` + `preload.cjs` + isolated `utilityProcess` + `tiny_desktop_skyline_embedder.node` + `FlutterEmbedder.framework` renders 750×1334 Retina RGBA8888 frames into `"TSFM"` shared memory -> `SkylineWebGLSurface`, passes pixel & `inspectPoint` verification, and saves `.cache/desktop-skyline-smoke.png`.
  - Full JS/TS monorepo unit tests (`pnpm test`) & purity/layer/fixture checks green.
  - iOS 27.0 Simulator (`TinySkyline13mini` & `iPhone 18 Pro`): `TinyKitTests` **8/8
    passed** (including live tap → `setData` → accordion expand → same-engine multi-page
    navigation → `back()`), plus `TinyHost.app` smoke & visual screenshot verification on
    `skyline-demo` and `skyline-wechat-demo` with all local `tinyapp://` images rendered.
