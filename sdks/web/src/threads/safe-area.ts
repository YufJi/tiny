import type { TinyThreadSafeAreaInset } from './thread-config'

const SAFE_AREA_EXPRESSION =
  /(?:env|constant)\(\s*safe-area-inset-(top|right|bottom|left)\s*(?:,\s*[^)]*)?\)/g

export const SAFE_AREA_SIDES = ['top', 'right', 'bottom', 'left'] as const

/**
 * Resolve `env(safe-area-inset-*)` to the simulated device values.
 *
 * A browser iframe does not expose the native WebView's safe-area environment,
 * so a host that renders inside a device frame can supply the inset values
 * instead of leaking the desktop window's geometry into the mini program.
 */
export function resolveSafeAreaCss(css: string, inset: TinyThreadSafeAreaInset): string {
  return css.replace(
    SAFE_AREA_EXPRESSION,
    (_expression, side: (typeof SAFE_AREA_SIDES)[number]) => `${inset[side]}px`,
  )
}

/**
 * Override the fallback custom properties consumed by built-in component
 * styles. Must run in the render document before the render tree mounts.
 */
export function installSafeAreaCssVariables(inset: TinyThreadSafeAreaInset): void {
  if (typeof document === 'undefined') return
  for (const side of SAFE_AREA_SIDES) {
    document.documentElement.style.setProperty(`--safe-area-inset-${side}`, `${inset[side]}px`)
  }
}
