import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'

export type RegisterFn = (tag: string, definition: glassEasel.GeneralComponentDefinition) => void

export type SkylineHostRequestFn = (
  method: string,
  payload: Record<string, unknown>,
) => Promise<unknown>

/** Narrow port for calling wx navigation / system / navigation-bar APIs without hardcoding globalThis everywhere. */
export type SkylineWxApiPort = {
  navigateTo?: (opts: { url: string }) => void
  redirectTo?: (opts: { url: string }) => void
  switchTab?: (opts: { url: string }) => void
  reLaunch?: (opts: { url: string }) => void
  navigateBack?: (opts: { delta: number }) => void
  setNavigationBarTitle?: (opts: { title: string }) => void
  showNavigationBarLoading?: () => void
  hideNavigationBarLoading?: () => void
  setNavigationBarColor?: (opts: {
    frontColor: string
    backgroundColor: string
    animation?: { duration?: number; timingFunc?: string }
  }) => void
  setBackgroundColor?: (opts: {
    backgroundColor?: string
    backgroundColorTop?: string
    backgroundColorBottom?: string
  }) => void
  setBackgroundTextStyle?: (opts: { textStyle: string }) => void
  pageScrollTo?: (opts: { scrollTop?: number; duration?: number; selector?: string; offsetTop?: number }) => void
  getSystemInfoSync?: () => { windowWidth?: number; windowHeight?: number }
}

export type SkylineSelectorQuery = {
  select: (selector: string) => {
    boundingClientRect: (cb?: (rect: Record<string, unknown> | null) => void) => {
      exec: (done?: (res: Array<Record<string, unknown> | null>) => void) => void
    }
  }
}

export type SkylineCreateSelectorQueryFn = (component: unknown) => SkylineSelectorQuery

export type SkylineComponentPorts = {
  getHostRequest: () => SkylineHostRequestFn | undefined
  getWxApi: () => SkylineWxApiPort | undefined
  getCreateSelectorQuery?: () => SkylineCreateSelectorQueryFn | undefined
}

export function resolveDefaultWxApi(): SkylineWxApiPort | undefined {
  return (globalThis as Record<string, unknown>).wx as SkylineWxApiPort | undefined
}
