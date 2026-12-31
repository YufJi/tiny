# @tiny-devkit/renderer-webview

Shared, component-agnostic WebView/DOM `TreeRenderer` implementation for Tiny mini-programs (ADR-0035, ADR-0037, ADR-0038).

## Responsibilities

- Template-less DOM render tree (`createGlassRenderTree`, `createGlassRenderEntry`) driven by service-owned `NodeOperation` streams (`TSNO` v1)
- In-memory `NodeOperationMirror` oracle and component command whitelist (`COMPONENT_COMMANDS`, `invokeComponentCommand`)
- Event compositor (`attachEventCompositor`, gesture recognizer, mouse/touch adapters)
- Scoped host-event fan-out (`createRenderHostEventBus`, `RenderHostEventSource`)
- Page scroll / reach-bottom / pull-down refresh and navigation bar bridges (`installPageLifecycleBridge`, `installNavigationBarBridge`)

## Component Decoupling

Mirroring Skyline's `BuiltinComponentProvider`, `@tiny-devkit/renderer-webview` has **zero** dependency on `@tiny-devkit/components-web`, `@tiny-devkit/components-skyline`, or `@tiny-devkit/api` (enforced by `pnpm check:core-boundaries`).

Hosts inject concrete built-in components and UA stylesheets through `WebViewBuiltinComponentProvider`:

```ts
import { createGlassRenderEntry } from '@tiny-devkit/renderer-webview'
import { createWebBuiltinComponentProvider } from '@tiny-devkit/components-web'

const entry = createGlassRenderEntry({
  builtinComponents: createWebBuiltinComponentProvider(),
  container: document.getElementById('app')!,
})
entry.prepare()
const renderer = entry.createRenderer()
```

In production hosts, this composition is performed once in [`@tiny-devkit/host-kit/webview`](https://github.com/tiny-devkit/tiny-host) (`createWebViewRenderEntry`, `createWebViewRenderTree`, `bootHostWebView`), consumed by both `@tiny-devkit/host-web` and `@tiny-devkit/host-native`.
