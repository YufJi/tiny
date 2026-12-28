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
  setNavigationBarColor?: (opts: { frontColor: string; backgroundColor: string }) => void
  getSystemInfoSync?: () => { windowWidth?: number; windowHeight?: number }
}

export type SkylineComponentPorts = {
  getHostRequest: () => SkylineHostRequestFn | undefined
  getWxApi: () => SkylineWxApiPort | undefined
}

export function resolveDefaultWxApi(): SkylineWxApiPort | undefined {
  return (globalThis as Record<string, unknown>).wx as SkylineWxApiPort | undefined
}
