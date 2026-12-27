import { resolveAssetReference } from '@tiny-devkit/manifest'
import type { RuntimeManifest, TemplateRegistry } from '@tiny-devkit/runtime'
import { TinyWebSdkError, describeError } from './errors'

/** Either the artifact directory URL or an object with an explicit `baseUrl`. */
export type TinyProgramSource = string | { readonly baseUrl: string }

export type TinyArtifactLoader = {
  /** Absolute URL of the directory that contains `manifest.json`. */
  readonly baseUrl: string
  loadManifest(): Promise<RuntimeManifest>
  loadTemplates(manifest?: RuntimeManifest): Promise<TemplateRegistry>
  loadStyles(manifest?: RuntimeManifest): Promise<Record<string, string>>
  loadService(manifest?: RuntimeManifest): Promise<void>
  loadSubPackage(root: string): Promise<void>
  /** Map an already app-root-normalized path to its served URL. */
  resolveArtifactUrl(assetPath: string): string
  /** Resolve a raw asset reference relative to `sourcePath` (render tree API). */
  resolveAssetUrl(src: string, sourcePath?: string): string | undefined
}

const MANIFEST_SCHEMA_VERSION = 2
const BUILD_HINT = 'Run `tiny build` for this mini-program and point `source` at its output directory.'
// Path characters that `encodeURIComponent` escapes but that do not change URL
// structure. Dev servers that decode with `decodeURI` leave these encoded, so
// scoped npm components (`@vant/...`) would otherwise 404.
const PATH_SAFE_ESCAPES: Record<string, string> = {
  '%3A': ':',
  '%40': '@',
  '%26': '&',
  '%3D': '=',
  '%2B': '+',
  '%24': '$',
  '%2C': ',',
  '%3B': ';',
}

function resolveBaseUrl(source: TinyProgramSource): string {
  const raw = typeof source === 'string' ? source : source?.baseUrl
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new TinyWebSdkError(
      'INVALID_OPTIONS',
      'The program source must be a non-empty artifact directory URL.',
      { hint: 'Pass `source: "/miniprogram"` (the directory that contains manifest.json).' },
    )
  }
  let url: URL
  try {
    const documentBase = typeof location === 'undefined' ? undefined : location.href
    url = documentBase ? new URL(raw, documentBase) : new URL(raw)
  } catch (error) {
    throw new TinyWebSdkError(
      'INVALID_OPTIONS',
      `The program source "${raw}" is not a valid URL.`,
      { hint: 'Pass an absolute URL or a path relative to the embedding page.', cause: error },
    )
  }
  // The query/hash of a directory URL cannot be combined with artifact paths
  // in a portable way; keep them out of every resolved artifact URL.
  url.search = ''
  url.hash = ''
  if (!url.pathname.endsWith('/')) url.pathname = `${url.pathname}/`
  return url.href
}

function assertManifest(value: unknown, manifestUrl: string): RuntimeManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TinyWebSdkError(
      'MANIFEST_INVALID',
      `${manifestUrl} does not contain a runtime manifest object.`,
      { hint: BUILD_HINT },
    )
  }
  const manifest = value as Partial<RuntimeManifest> & Record<string, unknown>
  if (manifest.schemaVersion !== MANIFEST_SCHEMA_VERSION) {
    throw new TinyWebSdkError(
      'MANIFEST_INVALID',
      `Unsupported manifest schemaVersion ${String(manifest.schemaVersion)} at ${manifestUrl}; this SDK expects ${MANIFEST_SCHEMA_VERSION}.`,
      { hint: 'Rebuild the mini-program with a matching @tiny-devkit/cli version.' },
    )
  }
  const entries = manifest.entries
  if (
    !entries
    || typeof entries.service !== 'string'
    || typeof entries.templates !== 'string'
  ) {
    throw new TinyWebSdkError(
      'MANIFEST_INVALID',
      `${manifestUrl} is missing entries.service or entries.templates.`,
      { hint: BUILD_HINT },
    )
  }
  if (!Array.isArray(manifest.pages) || manifest.pages.length === 0) {
    throw new TinyWebSdkError(
      'MANIFEST_INVALID',
      `${manifestUrl} declares no pages.`,
      { hint: 'Check app.json pages and rebuild the mini-program.' },
    )
  }
  if (!Array.isArray(manifest.styles)) {
    throw new TinyWebSdkError(
      'MANIFEST_INVALID',
      `${manifestUrl} is missing the styles list.`,
      { hint: BUILD_HINT },
    )
  }
  return manifest as RuntimeManifest
}

/**
 * Loads one compiled mini-program.
 *
 * Both the host page and the runtime threads use this loader, so artifact
 * paths, the schema check and asset URL rules cannot drift between them.
 */
export function createTinyArtifactLoader(source: TinyProgramSource): TinyArtifactLoader {
  const baseUrl = resolveBaseUrl(source)
  let manifestPromise: Promise<RuntimeManifest> | undefined
  const modulePromises = new Map<string, Promise<unknown>>()

  const artifactUrl = (artifactPath: string): string => {
    const encoded = artifactPath
      .replace(/^\/+/, '')
      .split('/')
      .map((segment) => encodeURIComponent(segment).replace(
        /%(?:3A|40|26|3D|2B|24|2C|3B)/gi,
        (escape) => PATH_SAFE_ESCAPES[escape.toUpperCase()] ?? escape,
      ))
      .join('/')
    return new URL(encoded, baseUrl).href
  }

  const loadText = async (
    url: string,
    code: 'MANIFEST_LOAD_FAILED' | 'ARTIFACT_LOAD_FAILED',
    label: string,
  ): Promise<string> => {
    let response: Response
    try {
      response = await fetch(url, { cache: 'no-store' })
    } catch (error) {
      throw new TinyWebSdkError(
        code,
        `Failed to load ${label} from ${url}: ${describeError(error)}`,
        { hint: BUILD_HINT, cause: error },
      )
    }
    if (!response.ok) {
      throw new TinyWebSdkError(
        code,
        `Failed to load ${label}: ${url} responded with HTTP ${response.status}.`,
        { hint: BUILD_HINT },
      )
    }
    return response.text()
  }

  const loadModule = (url: string, label: string): Promise<unknown> => {
    const cached = modulePromises.get(url)
    if (cached) return cached
    const promise = import(/* @vite-ignore */ url).catch((error: unknown) => {
      throw new TinyWebSdkError(
        'ARTIFACT_LOAD_FAILED',
        `Failed to load ${label} from ${url}: ${describeError(error)}`,
        { hint: BUILD_HINT, cause: error },
      )
    })
    modulePromises.set(url, promise)
    return promise
  }

  const loadManifest = (): Promise<RuntimeManifest> => {
    if (!manifestPromise) {
      const manifestUrl = new URL('manifest.json', baseUrl).href
      manifestPromise = (async () => {
        const text = await loadText(manifestUrl, 'MANIFEST_LOAD_FAILED', 'the runtime manifest')
        let parsed: unknown
        try {
          parsed = JSON.parse(text)
        } catch (error) {
          throw new TinyWebSdkError(
            'MANIFEST_INVALID',
            `${manifestUrl} is not valid JSON (it may be an HTML fallback page).`,
            { hint: BUILD_HINT, cause: error },
          )
        }
        return assertManifest(parsed, manifestUrl)
      })()
    }
    return manifestPromise
  }

  const loadStyles = async (
    manifest?: RuntimeManifest,
  ): Promise<Record<string, string>> => {
    const resolved = manifest ?? await loadManifest()
    const paths = new Set<string>()
    for (const style of resolved.styles) {
      paths.add(style.outputPath)
      if (style.lowPriorityPath) paths.add(style.lowPriorityPath)
      if (style.rawOutputPath) paths.add(style.rawOutputPath)
    }
    const entries = await Promise.all([...paths].map(async (stylePath) => {
      const url = artifactUrl(stylePath)
      const text = await loadText(url, 'ARTIFACT_LOAD_FAILED', `style ${stylePath}`)
      return [stylePath, text] as const
    }))
    return Object.fromEntries(entries)
  }

  const loadTemplates = async (
    manifest?: RuntimeManifest,
  ): Promise<TemplateRegistry> => {
    const resolved = manifest ?? await loadManifest()
    const url = artifactUrl(resolved.entries.templates)
    const loaded = await loadModule(url, 'templates') as { default?: unknown }
    if (!loaded || typeof loaded.default !== 'object' || loaded.default === null) {
      throw new TinyWebSdkError(
        'ARTIFACT_LOAD_FAILED',
        `${url} does not export a default template registry.`,
        { hint: BUILD_HINT },
      )
    }
    return loaded.default as TemplateRegistry
  }

  const loadService = async (manifest?: RuntimeManifest): Promise<void> => {
    const resolved = manifest ?? await loadManifest()
    const url = artifactUrl(resolved.entries.service)
    await loadModule(url, 'the service bundle').catch((error: unknown) => {
      throw new TinyWebSdkError(
        'ARTIFACT_LOAD_FAILED',
        `Failed to execute the service bundle from ${url}: ${describeError(error)}`,
        { hint: BUILD_HINT, cause: error },
      )
    })
  }

  const loadSubPackage = async (root: string): Promise<void> => {
    const manifest = await loadManifest()
    const pkg = manifest.subPackages?.find((item) => item.root === root)
    if (!pkg?.service) return
    await loadModule(artifactUrl(pkg.service), `subpackage ${root}`)
  }

  return {
    baseUrl,
    loadManifest,
    loadTemplates,
    loadStyles,
    loadService,
    loadSubPackage,
    resolveArtifactUrl: (assetPath) => artifactUrl(assetPath),
    resolveAssetUrl(src, sourcePath) {
      const reference = resolveAssetReference(sourcePath || '', src)
      if (!reference) return undefined
      return `${artifactUrl(reference.path)}${reference.suffix}`
    },
  }
}
