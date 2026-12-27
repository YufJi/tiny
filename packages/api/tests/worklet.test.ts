import { describe, expect, test } from 'vitest'
import { createWorkletApi, trackWorkletReads } from '../src/worklet'

describe('wx.worklet reactive values and animations', () => {
  test('tracks shared reads and updates derived values', () => {
    const { worklet } = createWorkletApi() as unknown as {
      worklet: {
        shared: <T>(v: T) => { value: T }
        derived: <T>(fn: () => T) => { value: T }
        timing: (to: number, cfg?: { duration?: number }, cb?: (done: boolean) => void) => unknown
        Easing: { bezier: (x1: number, y1: number, x2: number, y2: number) => (t: number) => number }
        cancelAnimation: (sv: unknown) => void
      }
    }

    const x = worklet.shared(10)
    const doubled = worklet.derived(() => x.value * 2)
    expect(doubled.value).toBe(20)

    const { result, deps } = trackWorkletReads(() => x.value + 5)
    expect(result).toBe(15)
    expect(deps.size).toBe(1)

    x.value = 25
    expect(doubled.value).toBe(50)

    const ease = worklet.Easing.bezier(0.25, 0.1, 0.25, 1)
    expect(ease(0)).toBe(0)
    expect(ease(1)).toBe(1)
    expect(ease(0.5)).toBeGreaterThan(0.5)
  })

  test('runs timing animation to completion and notifies callback', async () => {
    const { worklet } = createWorkletApi() as unknown as {
      worklet: {
        shared: <T>(v: T) => { value: T }
        timing: (to: number, cfg?: { duration?: number }, cb?: (done: boolean) => void) => unknown
      }
    }

    const progress = worklet.shared(0)
    const finished = await new Promise<boolean>((resolve) => {
      progress.value = worklet.timing(100, { duration: 40 }, resolve) as number
    })
    expect(finished).toBe(true)
    expect(progress.value).toBe(100)
  })
})
