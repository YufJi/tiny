type HostEventListener = (payload: unknown) => void

/** Host-owned events exposed to render-side built-in components without naming a platform. */
export type RenderHostEventSource = {
  subscribe: (name: string, listener: (payload: unknown) => void) => () => void
  /** Latest value for host state events such as page visibility. */
  last?: (name: string) => unknown
}

export type RenderHostEventBus = {
  source: RenderHostEventSource
  emit: (name: string, payload?: unknown) => void
}

/**
 * Render-thread event fan-out for host capabilities that are not DOM events.
 * The host decides which page receives an event; this bus only scopes delivery
 * to the page document that owns the render tree.
 */
export function createRenderHostEventBus(): RenderHostEventBus {
  const listeners = new Map<string, Set<HostEventListener>>()
  const latest = new Map<string, unknown>()
  return {
    source: {
      subscribe(name, listener) {
        let scoped = listeners.get(name)
        if (!scoped) {
          scoped = new Set()
          listeners.set(name, scoped)
        }
        scoped.add(listener)
        return () => {
          scoped.delete(listener)
          if (scoped.size === 0) listeners.delete(name)
        }
      },
      last(name) {
        return latest.get(name)
      },
    },
    emit(name, payload) {
      latest.set(name, payload)
      for (const listener of listeners.get(name) ?? []) {
        try {
          listener(payload)
        } catch {
          // A built-in listener must not break delivery to other components.
        }
      }
    },
  }
}
