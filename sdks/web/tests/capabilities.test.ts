import { describe, expect, test } from 'vitest'
import { collectApiCapabilities } from '../src/capabilities'

describe('collectApiCapabilities', () => {
  test('lists installed handlers, sync handlers and HostCore keys in a stable order', () => {
    const capabilities = collectApiCapabilities(
      { 'network.request': () => undefined, 'storage.get': () => undefined },
      { 'system.info': () => undefined, 'network.request': () => undefined },
      ['navigate.to', 'page.stopPullDownRefresh'],
    )
    expect(capabilities.apis).toEqual([
      'navigate.to',
      'network.request',
      'page.stopPullDownRefresh',
      'storage.get',
      'system.info',
    ])
    expect(Object.isFrozen(capabilities.apis)).toBe(true)
  })

  test('does not advertise a disabled or non-function handler', () => {
    const capabilities = collectApiCapabilities(
      { 'network.request': undefined, 'ui.toast': () => undefined },
      {},
      [],
    )
    expect(capabilities.apis).toEqual(['ui.toast'])
  })
})
