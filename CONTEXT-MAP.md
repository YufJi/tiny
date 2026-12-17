# Context Map

Each package is a bounded context. Read only the contexts relevant to the current task; package-level `CONTEXT.md` files are created lazily by `/domain-modeling`.

| Context | Path | Scope |
| --- | --- | --- |
| Bridge | `packages/bridge` | Versioned runtime protocol, transport, batching, and diagnostics boundary |
| CLI | `tools/cli` | Active glass-easel compiler and runtime manifest producer |
| Manifest | `packages/manifest` | Artifact/manifest contract shared by compiler and runtime |
| Devtool | `apps/devtool` | Runtime debugger UI and host orchestration |
| Runtime | `packages/runtime` | Host-independent runtime core: service logic tree, render tree protocol, host orchestration |
| WeChat API Table | `packages/api` | WeChat-compatible `wx.*` implementation over the runtime's `ServiceApiContext`; injected by hosts |
| Stylesheet Compiler | `packages/stylesheet-compiler` | Stylesheet compilation and scoping |
| Template Compiler | `packages/template-compiler` | Template compilation |
| Test Host | `tests/host` | Standalone Vite host for test apps and acceptance |
| Test Apps | `tests/apps` | Mini-program fixtures used by acceptance |
| Web Host | `hosts/web` | iframe/MessageChannel/DOM canvas and DOM render tree host adapters |
| Web Components | `hosts/web-components` | Web/DOM implementations of mini-program built-in tags used by the render tree |
| Web SDK | `sdks/web` | Public Web embedding facade: program lifecycle, default host API handlers, artifact loading, capabilities and embedded runtime threads |
| iOS SDK | `ios/TinyKit` | Embeddable Swift Package: `TinyProgram`/`TinyProgramView`, HostCore runtime, JSCore service, per-page WKWebView render surfaces, default native chrome |
| iOS App | `ios/TinyHost` | Sample SwiftUI app, Xcode project, launcher/registry, build and simulator scripts |
| iOS Host Package | `hosts/ios` | One Vite package: `src/service` engine + `src/web` native render entry |
| Native HostCore | `native/host-core` | Shared Rust host semantics (ADR-0009): bridge, page stack, routing; Android deferred |
| Website | `website` | React + Vite site shell; page content lives in `docs/site` |
