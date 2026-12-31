import { describe, expect, it } from 'vitest'
import { pageBehaviorOf } from '../src/index'

describe('pageBehaviorOf', () => {
  it('merges app window defaults with per-page overrides', () => {
    const manifest = {
      app: {
        configuration: {
          effective: {
            window: {
              enablePullDownRefresh: false,
              onReachBottomDistance: 60,
              backgroundColor: '#f5f6f8',
              backgroundColorTop: '#dbeafe',
              backgroundTextStyle: 'light',
              pageOrientation: 'auto',
            },
          },
        },
      },
      pages: [
        {
          path: 'pages/demo/index',
          configuration: {
            effective: {
              enablePullDownRefresh: true,
              disableScroll: true,
              backgroundColorBottom: '#fef3c7',
              homeButton: true,
            },
          },
        },
      ],
    }

    const behavior = pageBehaviorOf(manifest as never, 'pages/demo/index')
    expect(behavior).toEqual({
      enablePullDownRefresh: true,
      onReachBottomDistance: 60,
      disableScroll: true,
      backgroundColor: '#f5f6f8',
      backgroundColorTop: '#dbeafe',
      backgroundColorBottom: '#fef3c7',
      backgroundTextStyle: 'light',
      pageOrientation: 'auto',
      homeButton: true,
    })
  })
})
