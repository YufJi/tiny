import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  readThreadConfig,
  serializeThreadConfig,
  THREAD_CONFIG_GLOBAL,
  THREAD_CONFIG_HASH_KEY,
  encodeThreadConfig,
} from '../src/threads/thread-config'

afterEach(() => {
  vi.unstubAllGlobals()
  delete (globalThis as Record<string, unknown>)[THREAD_CONFIG_GLOBAL]
})

describe('serializeThreadConfig', () => {
  test('cannot terminate the inline script element', () => {
    const serialized = serializeThreadConfig({
      baseUrl: 'https://example.test/app/',
      appId: 'demo</script><script>alert(1)</script>',
      programId: 'p1',
      apiCapabilities: ['network.request'],
      appBaseInfo: {
        version: '8.0.0',
        host: 'WeChat',
        enableDebug: false,
        theme: 'light',
      },
    })
    expect(serialized).not.toContain('</script')
    expect(JSON.parse(serialized).appId).toBe('demo</script><script>alert(1)</script>')
  })

  test('round-trips configuration through a URL fragment', () => {
    const config = {
      baseUrl: 'https://example.test/app/',
      appId: 'demo',
      programId: 'p1',
      apiCapabilities: ['network.request'],
      appBaseInfo: {
        version: '8.0.0',
        host: 'WeChat',
        enableDebug: false,
        theme: 'light' as const,
      },
    }
    const encoded = encodeThreadConfig(config)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    vi.stubGlobal('location', {
      hash: `#${THREAD_CONFIG_HASH_KEY}=${encoded}`,
    })
    expect(readThreadConfig()).toEqual(config)
  })
})
