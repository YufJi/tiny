import type { SkylineGestureTarget } from './types'

/** WeChat Skyline GestureState numeric enum. */
export const SKYLINE_GESTURE_STATE = Object.freeze({
  POSSIBLE: 0,
  BEGIN: 1,
  ACTIVE: 2,
  END: 3,
  CANCELLED: 4,
} as const)

export type SkylineGestureEventDetail = {
  state: number
  absoluteX: number
  absoluteY: number
  translationX: number
  translationY: number
  deltaX: number
  deltaY: number
  velocityX: number
  velocityY: number
  scale: number
  focalX: number
  focalY: number
  numberOfPointers: number
  pointerId: number
  tag: string
}

type PointerSample = {
  pointerId: number
  x: number
  y: number
  startX: number
  startY: number
  lastX: number
  lastY: number
  lastTime: number
  vx: number
  vy: number
}

type TrackedGesture = {
  target: SkylineGestureTarget
  state: number
  timer?: ReturnType<typeof setTimeout>
}

/**
 * Deterministic gesture arena matching WeChat Skyline's 8 `*-gesture-handler` components.
 *
 * Evaluates simultaneous & wait-for relationships across the hit-tested gesture chain
 * and emits WeChat-compatible `ongesture` payloads (`state`, translation, velocity, scale).
 */
export class SkylineGestureArena {
  private readonly pointers = new Map<number, PointerSample>()
  private activeGestures: TrackedGesture[] = []
  private claimedBy: TrackedGesture | null = null
  private lastTap: { time: number; x: number; y: number } | null = null
  private initialPinchDistance = 0

  constructor(
    private readonly emitGesture: (nodeId: string, detail: SkylineGestureEventDetail) => void,
  ) {}

  /** True if a pan/drag/scale gesture handler currently owns the active drag stream. */
  get hasActiveDragClaim(): boolean {
    if (!this.claimedBy) return false
    const k = this.claimedBy.target.kind
    return k === 'pan' || k === 'horizontal-drag' || k === 'vertical-drag' || k === 'scale'
  }

  onPointerDown(
    pointerId: number,
    x: number,
    y: number,
    now: number,
    gestures: SkylineGestureTarget[],
  ): void {
    const sample: PointerSample = {
      pointerId,
      x,
      y,
      startX: x,
      startY: y,
      lastX: x,
      lastY: y,
      lastTime: now,
      vx: 0,
      vy: 0,
    }
    this.pointers.set(pointerId, sample)

    if (this.pointers.size === 1) {
      this.clearTimers()
      this.claimedBy = null
      this.activeGestures = gestures.map((target) => ({
        target,
        state: SKYLINE_GESTURE_STATE.POSSIBLE,
      }))
      for (const entry of this.activeGestures) {
        if (entry.target.kind === 'long-press') {
          const duration = entry.target.maxDuration ?? 500
          entry.timer = setTimeout(() => {
            if (entry.state !== SKYLINE_GESTURE_STATE.POSSIBLE) return
            this.claim(entry)
            this.transition(entry, SKYLINE_GESTURE_STATE.BEGIN, sample)
            this.transition(entry, SKYLINE_GESTURE_STATE.ACTIVE, sample)
          }, duration)
        }
      }
    } else if (this.pointers.size === 2) {
      const [p1, p2] = [...this.pointers.values()]
      this.initialPinchDistance = Math.hypot(p2!.x - p1!.x, p2!.y - p1!.y) || 1
      for (const entry of this.activeGestures) {
        if (entry.target.kind === 'scale' && entry.state === SKYLINE_GESTURE_STATE.POSSIBLE) {
          this.claim(entry)
          this.transition(entry, SKYLINE_GESTURE_STATE.BEGIN, sample, 1)
        }
      }
    }
  }

  onPointerMove(pointerId: number, x: number, y: number, now: number): void {
    const sample = this.pointers.get(pointerId)
    if (!sample) return
    const dt = Math.max(0.001, (now - sample.lastTime) / 1000)
    const dx = x - sample.lastX
    const dy = y - sample.lastY
    sample.vx = dx / dt
    sample.vy = dy / dt
    sample.lastX = sample.x
    sample.lastY = sample.y
    sample.x = x
    sample.y = y
    sample.lastTime = now

    const tx = x - sample.startX
    const ty = y - sample.startY
    const dist = Math.hypot(tx, ty)

    // Multi-pointer pinch/scale update.
    if (this.pointers.size >= 2) {
      const [p1, p2] = [...this.pointers.values()]
      const curDist = Math.hypot(p2!.x - p1!.x, p2!.y - p1!.y)
      const scale = this.initialPinchDistance > 0 ? curDist / this.initialPinchDistance : 1
      for (const entry of this.activeGestures) {
        if (entry.target.kind === 'scale' && entry.state !== SKYLINE_GESTURE_STATE.CANCELLED) {
          if (entry.state === SKYLINE_GESTURE_STATE.POSSIBLE) {
            this.claim(entry)
            this.transition(entry, SKYLINE_GESTURE_STATE.BEGIN, sample, scale)
          }
          this.transition(entry, SKYLINE_GESTURE_STATE.ACTIVE, sample, scale)
        }
      }
    }

    for (const entry of this.activeGestures) {
      if (entry.state === SKYLINE_GESTURE_STATE.CANCELLED) continue
      const kind = entry.target.kind
      if (kind === 'long-press' && entry.state === SKYLINE_GESTURE_STATE.POSSIBLE && dist > 10) {
        if (entry.timer) clearTimeout(entry.timer)
        entry.state = SKYLINE_GESTURE_STATE.CANCELLED
        continue
      }
      const minDist = entry.target.minDistance ?? 10
      const isDragKind = kind === 'pan' || kind === 'horizontal-drag' || kind === 'vertical-drag'
      if (!isDragKind) continue

      if (entry.state === SKYLINE_GESTURE_STATE.POSSIBLE && dist >= minDist) {
        const axisMatches = kind === 'pan'
          || (kind === 'horizontal-drag' && Math.abs(tx) >= Math.abs(ty))
          || (kind === 'vertical-drag' && Math.abs(ty) >= Math.abs(tx))
        if (!axisMatches) {
          entry.state = SKYLINE_GESTURE_STATE.CANCELLED
          continue
        }
        if (!this.canActivate(entry)) continue
        this.claim(entry)
        this.transition(entry, SKYLINE_GESTURE_STATE.BEGIN, sample)
        this.transition(entry, SKYLINE_GESTURE_STATE.ACTIVE, sample)
      } else if (entry.state === SKYLINE_GESTURE_STATE.ACTIVE) {
        this.transition(entry, SKYLINE_GESTURE_STATE.ACTIVE, sample)
      }
    }
  }

  onPointerUp(pointerId: number, x: number, y: number, now: number): void {
    const sample = this.pointers.get(pointerId)
    if (!sample) return
    sample.lastX = sample.x
    sample.lastY = sample.y
    sample.x = x
    sample.y = y
    this.pointers.delete(pointerId)

    const dist = Math.hypot(x - sample.startX, y - sample.startY)
    this.clearTimers()

    if (this.pointers.size === 0) {
      for (const entry of this.activeGestures) {
        if (entry.state === SKYLINE_GESTURE_STATE.ACTIVE || entry.state === SKYLINE_GESTURE_STATE.BEGIN) {
          this.transition(entry, SKYLINE_GESTURE_STATE.END, sample)
          continue
        }
        if (entry.state !== SKYLINE_GESTURE_STATE.POSSIBLE) continue
        if (dist <= 10 && entry.target.kind === 'double-tap') {
          if (
            this.lastTap
            && now - this.lastTap.time <= 300
            && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) <= 24
          ) {
            this.lastTap = null
            this.claim(entry)
            this.transition(entry, SKYLINE_GESTURE_STATE.BEGIN, sample)
            this.transition(entry, SKYLINE_GESTURE_STATE.ACTIVE, sample)
            this.transition(entry, SKYLINE_GESTURE_STATE.END, sample)
            continue
          }
        }
        if (dist <= 10 && entry.target.kind === 'tap' && this.canActivate(entry)) {
          this.claim(entry)
          this.transition(entry, SKYLINE_GESTURE_STATE.BEGIN, sample)
          this.transition(entry, SKYLINE_GESTURE_STATE.ACTIVE, sample)
          this.transition(entry, SKYLINE_GESTURE_STATE.END, sample)
        }
      }
      if (dist <= 10) {
        this.lastTap = { time: now, x, y }
      }
      this.activeGestures = []
      this.claimedBy = null
      this.initialPinchDistance = 0
    }
  }

  onPointerCancel(pointerId: number): void {
    const sample = this.pointers.get(pointerId)
    this.pointers.delete(pointerId)
    this.clearTimers()
    if (sample && this.pointers.size === 0) {
      for (const entry of this.activeGestures) {
        if (entry.state === SKYLINE_GESTURE_STATE.ACTIVE || entry.state === SKYLINE_GESTURE_STATE.BEGIN) {
          this.transition(entry, SKYLINE_GESTURE_STATE.CANCELLED, sample)
        }
      }
      this.activeGestures = []
      this.claimedBy = null
    }
  }

  dispose(): void {
    this.clearTimers()
    this.pointers.clear()
    this.activeGestures = []
    this.claimedBy = null
  }

  private clearTimers(): void {
    for (const entry of this.activeGestures) {
      if (entry.timer) {
        clearTimeout(entry.timer)
        entry.timer = undefined
      }
    }
  }

  private isSimultaneous(a: SkylineGestureTarget, b: SkylineGestureTarget): boolean {
    if (a.id === b.id) return true
    if (b.tag && a.simultaneousHandlers.includes(b.tag)) return true
    if (a.tag && b.simultaneousHandlers.includes(a.tag)) return true
    return false
  }

  private canActivate(candidate: TrackedGesture): boolean {
    if (!this.claimedBy) return true
    return this.isSimultaneous(this.claimedBy.target, candidate.target)
  }

  private claim(winner: TrackedGesture): void {
    if (!this.claimedBy) {
      this.claimedBy = winner
    }
    for (const other of this.activeGestures) {
      if (other === winner) continue
      if (other.state === SKYLINE_GESTURE_STATE.POSSIBLE && !this.isSimultaneous(winner.target, other.target)) {
        if (other.timer) {
          clearTimeout(other.timer)
          other.timer = undefined
        }
        other.state = SKYLINE_GESTURE_STATE.CANCELLED
      }
    }
  }

  private transition(
    entry: TrackedGesture,
    nextState: number,
    sample: PointerSample,
    scale = 1,
  ): void {
    entry.state = nextState
    let focalX = sample.x
    let focalY = sample.y
    if (this.pointers.size >= 2) {
      const pts = [...this.pointers.values()]
      focalX = pts.reduce((acc, p) => acc + p.x, 0) / pts.length
      focalY = pts.reduce((acc, p) => acc + p.y, 0) / pts.length
    }
    this.emitGesture(entry.target.id, {
      state: nextState,
      absoluteX: sample.x,
      absoluteY: sample.y,
      translationX: sample.x - sample.startX,
      translationY: sample.y - sample.startY,
      deltaX: sample.x - sample.lastX,
      deltaY: sample.y - sample.lastY,
      velocityX: sample.vx,
      velocityY: sample.vy,
      scale,
      focalX,
      focalY,
      numberOfPointers: Math.max(1, this.pointers.size),
      pointerId: sample.pointerId,
      tag: entry.target.tag,
    })
  }
}
