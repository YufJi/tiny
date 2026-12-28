import { WORKLET_SYMBOLS } from '@tiny-devkit/manifest'
import { EASING, describeEasingForNative } from './easing'
import { isAnimationRunner, type AnimationRunner } from './js-driver'

export function createTiming(
  toValue: number,
  config: { duration?: number; easing?: (t: number) => number } = {},
  callback?: (finished: boolean) => void,
): AnimationRunner {
  const duration = Math.max(0, Number(config.duration ?? 300))
  const easingFn = typeof config.easing === 'function'
    ? config.easing
    : (EASING.ease as (t: number) => number)
  const nativeEasing = describeEasingForNative(config.easing)
  let startValue = 0

  return {
    [WORKLET_SYMBOLS.animation]: true,
    [WORKLET_SYMBOLS.nativeSpec]: {
      type: 'timing',
      toValue,
      duration,
      ...(nativeEasing ? { easing: nativeEasing } : {}),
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

export function createSpring(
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
    [WORKLET_SYMBOLS.animation]: true,
    [WORKLET_SYMBOLS.nativeSpec]: {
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

export function createDecay(
  config: { velocity?: number; deceleration?: number; clamp?: [number, number] } = {},
  callback?: (finished: boolean) => void,
): AnimationRunner {
  const deceleration = Number(config.deceleration ?? 0.998)
  const clamp = config.clamp
  return {
    [WORKLET_SYMBOLS.animation]: true,
    [WORKLET_SYMBOLS.nativeSpec]: {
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

export function createDelay(delayMs: number, next: unknown): AnimationRunner {
  const wait = Math.max(0, Number(delayMs) || 0)
  let innerStarted = false
  return {
    [WORKLET_SYMBOLS.animation]: true,
    [WORKLET_SYMBOLS.nativeSpec]: isAnimationRunner(next) && next[WORKLET_SYMBOLS.nativeSpec]
      ? {
          type: 'delay',
          delayMs: wait,
          inner: next[WORKLET_SYMBOLS.nativeSpec],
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

export function createSequence(...items: unknown[]): AnimationRunner {
  let index = 0
  let stepStarted = false
  return {
    [WORKLET_SYMBOLS.animation]: true,
    [WORKLET_SYMBOLS.nativeSpec]: {
      type: 'sequence',
      steps: items
        .filter((item): item is AnimationRunner => (
          isAnimationRunner(item) && Boolean(item[WORKLET_SYMBOLS.nativeSpec])
        ))
        .map((item) => item[WORKLET_SYMBOLS.nativeSpec]!),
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

export function createRepeat(
  anim: unknown,
  count = 2,
  reverse = false,
  callback?: (finished: boolean) => void,
): AnimationRunner {
  let iteration = 0
  let stepStarted = false
  let initial = 0
  let forwardEnd = 0
  let activeStep: AnimationRunner | undefined

  return {
    [WORKLET_SYMBOLS.animation]: true,
    [WORKLET_SYMBOLS.nativeSpec]: isAnimationRunner(anim) && anim[WORKLET_SYMBOLS.nativeSpec]
      ? {
          type: 'repeat',
          inner: anim[WORKLET_SYMBOLS.nativeSpec],
          count,
          reverse,
        }
      : undefined,
    callback,
    onStart(state, current, now) {
      iteration = 0
      stepStarted = false
      initial = current
      forwardEnd = current
      activeStep = undefined
      state.startTime = now
      state.current = current
    },
    onFrame(state, now) {
      if (!isAnimationRunner(anim)) return true
      if (count === 0) return true
      if (!stepStarted) {
        stepStarted = true
        const isReversedPass = reverse && iteration % 2 === 1
        if (isReversedPass) {
          const spec = anim[WORKLET_SYMBOLS.nativeSpec]
          const duration = typeof spec?.duration === 'number' ? spec.duration : 300
          activeStep = createTiming(initial, { duration })
          activeStep.onStart?.(state, forwardEnd, now)
        } else {
          activeStep = anim
          activeStep.onStart?.(state, initial, now)
        }
      }
      const done = activeStep!.onFrame(state, now)
      if (!done) return false
      if (iteration === 0) forwardEnd = state.current
      anim.callback?.(true)
      iteration += 1
      if (count > 0 && iteration >= count) return true
      stepStarted = false
      return false
    },
  }
}
