import type { ApiHost, NativeWorkletHost } from './context'

/**
 * Host-independent Worklet reactive value & animation engine.
 *
 * Implements WeChat Skyline's `wx.worklet` API surface (`shared`, `derived`,
 * `timing`, `spring`, `decay`, `delay`, `repeat`, `sequence`, `cancelAnimation`,
 * `Easing`, `runOnUI`, `runOnJS`) without touching browser globals, so it runs
 * identically in Web, iOS JSCore, and Vitest.
 */

const WORKLET_TRACK_SYMBOL = Symbol.for('tiny.worklet.trackReads')
const WORKLET_SUBSCRIBE_SYMBOL = Symbol.for('tiny.worklet.subscribe')
const WORKLET_ANIMATION_SYMBOL = Symbol.for('tiny.worklet.animation')
const WORKLET_NATIVE_HOST_SYMBOL = Symbol.for('tiny.worklet.nativeHost')
const WORKLET_NATIVE_SPEC_SYMBOL = Symbol.for('tiny.worklet.nativeSpec')
const FRAME_MS = 16

type Listener = (nextValue: unknown) => void

export type SharedValue<T = unknown> = {
  value: T
  [WORKLET_SUBSCRIBE_SYMBOL]: (listener: Listener) => () => void
  __cancelAnimation?: () => void
  __tinySharedId?: number
}

type AnimationContext = {
  current: number
  timestamp: number
  startTime: number
  started: boolean
  velocity: number
  finished: boolean
}

type AnimationRunner = {
  [WORKLET_ANIMATION_SYMBOL]: true
  [WORKLET_NATIVE_SPEC_SYMBOL]?: Record<string, unknown>
  onStart?: (state: AnimationContext, current: number, now: number) => void
  onFrame: (state: AnimationContext, now: number) => boolean
  callback?: (finished: boolean) => void
}

type TrackerFrame = Set<SharedValue>
const trackerStack: TrackerFrame[] = []

function recordRead(shared: SharedValue): void {
  const frame = trackerStack[trackerStack.length - 1]
  if (frame) frame.add(shared)
}

/** Execute `fn` and return both its result and all `shared()` values read during execution. */
export function trackWorkletReads<T>(fn: () => T): { result: T; deps: Set<SharedValue> } {
  const deps = new Set<SharedValue>()
  trackerStack.push(deps)
  try {
    return { result: fn(), deps }
  } finally {
    trackerStack.pop()
  }
}

function installGlobalTracker(): void {
  const g = globalThis as Record<symbol, unknown>
  if (!g[WORKLET_TRACK_SYMBOL]) {
    g[WORKLET_TRACK_SYMBOL] = trackWorkletReads
  }
}

function isAnimationRunner(value: unknown): value is AnimationRunner {
  return Boolean(
    value
    && typeof value === 'object'
    && (value as Record<symbol, unknown>)[WORKLET_ANIMATION_SYMBOL] === true,
  )
}

function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const sampleX = (u: number): number => (
    ((1 - 3 * x2 + 3 * x1) * u + (3 * x2 - 6 * x1)) * u + 3 * x1
  ) * u
  const sampleY = (u: number): number => (
    ((1 - 3 * y2 + 3 * y1) * u + (3 * y2 - 6 * y1)) * u + 3 * y1
  ) * u
  const slopeX = (u: number): number => (
    3 * (1 - 3 * x2 + 3 * x1) * u * u + 2 * (3 * x2 - 6 * x1) * u + 3 * x1
  )
  return (t: number): number => {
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
  }
}

function createEasingLibrary(): Record<string, unknown> {
  const linear = (t: number): number => t
  const quad = (t: number): number => t * t
  const cubic = (t: number): number => t * t * t
  const poly = (n: number): ((t: number) => number) => (t: number) => Math.pow(t, n)
  const sin = (t: number): number => 1 - Math.cos((t * Math.PI) / 2)
  const circle = (t: number): number => 1 - Math.sqrt(Math.max(0, 1 - t * t))
  const exp = (t: number): number => Math.pow(2, 10 * (t - 1))
  const ease = cubicBezier(0.42, 0, 1, 1)
  const step = (t: number): number => (t >= 1 ? 1 : 0)
  const easeIn = (fn: (t: number) => number = ease) => fn
  const easeOut = (fn: (t: number) => number = ease) => (t: number) => 1 - fn(1 - t)
  const easeInOut = (fn: (t: number) => number = ease) => (t: number) => (
    t < 0.5 ? fn(t * 2) / 2 : 1 - fn((1 - t) * 2) / 2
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

const EASING = createEasingLibrary()

function createTiming(
  toValue: number,
  config: { duration?: number; easing?: (t: number) => number } = {},
  callback?: (finished: boolean) => void,
): AnimationRunner {
  const duration = Math.max(0, Number(config.duration ?? 300))
  const easingFn = typeof config.easing === 'function'
    ? config.easing
    : (EASING.ease as (t: number) => number)
  let startValue = 0

  return {
    [WORKLET_ANIMATION_SYMBOL]: true,
    [WORKLET_NATIVE_SPEC_SYMBOL]: {
      type: 'timing',
      toValue,
      duration,
    },
    callback,
    onStart(state, current, now) {
      startValue = Number.isFinite(current) ? current : 0
      state.startTime = now
      state.current = startValue
    },
    onFrame(state, now) {
      if (duration <= 0) {
        state.current = toValue
        return true
      }
      const progress = Math.max(0, Math.min(1, (now - state.startTime) / duration))
      const eased = easingFn(progress)
      state.current = startValue + (toValue - startValue) * eased
      if (progress >= 1) {
        state.current = toValue
        return true
      }
      return false
    },
  }
}

function createSpring(
  toValue: number,
  config: {
    damping?: number
    mass?: number
    stiffness?: number
    velocity?: number
    overshootClamping?: boolean
    restDisplacementThreshold?: number
    restSpeedThreshold?: number
  } = {},
  callback?: (finished: boolean) => void,
): AnimationRunner {
  const damping = Number(config.damping ?? 10)
  const mass = Math.max(0.01, Number(config.mass ?? 1))
  const stiffness = Number(config.stiffness ?? 100)
  const overshootClamping = Boolean(config.overshootClamping)
  const restDisplacement = Number(config.restDisplacementThreshold ?? 0.01)
  const restSpeed = Number(config.restSpeedThreshold ?? 0.01)
  let startValue = 0

  return {
    [WORKLET_ANIMATION_SYMBOL]: true,
    [WORKLET_NATIVE_SPEC_SYMBOL]: {
      type: 'spring',
      toValue,
      damping,
      mass,
      stiffness,
      velocity: Number(config.velocity ?? 0),
      overshootClamping,
      restDisplacementThreshold: restDisplacement,
      restSpeedThreshold: restSpeed,
    },
    callback,
    onStart(state, current, now) {
      startValue = Number.isFinite(current) ? current : 0
      state.startTime = now
      state.timestamp = now
      state.current = startValue
      state.velocity = Number(config.velocity ?? 0)
    },
    onFrame(state, now) {
      const dt = Math.min(0.064, Math.max(0.001, (now - state.timestamp) / 1000))
      state.timestamp = now
      const displacement = state.current - toValue
      const force = -stiffness * displacement - damping * state.velocity
      const accel = force / mass
      state.velocity += accel * dt
      state.current += state.velocity * dt

      const overshot = overshootClamping && (
        (startValue < toValue && state.current > toValue)
        || (startValue > toValue && state.current < toValue)
      )
      if (
        overshot
        || (Math.abs(state.current - toValue) <= restDisplacement && Math.abs(state.velocity) <= restSpeed)
      ) {
        state.current = toValue
        state.velocity = 0
        return true
      }
      return false
    },
  }
}

function createDecay(
  config: { velocity?: number; deceleration?: number; clamp?: [number, number] } = {},
  callback?: (finished: boolean) => void,
): AnimationRunner {
  const deceleration = Number(config.deceleration ?? 0.998)
  const clamp = config.clamp
  return {
    [WORKLET_ANIMATION_SYMBOL]: true,
    [WORKLET_NATIVE_SPEC_SYMBOL]: {
      type: 'decay',
      velocity: Number(config.velocity ?? 0),
      deceleration,
      ...(clamp ? { clamp } : {}),
    },
    callback,
    onStart(state, current, now) {
      state.startTime = now
      state.timestamp = now
      state.current = Number.isFinite(current) ? current : 0
      state.velocity = Number(config.velocity ?? 0)
    },
    onFrame(state, now) {
      const dtMs = Math.min(64, Math.max(1, now - state.timestamp))
      state.timestamp = now
      const factor = Math.pow(deceleration, dtMs)
      state.current += (state.velocity * (dtMs / 1000))
      state.velocity *= factor
      if (clamp) {
        if (state.current <= clamp[0]) {
          state.current = clamp[0]
          return true
        }
        if (state.current >= clamp[1]) {
          state.current = clamp[1]
          return true
        }
      }
      return Math.abs(state.velocity) < 1
    },
  }
}

function createDelay(delayMs: number, next: unknown): AnimationRunner {
  const wait = Math.max(0, Number(delayMs) || 0)
  let innerStarted = false
  return {
    [WORKLET_ANIMATION_SYMBOL]: true,
    [WORKLET_NATIVE_SPEC_SYMBOL]: isAnimationRunner(next) && next[WORKLET_NATIVE_SPEC_SYMBOL]
      ? {
          type: 'delay',
          delayMs: wait,
          inner: next[WORKLET_NATIVE_SPEC_SYMBOL],
        }
      : undefined,
    onStart(state, current, now) {
      state.startTime = now
      state.current = current
      innerStarted = false
    },
    onFrame(state, now) {
      if (now - state.startTime < wait) return false
      if (!isAnimationRunner(next)) {
        if (typeof next === 'number') state.current = next
        return true
      }
      if (!innerStarted) {
        innerStarted = true
        next.onStart?.(state, state.current, now)
      }
      const done = next.onFrame(state, now)
      if (done) next.callback?.(true)
      return done
    },
  }
}

function createSequence(...items: unknown[]): AnimationRunner {
  let index = 0
  let stepStarted = false
  return {
    [WORKLET_ANIMATION_SYMBOL]: true,
    [WORKLET_NATIVE_SPEC_SYMBOL]: {
      type: 'sequence',
      steps: items
        .filter((item): item is AnimationRunner => isAnimationRunner(item) && Boolean(item[WORKLET_NATIVE_SPEC_SYMBOL]))
        .map((item) => item[WORKLET_NATIVE_SPEC_SYMBOL]!),
    },
    onStart(state, current, now) {
      index = 0
      stepStarted = false
      state.startTime = now
      state.current = current
    },
    onFrame(state, now) {
      while (index < items.length) {
        const item = items[index]
        if (!isAnimationRunner(item)) {
          if (typeof item === 'number') state.current = item
          index += 1
          stepStarted = false
          continue
        }
        if (!stepStarted) {
          stepStarted = true
          item.onStart?.(state, state.current, now)
        }
        const done = item.onFrame(state, now)
        if (!done) return false
        item.callback?.(true)
        index += 1
        stepStarted = false
      }
      return true
    },
  }
}

function createRepeat(
  anim: unknown,
  count = 2,
  _reverse = false,
  callback?: (finished: boolean) => void,
): AnimationRunner {
  let iteration = 0
  let stepStarted = false
  let initial = 0
  return {
    [WORKLET_ANIMATION_SYMBOL]: true,
    [WORKLET_NATIVE_SPEC_SYMBOL]: isAnimationRunner(anim) && anim[WORKLET_NATIVE_SPEC_SYMBOL]
      ? {
          type: 'repeat',
          inner: anim[WORKLET_NATIVE_SPEC_SYMBOL],
          count,
          reverse: _reverse,
        }
      : undefined,
    callback,
    onStart(state, current, now) {
      iteration = 0
      stepStarted = false
      initial = current
      state.startTime = now
      state.current = current
    },
    onFrame(state, now) {
      if (!isAnimationRunner(anim)) return true
      if (count === 0) return true
      if (!stepStarted) {
        stepStarted = true
        anim.onStart?.(state, iteration === 0 ? initial : state.current, now)
      }
      const done = anim.onFrame(state, now)
      if (!done) return false
      anim.callback?.(true)
      iteration += 1
      if (count > 0 && iteration >= count) return true
      stepStarted = false
      return false
    },
  }
}

function createShared<T = unknown>(initialValue: T, nativeHost?: NativeWorkletHost): SharedValue<T> {
  if (nativeHost) {
    const sharedId = nativeHost.createShared(initialValue)
    const listeners = new Set<Listener>()
    let localMirror: T = initialValue
    const notify = (): void => {
      for (const listener of [...listeners]) {
        try {
          listener(localMirror)
        } catch {
          // Isolate subscriber errors.
        }
      }
    }
    const shared = {
      __tinySharedId: sharedId,
      get value(): T {
        recordRead(shared as SharedValue)
        return nativeHost.getShared(sharedId) as T
      },
      set value(next: T) {
        if (isAnimationRunner(next)) {
          const spec = next[WORKLET_NATIVE_SPEC_SYMBOL]
          if (spec) {
            nativeHost.startAnimation(sharedId, spec)
            return
          }
        }
        localMirror = next
        nativeHost.setShared(sharedId, next)
        notify()
      },
      [WORKLET_SUBSCRIBE_SYMBOL](listener: Listener): () => void {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      __cancelAnimation() {
        nativeHost.cancelAnimation(sharedId)
      },
    } as SharedValue<T>
    return shared
  }

  let currentValue: T = initialValue
  const listeners = new Set<Listener>()
  let activeTimer: ReturnType<typeof setTimeout> | undefined
  let activeRunner: AnimationRunner | undefined

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener(currentValue)
      } catch {
        // Isolate subscriber errors so one broken mapper does not stall other animations.
      }
    }
  }

  const stopAnimation = (finished: boolean): void => {
    if (activeTimer !== undefined) {
      clearTimeout(activeTimer)
      activeTimer = undefined
    }
    const runner = activeRunner
    activeRunner = undefined
    if (runner && !finished) runner.callback?.(false)
  }

  const runAnimation = (runner: AnimationRunner): void => {
    stopAnimation(false)
    activeRunner = runner
    const now = Date.now()
    const state: AnimationContext = {
      current: typeof currentValue === 'number' ? currentValue : 0,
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
      currentValue = state.current as T
      notify()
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

  const shared = {
    get value(): T {
      recordRead(shared as SharedValue)
      return currentValue
    },
    set value(next: T) {
      if (isAnimationRunner(next)) {
        runAnimation(next)
        return
      }
      stopAnimation(false)
      if (Object.is(currentValue, next)) return
      currentValue = next
      notify()
    },
    [WORKLET_SUBSCRIBE_SYMBOL](listener: Listener): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    __cancelAnimation() {
      stopAnimation(false)
    },
  } as SharedValue<T>

  return shared
}

function createDerived<T = unknown>(updater?: () => T, nativeHost?: NativeWorkletHost): SharedValue<T> {
  const initial = typeof updater === 'function'
    ? trackWorkletReads(updater)
    : { result: undefined as T, deps: new Set<SharedValue>() }
  const out = createShared<T>(initial.result, nativeHost)
  if (typeof updater === 'function') {
    const recompute = (): void => {
      out.value = updater()
    }
    for (const dep of initial.deps) {
      dep[WORKLET_SUBSCRIBE_SYMBOL](recompute)
    }
  }
  return out
}

function cancelAnimation(shared?: unknown): void {
  if (shared && typeof shared === 'object' && typeof (shared as SharedValue).__cancelAnimation === 'function') {
    ;(shared as SharedValue).__cancelAnimation?.()
  }
}

export function createWorkletApi(nativeHost?: NativeWorkletHost): ApiHost {
  installGlobalTracker()
  const g = globalThis as Record<symbol, unknown>
  if (nativeHost) {
    g[WORKLET_NATIVE_HOST_SYMBOL] = nativeHost
  } else {
    delete g[WORKLET_NATIVE_HOST_SYMBOL]
  }
  const worklet = {
    shared: <T = number>(value: T = 0 as T) => createShared(value, nativeHost),
    derived: <T = unknown>(fn?: () => T) => createDerived(fn, nativeHost),
    timing: (
      toValue: number,
      config?: { duration?: number; easing?: (t: number) => number },
      callback?: (finished: boolean) => void,
    ) => createTiming(toValue, config, callback),
    spring: (
      toValue: number,
      config?: Record<string, unknown>,
      callback?: (finished: boolean) => void,
    ) => createSpring(toValue, config, callback),
    decay: (
      config?: { velocity?: number; deceleration?: number; clamp?: [number, number] },
      callback?: (finished: boolean) => void,
    ) => createDecay(config, callback),
    delay: (delayMs: number, animation: unknown) => createDelay(delayMs, animation),
    repeat: (
      animation: unknown,
      count?: number,
      reverse?: boolean,
      callback?: (finished: boolean) => void,
    ) => createRepeat(animation, count, reverse, callback),
    sequence: (...animations: unknown[]) => createSequence(...animations),
    cancelAnimation,
    Easing: EASING,
    runOnJS: <T extends (...args: unknown[]) => unknown>(fn?: T) => (
      (...args: unknown[]) => fn?.(...args)
    ),
    runOnUI: <T extends (...args: unknown[]) => unknown>(fn?: T) => (
      (...args: unknown[]) => fn?.(...args)
    ),
  }
  return { worklet } as unknown as ApiHost
}
