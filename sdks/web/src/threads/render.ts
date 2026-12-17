import type { PageBehaviorConfig } from '@tiny/manifest'
import { bootRenderEntry } from '@tiny/host-web'
import { createTinyArtifactLoader } from '../artifacts'
import { installSafeAreaCssVariables } from './safe-area'
import {
  readThreadConfig,
  reportThreadError,
  tryReadThreadConfig,
} from './thread-config'

type RenderPageConfig = {
  pageId?: string
  pageBehavior?: Partial<PageBehaviorConfig>
}

function readRenderPageConfig(): RenderPageConfig {
  const search = new URLSearchParams(window.location.search)
  let frame: HTMLElement | null = null
  try {
    frame = window.frameElement as HTMLElement | null
  } catch {
    // A cross-origin host does not expose frameElement; query parameters are
    // the fallback for served thread documents.
  }
  const pageId = search.get('pageId') ?? frame?.dataset.pageId ?? undefined
  let pageBehavior: Partial<PageBehaviorConfig> | undefined
  const rawBehavior = frame?.dataset.pageBehavior
  if (rawBehavior) {
    try {
      const parsed: unknown = JSON.parse(rawBehavior)
      if (parsed && typeof parsed === 'object') {
        pageBehavior = parsed as Partial<PageBehaviorConfig>
      }
    } catch {
      // Ignore malformed host metadata; the defaults below still work.
    }
  }
  if (!pageBehavior && (search.has('enablePullDownRefresh') || search.has('onReachBottomDistance'))) {
    pageBehavior = {
      enablePullDownRefresh: search.get('enablePullDownRefresh') === '1',
      onReachBottomDistance: Number(search.get('onReachBottomDistance') ?? 50),
    }
  }
  return {
    ...(pageId ? { pageId } : {}),
    ...(pageBehavior ? { pageBehavior } : {}),
  }
}

async function main(): Promise<void> {
  const config = readThreadConfig()
  if (config.safeAreaInset) installSafeAreaCssVariables(config.safeAreaInset)
  const loader = createTinyArtifactLoader(config.baseUrl)
  bootRenderEntry({
    ...readRenderPageConfig(),
    loadTemplates: () => loader.loadTemplates().catch((error: unknown) => {
      reportThreadError('render', config.programId, error)
      throw error
    }),
    resolveAssetUrl: (src, sourcePath) => loader.resolveAssetUrl(src, sourcePath),
  })
}

void main().catch((error: unknown) => {
  reportThreadError('render', tryReadThreadConfig()?.programId ?? '', error)
})
