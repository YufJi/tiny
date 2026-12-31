import { describe, expect, test, vi } from 'vitest'
import { createWorkletApi } from '../src/worklet'
import type { NativeWorkletHost } from '../src/context'

describe('Native UI-thread Worklet host bridge', () => {
  test('routes shared(), timing(), spring(), sequence(), and cancelAnimation() directly to NativeWorkletHost with zero timers', () => {
    const store = new Map<number, unknown>()
    let nextId = 1
    const started: Array<{ id: number; spec: Record<string, unknown> }> = []
    const cancelled: number[] = []

    const nativeHost: NativeWorkletHost = {
      createShared(initial) {
        const id = nextId++
        store.set(id, initial)
        return id
      },
      getShared(id) {
        return store.get(id)
      },
      setShared(id, val) {
        store.set(id, val)
      },
      startAnimation(id, spec) {
        started.push({ id, spec })
      },
      cancelAnimation(id) {
        cancelled.push(id)
      },
      registerStyleMapper: vi.fn(() => 101),
      unregisterStyleMapper: vi.fn(),
    }

    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    const { worklet } = createWorkletApi(nativeHost) as unknown as {
      worklet: {
        shared<T>(init: T): { value: T; __tinySharedId?: number }
        timing(to: number, cfg?: Record<string, unknown>): unknown
        spring(to: number, cfg?: Record<string, unknown>): unknown
        sequence(...items: unknown[]): unknown
        cancelAnimation(sv: unknown): void
      }
    }

    const x = worklet.shared(0)
    expect(x.__tinySharedId).toBe(1)
    expect(x.value).toBe(0)

    x.value = 12
    expect(store.get(1)).toBe(12)

    x.value = worklet.timing(100, { duration: 250 }) as never
    expect(started[0]).toEqual({
      id: 1,
      spec: { type: 'timing', toValue: 100, duration: 250 },
    })

    x.value = worklet.sequence(
      worklet.timing(50, { duration: 100 }),
      worklet.spring(200, { damping: 14, stiffness: 150 }),
    ) as never
    expect(started[1].spec).toMatchObject({
      type: 'sequence',
      steps: [
        { type: 'timing', toValue: 50, duration: 100 },
        { type: 'spring', toValue: 200, damping: 14, stiffness: 150 },
      ],
    })

    worklet.cancelAnimation(x)
    expect(cancelled).toEqual([1])
    expect(setTimeoutSpy).not.toHaveBeenCalled()
    setTimeoutSpy.mockRestore()
  })

  test('falls back to JS SharedValue driver when nativeHost.createShared returns 0 (e.g. WebView page)', () => {
    const nativeHost: NativeWorkletHost = {
      createShared: () => 0,
      getShared: vi.fn(() => 999),
      setShared: vi.fn(),
      startAnimation: vi.fn(),
      cancelAnimation: vi.fn(),
      registerStyleMapper: vi.fn(() => 0),
      unregisterStyleMapper: vi.fn(),
    }
    const { worklet } = createWorkletApi(nativeHost) as unknown as {
      worklet: { shared<T>(init: T): { value: T; __tinySharedId?: number } }
    }
    const v = worklet.shared(5)
    expect(v.__tinySharedId).toBeUndefined()
    expect(v.value).toBe(5)
    v.value = 42
    expect(v.value).toBe(42)
    expect(nativeHost.setShared).not.toHaveBeenCalled()
  })
})
