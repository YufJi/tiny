# ADR-0037: Performance & DX Pipeline — Perfetto Tracing, Binary TSNO/Zero-Copy Bridge, Parallel Warmup, Component HMR, Tiny Explorer, and CDP

## Status

Accepted and implemented — Phases 1–4 merged to `main` across the `tiny-devkit` meta-workspace (`tiny` #69, `tiny-web` #1, `tiny-ios` #1, `tiny-devtool` #1), with real-device iPhone 14 Pro Max cold-start baseline recorded below.

Builds directly on ADR-0009 (Rust `HostCore`), ADR-0035 (service-owned WXML tree),
and ADR-0036 (Skyline persistent `RenderObject`, `"TSRO"` binary `RenderOp`,
`.fpcssb` binary stylesheets, and `SkylineNativeBackend`).

## Context

Tiny now has a clean, host-independent core engine aligned with WeChat 3.17.5
(`WebView + glass-easel` as the primary compatibility baseline, plus a Rust +
stock-Flutter Skyline renderer). However, comparing the end-to-end execution
pipeline and developer experience against modern dual-thread cross-platform
engines (such as ByteDance Lynx) exposes six structural gaps in the current
implementation:

1. **No unified cross-thread performance timeline**: `HostCore` already routes
   every `ServiceFrame`, `RenderFrame`, `PlatformCall`, and `Diagnostic`, yet
   performance investigation still relies on ad-hoc timestamps and logs rather
   than a correlated cross-thread flamegraph (`Service` / `HostCore` / `Render` /
   `Skyline` / `Flutter`) or standard Chrome DevTools Protocol (CDP) tooling.
2. **JSON serialization bottleneck on `NodeOperation` streams**:
   - While Skyline's downstream `skyline-core -> skyline-flutter` wire (`"TSRO"`)
     and compiled stylesheets (`.fpcssb`) are already binary, upstream tree
     mutations still serialize JS `NodeOperation` objects to JSON across the
     Bridge and through `HostCore`.
   - Web `MessagePortTransport` (`tiny-web/host/src/message-port-transport.ts`)
     uses structured cloning without `Transferable` `ArrayBuffer`s.
   - `HostCore` parses and re-serializes large `tree.flow` / `tree.patch` JSON
     payloads even though it only routes them.
3. **JSON-bound `SkylineNativeBackend` boundary**:
   - ADR-0036 Phase 3 established the `SkylineNativeBackend` seam
     (`packages/runtime/src/service/logic-tree/skyline-native-backend.ts`), but
     its `applyOperations` contract still accepts JS `NodeOperation[]` objects,
     `ComposedLogicBackendElement` still allocates string IDs and per-node JS
     maps/arrays, and `native/skyline-ffi/src/page_api.rs` only exposes
     `tiny_skyline_page_apply_ops_json`.
4. **Serial page-launch critical path**:
   - Navigating to a new page currently waits serially for `HostAction::CreatePage`
     -> fresh iframe/`WKWebView` creation & document boot -> `HostEvent::PageReady`
     -> deferred delivery of `tree.flow` stylesheets and `nodeOps`.
5. **Full-rebuild reload loop in DevTools**:
   - `@tiny-devkit/cli` (`tiny-devtool/cli/src/dev.ts`) runs
     `compileMiniProgram({ clean: true })` on every file change and notifies the
     client via one-way SSE to reload the entire app, discarding the page stack
     and component `data` state.
   - Because ADR-0035 guarantees that the service `glass-easel` `ComponentSpace`
     is the single authoritative WXML owner and render hosts are template-less,
     Tiny is structurally well positioned for true state-preserving component HMR.
6. **Bundle-baked `TinyHost` iOS workflow**:
   - `tiny-ios/TinyHost/AppRegistry.swift` only loads fixtures baked into the
     app bundle (`Generated/apps.json`), requiring `pnpm ios:assets` and an
     Xcode rebuild for every edit instead of instant QR-code live loading on
     device.

These six items share core infrastructure (unified tracing, one binary `NodeOp`
codec, and one bidirectional dev WebSocket channel) and must be designed and
delivered as one coherent pipeline rather than six disconnected point solutions.

## Decision

We adopt a four-phase architectural upgrade across the `tiny-devkit`
meta-workspace while preserving every existing core invariant:

- `@tiny-devkit/runtime`, `@tiny-devkit/bridge`, `@tiny-devkit/compiler`, and
  `native/host-core` remain strictly host-independent (`pnpm check:all`).
- ADR-0035 (service-owned authoritative WXML tree) and WeChat 3.17.5 semantics
  remain unchanged; performance gains never sacrifice WeChat compatibility.
- **No legacy fallbacks**: once a new binary or WebSocket protocol reaches
  parity and passes acceptance gates, the superseded JSON / SSE path is deleted.

---

### 1. HostCore-Anchored End-to-End Perfetto Tracing (Phase 1)

Observability lands first so Phases 2–4 are verified with before/after
cross-thread flamegraphs instead of intuition.

#### 1.1 Protocol trace context (`packages/bridge` & `native/host-core`)

Add an optional lightweight trace header to `ProtocolMessage`:

```ts
export type TraceContext = {
  /** Monotonic per-recording trace/flow identifier. */
  traceId: number
  /** Span ID emitted by the sender. */
  spanId: number
  /** Parent span ID when causally triggered by another message/event. */
  parentSpanId?: number
  /** Sender monotonic timestamp in microseconds (epoch-aligned on start). */
  tsUs: number
}
```

When tracing is disabled (the default in production), `trace` is omitted and
zero trace allocations occur.

#### 1.2 `HostCore` Trace RingBuffer & Span ingestion

Extend `native/host-core` with a toggleable bounded `TraceCollector`
(default capacity: 65,536 events, ring-overwrite when full):

- **New `HostCommand` variants**:
  - `StartTrace { categories?: Vec<String>, max_events?: usize }`
  - `StopTrace`
  - `ExportTrace` (returns Chrome Trace Event Format JSON via `CommandResult`)
- **New `HostEvent` variant**:
  - `TraceSpans { lane: TraceLane, spans: Vec<TraceSpan> }` for batched spans
    reported by Service, WebView Render, Skyline Rust (`native/skyline-core`),
    and Flutter Dart (`renderers/skyline-flutter`).
- **Standard lanes (`pid` / `tid`)**:
  - `service`: `setData`, `glass-easel` diff/update, WXS expression eval, `TSNO` encode
  - `host-core`: frame receive, routing, `CreatePage`/`ActivatePage`, `PlatformCall`
  - `render-webview`: `TSNO` decode, `applyNodeOperations`, DOM/rAF commit, `tree.ack`, event WXS
  - `skyline-core`: `apply_ops_binary`, `style_pass`, `layout_pass`, `render_commit` (`TSRO`)
  - `skyline-flutter`: `RenderOpDecoder`, `performLayout`, `paint`/raster commit
- **Cross-thread causal arrows**: `messageId` and `tree.ack` tokens emit Chrome
  Trace Flow events (`ph: "s"` / `"t"` / `"f"`), linking `setData` on `service`
  through `host-core` to the exact paint/ack frame on `render-webview` or
  `skyline-flutter`.
- **Export format**: standard Chrome Trace Event JSON (`{ traceEvents, metadata }`)
  directly inspectable in `ui.perfetto.dev` and Chrome DevTools Performance.

---

### 2. Unified Binary `TSNO` v1 Wire Format & Zero-Copy Bridge (Phase 2A)

#### 2.1 `TSNO` v1 wire specification (`packages/runtime` & `native/skyline-core`)

Introduce a single compact little-endian binary wire format for service-owned
`NodeOperation` batches, mirroring `"TSRO"` v1 from ADR-0036:

```text
Header (16 bytes):
  magic:            [u8; 4] = b"TSNO"  (Tiny Service NodeOp)
  version:          u16     = 1
  flags:            u16     = 0        (bit0 = composed/skyline mode)
  op_count:         u32
  string_table_off: u32                (byte offset to deduplicated UTF-8 string table)

Body (op_count records):
  opcode: u8, followed by fixed-width integer IDs (u32 NodeId) and u32 string-table indices

String Table (at string_table_off):
  string_count: u32
  entries:      [byte_len: u32, utf8_bytes: [u8; byte_len]]
```

Key design rules:

- **Compact integer identity (`u32 NodeId`)**: `0` is reserved as null/invalid.
  Service allocates monotonic `u32` IDs across both WebView Shadow and Skyline
  Composed modes, eliminating per-op string ID hashing on both sides.
- **Frozen v1 opcode groups** covering every `NodeOperation` variant in
  `packages/runtime/src/tree-protocol/node-ops.ts`:
  - `0x01–0x0F` Creation & root: `CreateElement`, `CreateText`, `CreateComponent`,
    `CreateVirtual`, `CreateFragment`, `SetRoot`, `SetComponentPath`, `Release`
  - `0x10–0x1F` Hierarchy: `AppendChild`, `InsertBefore`, `RemoveChild`,
    `ReplaceChild`, `SpliceChildren`
  - `0x20–0x2F` Attributes, text & styles: `SetAttribute` (typed value tag:
    null/bool/i32/f64/str/json), `RemoveAttribute`, `SetText`, `SetId`,
    `SetStyle`, `SetAnimatedStyle`, `ClearAnimatedStyle`, `SetStyleScope`,
    `AddClass`, `RemoveClass`, `SetClassAlias`, `SetDataset`
  - `0x30–0x3F` Slots & events: `SetSlot`, `SetSlotName`, `SetSlotElement`,
    `SetInheritSlots`, `SetListenerStats`, `AddWxsBinding`, `RemoveWxsBinding`,
    `SetModelBindingStat`
- **Cross-language golden parity**: TypeScript encoder/decoder
  (`packages/runtime`) and Rust decoder (`native/skyline-core`) share committed
  golden byte vectors in CI so both runtimes remain bit-exact.

#### 2.2 Zero-copy Bridge attachments (`packages/bridge`, `native/host-core`, `tiny-web`, `tiny-ios`)

- Extend `TransportFrame` in `@tiny-devkit/bridge` with optional binary
  attachments: `attachments?: Uint8Array[]` referenced by attachment index inside
  message payloads (`{ nodeOpsAttachment: 0 }`).
- **Web (`tiny-web`)**: `createMessagePortTransport` extracts underlying
  `ArrayBuffer`s into the `postMessage(frame, transferList)` transfer list for
  zero-copy cross-iframe/worker transfer.
- **Rust `HostCore` (`native/host-core` + `host-core-wasm` + `host-core-ffi`)**:
  treats `TSNO` attachments as **opaque byte buffers** routed straight to the
  target page/service without JSON deserialization or re-serialization.
- **Retirement**: after `TSNO` v1 parity passes all WebView and Skyline suites,
  remove JSON `nodeOps` serialization/deserialization on `tree.flow` and
  `tree.patch`.

---

### 3. Binary Zero-Copy `SkylineNativeBackend` Direct Binding (Phase 2B)

Upgrade ADR-0036's `SkylineNativeBackend` from JS-object arrays to a Lynx
Element-PAPI-style thin-handle + batched binary command buffer path:

#### 3.1 Runtime contract (`packages/runtime`)

Update `SkylineNativeBackend`:

```ts
export interface SkylineNativeBackend {
  ensurePage(pageId: string, width: number, height: number, dpr: number): void
  destroyPage(pageId: string): void
  clearStyleSheets(pageId: string): void
  appendSourceStylesheet(pageId: string, path: string, content: string, scopeId?: number): void
  appendBincodeStylesheet(pageId: string, path: string, bincode: Uint8Array, scopeId?: number): void
  applyOperationsBinary(pageId: string, tsnoBytes: Uint8Array): void
  flush?(pageId: string): void
}
```

- `ComposedLogicBackendElement` holds a compact `u32` handle instead of string
  IDs and appends mutations directly into a per-page reusable `TSNO` binary
  writer (`Uint8Array` command buffer).
- On `glass-easel` `render()` commit, the page flushes one contiguous `TSNO`
  slice straight into `applyOperationsBinary`, bypassing `HostCore` completely
  for Skyline tree mutations.

#### 3.2 Pure C ABI & native host bindings (`native/skyline-ffi`, `tiny-ios`, `tiny-devtool`)

Add to `native/skyline-ffi/src/page_api.rs`:

```c
int32_t tiny_skyline_page_apply_ops_binary(
    uint32_t window_id,
    uint32_t page_id,
    const uint8_t* tsno_ptr,
    size_t tsno_len);
```

- **iOS (`tiny-ios`)**: `SkylineServiceBridge` reads the JS `Uint8Array` backing
  pointer directly via JavaScriptCore C API (`JSObjectGetTypedArrayBytesPtr` +
  `JSObjectGetTypedArrayByteLength`) and calls
  `tiny_skyline_page_apply_ops_binary` synchronously with zero JSON encoding and
  zero intermediate copy.
- **Desktop (`tiny-devtool/embedder`)**: Node-API binding extracts the buffer
  via `napi_get_typedarray_info` and forwards directly to Rust.
- **Retirement**: once iOS and Desktop Skyline pass all integration and smoke
  tests on `apply_ops_binary`, delete `tiny_skyline_page_apply_ops_json` and
  Swift `applyOps(json:)` without fallback.

---

### 4. Parallel Page Warmup Pipeline (Phase 3)

Eliminate serial cold-start stalls during page navigation while preserving
ADR-0035 lifecycle ordering (`onLoad` -> `onShow` -> first paint -> `onReady`).

1. **Blank PageFrame Pool (`tiny-web` & `tiny-ios`)**:
   - Each WebView host maintains a 1-slot prewarmed pool containing a blank
     render document with `render-entry`, built-in component definitions, and
     builtin CSS already evaluated, unbound to any `pageId` or route.
   - `CreatePage` claims the warm surface in $O(1)$ time, binds `pageId` and
     page behavior over the already-established channel, and schedules
     asynchronous replenishment of the next blank slot during idle time.
2. **Stylesheet Preload on `CreatePage` (`native/host-core`, `tiny-web`, `tiny-ios`)**:
   - Extend `HostAction::CreatePage` with optional static `stylePreload`
     descriptors derived from the manifest (`scopedCss` references for WebView,
     `.fpcssb` artifact paths for Skyline).
   - Render surfaces start injecting/loading page stylesheets immediately upon
     `CreatePage` without waiting for Service `onLoad` and `tree.flow`.
3. **Concurrent Service & Render Boot**:
   - Service begins `Page.onLoad` and initial `glass-easel` tree construction +
     `TSNO` encoding concurrently while the render surface binds its pooled
     frame and stylesheets.
   - Phase 1 Perfetto Trace must verify that `service` tree build and `render`
     frame setup overlap on the timeline and reduce navigation-to-first-paint
     latency.

---

### 5. Service-Authoritative State-Preserving Component HMR (Phase 4A)

Leverage ADR-0035's core invariant—user templates exist only in the Service
`ComponentSpace`—to deliver fast, state-preserving HMR across both WebView and
Skyline without duplicating template logic in render hosts.

#### 5.1 Incremental compiler session (`@tiny-devkit/compiler`)

Introduce `createIncrementalCompiler(options)` maintaining an in-memory
dependency graph (`sourceFile -> { kind, ownerPath, dependents, artifacts }`):

- Replaces `compileMiniProgram({ clean: true })` in `tiny-devtool/cli`.
- Classifies each file change into an explicit `HmrUpdatePayload`:
  - `kind: 'style'` (`.wxss` change -> recompile only affected scoped CSS and `.fpcssb`)
  - `kind: 'template'` (`.wxml` change -> recompile affected `ProcGen` template entry)
  - `kind: 'script'` (`.js`/`.ts`/`.wxs` change -> recompile single module + diff exported metadata)
  - `kind: 'full-reload'` (`app.json`, route graph, `usingComponents` topology, or structural schema change)

#### 5.2 Three-tier runtime hot swap (`packages/runtime` & `native/host-core`)

Add a `hmr` method group on the `runtime` bridge domain (active only when dev
HMR is enabled by the host):

- **Tier 1 — Stylesheet Hot Swap**: replace the target `StyleScope` stylesheet
  in-place (WebView `<style data-scope>` replacement; Skyline
  `clearStyleSheets` + `.fpcssb` reload for the affected page). Zero state loss,
  zero flicker.
- **Tier 2 — Template Hot Swap**: replace the `ProcGen` template function inside
  the service `ComponentSpace` for the changed page/component path, then trigger
  re-evaluation on all live instances of that component while preserving their
  existing `data`, `properties`, `PageStack`, and scroll position. Resulting
  diffs flow through normal `TSNO` `tree.patch`.
- **Tier 3 — Logic Hot Swap & Explicit Fallback**:
  - Method body / observer / WXS handler edits rebind methods on live instances
    and preserve `data`.
  - Changes to initial `data` key shape, `relations`, `behaviors`, or lifetime
    signatures emit a structured `HMR_RELOAD_REASON` diagnostic and trigger a
    clean single-page or full-app reload rather than corrupting live state.

---

### 6. `TinyHost` → `Tiny Explorer` & Unified Dev WS / CDP Alignment (Phase 4B)

#### 6.1 Unified bidirectional dev WebSocket (`tiny-devtool/cli`)

- Replace one-way SSE (`/__tiny_dev/events`) with a single bidirectional
  WebSocket endpoint (`/__tiny_dev/ws`) carrying:
  1. Incremental `HmrUpdatePayload` pushes;
  2. Device/browser diagnostics, console logs, and `ExportTrace` blobs;
  3. Remote CDP control frames.
- Add `tiny dev --lan` to bind a LAN interface and print a scannable terminal
  ASCII QR code encoding:
  `tiny://explorer?manifest=http://<lan-ip>:<port>/runtime/local/manifest.json&ws=ws://<lan-ip>:<port>/__tiny_dev/ws`

#### 6.2 `Tiny Explorer` on iOS (`tiny-ios`)

- **`RemoteProgramLoader` (`TinyKit`)**: fetches remote `manifest.json`,
  downloads artifacts concurrently with content-hash caching under
  `Caches/TinyExplorer/<appId>/<hash>/`, applies incremental HMR asset updates
  pushed over WebSocket, and serves files through the existing `TinySchemeHandler`
  so `TinyProgram` runs identically to bundled apps.
- **`TinyHost` UI**: retains bundled local fixtures while adding:
  - Camera QR scanner (`AVCaptureSession`) + recent server history;
  - Floating dev menu: toggle `WebView` / `Skyline` renderer, trigger reload,
    start/stop `HostCore` Perfetto trace recording and push the resulting JSON
    back to the CLI over WebSocket.

#### 6.3 Thin CDP Adapter (`tiny-devtool`)

Expose standard Chrome DevTools discovery (`/json/list`, `/json/version`) and
WebSocket sessions (`/devtools/page/<id>`) backed by the unified dev server:

- `DOM` / `CSS` / `Overlay`: mapped to `page-introspection` (WebView) and
  `inspectTree` / `SetInspectorHighlight` (Skyline);
- `Target` / `Runtime` / `Console` / `Debugger`: exposes **Service** and
  **Render (WXS/Worklet)** as distinct targets (`Target.attachedToTarget`) so
  engineers can inspect both threads from standard Chrome DevTools or VS Code;
- `Network`: fed by `HostCore` `PlatformCall` network events;
- `Tracing`: starts/stops `HostCore` `TraceCollector` and streams `TraceEvents`
  directly into the DevTools Performance panel.

---

## Meta-Workspace New Feature Delivery Standard

Starting with this ADR, cross-repository feature work in `tiny-devkit` follows a
mandatory four-step standard workflow:

1. **Formal ADR first**: record architecture, wire contracts, package boundaries,
   non-goals, and retirement criteria in `tiny/docs/adr/NNNN-*.md` before writing
   production code.
2. **Synchronized feature branch across the meta-workspace**: cut the same
   branch name (`feat/<topic>` or `refactor/<topic>`) from `main` across the
   workspace root and every managed repository (`tiny`, `tiny-web`, `tiny-ios`,
   `tiny-devtool`, `tiny-tests`, `tiny-website`).
3. **Sequential phased execution**: implement and verify one phase at a time in
   dependency order (`tiny` core first, then host adapters/tooling, then
   conformance fixtures).
4. **Full gate per phase**: pass `pnpm lint`, `pnpm build`, `pnpm check:all`,
   `pnpm test`, `pnpm host-core:test`, and affected host/conformance tests before
   advancing to the next phase.

---

## Phased Rollout & Acceptance Criteria

| Phase | Scope | Affected Repos | Exit Criteria (DoD) |
| --- | --- | --- | --- |
| **Phase 1** | `ProtocolMessage.trace`, `HostCore` `TraceCollector` RingBuffer, 4-lane spans + async flow arrows, Chrome Trace JSON export | `tiny`, `tiny-web`, `tiny-ios`, `tiny-devtool` | Unit tests in Rust + TS; exported JSON opens cleanly in Perfetto showing Service → HostCore → Render/Skyline flow arrows; zero overhead verified when tracing is off |
| **Phase 2A** | `TSNO` v1 codec (TS + Rust golden parity), `u32 NodeId`, `TransportFrame.attachments`, `MessagePort` Transferable, opaque `HostCore` routing; delete JSON `nodeOps` path | `tiny`, `tiny-web`, `tiny-ios`, `tiny-devtool`, `tiny-tests` | Bit-exact TS/Rust golden tests; `pnpm check:all`, `pnpm test`, `pnpm host-core:test`, and full WebView browser acceptance suite green; measurable serialization drop in Phase 1 Trace |
| **Phase 2B** | `SkylineNativeBackend.applyOperationsBinary`, thin `u32` `ComposedLogicBackendElement` buffer, `tiny_skyline_page_apply_ops_binary` C ABI (iOS JSCore + Desktop N-API); delete `apply_ops_json` | `tiny`, `tiny-ios`, `tiny-devtool` | Rust + Flutter `dart:ffi` + iOS `TinyKitTests` + Desktop Skyline smoke all green; zero JSON ops on Skyline hot path |
| **Phase 3** | Blank PageFrame Pool (Web iframe + iOS `WKWebView`), `CreatePage.stylePreload`, concurrent Service/Render boot | `tiny`, `tiny-web`, `tiny-ios`, `tiny-tests` | Navigation-to-first-paint trace confirms Service & Render overlap and reduced cold-start latency; page-stack & cache conformance tests green |
| **Phase 4A** | `@tiny-devkit/compiler` incremental dependency graph, `hmr` bridge domain, L1 style / L2 template / L3 logic hot swap + explicit reload diagnostics | `tiny`, `tiny-web`, `tiny-ios`, `tiny-devtool`, `tiny-tests` | Editing `.wxss` / `.wxml` / method `.js` updates live page while preserving `PageStack` and component `data`; structural edits cleanly reload with diagnostic |
| **Phase 4B** | CLI bidirectional WS (retiring SSE) + `--lan` QR code, iOS `RemoteProgramLoader` + `Tiny Explorer` scanner/dev menu, `tiny-devtool` CDP Adapter | `tiny-devtool`, `tiny-ios`, `tiny-web`, `tiny-website` | iOS `TinyHost` scans CLI QR code, loads app over LAN, receives live HMR, and uploads Perfetto trace; Chrome DevTools attaches via CDP `/json/list` |

---

## Alternatives Considered

### Move first-frame WXML evaluation to the main/render thread (Lynx IFR style)

Evaluating user WXML synchronously on the render thread eliminates the initial
cross-thread hop, but contradicts ADR-0035 and breaks WeChat 3.17.5 semantics
for custom components (`lifetimes`, `behaviors`, `relations`, dynamic `setData`,
third-party UI libraries). Parallel warmup + `TSNO` zero-copy + Skyline native
binary direct binding recover most of the latency without breaking WeChat
compatibility.

### Maintain separate binary formats for WebView Bridge and Skyline Native

Defining two distinct wire formats would duplicate encoders, tests, and schema
evolution. A single `TSNO` v1 format with a `flags` bit for Composed mode lets
WebView `TreeRenderer` and Rust `native/skyline-core` share one encoder and one
golden test suite.

### Keep JSON `nodeOps` and SSE as permanent fallbacks

Keeping dual paths doubles maintenance, hides regressions behind fallback
switches, and violates Tiny's no-fallback convention (`AGENTS.md`). Each old
transport is deleted as soon as its replacement passes full parity gates.

### Build a custom JS engine fork (PrimJS-style)

Maintaining a forked JS engine is disproportionate to Tiny's scope. Standard
JSCore (iOS), V8/browser engines (Web/Desktop), and upstream QuickJS/PrimJS
releases (future Android) combined with zero-copy `TypedArray` FFI capture the
practical benefits without engine fork maintenance.

---

## Consequences

- **Positive**:
  - Every performance optimization from Phase 2 onward is backed by real
    cross-thread Perfetto flamegraphs from `HostCore`.
  - Eliminating JSON serialization on tree mutations cuts CPU, memory churn, and
    latency across both WebView and Skyline simultaneously.
  - Component-level state-preserving HMR, QR-driven `Tiny Explorer`, and CDP
    alignment bring Tiny's DX on par with modern web/Lynx toolchains and ahead
    of legacy mini-program IDEs.
- **Trade-offs & risks**:
  - `TSNO` v1 introduces strict schema discipline between TypeScript and Rust;
    mitigated by golden byte-parity tests in CI.
  - Blank PageFrame pooling requires careful state hygiene (listeners, timers,
    global styles) when recycling or claiming warm frames; mitigated by only
    pooling never-used blank frames (destroyed pages are never returned to the
    pool).
  - Tier 3 JS HMR has inherent edge cases with closures and module singletons;
    mitigated by conservative static classification that falls back cleanly to
    explicitly diagnosed page/app reload when structure changes.

## Real-Device Verification Baseline (iPhone 14 Pro Max)

Captured via Tiny Explorer's full-lifecycle cold-start trace on `parity-demo`
(61-page dual WebView + Skyline fixture, 2,827 spans, 0 dropped; raw trace and
detailed tables live in `tiny-ios/docs/perf-baseline.md`):

- **Cold start to first screen (`pages/index/index`, WebView)**: **~276 ms**
  (`host.containerLaunch` 45.0 ms -> `host.bootstrap` 54.0 ms -> `host.pageBoot`
  147.0 ms -> `dom.mountServicePage` 20.0 ms for 2,989 DOM ops).
- **WebView vs Skyline page navigation**:
  - WebView (`text` / `button` / `image`): `host.pageBoot` **87–94 ms**, total
    page open **~120–131 ms**.
  - Skyline (`view` / `scroll-view` / `button` / `image`): `host.pageBoot`
    **16–26 ms** (~5× faster surface boot), total page open **~48–59 ms**
    (~2.2–2.6× faster end-to-end).
- **Binary TSNO & Skyline native pipeline**:
  - `tsno.encode`: **0.36 ms** avg (72 calls); `tsno.decode`: **0.35 ms** avg (23 calls).
  - `skyline.apply_ops_binary` (Rust): **0.06 ms** avg (49 calls, max 0.73 ms).
  - `skyline.render_commit` (Rust): **0.72 ms** avg / **0.54 ms** p50 across 596 frames.
  - `skyline.layout_pass` (Rust): **7.84 ms** avg / **6.08 ms** p50 (35 passes, peak 35.78 ms).
