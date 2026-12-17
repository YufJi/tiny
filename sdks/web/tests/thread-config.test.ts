import { describe, expect, test } from 'vitest'
import { serializeThreadConfig } from '../src/threads/thread-config'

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
})
