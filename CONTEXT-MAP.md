# Context Map

`tiny-devkit/tiny` is the host-independent core engine repository. Host adapters, developer tools, conformance fixtures, and the documentation site live in sibling repositories under `tiny-devkit`:

- `tiny-devkit/tiny-host`: standard host composition layer (`@tiny-devkit/host-kit`) and shared native-client host glue (`@tiny-devkit/host-native`)
- `tiny-devkit/tiny-web`: Web host (`@tiny-devkit/host-web`), Web SDK (`@tiny-devkit/web-sdk`), web embed example
- `tiny-devkit/tiny-ios`: `TinyKit` Swift Package, `TinyHost` app, `@tiny-devkit/host-ios`
- `tiny-devkit/tiny-android`: `TinyKit` Android Library (V8 11.0 + WebView + Flutter Skyline), `TinyHost` Compose app, `@tiny-devkit/host-android`
- `tiny-devkit/tiny-devtool`: CLI (`@tiny-devkit/cli`), Web DevTools, Electron Desktop DevTools, desktop Skyline embedder
- `tiny-devkit/tiny-tests`: conformance fixtures, browser acceptance harness, WeChat parity scripts
- `tiny-devkit/tiny-website`: documentation site and online playground

Each core package is a bounded context:

| Context | Path | Scope |
| --- | --- | --- |
| Bridge | `packages/bridge` | Versioned runtime protocol, transport, batching, and diagnostics boundary |
| Compiler | `packages/compiler` | Host-independent glass-easel project compiler and runtime manifest producer |
| CSS Units | `packages/css-units` | `rpx` and style unit helpers |
| Manifest | `packages/manifest` | Artifact/manifest contract shared by compiler and runtime |
| Runtime | `packages/runtime` | Host-independent runtime core: service logic tree, render tree protocol, host orchestration |
| WeChat API Table | `packages/api` | WeChat-compatible `wx.*` implementation over the runtime's `ServiceApiContext`; injected by hosts |
| Stylesheet Compiler | `packages/stylesheet-compiler` | Stylesheet compilation and scoping |
| Template Compiler | `packages/template-compiler` | Template compilation |
| WXS Runtime | `packages/wxs-runtime` | Host-independent WXS evaluation runtime |
| Shared Behaviors | `components/behaviors` | Glass-easel behaviors shared by WebView and Skyline built-in components |
| Web Components | `components/web` | Standard WebView/DOM implementations of mini-program built-in tags |
| Skyline Components | `components/skyline` | Skyline built-in component definitions, UA styles, and Worklet event helpers |
| WebView Renderer | `renderers/webview` | Component-agnostic DOM `TreeRenderer`, `NodeOperationMirror`, event compositor, host-event bus, and page lifecycle bridges (injected with `WebViewBuiltinComponentProvider` by host composition) |
| Skyline Flutter Renderer | `renderers/skyline-flutter` | Platform-independent 6-layer Flutter Skyline renderer consuming binary `RenderOp` v1 batches via `dart:ffi` |
| Native HostCore | `native/host-core` | Shared Rust host semantics (ADR-0009): bridge, page stack, routing |
| Native HostCore WASM | `native/host-core-wasm` | Thin `wasm-bindgen` ABI for `tiny-host-core` |
| Native HostCore FFI | `native/host-core-ffi` | Thin UniFFI bindings for `tiny-host-core` + `tiny-skyline-ffi` |
| Native Skyline Core | `native/skyline-core` | Pure Rust Skyline engine: CSS resolution, `float-pigment-forest` layout, animations, Worklets, hit-testing, binary `RenderOp` v1 |
| Native Skyline CSS WASM | `native/skyline-css-wasm` | Thin `wasm-bindgen` ABI for compile-time `.fpcssb` binary stylesheet compilation |
| Native Skyline FFI | `native/skyline-ffi` | Pure C ABI (`tiny_skyline_ffi.h`) bridging `tiny-skyline-core` to Dart, iOS Swift, Android JNI, and desktop hosts |
