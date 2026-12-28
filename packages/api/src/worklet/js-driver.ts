import { WORKLET_SYMBOLS } from '@tiny-devkit/manifest'

const FRAME_MS = 16

export type AnimationContext = {
  current: number
  timestamp: number
  startTime: number
  started: boolean
  velocity: number
  finished: boolean
}

export type AnimationRunner = {
  [WORKLET_SYMBOLS.animation]: true
  [WORKLET_SYMBOLS.nativeSpec]?: Record<string, unknown>
  onStart?: (state: AnimationContext, current: number, now: number) => void
  onFrame: (state: AnimationContext, now: number) => boolean
  callback?: (finished: boolean) => void
}

export function isAnimationRunner(value: unknown): value is AnimationRunner {
  return Boolean(
    value
    && typeof value === 'object'
    && (value as Record<symbol, unknown>)[WORKLET_SYMBOLS.animation] === true,
  )
}

/** Software 16ms timer driver used when no native UI-thread Worklet host is attached. */
export function createJsAnimationDriver(options: {
  getCurrent: () => number
  onFrameValue: (nextValue: number) => void
}): {
  start: (runner: AnimationRunner) => void
  stop: (finished: boolean) => void
} {
  let activeTimer: ReturnType<typeof setTimeout> | undefined
  let activeRunner: AnimationRunner | undefined

  const stop = (finished: boolean): void => {
    if (activeTimer !== undefined) {
      clearTimeout(activeTimer)
      activeTimer = undefined
    }
    const runner = activeRunner
    activeRunner = undefined
    if (runner && !finished) runner.callback?.(false)
  }

  const start = (runner: AnimationRunner): void => {
    stop(false)
    activeRunner = runner
    const now = Date.now()
    const state: AnimationContext = {
      current: options.getCurrent(),
      timestamp: now,
      startTime: now,
      started: true,
      velocity: 0,
      finished: false,
    }
    runner.onStart?.(state, state.current, now)
    const tick = (): void => {
      if (activeRunner !== runner) return
      const frameNow = Date.now()
      const done = runner.onFrame(state, frameNow)
      options.onFrameValue(state.current)
      if (done) {
        activeTimer = undefined
        activeRunner = undefined
        runner.callback?.(true)
      } else {
        activeTimer = setTimeout(tick, FRAME_MS)
      }
    }
    activeTimer = setTimeout(tick, FRAME_MS)
  }

  return { start, stop }
}
