import { bootTreeThread } from '@tiny/runtime'
import { connectHostBridge, installHostBridge } from '@tiny/bridge'
import { listenForRuntimePort } from './runtime-port'
import { createSkylineCanvasRenderer } from './skyline/renderer'
import type { WasmSkylinePageFactory } from './skyline/types'

export type SkylineRenderEntryOptions = {
  /** Factory creating a Rust `WasmSkylinePage` (`@tiny/skyline-wasm`). */
  createPage: WasmSkylinePageFactory
  /** DOM container receiving the Skyline `<canvas>`. Defaults to `#app`, then `<body>`. */
  container?: HTMLElement
  /** Page id when the render document was created for a specific page. */
  pageId?: string
  /** Document override; defaults to `globalThis.document`. */
  document?: Document
}

/**
 * Boot a Skyline render thread on a Web host.
 *
 * Mirrors `bootRenderEntry`, but mounts a single DPR-scaled `<canvas>` driven
 * by Rust `tiny-skyline-core` (`float-pigment-css` + `float-pigment-forest`)
 * instead of the WebView DOM render tree.
 */
export function bootSkylineRenderEntry(options: SkylineRenderEntryOptions): void {
  const doc = options.document ?? globalThis.document
  const container = options.container ?? doc.getElementById('app') ?? doc.body
  const search = typeof location === 'undefined' ? undefined : new URLSearchParams(location.search)
  const pageId = options.pageId ?? search?.get('pageId') ?? undefined
  let activeRenderer: ReturnType<typeof createSkylineCanvasRenderer> | undefined

  listenForRuntimePort('render', (transport) => {
    activeRenderer?.dispose?.()
    installHostBridge(transport)
    const connection = connectHostBridge({
      localRole: 'render',
      peerRole: 'host',
      capabilities: { role: 'render', mode: 'skyline' },
    })
    activeRenderer = createSkylineCanvasRenderer({
      container,
      createPage: options.createPage,
      document: doc,
    })
    bootTreeThread({
      connection,
      renderer: activeRenderer,
      ...(pageId ? { initialPageId: pageId } : {}),
    })
  })
}
