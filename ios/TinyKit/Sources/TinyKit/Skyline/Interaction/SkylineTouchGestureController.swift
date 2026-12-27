import CoreGraphics
import Foundation

/// Active touch tracking state for Skyline tap, longpress, pan, drag, and pinch gestures.
struct ActiveTouchState {
  let id: Int
  let start: CGPoint
  var last: CGPoint
  var lastTime: TimeInterval
  let hit: [String: Any]
  var moved: Bool = false
  var longpressed: Bool = false
  var longpressTimer: Timer?
  var claimedPanIds: Set<String> = []
}

/// Processes raw pointer down/move/up/cancel events forwarded from Flutter `dart:ffi`
/// into WeChat touch, tap, longpress, hover, and Skyline gesture-handler events.
@MainActor
final class SkylineTouchGestureController {
  typealias PointerEmitter = (_ name: String, _ hit: [String: Any], _ point: CGPoint, _ touchId: Int) -> Void
  typealias GestureEmitter = (
    _ nodeId: String,
    _ state: Int,
    _ point: CGPoint,
    _ start: CGPoint,
    _ delta: CGPoint,
    _ velocity: CGPoint,
    _ tag: String,
    _ scale: Double,
    _ pointers: Int
  ) -> Void

  private let gateway: any SkylinePageCommandGateway
  private let emitPointer: PointerEmitter
  private let emitGesture: GestureEmitter
  private(set) lazy var hoverController = SkylineHoverController(
    gateway: gateway,
    isTouchActive: { [weak self] in self?.activeTouch != nil }
  )

  private var activeTouch: ActiveTouchState?

  init(
    gateway: any SkylinePageCommandGateway,
    emitPointer: @escaping PointerEmitter,
    emitGesture: @escaping GestureEmitter
  ) {
    self.gateway = gateway
    self.emitPointer = emitPointer
    self.emitGesture = emitGesture
  }

  func handleTouchBegan(point: CGPoint, touchId: Int) {
    guard let hit = gateway.hitTest(point: point) else { return }
    activeTouch?.longpressTimer?.invalidate()

    let timer = Timer.scheduledTimer(withTimeInterval: 0.35, repeats: false) { [weak self] _ in
      Task { @MainActor in
        guard let self, var current = self.activeTouch, current.id == touchId, !current.moved else { return }
        if (hit["disabled"] as? Bool) == true { return }
        current.longpressed = true
        self.activeTouch = current
        self.emitPointer("longpress", hit, point, touchId)
      }
    }
    activeTouch = ActiveTouchState(
      id: touchId,
      start: point,
      last: point,
      lastTime: Date().timeIntervalSince1970,
      hit: hit,
      longpressTimer: timer
    )
    hoverController.startHover(path: hit["path"] as? [String] ?? [])
    emitPointer("touchstart", hit, point, touchId)
  }

  func handleTouchMoved(point: CGPoint, touchId: Int, scale: Double = 1.0, pointers: Int = 1) {
    guard var state = activeTouch, state.id == touchId else { return }
    let now = Date().timeIntervalSince1970
    let dt = max(0.001, now - state.lastTime)
    let stepDx = point.x - state.last.x
    let stepDy = point.y - state.last.y
    let totalDx = point.x - state.start.x
    let totalDy = point.y - state.start.y

    if hypot(totalDx, totalDy) > 6 || pointers >= 2 {
      if !state.moved {
        hoverController.endHover()
      }
      state.moved = true
      state.longpressTimer?.invalidate()
      state.longpressTimer = nil
    }

    if state.moved, let gestures = state.hit["gestures"] as? [[String: Any]] {
      let delta = CGPoint(x: stepDx, y: stepDy)
      let velocity = CGPoint(x: stepDx / dt, y: stepDy / dt)
      if state.claimedPanIds.isEmpty {
        var primarySimultaneous = Set<String>()
        var primaryTag = ""
        for g in gestures {
          guard let gid = g["id"] as? String, let kind = g["kind"] as? String else { continue }
          let tag = g["tag"] as? String ?? ""
          let simList = Set(g["simultaneousHandlers"] as? [String] ?? [])
          let matches = kind == "pan"
            || (kind == "scale" && pointers >= 2)
            || (kind == "horizontal-drag" && abs(totalDx) >= abs(totalDy))
            || (kind == "vertical-drag" && abs(totalDy) >= abs(totalDx))
          guard matches else { continue }
          if state.claimedPanIds.isEmpty {
            state.claimedPanIds.insert(gid)
            primaryTag = tag
            primarySimultaneous = simList
            emitGesture(gid, 1, point, state.start, delta, velocity, tag, scale, pointers)
          } else if (!tag.isEmpty && primarySimultaneous.contains(tag))
            || (!primaryTag.isEmpty && simList.contains(primaryTag)) {
            state.claimedPanIds.insert(gid)
            emitGesture(gid, 1, point, state.start, delta, velocity, tag, scale, pointers)
          }
        }
      }
      for gid in state.claimedPanIds {
        let tag = gestures.first(where: { ($0["id"] as? String) == gid })?["tag"] as? String ?? ""
        emitGesture(gid, 2, point, state.start, delta, velocity, tag, scale, pointers)
      }
    }

    state.last = point
    state.lastTime = now
    activeTouch = state
    emitPointer("touchmove", state.hit, point, touchId)
  }

  func handleTouchEnded(point: CGPoint, touchId: Int, doubleTap: Bool = false) {
    guard let state = activeTouch, state.id == touchId else { return }
    activeTouch = nil
    state.longpressTimer?.invalidate()
    hoverController.endHover()
    for gid in state.claimedPanIds {
      emitGesture(gid, 3, point, state.start, .zero, .zero, "", 1.0, 1)
    }
    emitPointer("touchend", state.hit, point, touchId)
    if !state.moved && !state.longpressed {
      let releaseHit = gateway.hitTest(point: point) ?? state.hit
      if (releaseHit["disabled"] as? Bool) == true {
        return
      }
      if let gestures = releaseHit["gestures"] as? [[String: Any]] {
        let targetKind = doubleTap ? "double-tap" : "tap"
        if let g = gestures.first(where: { ($0["kind"] as? String) == targetKind })
            ?? gestures.first(where: { ($0["kind"] as? String) == "tap" }),
           let gid = g["id"] as? String {
          let tag = g["tag"] as? String ?? ""
          emitGesture(gid, 1, point, state.start, .zero, .zero, tag, 1.0, 1)
          emitGesture(gid, 2, point, state.start, .zero, .zero, tag, 1.0, 1)
          emitGesture(gid, 3, point, state.start, .zero, .zero, tag, 1.0, 1)
        }
      }
      emitPointer("tap", releaseHit, point, touchId)
    }
  }

  func handleTouchCancelled(point: CGPoint, touchId: Int) {
    guard let state = activeTouch, state.id == touchId else { return }
    activeTouch = nil
    state.longpressTimer?.invalidate()
    hoverController.endHover()
    for gid in state.claimedPanIds {
      emitGesture(gid, 4, point, state.start, .zero, .zero, "", 1.0, 1)
    }
    emitPointer("touchcancel", state.hit, point, touchId)
  }

  func dispose() {
    hoverController.dispose()
    activeTouch?.longpressTimer?.invalidate()
    activeTouch = nil
  }
}
