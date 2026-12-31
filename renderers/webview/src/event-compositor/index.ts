import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { TINY_ENGINE_NAMING } from '@tiny-devkit/manifest'
import { createMouseAdapter, createTouchAdapter } from './adapters'
import { createGestureRecognizer } from './recognizer'
import type {
  CompositorOptions,
  GestureEvent,
  InputEvent,
  InputPhase,
  InputPoint,
  TouchProjection,
  TouchProjectionName,
  TouchProjectionPoint,
} from './types'

/** Browsers replay mouse events after a touch sequence; ignore that replay. */
const MOUSE_AFTER_TOUCH_MS = 700

const glassElementOf = (node: unknown): glassEasel.Element | null => {
  // No `instanceof Node`: render hosts may live in an iframe realm, where the
  // parent window's Node constructor does not match.
  let current = node as { __wxElement?: glassEasel.Element; parentNode?: unknown } | null
  while (current) {
    if (current.__wxElement) return current.__wxElement
    current = (current.parentNode as typeof current) ?? null
  }
  return null
}

const projectionName = (phase: InputPhase): TouchProjectionName => (
  phase === 'start' ? 'touchstart'
    : phase === 'move' ? 'touchmove'
      : phase === 'end' ? 'touchend' : 'touchcancel'
)

const projectionPoint = (
  point: InputPoint,
  origin?: { left: number; top: number },
): TouchProjectionPoint => ({
  identifier: point.id < 0 ? 0 : point.id,
  pageX: point.x,
  pageY: point.y,
  clientX: point.x,
  clientY: point.y,
  screenX: point.x,
  screenY: point.y,
  // Canvas-relative coordinates (`touch.x`/`touch.y` in a mini program).
  x: point.x - (origin?.left ?? 0),
  y: point.y - (origin?.top ?? 0),
  force: 1,
  radiusX: 0,
  radiusY: 0,
})

/**
 * Touch devices already get native touch events through glass. Mouse input
 * (the devtool) has none, so project it into the same touch sequence before
 * gesture recognition runs. `origin` is the element the press started on; the
 * canvas needs it to report canvas-relative `x`/`y`.
 */
export const projectTouch = (
  event: InputEvent,
  origin?: { left: number; top: number },
): TouchProjection => ({
  name: projectionName(event.phase),
  touches: event.phase === 'end' || event.phase === 'cancel'
    ? []
    : event.points.map((point) => projectionPoint(point, origin)),
  changedTouches: event.changedPoints.map((point) => projectionPoint(point, origin)),
  originalEvent: event.originalEvent,
})

/**
 * One event entry point per render tree.
 *
 * Raw DOM input (touch, or mouse in the devtool) is normalized, recognized as
 * a gesture, and injected into the glass tree. Glass then owns capture/bubble/
 * `catch` semantics, so page bindings and built-in components see the same
 * event instead of each running its own `click`/`touch` branch.
 */
export function attachEventCompositor(options: CompositorOptions): () => void {
  const { root } = options
  // Detached trees (EmptyBackendContext in tests) have no real DOM to delegate
  // to; gesture recognition stays off until a browser host mounts the tree.
  if (!root || typeof root.addEventListener !== 'function' || root.ownerDocument === undefined) {
    return () => {}
  }
  let lastTouchAt = 0
  let lastTarget: EventTarget | null = null
  let projectionOrigin: { left: number; top: number } | undefined

  const shouldIgnoreMouse = (): boolean => Date.now() - lastTouchAt < MOUSE_AFTER_TOUCH_MS

  // Only gestures whose DOM target belongs to this tree are dispatched. A
  // nested or shared container would otherwise let two compositors inject the
  // same tap into the same glass element. With a document-level root the
  // ownership predicate also covers portal content moved outside the container.
  const elementInRoot = (candidate: EventTarget | null): glassEasel.Element | null => {
    if (!candidate) return null
    const element = glassElementOf(candidate)
    if (!element) return null
    if (options.isOwnedTarget) {
      return options.isOwnedTarget(element) ? element : null
    }
    try {
      if (!root.contains(candidate as Node)) return null
    } catch {
      return null
    }
    return element
  }

  const resolveTarget = (event: Event): glassEasel.Element | null => (
    elementInRoot(event.target)
    ?? elementInRoot(lastTarget)
    ?? null
  )

  /**
   * Whether the pressed element (or an ancestor) binds longpress/longtap.
   * The compiler marks such elements; the DOM walk is duck-typed because the
   * render tree may live in another realm.
   */
  const hasLongPressListener = (target: EventTarget | null): boolean => {
    let current = target as (Node & {
      getAttribute?: (name: string) => string | null
      parentElement?: Element | null
    }) | null
    while (current) {
      if (typeof current.getAttribute === 'function'
        && current.getAttribute(TINY_ENGINE_NAMING.longPressAttribute) !== null) return true
      current = (current.parentElement ?? current.parentNode) as typeof current
    }
    return false
  }

  const recognize = createGestureRecognizer({
    tapDistance: options.tapDistance,
    longPressDelay: options.longPressDelay,
    hasLongPressListener,
    onGesture: (gesture: GestureEvent) => {
      const target = resolveTarget(gesture.originalEvent)
      if (target) options.onGesture(gesture, target)
    },
  })

  /**
   * `touch.x`/`touch.y` are canvas-relative coordinates. Native touches get
   * them from the canvas built-in, so the mouse projection derives them from
   * the element the devtool pressed on.
   */
  const projectionOriginOf = (target: EventTarget | null): { left: number; top: number } | undefined => {
    const element = target as Element | null
    if (!element || typeof element.getBoundingClientRect !== 'function') return undefined
    const rect = element.getBoundingClientRect()
    return { left: rect.left, top: rect.top }
  }

  const feed = (event: InputEvent): void => {
    const fromMouse = event.points.some((point) => point.source === 'mouse')
    let origin = projectionOrigin
    if (event.phase === 'start') {
      lastTarget = event.originalEvent.target
      // A drag must keep the coordinates of the element it started on.
      origin = fromMouse ? projectionOriginOf(event.originalEvent.target) : undefined
      projectionOrigin = origin
    }
    if (fromMouse) {
      const target = resolveTarget(event.originalEvent)
      if (target) options.onTouch?.(projectTouch(event, origin), target)
    } else {
      lastTouchAt = Date.now()
    }
    recognize(event)
  }

  const detachTouch = createTouchAdapter(root)(feed)
  const detachMouse = createMouseAdapter(root, shouldIgnoreMouse)(feed)
  return () => {
    detachTouch()
    detachMouse()
  }
}

export {
  createGestureRecognizer,
  createMouseAdapter,
  createTouchAdapter,
}
export type {
  CompositorOptions,
  GestureDetail,
  GestureEvent,
  GestureName,
  GestureRecognizerOptions,
  InputAdapter,
  InputEvent,
  InputPhase,
  InputPoint,
  PointerSource,
} from './types'
