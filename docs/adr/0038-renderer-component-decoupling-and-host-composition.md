# ADR-0038: Renderer/Component Decoupling and Standalone Host Composition Layer (`tiny-host`)

## Status

Accepted — Active. Extends [ADR-0012](./0012-host-owned-connections.md) and [ADR-0035](./0035-service-owned-wxml-tree.md).

## Context

After splitting hosts into sibling repositories (`tiny-web`, `tiny-ios`, `tiny-android`), three structural issues accumulated:

1. **Duplicated native host glue**: `tiny-ios/host` and `tiny-android/host` duplicated ~4,400 lines of identical service shims, transport, Remote Canvas 2D / WebGL 1.0 command recording & replay, Skyline bridging, and WebView mount glue, plus fragile Vite CJS path regexes pointing into `tiny/`.
2. **Asymmetric WebView renderer coupling**: On Skyline, the render engine (`native/skyline-core` + `renderers/skyline-flutter`) is strictly decoupled from `@tiny-devkit/components-skyline` via `BuiltinComponentProvider` injected by the host. On WebView, however, the DOM render tree lived inside `@tiny-devkit/host-web` and directly imported `@tiny-devkit/components-web` and `@tiny-devkit/api`, forcing mobile hosts to depend on `@tiny-devkit/host-web` and preventing the DOM renderer from standing alone.
3. **Unconverged host composition**: Service bootstrap (`BridgeConnection`, `GlobalEventHub`, `ApiContext`, `createApiHost`, `bootServiceThread`) and WebView bootstrap (`createGlassRenderEntry`, `bootTreeThread`, page lifecycle, navigation bar bridge) were hand-assembled separately in Web and native hosts.

## Decision

Establish a strict three-tier boundary across repositories:

1. **Core engine (`tiny-devkit/tiny` — 15 publishable core packages, 100% host-independent)**:
   - Extract the shared DOM `TreeRenderer` (`createGlassRenderTree`, `createGlassRenderEntry`, `NodeOperationMirror`, `event-compositor`, `component-commands`, `host-events`, `page-lifecycle`) into `@tiny-devkit/renderer-webview` (`renderers/webview`).
   - Decouple `@tiny-devkit/renderer-webview` from concrete UI component libraries via `WebViewBuiltinComponentProvider` (mirroring Skyline's `BuiltinComponentProvider`). `@tiny-devkit/components-web` exports `createWebBuiltinComponentProvider()` and owns built-in component integration tests.
   - Move pure `animationToStyle` + animation types into `@tiny-devkit/manifest` (re-exported by `@tiny-devkit/api`) and `answerSyncFrame` into `@tiny-devkit/bridge`, removing `@tiny-devkit/api` from `@tiny-devkit/renderer-webview`.
   - Enforce in `scripts/checks/check-core-boundaries.mjs` that:
     - `renderers/webview` never imports or depends on `@tiny-devkit/components-web`, `@tiny-devkit/components-skyline`, or `@tiny-devkit/api`;
     - `tiny-devkit/tiny` never depends on `@tiny-devkit/host-kit` or `@tiny-devkit/host-native` and contains no `host-native/` directory.

2. **Host composition layer (`tiny-devkit/tiny-host` — standalone repository)**:
   - `@tiny-devkit/host-kit`: Single platform-neutral composition layer across **all** hosts:
     - `./service` (`bootHostService`): standard `bridge` + `api` + `runtime` + `GlobalEventHub` + Canvas hook assembly, compiled with `tsconfig.service.json` (`lib: ["ESNext"]`, `types: []`, zero DOM types).
     - `./webview` (`createWebViewRenderEntry`, `createWebViewRenderTree`, `bootHostWebView`): the **sole** composition point combining `@tiny-devkit/renderer-webview` + `@tiny-devkit/components-web` + `bootTreeThread` + page lifecycle & navigation bar bridges.
   - `@tiny-devkit/host-native`: Built on `@tiny-devkit/host-kit` for headless mobile JS engines (JSCore / V8) + native WebViews + Skyline:
     - `./service` (`startNativeService`, shims, transport, Remote Canvas 2D / WebGL 1.0, Skyline bridge + `@tiny-devkit/components-skyline`).
     - `./webview` (`mountNativeWebViewPage`, Remote Canvas 2D / WebGL 1.0 replay, prewarm pooling).
     - `./vite` (`createNativeHostViteConfig`): shared dual-mode (`service` / `web`) Vite preset.
   - Enforce compile-time (per-realm tsconfigs) and static (`scripts/check-host-boundaries.mjs`) service/webview realm isolation inside `tiny-host`.

3. **Platform hosts (`tiny-web`, `tiny-ios`, `tiny-android`, future platforms)**:
   - `tiny-web/host` retains browser platform implementations (`WasmBrowserHost`, `MessagePort`, `OffscreenCanvas`, browser media/FS/sensors handlers) and delegates service/WebView bootstrap to `@tiny-devkit/host-kit`.
   - `tiny-ios/host` and `tiny-android/host` depend **only** on `@tiny-devkit/host-native` and keep only platform bridge wiring, capability declarations, and platform-specific polyfills (e.g. Android API 27 WebView polyfills).

## Consequences

- `renderers/` (`renderers/webview` and `renderers/skyline-flutter`) and `components/` (`components/behaviors`, `components/web`, `components/skyline`) are strictly peer layers with zero direct dependency from renderers to component libraries.
- `tiny-devkit/tiny` stays strictly host-independent while `tiny-devkit/tiny-host` provides one authoritative onboarding surface and Native Host Bridge Contract for existing and future platforms.
- Native host JS code in `tiny-ios/host` and `tiny-android/host` shrinks by ~9,000 lines of duplicated code with zero Vite internal path regexes in client repos.
- No legacy fallback paths or dual composition layers are retained.
