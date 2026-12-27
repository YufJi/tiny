import type { SystemInfo } from '@tiny-devkit/api'
import type {
  TinyThreadAppBaseInfo,
  TinyThreadMenuButtonRect,
  TinyThreadSafeAreaInset,
} from './threads/thread-config'

export type TinyWebDeviceOptions = {
  /** Overrides browser-derived facts; geometry of the container is used by default. */
  systemInfo?: Partial<SystemInfo>
  appBaseInfo?: Partial<TinyThreadAppBaseInfo>
  /** Emulate CSS safe-area insets inside a non-WebView preview surface. */
  safeAreaInset?: TinyThreadSafeAreaInset
  /** Explicit `wx.getMenuButtonBoundingClientRect()` geometry. */
  menuButton?: TinyThreadMenuButtonRect
}

export type TinyWebDeviceFacts = {
  getSystemInfo(): SystemInfo
  getAppBaseInfo(): TinyThreadAppBaseInfo
}

const DEFAULT_SDK_VERSION = '3.17.5'

/**
 * Browser-derived WeChat host facts.
 *
 * Window geometry follows the embed container, not the whole browser viewport,
 * so a container-sized mini-program sees the same numbers an iPhone WebView
 * would see. The service thread reads these through the synchronous channel on
 * every call, which keeps them in sync after a resize.
 */
export function createTinyWebDevice(
  container: HTMLElement,
  device: TinyWebDeviceOptions = {},
): TinyWebDeviceFacts {
  const view = container.ownerDocument?.defaultView
    ?? (typeof window === 'undefined' ? undefined : window)

  const getSystemInfo = (): SystemInfo => {
    // Use layout dimensions rather than the transformed box: a simulated
    // device frame may be CSS-scaled while the mini-program still sees its
    // logical screen size.
    const width = Math.round(container.clientWidth) || view?.innerWidth || 375
    const height = Math.round(container.clientHeight) || view?.innerHeight || 667
    // A full-height phone viewport (e.g. the 375x812 iPhone 12/13 mini the
    // WeChat simulator and the iOS client use) has a notch / Dynamic Island;
    // shorter embeds keep the classic 20px status bar.
    const baseStatusBarHeight = height >= 800 ? 47 : 20
    const base: SystemInfo = {
      SDKVersion: DEFAULT_SDK_VERSION,
      language: view?.navigator?.language || 'zh_CN',
      platform: 'devtools',
      system: 'iOS 16.0',
      model: 'iPhone 13',
      brand: 'devtools',
      statusBarHeight: baseStatusBarHeight,
      pixelRatio: view?.devicePixelRatio || 1,
      windowWidth: width,
      windowHeight: height,
      screenWidth: view?.screen?.width ?? width,
      screenHeight: view?.screen?.height ?? height,
      safeArea: {
        top: baseStatusBarHeight,
        bottom: height,
        left: 0,
        right: width,
        width,
        height: height - baseStatusBarHeight,
      },
    }
    const overrides = device.systemInfo ?? {}
    const merged: SystemInfo = { ...base, ...overrides }
    const finalWidth = merged.windowWidth
    const finalHeight = merged.windowHeight
    const statusBarHeight = merged.statusBarHeight ?? baseStatusBarHeight
    return {
      ...merged,
      statusBarHeight,
      safeArea: overrides.safeArea ?? {
        top: statusBarHeight,
        bottom: finalHeight,
        left: 0,
        right: finalWidth,
        width: finalWidth,
        height: finalHeight - statusBarHeight,
      },
    }
  }

  const getAppBaseInfo = (): TinyThreadAppBaseInfo => {
    const prefersDark = view?.matchMedia?.('(prefers-color-scheme: dark)').matches === true
    return {
      version: '8.0.0',
      host: 'WeChat',
      enableDebug: false,
      theme: prefersDark ? 'dark' : 'light',
      ...device.appBaseInfo,
    }
  }

  return { getSystemInfo, getAppBaseInfo }
}
