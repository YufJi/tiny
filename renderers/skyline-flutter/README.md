# skyline_flutter — Tiny Skyline 的跨端 Flutter 渲染层

本目录是 **平台无关** 的 Dart/Flutter 持久化 `RenderObject` 渲染层（[ADR-0036](../../docs/adr/0036-skyline-render-object-and-ffi.md)）。
iOS（`tiny-devkit/tiny-ios` 的 `TinyKit`）、Android 与桌面端 Electron Headless Flutter Embedder（`tiny-devkit/tiny-devtool` 的 `embedder/`）复用同一份 Dart AOT 模块与同一套纯 C ABI（`native/skyline-ffi`）。

## 模块结构

- `lib/core/render_op.dart` — 紧凑 little-endian 二进制 `RenderOp` v1 编解码器（`"TSRO"`，与 Rust `native/skyline-core/src/render_op.rs` 逐字节对齐）。
- `lib/core/ffi_bindings.dart` — 零外部依赖的 `dart:ffi` 双向绑定（`TinySkylineFfi`、`SkylineDartFfiTableStruct`、`NativeCallable.isolateLocal`）。
- `lib/core/node_registry.dart` — `u32 NodeId` O(1) 持久化节点池，增量消费 `RenderOp` 直接驱动 Flutter `RenderObject` 树。
- `lib/rendering/render_skyline_box.dart` — 持久化 `RenderSkylineBox` 与 `RenderSkylineRootBox`：CSS 背景/渐变/边框/圆角/阴影/裁剪/z-index/`OpacityLayer`/`TransformLayer`/SVG data-URI，并在 `performLayout()` 中通过 FFI 驱动 Rust `float-pigment-forest`。
- `lib/rendering/render_skyline_text.dart` — 统一基于 `ui.ParagraphBuilder` 的测字与绘制缓存（消除 CoreText 与 Skia 折行漂移）。
- `lib/rendering/render_skyline_image.dart` — 13 种 WeChat `<image mode>` 裁切、异步本地/网络解码缓存与内联 SVG 矢量绘制。
- `lib/input/skyline_input.dart` — 聚焦时在精确节点矩形上挂载 Flutter `EditableText` 接入原生键盘与 IME。
- `lib/inspector/dom_highlighter.dart` — DevTools WXML 元素高亮浮层与尺寸标签。
- `lib/skyline_live.dart` / `lib/main.dart` — `skylineLiveMain` 入口与 `SkylineEngineApp`。

## 宿主协议（纯 C ABI + `dart:ffi`）

彻底取代早期 DisplayList JSON + `MethodChannel('tiny.skyline.live')`：

1. 宿主通过 `native/skyline-ffi` 创建窗口与页面（`tiny_skyline_window_create` / `tiny_skyline_page_create`），并注入样式（`.fpcssb` bincode 或源码）和树操作。
2. Dart 侧启动后通过 `DynamicLibrary.process()`（移动端）或 `DynamicLibrary.open(...)`（桌面端）向 Rust 注册 `SkylineDartFfiTable`。
3. Flutter VSync `BeginFrame` 调 `tiny_skyline_begin_frame`：Rust 同步提交增量二进制 `RenderOp` 与 `@keyframes` 动画快路径更新。
4. Flutter `performLayout()` 调 `tiny_skyline_calculate_layout`：Rust `float-pigment-forest` 同步回调 Dart `measure_text`（`ui.ParagraphBuilder`）返回精确排版宽高。
5. 指针、滚动、输入与图片尺寸事件经 `tiny_skyline_dispatch_event` / `tiny_skyline_page_scroll_node_to` / `tiny_skyline_page_set_image_metrics` 回传宿主。

## 测试

```bash
flutter test
flutter analyze
```
