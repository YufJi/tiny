import { describe, expect, test } from 'vitest'
import { createDevtoolApiHost } from '../src/host-api'

describe('devtool navigation chrome', () => {
  test('leaves general browser APIs to the Web SDK defaults', () => {
    const { apiHandlers, syncApiHandlers } = createDevtoolApiHost()
    expect(apiHandlers['system.info']).toBeUndefined()
    expect(syncApiHandlers).toEqual({})
  })

  test('forwards title, color and loading mutations to the host chrome', () => {
    const events: Array<[string, Record<string, unknown>]> = []
    let shareMenuVisible = true
    const { apiHandlers: handlers } = createDevtoolApiHost({
      onNavigation: (action, params) => events.push([action, params]),
      onShareMenu: (visible) => { shareMenuVisible = visible },
    })
    handlers['navigation.title']!({ title: 'Details' })
    handlers['navigation.color']!({ frontColor: '#ffffff', backgroundColor: '#111111' })
    handlers['navigation.loading']!({ visible: true })
    handlers['navigation.loading']!({ visible: false })
    handlers['share.menu']!({ action: 'hideShareMenu' })
    expect(shareMenuVisible).toBe(false)
    handlers['share.menu']!({ action: 'showShareMenu' })
    expect(shareMenuVisible).toBe(true)

    expect(events).toEqual([
      ['title', { title: 'Details' }],
      ['color', { frontColor: '#ffffff', backgroundColor: '#111111' }],
      ['loading', { visible: true }],
      ['loading', { visible: false }],
    ])
  })

  test('page chrome APIs reach the host chrome', () => {
    const events: Array<[string, Record<string, unknown>]> = []
    const { apiHandlers: handlers } = createDevtoolApiHost({
      onNavigation: (action, params) => events.push([action, params]),
    })
    handlers['navigation.topBarText']!({ text: 'Top' })
    handlers['page.backgroundColor']!({ backgroundColor: '#f0f0f0' })
    handlers['page.backgroundTextStyle']!({ textStyle: 'light' })
    handlers['page.alertBeforeUnload']!({ message: 'Leave?' })
    handlers['page.disableAlertBeforeUnload']!({})

    expect(events).toEqual([
      ['topBarText', { text: 'Top' }],
      ['background', { backgroundColor: '#f0f0f0', backgroundColorTop: undefined, backgroundColorBottom: undefined }],
      ['backgroundTextStyle', { textStyle: 'light' }],
      ['alertBeforeUnload', { message: 'Leave?' }],
      ['disableAlertBeforeUnload', {}],
    ])
  })

  test('window size reaches the chrome', () => {
    const events: Array<[string, Record<string, unknown>]> = []
    const { apiHandlers: handlers } = createDevtoolApiHost({
      onNavigation: (action, params) => events.push([action, params]),
    })
    const result = handlers['page.setWindowSize']!({ width: 320, height: 640 })
    expect(result).toEqual({ errMsg: 'setWindowSize:ok' })
    expect(events).toEqual([['windowSize', { width: 320, height: 640 }]])
  })

  test('hideHomeButton reaches the chrome', () => {
    const events: Array<[string, Record<string, unknown>]> = []
    const { apiHandlers: handlers } = createDevtoolApiHost({
      onNavigation: (action, params) => events.push([action, params]),
    })
    handlers['page.hideHomeButton']!({})
    expect(events).toEqual([['hideHomeButton', {}]])
  })
})
