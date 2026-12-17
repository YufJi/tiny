import { afterEach, describe, expect, test, vi } from 'vitest'
import { createTinyArtifactLoader } from '../src/artifacts'

const baseUrl = 'https://example.test/miniprogram/'

const manifest = {
  schemaVersion: 2,
  entries: { service: 'service.js', templates: 'templates.js' },
  pages: [{ path: 'pages/index/index' }],
  components: [],
  styles: [
    {
      path: 'app.wxss',
      sourcePath: 'app.wxss',
      outputPath: 'styles/app.wxss.css',
      lowPriorityPath: 'styles/app.wxss.low.css',
    },
  ],
}

function responseFor(url: string): Response {
  if (url === `${baseUrl}manifest.json`) {
    return new Response(JSON.stringify(manifest), { status: 200 })
  }
  if (url.startsWith(`${baseUrl}styles/`)) {
    return new Response(`/* ${url} */`, { status: 200 })
  }
  return new Response('not found', { status: 404 })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createTinyArtifactLoader', () => {
  test('normalizes the base URL and resolves artifact and asset paths', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => responseFor(String(input)))
    vi.stubGlobal('fetch', fetchMock)

    const loader = createTinyArtifactLoader('https://example.test/miniprogram')
    expect(loader.baseUrl).toBe(baseUrl)
    expect(loader.resolveAssetUrl('/images/logo.png?v=1', 'pages/index/index.wxss'))
      .toBe(`${baseUrl}images/logo.png?v=1`)
    expect(loader.resolveAssetUrl('/miniprogram_npm/@vant/weapp/cell/index.wxss.css', ''))
      .toBe(`${baseUrl}miniprogram_npm/@vant/weapp/cell/index.wxss.css`)
    expect(loader.resolveAssetUrl('https://cdn.example/logo.png', '')).toBeUndefined()

    const loaded = await loader.loadManifest()
    expect(loaded.schemaVersion).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // The manifest fetch is cached for the lifetime of the loader.
    await loader.loadManifest()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('loads every normal and low-priority style once', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => responseFor(String(input)))
    vi.stubGlobal('fetch', fetchMock)

    const loader = createTinyArtifactLoader(baseUrl)
    const styles = await loader.loadStyles()
    expect(styles['styles/app.wxss.css']).toBe(`/* ${baseUrl}styles/app.wxss.css */`)
    expect(styles['styles/app.wxss.low.css']).toBe(
      `/* ${baseUrl}styles/app.wxss.low.css */`,
    )
  })

  test('reports a non-JSON manifest with an actionable error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html></html>', { status: 200 })))
    const loader = createTinyArtifactLoader(baseUrl)
    await expect(loader.loadManifest()).rejects.toMatchObject({
      code: 'MANIFEST_INVALID',
    })
  })

  test('rejects an unsupported manifest schema', async () => {
    const future = { ...manifest, schemaVersion: 3 }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (
      String(input).endsWith('manifest.json')
        ? new Response(JSON.stringify(future), { status: 200 })
        : new Response('not found', { status: 404 })
    )))
    const loader = createTinyArtifactLoader(baseUrl)
    await expect(loader.loadManifest()).rejects.toMatchObject({
      code: 'MANIFEST_INVALID',
      message: expect.stringContaining('schemaVersion 3'),
    })
  })

  test('surfaces an HTTP failure with a build hint', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('missing', { status: 404 })))
    const loader = createTinyArtifactLoader(baseUrl)
    await expect(loader.loadManifest()).rejects.toMatchObject({
      code: 'MANIFEST_LOAD_FAILED',
      hint: expect.stringContaining('tiny build'),
    })
  })
})
