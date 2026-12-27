export type EasingFn = ((t: number) => number) & {
  __tinyEasingSpec?: string
}

function tagEasing(fn: (t: number) => number, spec: string): EasingFn {
  const tagged = fn as EasingFn
  tagged.__tinyEasingSpec = spec
  return tagged
}

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFn {
  const sampleX = (u: number): number => (
    ((1 - 3 * x2 + 3 * x1) * u + (3 * x2 - 6 * x1)) * u + 3 * x1
  ) * u
  const sampleY = (u: number): number => (
    ((1 - 3 * y2 + 3 * y1) * u + (3 * y2 - 6 * y1)) * u + 3 * y1
  ) * u
  const slopeX = (u: number): number => (
    3 * (1 - 3 * x2 + 3 * x1) * u * u + 2 * (3 * x2 - 6 * x1) * u + 3 * x1
  )
  return tagEasing((t: number): number => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    let u = t
    for (let i = 0; i < 6; i += 1) {
      const dx = sampleX(u) - t
      const d = slopeX(u)
      if (Math.abs(dx) < 1e-5 || Math.abs(d) < 1e-6) break
      u -= dx / d
    }
    if (u < 0 || u > 1) {
      let lo = 0
      let hi = 1
      u = t
      for (let i = 0; i < 12; i += 1) {
        const x = sampleX(u)
        if (Math.abs(x - t) < 1e-5) break
        if (x < t) lo = u
        else hi = u
        u = (lo + hi) * 0.5
      }
    }
    return sampleY(Math.max(0, Math.min(1, u)))
  }, `cubic-bezier(${x1},${y1},${x2},${y2})`)
}

export function describeEasingForNative(fn: unknown): string | undefined {
  if (typeof fn !== 'function') return undefined
  return (fn as EasingFn).__tinyEasingSpec
}

function createEasingLibrary(): Record<string, unknown> {
  const linear = tagEasing((t: number): number => t, 'linear')
  const quad = tagEasing((t: number): number => t * t, 'quad')
  const cubic = tagEasing((t: number): number => t * t * t, 'cubic')
  const poly = (n: number): EasingFn => tagEasing((t: number) => Math.pow(t, n), `poly(${n})`)
  const sin = tagEasing((t: number): number => 1 - Math.cos((t * Math.PI) / 2), 'sin')
  const circle = tagEasing((t: number): number => 1 - Math.sqrt(Math.max(0, 1 - t * t)), 'circle')
  const exp = tagEasing((t: number): number => Math.pow(2, 10 * (t - 1)), 'exp')
  const ease = cubicBezier(0.42, 0, 1, 1)
  const step = tagEasing((t: number): number => (t >= 1 ? 1 : 0), 'step')
  const easeIn = (fn: (t: number) => number = ease) => fn
  const easeOut = (fn: (t: number) => number = ease): EasingFn => tagEasing(
    (t: number) => 1 - fn(1 - t),
    'ease-out',
  )
  const easeInOut = (fn: (t: number) => number = ease): EasingFn => tagEasing(
    (t: number) => (t < 0.5 ? fn(t * 2) / 2 : 1 - fn((1 - t) * 2) / 2),
    'ease-in-out',
  )
  return {
    linear,
    ease,
    step,
    quad,
    cubic,
    poly,
    sin,
    circle,
    exp,
    bezier: cubicBezier,
    in: easeIn,
    out: easeOut,
    inOut: easeInOut,
  }
}

export const EASING = createEasingLibrary()
