/**
 * Skyline renderer configuration types and pure manifest resolution helpers.
 *
 * Mirrors WeChat 3.17.5 `app.json` / `<page>.json` `renderer` and
 * `rendererOptions.skyline` schema so compiler, runtime and hosts agree on one
 * normalized view.
 */

export type RendererKind = 'webview' | 'skyline'

export type SkylineStyleIsolationMode = 'isolated' | 'legacy'

export type SkylineRendererOptions = {
  defaultDisplayBlock: boolean
  defaultContentBox: boolean
  tagNameStyleIsolation: SkylineStyleIsolationMode
  keyframeStyleIsolation: SkylineStyleIsolationMode
  enableImagePreload: boolean
  enableScrollViewAutoSize: boolean
}

export const DEFAULT_SKYLINE_RENDERER_OPTIONS: Readonly<SkylineRendererOptions> = {
  defaultDisplayBlock: false,
  defaultContentBox: false,
  tagNameStyleIsolation: 'isolated',
  keyframeStyleIsolation: 'isolated',
  enableImagePreload: false,
  enableScrollViewAutoSize: true,
}

type ManifestLike = {
  app?: { configuration?: { effective?: Record<string, unknown> } }
  pages: Array<{
    path: string
    configuration?: { effective?: Record<string, unknown> }
  }>
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function readRendererKind(value: unknown): RendererKind | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  if (normalized === 'skyline') return 'skyline'
  if (normalized === 'webview') return 'webview'
  return undefined
}

function readSkylineBlock(config: Record<string, unknown> | undefined): {
  legacyDisplayBlock?: boolean
  skyline?: Record<string, unknown>
} {
  const options = asRecord(config?.rendererOptions)
  if (!options) return {}
  return {
    ...(typeof options.defaultDisplayBlock === 'boolean'
      ? { legacyDisplayBlock: options.defaultDisplayBlock }
      : {}),
    ...(asRecord(options.skyline) ? { skyline: asRecord(options.skyline) } : {}),
  }
}

function applySkylineBlock(
  target: SkylineRendererOptions,
  block: { legacyDisplayBlock?: boolean; skyline?: Record<string, unknown> },
): void {
  if (typeof block.legacyDisplayBlock === 'boolean') {
    target.defaultDisplayBlock = block.legacyDisplayBlock
  }
  const skyline = block.skyline
  if (!skyline) return
  if (typeof skyline.defaultDisplayBlock === 'boolean') {
    target.defaultDisplayBlock = skyline.defaultDisplayBlock
  }
  if (typeof skyline.defaultContentBox === 'boolean') {
    target.defaultContentBox = skyline.defaultContentBox
  }
  if (skyline.tagNameStyleIsolation === 'isolated' || skyline.tagNameStyleIsolation === 'legacy') {
    target.tagNameStyleIsolation = skyline.tagNameStyleIsolation
  }
  if (skyline.keyframeStyleIsolation === 'isolated' || skyline.keyframeStyleIsolation === 'legacy') {
    target.keyframeStyleIsolation = skyline.keyframeStyleIsolation
  }
  if (typeof skyline.enableImagePreload === 'boolean') {
    target.enableImagePreload = skyline.enableImagePreload
  }
  if (typeof skyline.enableScrollViewAutoSize === 'boolean') {
    target.enableScrollViewAutoSize = skyline.enableScrollViewAutoSize
  }
}

/** Resolve the effective renderer for a page (`page.json` overrides `app.json`). */
export function resolvePageRenderer(
  manifest: ManifestLike,
  pagePath: string | undefined,
): RendererKind {
  const normalized = pagePath?.replace(/^\/+/, '').split(/[?#]/, 1)[0]
  const page = normalized
    ? manifest.pages.find((entry) => entry.path === normalized)
    : undefined
  const pageRenderer = readRendererKind(page?.configuration?.effective?.renderer)
  if (pageRenderer) return pageRenderer
  const appRenderer = readRendererKind(manifest.app?.configuration?.effective?.renderer)
  return appRenderer ?? 'webview'
}

/** True when the app default or any declared page uses Skyline. */
export function manifestUsesSkyline(manifest: ManifestLike): boolean {
  if (readRendererKind(manifest.app?.configuration?.effective?.renderer) === 'skyline') {
    return true
  }
  return manifest.pages.some(
    (page) => readRendererKind(page.configuration?.effective?.renderer) === 'skyline',
  )
}

/** Resolve effective Skyline feature flags for one page (`app.json` merged with `page.json`). */
export function resolveSkylineOptions(
  manifest: ManifestLike,
  pagePath?: string,
): SkylineRendererOptions {
  const result: SkylineRendererOptions = { ...DEFAULT_SKYLINE_RENDERER_OPTIONS }
  applySkylineBlock(result, readSkylineBlock(manifest.app?.configuration?.effective))
  const normalized = pagePath?.replace(/^\/+/, '').split(/[?#]/, 1)[0]
  const page = normalized
    ? manifest.pages.find((entry) => entry.path === normalized)
    : undefined
  if (page) {
    applySkylineBlock(result, readSkylineBlock(page.configuration?.effective))
  }
  return result
}
