# ADR-0035: Service glass-easel owns the user WXML tree

## Status

Accepted and implemented (issue #65, PR #66) — Extended by [ADR-0037](./0037-perf-dx-pipeline-and-binary-protocol.md) (binary `TSNO` v1 wire format, compact `u32` IDs, and service-authoritative component HMR). Supersedes [ADR-0018](./0018-pageframe-render-ownership.md) (render pageframe ownership) and [ADR-0020](./0020-render-local-element-identity.md) (render-local element identity), and replaces [ADR-0010](./0010-render-path-parity.md) (two-evaluation render path). The temporary migration switch mentioned in Decision #9 has been removed.

## Context

WeChat 3.17.5 has two glass-easel page paths with the same template owner:

- WebView pages still create the page root in the service context. The
  service backend runs in Shadow mode and sends channel operations to the view;
  the view creates only component shells with a no-op template engine and
  receives the actual node tree from the service.
- Skyline pages use the same service-side glass-easel tree with a Composed
  backend, but the backend nodes are native views instead of a WebView channel.

In both paths, user Page/Component WXML is evaluated once, in the service
glass-easel tree. WXS handlers remain view/UI-side code, and the host keeps
layout, rendering, events, queries and animations. This is visible in the
3.17.5 artifacts as:

- the WebView service backend's `mode = 1` and its channel operation table
  (`WAServiceMainContext.js`);
- the WebView component shell's no-op template engine and service `INIT_VALUES`
  / `UPDATE_VALUES` operations (`WAWebview.js`);
- the Skyline renderer's `BackendMode.Composed` native backend
  (`WAServiceMainContext.js`, `WARenderContext.js`).

Tiny currently has the opposite final-tree ownership. ADR-0018 makes the render
pageframe the WXML execution owner and sends data, component identities and
data patches across the bridge. The service logic tree evaluates the same
templates only for its logical tree, selectors, relations and identity/index
state. ADR-0020 keeps element identity render-local.

That model is a valid WebView/exparser compatibility shape, but it is not the
WebView + glass-easel model and it cannot be reused as-is for Skyline. Making
Skyline a native renderer later while retaining a render-side user template
stage would require a second template-ownership migration.

## Decision

1. The service-side glass-easel tree is the single authoritative tree for
   user Page/Component WXML and component instances.
2. Render no longer evaluates user page/component templates. It creates
   template-less page/component shells, applies node operations and owns the
   host representation (DOM or native), built-in component implementations,
   layout, styles, DOM/native event composition, WXS handler execution,
   queries, measurements and animations.
3. Service-to-render tree changes travel as node operations derived from the
   glass-easel backend, not as a second template evaluation or as a render-side
   diff of user templates.
4. Service-visible nodes use stable service-assigned IDs across the boundary,
   including page roots, components, elements, text, virtual nodes and
   fragments. Host-internal nodes may remain host-local.
5. WXS handler execution stays in the render/UI runtime. Service-side WXS
   evaluation for the logic tree remains, and the service sends the binding
   metadata needed by the render-side WXS runtime.
6. Page and component data may still cross for WXS, diagnostics and debugger
   values. It is value state, not a structural authority: render must not
   use it to re-evaluate user templates.
7. Component definitions may cross for shell metadata, properties, behaviors,
   style options and commands. User structural templates do not.
8. Backend selection is a renderer/host concern rather than a template
   ownership concern. WebView uses Shadow/channel semantics; a future Skyline
   renderer uses Composed/native semantics. The service tree code must not
   assume one backend mode.
9. The migration is staged behind a temporary capability/feature switch. The
   old render-owned tree and the new service-owned tree are compared while the
   switch is being validated; the old path is removed after parity is proven.

## Alternatives considered

### Keep the render pageframe as the final WXML owner

This preserves the current implementation but contradicts the 3.17.5
glass-easel path and forces any future Skyline renderer to either re-evaluate
user templates on the render side or redo this migration. Rejected.

### Send a full service tree snapshot and diff it on render

This would move "who creates the final tree" in name only: it adds a second
structural representation and a render-side diff layer, does not map cleanly
to glass-easel's Shadow/Composed backend APIs, and would need another protocol
for a native backend. Node operations at the glass-easel backend boundary are
the common abstraction for WebView and a future Skyline backend. A full-tree
snapshot may remain useful only as a test oracle.

### Use Composed mode for WebView now

WeChat's WebView path uses Shadow mode with channel operations, while Skyline
uses Composed. Adopting Composed for WebView would diverge from the target
runtime and would move WebView slot/component semantics before the native host
exists. The WebView migration uses Shadow/channel semantics; the backend seam
is validated against a mock Composed backend for the future Skyline path.

## Consequences

- Render-side user template mounting, template registries for page/component
  structure, render-local structural element IDs and the component-flow
  positional binding path are retired.
- The service/render tree protocol gains node operations, shared node IDs,
  component shell creation, slot operations and WXS/event metadata.
- `setData` callbacks, component `ready`, host acknowledgements, queries,
  measurements, component commands and WXS effects keep their existing
  ordering semantics.
- Existing tree-diff, flow-roundtrip and payload-budget tests describe the
  old structural protocol and will be replaced or repurposed during the
  migration.
- A future Skyline renderer can implement the same service-tree contract with
  a Composed/native backend instead of re-evaluating templates.
- The service tree becomes both the logical and UI authority, so its
  correctness and performance matter more; the render host is still required
  for rendering, WXS, events and host capabilities.

## Rollout

The phased rollout, current checklist and acceptance criteria live in
issue #65. The first phase adds the runtime framework probe and this ADR; the
next phase validates the node-operation protocol, slots, event metadata and
backend-mode seam with in-memory tests before the production render path is
switched.

## Future native Skyline host contract (Phase 6 seam)

Native Skyline rendering is a follow-up project, not part of the WebView
cutover. The service-side tree preserves the following contract so a native
Skyline host can plug in without moving user WXML template ownership again:

- **Per-page backend selection**: `LogicTreeAdapterOptions.selectBackend`
  receives `{ pageId, path, renderer }` (derived from page/app `renderer`) and
  returns a `glassEasel.GeneralBackendContext` for that page. WebView pages
  default to `LogicBackendContext` (`mode = 1` Shadow, emitting `NodeOperation`
  streams). Skyline pages return a `BackendMode.Composed` (`mode = 2`) native
  backend context; both page kinds can coexist in one `LogicTreeAdapter`.
- **Composed backend interface**: the native backend implements glass-easel's
  `composedBackend.Context` / `composedBackend.Element` methods
  (`createElement`, `createTextNode`, `createFragment`, child mutations,
  attributes/classes/styles/dataset, `setListenerStats`, `associateValue`,
  `render`). glass-easel handles slot composition directly into the composed
  tree; the native host does not parse or evaluate user WXML templates.
- **Shared boundaries**: service owns component lifecycle, `setData`, WXS
  template expressions and logical tree identity; the native Skyline host owns
  layout/painting, built-in native views, gesture/worklet/WXS UI handlers,
  bounding-box queries and animations, reporting events and query results back
  over the bridge using the same shared node IDs.
