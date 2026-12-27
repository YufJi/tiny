# WeChat API Context (`@tiny-devkit/api`)

Host-independent implementation of the WeChat 3.17.5 `wx.*` surface and `wx.worklet` reactive animation runtime.

## Key Contracts

- `src/context.ts`: `ApiContext`, `HostApiHandlers`, `SystemInfo`, `StorageValues`, and re-exported `NativeWorkletHost` (canonical contract in `@tiny-devkit/manifest`).
- `src/worklet/`: modular Worklet API (`reactive.ts`, `easing.ts`, `animations.ts`, `js-driver.ts`, `index.ts`). Uses `@tiny-devkit/manifest` branded Worklet symbols and forwards easing hints to native Rust physics drivers while keeping JS fallback parity (`reverse` repeat, derived subscriber notification).

## Boundary

- `@tiny-devkit/api` must never import `@tiny-devkit/runtime` (enforced by `pnpm check:runtime-layers`).
- Hosts compose `ApiContext` and inject the built API table into `ServiceThreadOptions.apiHost`.
