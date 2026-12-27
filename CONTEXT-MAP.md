# Context Map

Each package is a bounded context. Read only the contexts relevant to the current task; package-level `CONTEXT.md` files are created lazily by `/domain-modeling`.

| Context | Path | Scope |
| --- | --- | --- |
| Bridge | `packages/bridge` | Versioned runtime protocol, transport, batching, and diagnostics boundary |
| Compiler | `packages/compiler` | Host-independent glass-easel project compiler and runtime manifest producer |
| CLI | `tools/cli` | Tiny CLI entrypoint and `tiny dev` local debugger server |
| Manifest | `packages/manifest` | Artifact/manifest contract shared by compiler and runtime |
| Devtool | `apps/devtool` | Runtime debugger UI and host orchestration |
| Runtime | `packages/runtime` | Host-independent runtime core: service logic tree, render tree protocol, host orchestration |
| WeChat API Table | `packages/api` | WeChat-compatible `wx.*` implementation over the runtime's `ServiceApiContext`; injected by hosts |
| Stylesheet Compiler | `packages/stylesheet-compiler` | Stylesheet compilation and scoping |
| Template Compiler | `packages/template-compiler` | Template compilation |
| Test Host | `tests/host` | Standalone Vite host for test apps and acceptance |
| Test Apps | `tests/apps` | Mini-program fixtures used by acceptance |
| Web Host | `hosts/web` | iframe/MessageChannel/DOM canvas and DOM render tree host adapters |
| Shared Behaviors | `components/behaviors` | Glass-easel behaviors shared by WebView and Skyline built-in components |
| Web Components | `components/web` | Web/DOM implementations of mini-program built-in tags used by the render tree |
| Skyline Components | `components/skyline` | Skyline built-in component definitions, UA styles, and Worklet event helpers for client hosts |
| Web SDK | `sdks/web` | Public Web embedding facade: program lifecycle, default host API handlers, artifact loading, capabilities and embedded runtime threads |
| Skyline Flutter Renderer | `renderers/skyline-flutter` | 6-layer Flutter Skyline renderer consuming binary `RenderOp` v1 batches via `dart:ffi` |
| Desktop Devtool | `apps/devtool-desktop` | Electron hybrid desktop DevTools hosting WebView and headless Skyline Flutter Embedder |
| iOS SDK | `ios/TinyKit` | Embeddable Swift Package: `TinyProgram`/`TinyProgramView`, HostCore runtime, JSCore service, WKWebView and Skyline Flutter render surfaces |
| iOS App | `ios/TinyHost` | Sample SwiftUI app, Xcode project, launcher/registry, build and simulator scripts |
| iOS Host Package | `hosts/ios` | One Vite package: `src/service` engine + `src/web` native render entry |
| Native HostCore | `native/host-core` | Shared Rust host semantics (ADR-0009): bridge, page stack, routing; Android deferred |
| Native Skyline Core | `native/skyline-core` | Pure Rust Skyline engine: CSS resolution, `float-pigment-forest` layout, animations, Worklets, hit-testing, and binary `RenderOp` v1 |
| Native Skyline CSS WASM | `native/skyline-css-wasm` | Pure WASM bindings for Skyline `.fpcssb` binary stylesheet compilation consumed by `@tiny-devkit/compiler` |
| Native Skyline FFI | `native/skyline-ffi` | Pure C ABI (`tiny_skyline_ffi.h`) bridging `tiny-skyline-core` to Dart, iOS Swift, and Desktop N-API |
| Desktop Skyline Embedder | `native/desktop-skyline-embedder` | Headless `flutter_embedder.h` host, ping-pong TSFM shared frame buffer, and zero-dep Node-API addon |
| Website | `website` | React + Vite site shell; page content lives in `docs/site` |
