import { describe, expect, test } from 'vitest'
import {
  DEFAULT_SKYLINE_RENDERER_OPTIONS,
  manifestUsesSkyline,
  resolvePageRenderer,
  resolveSkylineOptions,
} from '../src/index'

describe('Skyline manifest helpers', () => {
  test('resolves app-level and per-page renderer overrides', () => {
    const manifest = {
      app: { configuration: { effective: { renderer: 'webview' } } },
      pages: [
        { path: 'pages/web/web', configuration: { effective: {} } },
        { path: 'pages/sky/sky', configuration: { effective: { renderer: 'skyline' } } },
      ],
    }
    expect(resolvePageRenderer(manifest, 'pages/web/web')).toBe('webview')
    expect(resolvePageRenderer(manifest, '/pages/sky/sky?a=1')).toBe('skyline')
    expect(manifestUsesSkyline(manifest)).toBe(true)
  })

  test('merges app and page rendererOptions.skyline with defaults', () => {
    const manifest = {
      app: {
        configuration: {
          effective: {
            renderer: 'skyline',
            rendererOptions: {
              skyline: {
                defaultDisplayBlock: true,
                tagNameStyleIsolation: 'legacy',
              },
            },
          },
        },
      },
      pages: [
        {
          path: 'pages/a/a',
          configuration: {
            effective: {
              rendererOptions: {
                skyline: {
                  defaultContentBox: true,
                  defaultDisplayBlock: false,
                },
              },
            },
          },
        },
      ],
    }

    expect(resolveSkylineOptions(manifest)).toEqual({
      ...DEFAULT_SKYLINE_RENDERER_OPTIONS,
      defaultDisplayBlock: true,
      tagNameStyleIsolation: 'legacy',
    })
    expect(resolveSkylineOptions(manifest, 'pages/a/a')).toEqual({
      ...DEFAULT_SKYLINE_RENDERER_OPTIONS,
      defaultDisplayBlock: false,
      defaultContentBox: true,
      tagNameStyleIsolation: 'legacy',
    })
  })
})
