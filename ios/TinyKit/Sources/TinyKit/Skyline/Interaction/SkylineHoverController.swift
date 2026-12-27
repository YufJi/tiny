import Foundation

/// Manages `hover-class`, `hover-start-time`, `hover-stay-time`, and
/// `hover-stop-propagation` timers for one Skyline page.
@MainActor
final class SkylineHoverController {
  private let gateway: any SkylinePageCommandGateway
  private let isTouchActive: () -> Bool

  private var activeHoverIds = Set<String>()
  private var pendingHoverIds = Set<String>()
  private var hoverNodeGenerations: [String: UInt64] = [:]
  private var hoverTimers: [String: Timer] = [:]
  private var disposed = false

  init(gateway: any SkylinePageCommandGateway, isTouchActive: @escaping () -> Bool) {
    self.gateway = gateway
    self.isTouchActive = isTouchActive
  }

  func startHover(path: [String]) {
    guard !disposed else { return }
    for nodeId in path {
      guard
        let cfg = gateway.hoverConfig(for: nodeId),
        let classes = cfg["classes"] as? [String],
        !classes.isEmpty
      else { continue }
      let gen = nextHoverGeneration(for: nodeId)
      hoverTimers[nodeId]?.invalidate()
      hoverTimers[nodeId] = nil
      if activeHoverIds.contains(nodeId) {
        pendingHoverIds.remove(nodeId)
        if (cfg["stopPropagation"] as? Bool) == true { break }
        continue
      }
      let startMs = (cfg["startTime"] as? NSNumber)?.doubleValue ?? 50
      let activate = { [weak self] in
        guard
          let self,
          !self.disposed,
          self.hoverNodeGenerations[nodeId] == gen,
          self.isTouchActive()
        else { return }
        self.pendingHoverIds.remove(nodeId)
        self.hoverTimers[nodeId] = nil
        self.activeHoverIds.insert(nodeId)
        self.gateway.setHoverActive(nodeId: nodeId, active: true)
      }
      if startMs <= 0 {
        activate()
      } else {
        pendingHoverIds.insert(nodeId)
        hoverTimers[nodeId] = Timer.scheduledTimer(withTimeInterval: startMs / 1000.0, repeats: false) { _ in
          Task { @MainActor in activate() }
        }
      }
      if (cfg["stopPropagation"] as? Bool) == true { break }
    }
  }

  func endHover() {
    guard !disposed else { return }
    for nodeId in Array(pendingHoverIds) {
      _ = nextHoverGeneration(for: nodeId)
      hoverTimers[nodeId]?.invalidate()
      hoverTimers[nodeId] = nil
    }
    pendingHoverIds.removeAll()

    for nodeId in Array(activeHoverIds) {
      let endGen = nextHoverGeneration(for: nodeId)
      let stayMs = (gateway.hoverConfig(for: nodeId)?["stayTime"] as? NSNumber)?.doubleValue ?? 400
      hoverTimers[nodeId]?.invalidate()
      hoverTimers[nodeId] = nil
      let deactivate = { [weak self] in
        guard
          let self,
          !self.disposed,
          self.hoverNodeGenerations[nodeId] == endGen
        else { return }
        self.activeHoverIds.remove(nodeId)
        self.hoverTimers[nodeId] = nil
        self.gateway.setHoverActive(nodeId: nodeId, active: false)
      }
      if stayMs <= 0 {
        deactivate()
      } else {
        hoverTimers[nodeId] = Timer.scheduledTimer(withTimeInterval: stayMs / 1000.0, repeats: false) { _ in
          Task { @MainActor in deactivate() }
        }
      }
    }
  }

  func dispose() {
    disposed = true
    for timer in hoverTimers.values { timer.invalidate() }
    hoverTimers.removeAll()
    pendingHoverIds.removeAll()
    activeHoverIds.removeAll()
    hoverNodeGenerations.removeAll()
  }

  private func nextHoverGeneration(for nodeId: String) -> UInt64 {
    let next = (hoverNodeGenerations[nodeId] ?? 0) &+ 1
    hoverNodeGenerations[nodeId] = next
    return next
  }
}
