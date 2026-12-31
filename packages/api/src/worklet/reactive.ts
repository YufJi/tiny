import { WORKLET_SYMBOLS, type NativeWorkletHost } from '@tiny-devkit/manifest'
import { createJsAnimationDriver, isAnimationRunner } from './js-driver'

type Listener = (nextValue: unknown) => void

export type SharedValue<T = unknown> = {
  value: T
  [WORKLET_SYMBOLS.subscribe]: (listener: Listener) => () => void
  __cancelAnimation?: () => void
  __tinySharedId?: number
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

export function createShared<T = unknown>(
  initialValue: T,
  nativeHost?: NativeWorkletHost,
): SharedValue<T> {
  if (nativeHost) {
    const sharedId = nativeHost.createShared(initialValue)
    if (sharedId > 0) {
      const listeners = new Set<Listener>()
      const notify = (value: unknown): void => {
        for (const listener of [...listeners]) {
          try {
            listener(value)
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
            const spec = next[WORKLET_SYMBOLS.nativeSpec]
            if (spec) {
              nativeHost.startAnimation(sharedId, spec)
              notify(nativeHost.getShared(sharedId))
              return
            }
          }
          nativeHost.setShared(sharedId, next)
          notify(next)
        },
        [WORKLET_SYMBOLS.subscribe](listener: Listener): () => void {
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
  }

  let currentValue: T = initialValue
  const listeners = new Set<Listener>()

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener(currentValue)
      } catch {
        // Isolate subscriber errors so one broken mapper does not stall other animations.
      }
    }
  }

  const driver = createJsAnimationDriver({
    getCurrent: () => (typeof currentValue === 'number' ? currentValue : 0),
    onFrameValue: (nextValue) => {
      currentValue = nextValue as T
      notify()
    },
  })

  const shared = {
    get value(): T {
      recordRead(shared as SharedValue)
      return currentValue
    },
    set value(next: T) {
      if (isAnimationRunner(next)) {
        driver.start(next)
        return
      }
      driver.stop(false)
      if (Object.is(currentValue, next)) return
      currentValue = next
      notify()
    },
    [WORKLET_SYMBOLS.subscribe](listener: Listener): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    __cancelAnimation() {
      driver.stop(false)
    },
  } as SharedValue<T>

  return shared
}

export function createDerived<T = unknown>(
  updater?: () => T,
  nativeHost?: NativeWorkletHost,
): SharedValue<T> {
  const initial = typeof updater === 'function'
    ? trackWorkletReads(updater)
    : { result: undefined as T, deps: new Set<SharedValue>() }
  const out = createShared<T>(initial.result, nativeHost)
  if (typeof updater === 'function') {
    const recompute = (): void => {
      out.value = updater()
    }
    for (const dep of initial.deps) {
      dep[WORKLET_SYMBOLS.subscribe](recompute)
    }
  }
  return out
}

export function cancelAnimation(shared?: unknown): void {
  if (
    shared
    && typeof shared === 'object'
    && typeof (shared as SharedValue).__cancelAnimation === 'function'
  ) {
    ;(shared as SharedValue).__cancelAnimation?.()
  }
}
