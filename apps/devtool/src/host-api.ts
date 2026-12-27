import type { HostApiHandlers, SyncApiHandlers } from '@tiny-devkit/api'

export type DevtoolNavigationAction =
  | 'title'
  | 'color'
  | 'loading'
  | 'topBarText'
  | 'background'
  | 'backgroundTextStyle'
  | 'alertBeforeUnload'
  | 'disableAlertBeforeUnload'
  | 'windowSize'
  | 'hideHomeButton'

export type DevtoolApiOptions = {
  /** Mirror navigation-bar mutations into the host chrome. */
  onNavigation?: (action: DevtoolNavigationAction, params: Record<string, unknown>) => void
  /** `wx.showShareMenu` / `wx.hideShareMenu` visibility for the host menu. */
  onShareMenu?: (visible: boolean) => void
}

export type DevtoolApiHost = {
  apiHandlers: HostApiHandlers
  syncApiHandlers: SyncApiHandlers
}

/**
 * Debugger-specific host API overrides.
 *
 * General browser APIs (storage, network, media, filesystem, workers, overlays,
 * system facts, …) come from `@tiny-devkit/web-sdk`. This module only adds the chrome
 * and page capabilities the debugger visualises in its host UI.
 */
export function createDevtoolApiHost(options: DevtoolApiOptions = {}): DevtoolApiHost {
  return {
    apiHandlers: {
      'navigation.title': (params) => {
        if (typeof document !== 'undefined') document.title = String(params.title ?? '')
        options.onNavigation?.('title', params)
        return { errMsg: 'setNavigationBarTitle:ok' }
      },
      'navigation.color': (params) => {
        options.onNavigation?.('color', params)
        return { errMsg: 'setNavigationBarColor:ok' }
      },
      'navigation.loading': (params) => {
        options.onNavigation?.('loading', params)
        return { errMsg: 'showNavigationBarLoading:ok' }
      },
      'navigation.topBarText': (params) => {
        options.onNavigation?.('topBarText', { text: String(params.text ?? '') })
        return { errMsg: 'setTopBarText:ok' }
      },
      'page.backgroundColor': (params) => {
        options.onNavigation?.('background', {
          backgroundColor: String(params.backgroundColor ?? ''),
          backgroundColorTop: params.backgroundColorTop,
          backgroundColorBottom: params.backgroundColorBottom,
        })
        return { errMsg: 'setBackgroundColor:ok' }
      },
      'page.backgroundTextStyle': (params) => {
        options.onNavigation?.('backgroundTextStyle', { textStyle: String(params.textStyle ?? 'dark') })
        return { errMsg: 'setBackgroundTextStyle:ok' }
      },
      'page.hideHomeButton': () => {
        options.onNavigation?.('hideHomeButton', {})
        return { errMsg: 'hideHomeButton:ok' }
      },
      'page.setWindowSize': (params) => {
        const width = Number(params.width ?? 0)
        const height = Number(params.height ?? 0)
        if (width <= 0 || height <= 0) {
          return Promise.reject(new Error('setWindowSize:fail width and height are required'))
        }
        options.onNavigation?.('windowSize', { width, height })
        return { errMsg: 'setWindowSize:ok' }
      },
      'page.alertBeforeUnload': (params) => {
        options.onNavigation?.('alertBeforeUnload', { message: String(params.message ?? '') })
        return { errMsg: 'enableAlertBeforeUnload:ok' }
      },
      'page.disableAlertBeforeUnload': () => {
        options.onNavigation?.('disableAlertBeforeUnload', {})
        return { errMsg: 'disableAlertBeforeUnload:ok' }
      },
      'share.menu': (params) => {
        const action = String(params.action ?? '')
        if (action === 'showShareMenu') options.onShareMenu?.(true)
        else if (action === 'hideShareMenu') options.onShareMenu?.(false)
        return { errMsg: `${action || 'share'}:ok` }
      },
    },
    syncApiHandlers: {},
  }
}
