import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { API_CATALOG } from '../src/catalog'
import { COMPONENT_COMMAND } from '../src/map-context'

const root = new URL('../../../', import.meta.url)
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8')

describe('core host capability contracts', () => {
  test('the map context mirrors the runtime component control constants', () => {
    const controls = read('packages/runtime/src/tree-protocol/controls.ts')
    const domain = /COMPONENT_CONTROL\s*=\s*Object\.freeze\(\{\s*domain:\s*'([^']+)'/.exec(controls)?.[1]
    const invoke = /COMPONENT_CONTROL[\s\S]*?invoke:\s*'([^']+)'/.exec(controls)?.[1]
    expect(COMPONENT_COMMAND).toEqual({ domain, invoke })
  })

  test('every catalog host key uses a valid protocol key shape', () => {
    for (const [name, descriptor] of Object.entries(API_CATALOG)) {
      const host = (descriptor as { host?: string }).host
      if (!host) continue
      expect(host, `${name} has an invalid host key "${host}"`).toMatch(
        /^[a-z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9]*)*$/,
      )
    }
  })
})
