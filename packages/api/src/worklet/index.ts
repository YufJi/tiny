import {
  setGlobalNativeWorkletHost,
  setGlobalWorkletTrackReads,
  type NativeWorkletHost,
} from '@tiny-devkit/manifest'
import type { ApiHost } from '../context'
import { EASING } from './easing'
import {
  createDecay,
  createDelay,
  createRepeat,
  createSequence,
  createSpring,
  createTiming,
} from './animations'
import {
  cancelAnimation,
  createDerived,
  createShared,
  trackWorkletReads,
  type SharedValue,
} from './reactive'

export { trackWorkletReads, type SharedValue }

/**
 * Host-independent Worklet reactive value & animation engine.
 *
 * Implements WeChat Skyline's `wx.worklet` API surface (`shared`, `derived`,
 * `timing`, `spring`, `decay`, `delay`, `repeat`, `sequence`, `cancelAnimation`,
 * `Easing`, `runOnUI`, `runOnJS`) without touching browser globals, so it runs
 * identically in Web, iOS JSCore, and Vitest.
 */
export function createWorkletApi(nativeHost?: NativeWorkletHost): ApiHost {
  setGlobalWorkletTrackReads(trackWorkletReads)
  setGlobalNativeWorkletHost(nativeHost)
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
