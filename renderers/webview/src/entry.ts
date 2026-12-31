import type {
  TreeRenderer,
} from '@tiny-devkit/runtime'
import type { RenderHostEventSource } from './host-events'
import type { WebViewBuiltinComponentProvider } from './provider'
import { createGlassRenderTree } from './tree'

export type GlassRenderEntryOptions = {
  /** DOM container for the page root. Defaults to `#app`, then `<body>`. */
  container?: HTMLElement
  /** Host hook mapping app asset paths to loadable URLs. */
  resolveAssetUrl?: (src: string, sourcePath?: string) => string | undefined
  /** Host-owned capability events delivered to built-in components. */
  hostEvents?: RenderHostEventSource
  /** Host-composed built-in component & UA stylesheet provider. */
  builtinComponents?: WebViewBuiltinComponentProvider
  /** DOM or native same-layer text input implementation. */
  textInputHost?: 'dom' | 'native'
  /** Page id when the render document was created for a specific page. */
  pageId?: string
  /** Document used to install built-in styles; defaults to the current one. */
  document?: Document
}

/** Renderer factory a host can boot over any transport. */
export type GlassRenderEntry = {
  /** Install the provider's built-in styles; run before the thread says ready. */
  prepare: () => void
  createRenderer: () => TreeRenderer
  pageId?: string
}

/**
 * Install the host-supplied built-in UA styles. Page, component and app styles
 * are delivered per page by the service tree flow, never injected globally here.
 */
export function installBuiltinStyles(
  styles: readonly string[],
  document: Document = globalThis.document,
): void {
  if (styles.length === 0) return
  const style = document.createElement('style')
  style.textContent = styles.join('\n')
  document.head.appendChild(style)
}

/**
 * Bind the Web render tree to a renderer factory.
 *
 * Hosts (`@tiny-devkit/host-web`, `@tiny-devkit/host-native`) compose this with
 * a `WebViewBuiltinComponentProvider` (e.g. from `@tiny-devkit/components-web`).
 */
export function createGlassRenderEntry(options: GlassRenderEntryOptions = {}): GlassRenderEntry {
  const document = options.document ?? globalThis.document
  return {
    prepare: () => installBuiltinStyles(
      options.builtinComponents?.defaultStyles?.() ?? [],
      document,
    ),
    createRenderer: () => createGlassRenderTree({
      container: options.container ?? document.getElementById('app') ?? document.body,
      ...(options.resolveAssetUrl ? { resolveAssetUrl: options.resolveAssetUrl } : {}),
      ...(options.hostEvents ? { hostEvents: options.hostEvents } : {}),
      ...(options.builtinComponents ? { builtinComponents: options.builtinComponents } : {}),
      ...(options.textInputHost ? { textInputHost: options.textInputHost } : {}),
    }),
    ...(options.pageId ? { pageId: options.pageId } : {}),
  }
}
