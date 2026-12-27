# Native HostCore

Rust workspace for the platform-neutral Tiny host core. The architecture decision
is recorded in [`docs/adr/0009-rust-host-core.md`](../docs/adr/0009-rust-host-core.md).

The first target is the shared Bridge protocol used by the iOS host and the web
devtool. Android is deferred; its adapter will use the same FFI contract.

The protocol layer now includes the host-side `BridgeConnection` state machine
(handshake, call/control/reply, events and timeouts) plus a golden frame emitted
by the JavaScript `@tiny-devkit/bridge` implementation.

`HostCore` now performs service bootstrap, creates and binds a page render
connection, sends `page.ready`, and parks/replays page tree events until the
render surface is ready. Platform adapters receive these as actions. Navigation
commands drive page creation, activation and destroy actions through the service
page stack. Host API calls are dispatched as `PlatformCall` actions and completed
with `PlatformResult`; `system.info`, storage and navigation API requests are
replied back to the service.

`host-core-wasm` exposes the same event/action state machine to JavaScript with
`WasmHostCore`; `hosts/web/src/wasm-host.ts` is the browser adapter that owns
iframes, MessageChannel and OffscreenCanvas handoff. It is the only host used by
the devtool and by `tests/host`.

`host-core-ffi` exposes the same machine through UniFFI. Swift bindings are
generated into `ios/HostCoreGenerated` and linked into `TinyHost.app`; the
simulator gate runs a native HostCore handshake smoke. Device builds use
`aarch64-apple-ios`; `ios/scripts/build-host-core-ffi.mjs` accepts
`TINY_IOS_RUST_TARGETS` and keeps separate `Vendor/sim` and `Vendor/device`
static libraries.

```bash
cargo test --manifest-path native/Cargo.toml --workspace
cargo build --manifest-path native/host-core-wasm/Cargo.toml --target wasm32-unknown-unknown
pnpm --filter @tiny-devkit/host-core-wasm build   # generates committed wasm-bindgen bindings (requires wasm-pack)
pnpm host-core:wasm:build                             # root alias
pnpm host-core:wasm:dev                               # dev bindings
```

Crate layout:

```text
native/host-core/       # rlib, no WebKit/UIKit/JSCore/Android/browser deps
native/host-core-wasm/  # wasm-bindgen event/action bridge for the web devtool
native/host-core-ffi/   # UniFFI for Swift (and future Kotlin)
```

### Web devtool WASM mode

Generate the bindings once:

```bash
pnpm --filter @tiny-devkit/host-core-wasm build
```

The devtool always loads `@tiny-devkit/host-core-wasm`; the generated bindings and
wasm binary are committed under `native/host-core-wasm/pkg` and bundled by Vite.
Rebuild them with `pnpm --filter @tiny-devkit/host-core-wasm build` after changing Rust.
For unoptimized development bindings use `pnpm --filter @tiny-devkit/host-core-wasm dev`.
Run the normal gate:

```bash
pnpm accept:glass-easel
```

No production JavaScript host remains in runtime or any host adapter; iOS,
devtool and tests/host are native/wasm only. Runtime unit tests keep a
test-only in-memory adapter.
