# ADR-0036: Skyline persistent RenderObject tree, binary RenderOp, and C FFI contract

## Status

Accepted — Phase 0 (contracts, binary `RenderOp` codec, `.fpcssb` bincode stylesheets,
and pure C ABI `native/skyline-ffi` + Dart `dart:ffi` binding) implemented; Phases 1–4
follow sequentially and delete superseded paths without fallbacks.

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
| Core engine | `native/skyline-core` | Platform-neutral ShadowTree (`u32` `NodeId`), `float-pigment-css` style engine (`.fpcssb` bincode + source), `float-pigment-forest` layout, CSS animations/pseudo-elements, Worklet reactive core, binary `RenderOp` codec |
| Pure C ABI | `native/skyline-ffi` | `extern "C"` ABI shared by Dart `dart:ffi` on iOS (`DynamicLibrary.process()`), Android, and Desktop (`DynamicLibrary.open(...)`). Owns the window/page registry and `SkylineDartFfiTable` dispatch. Separate from UniFFI `native/host-core-ffi` |
| Flutter renderer | `sdks/flutter/skyline_flutter` | Persistent `RenderObject` tree, `RenderOpDecoder`, `dart:ffi` bindings, `ui.ParagraphBuilder` unified text measurement/painting, Sliver family, `GestureArena` bridge, `PageStack`/`CustomRoute`/`Hero`, `SkylineInput`, `DomHighLighter` |
| Desktop embedder (Phase 4) | `native/desktop-skyline-embedder` + `apps/devtool-desktop` | Electron `utilityProcess` running service thread + `skyline-core` + upstream `libflutter_engine` (`flutter_embedder.h`) -> double-buffered shared memory -> WebGL `<canvas>` in Electron shell |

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
| Content | `0x30` | `SetTextContent` | `node_id: u32`, `text: str`, `font_size: f32`, `line_height: f32`, `font_weight: u16`, `font_style: u8`, `text_align: u8`, `flags: u8` (bit0=ellipsis, bit1=nowrap), `max_lines: u32` (`0`=unbounded), `rgba: [u8; 4]`, `font_family: str` |
| | `0x31` | `SetImageProps` | `node_id: u32`, `src: str`, `mode: u8` |
| | `0x32` | `SetInputProps` | `node_id: u32`, `value: str`, `placeholder: str`, `flags: u8` (bit0=multiline, bit1=password, bit2=disabled, bit3=focused), `max_length: i32`, `font_size: f32`, `rgba: [u8; 4]` |
| | `0x33` | `SetRichTextContent` | `node_id: u32`, `run_count: u16`, runs × (`text: str`, `rgba: [u8; 4]`, `font_size: f32`, `font_weight: u16`, `font_style: u8`, `font_family: str`), `line_height: f32`, `text_align: u8`, `flags: u8`, `max_lines: u32` |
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

### 5. Pre-compiled binary stylesheets (`.fpcssb`)

`native/skyline-core` exposes `compile_stylesheet_bincode(path, source)` using
`float-pigment-css`'s native `consistent-bincode` serializer and
`StyleEngine::append_style_sheet_bincode(...)` using `StyleSheetResource::add_bincode`.
`tools/cli` emits `.fpcssb` alongside Skyline artifacts so runtime startup skips CSS
tokenization and parsing.

### 6. Phased migration and mandatory cleanup (no fallbacks)

1. **Phase 0 (this ADR)**: freeze `RenderOp` v1 codec, `.fpcssb` bincode path,
   `native/skyline-ffi` C ABI, and Dart `RenderOpDecoder` + `dart:ffi` bindings verified
   against the live Rust dynamic library.
2. **Phase 1**: move `sdks/flutter/skyline_flutter` to persistent `RenderObject`s +
   `ui.ParagraphBuilder` unified measurement/paint; add `::before`/`::after`,
   `@keyframes`/`transition`, and SVG data-URI rasterization in `skyline-core`;
   **delete** `display_list.rs`, `flutter_sliver_scene_json()`,
   `skyline_display_list_painter.dart`, `MethodChannel('tiny.skyline.live')`,
   `SkylineCoreTextMeasurer`, and the transparent UIKit touch overlay.
3. **Phase 2**: full Sliver family (`list-builder`, `grid-view`, masonry, sticky,
   nested scroll, draggable sheet, swiper), `GestureArena` arbitration, and single
   `FlutterEngine` multi-page `PageStack` + `FlutterEngineGroup` mixed-stack routing on
   iOS (`CustomRoute`, `DismissiblePage`, `Hero`).
4. **Phase 3**: zero-JSON `SkylineNativeBackend` binding (JSCore C API on iOS, N-API on
   desktop), Worklet compiler transform in `tools/cli`, UI-thread Worklet engine
   (JSCore on iOS, `QuickJS-NG` on desktop/Android), and **delete** the service-thread
   `setTimeout` Worklet simulation core.
5. **Phase 4**: `native/desktop-skyline-embedder` (`flutter_embedder.h` headless
   offscreen rendering -> double-buffered shared memory) + `apps/devtool-desktop`
   (Electron shell sharing `apps/devtool` UI, `@tiny/devtool-simulator`, WebView
   `WebContentsView`, Skyline WebGL `<canvas>`, IME shim, and `DomHighLighter`).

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

- `native/Cargo.toml` gains `skyline-ffi` (pure C ABI crate).
- `sdks/flutter/skyline_flutter` gains `lib/core/render_op.dart` and
  `lib/core/ffi_bindings.dart`, tested directly against the compiled Rust dylib.
- `ios/TinyKit` and `pnpm accept:glass-easel` stay green during Phase 0; legacy
  DisplayList/MethodChannel paths are removed atomically in Phase 1.
