import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import type { RenderHostAction } from '@tiny-devkit/runtime'
import type { RenderHostEventSource } from './host-events'

/** Context the WebView render tree supplies when instantiating built-in components. */
export type WebViewBuiltinComponentContext = {
  /** Register or reuse a render style scope shared with stylesheet registration. */
  registerStyleScope?: (name: string) => number
  onDiagnostic?: (diagnostic: {
    severity: 'warning' | 'error'
    code: string
    message: string
    details?: unknown
  }) => void
  /** Resolve a mini-program asset path for the component instance that owns it. */
  resolveAssetUrl?: (src: string, component: unknown) => string
  /**
   * Props of the render snapshot node that owns a component instance.
   * Built-ins like `<form>`/`<label>` read undeclared props from this lookup.
   */
  lookupNodeProps?: (component: unknown) => Record<string, unknown> | undefined
  /** Ask the host to run a navigation action (`<navigator>`). */
  hostAction?: (action: RenderHostAction) => void
  /** Generic request/response host channel for built-in components. */
  hostRequest?: (method: string, payload: unknown) => Promise<unknown>
  /** Platform events not originating from DOM nodes (e.g. keyboard, status bar). */
  hostEvents?: RenderHostEventSource
  /** DOM or native same-layer text input variant. */
  textInputHost?: 'dom' | 'native'
}

/**
 * Host/glue-supplied WebView built-in component & UA stylesheet provider.
 *
 * Keeps `@tiny-devkit/renderer-webview` free of concrete UI component
 * implementations, mirroring `BuiltinComponentProvider` on the Skyline/service
 * side: hosts (`@tiny-devkit/host-native`, `@tiny-devkit/host-web`) compose
 * `@tiny-devkit/renderer-webview` with `@tiny-devkit/components-web` and pass
 * the provider into `createGlassRenderEntry` / `createGlassRenderTree`.
 */
export type WebViewBuiltinComponentProvider = {
  /** Create built-in component definitions bound to `space`. */
  createComponents(
    space: glassEasel.ComponentSpace,
    context: WebViewBuiltinComponentContext,
  ): Record<string, glassEasel.GeneralComponentDefinition>
  /** Optional default UA stylesheets installed once per render document. */
  defaultStyles?(): readonly string[]
  /** Optional public `wx://` behavior map resolved for custom components. */
  getPublicBehaviors?(
    space: glassEasel.ComponentSpace,
    scheme: string,
  ): Record<string, glassEasel.GeneralBehavior> | undefined
  /** Extract an opaque correlation token from a component event, if any. */
  extractEventReturnToken?(event: unknown): string | undefined
  /** Deliver a service listener return value back to the component token owner. */
  applyEventReturn?(eventToken: string, result: unknown): void
}
