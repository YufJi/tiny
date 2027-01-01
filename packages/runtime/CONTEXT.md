# Runtime Context

## Layer map

Dependencies point inward. `scripts/checks/check-runtime-layers.mjs` enforces the
arrows below, including transitive imports; `pnpm check:runtime-layers` fails
on a new cross-layer import.

```text
render ──► tree-protocol ──► shared
service/render-bridge ──► service/logic-tree ──► component ──► shared
service/page ──► service/render-bridge/port
service/app ──► shared
service/boot ──► service/app + service/page + service/render-bridge
```

| Layer | Paths | Owns | Must not depend on |
| --- | --- | --- | --- |
| Shared primitives | `shared/` | data patching, assets, events, diagnostics, template types, pure path resolution | every higher layer |
| Tree protocol | `tree-protocol/` | host-neutral `NodeOperation`s, component shell payloads, events, animation and control constants | runtime implementations |
| Component domain | `component/` | definitions, properties, observers, relations, behaviors, generics and traits | `service/`, `render/`, `tree-protocol/` |
| Service page | `service/page/` | page registry/instance/stack, navigation, routing, page lifecycle and state snapshots | `service/logic-tree/`, `tree-protocol/`, `service/render-bridge/` except `port.ts` |
| Service app | `service/app/` | App lifecycle helpers, tabBar, preload and lazy subpackages | `service/logic-tree/`, `service/render-bridge/`, `service/boot.ts` |
| Service API | `service/api/` | registration globals and host-facing API types | `service/logic-tree/`, `service/render-bridge/`, `service/boot.ts` |
| Service logic tree | `service/logic-tree/` | glass-easel `ComponentSpace`, recording backend, logic selector query, event dispatch | `service/page/`, `service/render-bridge/`, `service/boot.ts`, `render/` |
| Service render bridge | `service/render-bridge/` | logic-tree lifecycle, component schemas/definition payloads, flow/patch projection, update scheduling, WXS, inbound events and render RPCs | `service/page/`, `service/app/`, `service/api/`, `service/boot.ts`, `render/` |
| Service boot | `service/boot.ts` | assembly only: registry, page stack, render bridge, globals and controls | `render/` |
| Render thread | `render/` | render-thread entry and template-less `TreeRenderer` contract | `service/`, `component/` |

`ServicePageStack` talks to the render side only through `ServiceRenderPort`
from `service/render-bridge/port.ts` (implemented by `ServiceRenderBridge`).
`PageNavigator` owns the navigation commands but still talks only to the page
stack host surface. This keeps navigation independent of glass-easel and the
tree protocol, and keeps all render-message knowledge in one layer.

Inside `service/logic-tree/glass/`, `adapter.ts` is the composition boundary.
`definitions.ts` owns component/page registration, usingComponents and traits;
`styles.ts` owns stylesheet scopes and cascade roles; `lifecycle.ts` owns
page-tree state and ready ordering; `framework.ts` owns router/EventChannel
property installation.

## Router and EventChannel

- `this.router` / `this.pageRouter` are built by `service/page/router.ts` with one
  stable base path and then call the installed `wx.*` table, so callbacks,
  `EventChannel` and diagnostics are identical to a direct API call. The base is
  the component path for `this.router` and the owning page path for
  `this.pageRouter`; relative URLs are resolved to absolute routes before the
  call so the page stack cannot change the base mid-navigation.
- The logic tree receives `createRouter` / `pageMeta` through
  `ServiceRenderBridge`'s `frameworkContext`; `service/logic-tree/` only forwards these
  opaque objects. Glass component instances get lazy getters for `router`,
  `pageRouter`, `getOpenerEventChannel` (and `route`/`__route__`/`options` on
  page roots): the adapter resolves lifetimes, observers and relation handlers
  to the component, while template events keep the caller proxy, so defining the
  properties on the component instance covers both `this` shapes.
- `EventChannel` lives in `@tiny-devkit/api` (`event-channel.ts`); the host wires
  `ServiceThreadRuntime.setNextPageEventChannel` into the API context, and the
  kernel carries the page side through `ServicePageStack`. It is bound before
  the host call (the page runs `onLoad` while the call is in flight) and
  consumed by the next `navigateTo` page.

## Glossary

- **Runtime**: the host-independent `@tiny-devkit/runtime` core. It owns the two tree
  entries and the protocol between them; browsers and native containers are
  supplied by hosts.
- **Service logic tree**: glass-easel `ComponentSpace` plus the Tiny recording
  backend (`LogicBackendContext` + `NodeOperationLedger`) running in the service
  thread. Per ADR-0035, it is the single authoritative owner of App/Page/Component
  data, properties, observers, relations, lifetimes, user WXML template evaluation,
  WXS expression evaluation, and event dispatch, emitting initial and incremental
  `NodeOperation` streams to the host render mirror (with per-page `selectBackend`
  supporting Shadow mode for WebView and Composed mode for Skyline client hosts;
  Worklet symbols and `NativeWorkletHost` live in `@tiny-devkit/manifest`).
- **Trait behavior**: a service-only `Behavior.trait()` identity implemented
  through `implement()` on a behavior/component. Glass-easel owns the
  `TraitBehavior`/`TraitGroup`; Tiny maps the token at definition registration
  and exposes `hasBehavior` / `traitBehavior` plus trait-targeted relations.
  Trait tokens never cross the render bridge.
- **Page tree state**: per-page service-side state split into
  `PageTreeManager` (page root projection, optional independent tabBar root,
  latest render snapshots, component-data baseline, page-scoped component
  schema view) and the glass-side page tree manager (page root and tabBar
  components, component instance registry, relation index, page router, and
  page-local component instance counters).
  The `ComponentSpace` and component definitions remain shared; a page tree
  does not create a second glass-easel realm.
- **Render tree**: the host-owned real component/DOM tree behind `TreeRenderer`.
  It never loads or evaluates user page/component templates (ADR-0035): it mounts
  template-less component shells and applies service-owned `NodeOperation`
  streams (`mountServicePage`, `applyNodeOperations`) to create built-in
  components, slots, styles and layout. Web hosts may mount a second page-owned
  custom tabBar root from the same service node stream while sharing the same
  WXS runtime.
- **Tree protocol**: the host-neutral contract between the trees. Initial mount
  uses `tree.flow` (`define` shell metadata, `ready`, initial `nodeOps`, styles,
  `wxsModules`, optional `tabFrame` root metadata); every subsequent page update
  uses per-page `tree.patch` with incremental `nodeOps`, newly visible shell
  `definitions` (e.g. after lazy subpackage load), and `componentData` (for WXS
  `change:prop` and diagnostics). Events return through `tree.event`; selector
  queries and intersection observers return through `query.*`. Listener return
  values travel back as opaque `tree.eventReturn { eventToken, result }`
  frames: the runtime never interprets the token or result. A host that can
  consume a return value attaches the token to its event and routes the result
  in its own render adapter (for example, the web host's keyboard owner). A
  batch that
  carries `setData` completions also carries opaque `ack` tokens, echoed by the
  render thread on `tree.ack`. Both trees address nodes by the shared stable
  `RenderNodeId`.
- **`setData` completion**: `setData(patch, cb)` applies the patch to service
  data synchronously; `cb` runs only after the render thread applied the batch
  (or after the flush when nothing observable changed). `ServiceRenderBridge`
  owns the token/ack queue; without a render tree the page instance completes in
  a microtask and the standalone logic tree defers to
  `glassEasel.triggerRender`. Completion errors become
  `SET_DATA_CALLBACK_ERROR` diagnostics.
- **Glass-easel adapter**: the internal service-side bridge that registers
  pages/components, resolves events and lifetimes, and drives template updates.
  Component `ready` follows WeChat glass-easel's creation walk (host, shadow descendants,
  light/slot descendants) and is emitted once per new instance after the
  corresponding update is acknowledged. For Skyline pages (`isSkyline === true`),
  custom component definitions disable `reflectToAttributes` in `definitions.ts`
  (matching WeChat Skyline), keeping JS properties in service data without
  emitting redundant TSNO `SetAttribute` ops. It is not a public dependency for
  other packages.
- **Service render bridge**: `ServiceRenderBridge` in `service/render-bridge/`,
  the façade of the only service layer that knows `service/logic-tree/` and
  `tree-protocol/`.
  It owns the logic tree lifecycle, component schema/definition payloads,
  initial `tree.flow`, batched `tree.patch` and WXS bindings. Inbound
  `tree.event` / `tree.wxsEffect` / `tree.ready` / `tree.pageReady` / `tree.ack` routing
  lives in `inbound.ts`; render-side query/animation RPCs live in `rpc.ts`. The
  page stack sees the bridge only as `ServiceRenderPort`.
- **Core entry**: `@tiny-devkit/runtime`, whose explicit public barrel must remain free
  of browser globals.
- **Web host**: `@tiny-devkit/host-web` (`hosts/web`), which owns iframes, message
  ports, DOM canvas, the DOM render tree / WebView render entry, page
  visibility, and the devtool overlay.
- **Render thread connector**: `RenderThreadConnector` lets a host create one
  render transport per page. Host-side orchestration now lives in the platform adapters; runtime keeps only
  page ID, bootstraps each render tree with that page's flow, and tears the
  connection down on `onUnload`. Without a connector, a single render transport
  serves the whole stack (tests and simple hosts).
- **Page frame**: the host-owned render document for one page. The devtool
  keeps hidden page frames mounted and only toggles visibility, so back
  navigation does not rebuild the page from data.
- **Page lifecycle**: service-driven `onLoad/onShow/onReady/onHide/onUnload`
  plus host-driven `onPageScroll/onReachBottom/onResize`, and tabBar-driven
  `onTabItemTap`. Every transition is emitted as a `PAGE_LIFECYCLE` diagnostic
  with page identity and a monotonic sequence; `RUNTIME_STATE` carries the page
  stack, live/cached pages, tabBar state, and visible flags.
- **TabBar**: `app.json.tabBar` is normalized by the service. Tab pages are
  cached across `switchTab` (hidden, not unloaded), non-tab pages are destroyed,
  and `RUNTIME_STATE.tabBar` exposes visibility, selected index, style, icons,
  badges, and red dots to a host. The service implements `switchTab` and the
  standard tabBar mutation APIs; the browser host owns rendering.
- **Page stack limit**: `maxPageStack` defaults to 10 and is supplied by the host
  through the runtime bootstrap. `navigateTo` rejects before hiding the current
  page when the stack is full; the limit is echoed in
  `RUNTIME_STATE.maxPageStack`.
- **Bridge**: the transport-only boundary for serialization, batching, timeouts,
  and errors. It does not define API or rendering behavior.
- **Service API table**: the `wx.*` functions installed on the global API object.
  It is not kernel code: the host entry creates the connection, composes the
  `ApiContext` and passes the assembled table through
  `ServiceThreadOptions.apiHost`; the standard WeChat-compatible table ships in
  `@tiny-devkit/api`. The kernel owns only the global namespace and the
  unsupported-API fallback, so adding an API never changes runtime semantics.
- **API context**: `ApiContext` in `@tiny-devkit/api` — bridge connection, page
  identity, tabBar, canvas, asset resolution and diagnostics. Synchronous calls
  use `connection.callSync`, backed by the host-injected global handle. The host entry builds it from host facts plus late-bound runtime
  accessors (`activePage`, `tabBar`, `setNextPageEventChannel`). `@tiny-devkit/api`
  must not import `@tiny-devkit/runtime`; host contracts (`SystemInfo`, `StorageValues`,
  `HostApiHandlers`) live in `@tiny-devkit/api`, and shared pure helpers live in
  `@tiny-devkit/manifest`. The runtime stores no system-info or storage snapshot: hosts
  own those facts.
- **Built-in components**: host-owned render components for mini-program tags
  such as `view`, `text`, `image`, `button`, and `input`. The service logic tree
  emits only semantic tags; the web host supplies `tiny-*` implementations and
  CSS, and a native host supplies its own `TreeRenderer` views. The factory and
  its host context live with the implementation in `@tiny-devkit/components-web`;
  the runtime does not re-export a built-in component contract.
- **Runtime compatibility**: manifest-provided API namespace/aliases,
  registration globals, behavior scheme, and legacy opaque globals. These affect
  the mini-program input contract, not Tiny's fixed internal naming.
- **Asset resolution**: `ServiceThreadOptions.resolveAssetUrl` maps app-root
  asset paths for service-side canvas/selector nodes and compiler-normalized
  WXSS `url(...)` values; the web render entry's `resolveAssetUrl` maps paths
  for rendered `<image>` nodes. The compiler normalizes local WXSS references at
  build time; inline `style` URLs are left to the WebView CSS engine, matching
  WeChat. External/data URLs and paths escaping the app root stay unchanged.
- **Style scope**: the compiler emits scoped CSS plus low-priority/page-scope
  artifacts. The service logic tree assigns cascade roles
  (builtin/low-priority/app/page/component/page-scope/shared), registers the
  sheets before registering component definitions, then sends the selected
  page's role-filtered style text with its tree flow; the render tree only
  applies that text. `:host` rules travel in the low-priority sheet,
  which is appended before app/page/component styles. Page roots are `shared` by
  default; component-as-page roots
  read an explicit `styleIsolation` and otherwise also default to `shared`.
  Page/component tag selectors are rewritten to
  `tiny-<tag>:where(.tiny-tag-<tag>)`, preserving tag specificity while
  preventing leakage. Every rendered element carries the fixed generic scope
  marker (`tiny-scope`); selector-only rules such as `*`, `#id`, and bare
  pseudo-classes are anchored with `:where()` and cannot escape their
  page/component. Page elements keep both scoped classes and unscoped names (the
  page's `extraStyleScope` is the global scope), so global app selectors match
  page-owned nodes. Built-in hosts are a public global-style boundary; each
  built-in's private internal DOM uses an independent `tiny-builtin-<tag>`
  stylesheet scope. Consumers identify sheets through manifest artifact
  references and `pageScopeClassSign`, never through source filenames or
  extensions.
