# Native Rust Workspace

Rust workspace for Tiny's platform-neutral native engines:

- **HostCore** ([ADR-0009](../docs/adr/0009-rust-host-core.md)): shared Bridge protocol, page stack, routing, and platform API orchestration used by Web and iOS hosts (and future Android hosts).
- **Skyline Core & FFI** ([ADR-0036](../docs/adr/0036-skyline-render-object-and-ffi.md)): pure Rust CSS resolution, `float-pigment-forest` layout, animations, Worklets, hit-testing, binary `RenderOp` v1 emission, and C ABI / compile-time `.fpcssb` WASM bindings.

## Crate layout

```text
native/host-core/         # rlib: BridgeConnection + HostCore state machine (no host/UI deps)
native/host-core-wasm/    # @tiny-devkit/host-core-wasm: wasm-bindgen ABI for browser hosts
native/host-core-ffi/     # UniFFI bindings for Swift (tiny-ios) and future Kotlin
native/skyline-core/      # Pure Rust Skyline engine (CSS, layout, animations, hit-test, RenderOp v1)
native/skyline-css-wasm/  # @tiny-devkit/skyline-css-wasm: compile-time .fpcssb WASM compiler
native/skyline-ffi/       # Pure C ABI (tiny_skyline_ffi.h) for Dart/Swift/desktop Flutter hosts
```

## HostCore

`HostCore` performs service bootstrap, creates and binds page render connections, sends `page.ready`, and parks/replays page tree events until each render surface is ready. Platform adapters receive these as actions. Navigation commands drive page creation, activation, and destroy actions through the service page stack. Host API calls are dispatched as `PlatformCall` actions and completed with `PlatformResult`.

- `host-core-wasm` exposes the event/action state machine to JavaScript as `WasmHostCore`; `@tiny-devkit/host-web` (`tiny-devkit/tiny-web`) adapts it to iframes, `MessageChannel`, and `OffscreenCanvas`.
- `host-core-ffi` exposes the same machine through UniFFI. In `tiny-devkit/tiny-ios`, `TINY_CORE_DIR=../tiny pnpm ios:host-core` builds the `aarch64-apple-ios-sim` / `aarch64-apple-ios` static libraries (configurable via `TINY_IOS_RUST_TARGETS`), packages `Vendor/TinyHostCoreFFI.xcframework`, and generates Swift bindings into `Sources/TinyKit/HostCoreGenerated/`.

No production JavaScript host remains in runtime or any host adapter; iOS, Web SDK, DevTools, and the test host are native/WASM only. Runtime unit tests keep a test-only in-memory adapter.

## Build & test

```bash
pnpm host-core:test          # cargo test --manifest-path native/Cargo.toml --workspace
pnpm host-core:wasm:build    # build @tiny-devkit/host-core-wasm (output in native/host-core-wasm/pkg/, gitignored)
pnpm skyline-css:wasm:build  # build @tiny-devkit/skyline-css-wasm (output in native/skyline-css-wasm/pkg/, gitignored)
pnpm check:skyline-layers    # verify Rust Skyline & Dart renderer module boundaries
```

The generated `native/*-wasm/pkg/` artifacts are gitignored and produced on demand by `pnpm build` or the WASM scripts above.
