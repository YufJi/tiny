import { bootSkylineRenderEntry, installWeuiFont } from '@tiny/host-web'
import { createDefaultSkylinePageFactory } from '../skyline-wasm'
import { installSafeAreaCssVariables } from './safe-area'
import {
  readThreadConfig,
  reportThreadError,
  tryReadThreadConfig,
} from './thread-config'

function readPageId(): string | undefined {
  const search = new URLSearchParams(window.location.search)
  let frame: HTMLElement | null = null
  try {
    frame = window.frameElement as HTMLElement | null
  } catch {
    // Cross-origin hosts fall back to query parameters.
  }
  return search.get('pageId') ?? frame?.dataset.pageId ?? undefined
}

async function main(): Promise<void> {
  const config = readThreadConfig()
  if (config.safeAreaInset) installSafeAreaCssVariables(config.safeAreaInset)
  const pageId = readPageId()
  await installWeuiFont(document)
  bootSkylineRenderEntry({
    createPage: createDefaultSkylinePageFactory(),
    ...(pageId ? { pageId } : {}),
  })
}

void main().catch((error: unknown) => {
  reportThreadError('render', tryReadThreadConfig()?.programId ?? '', error)
})
