import Foundation
import tiny_host_core_ffiFFI

/// Tracks `pageId -> (windowId, numericPageId)` routing and queues early Skyline
/// tree ops emitted before the page surface attaches to its Rust window.
@MainActor
final class SkylinePageRouter {
  private var pageLookup: [String: (windowId: UInt32, numericPageId: UInt32)] = [:]
  private var pendingOpsByPage: [String: [String]] = [:]

  func register(pageId: String, windowId: UInt32, numericPageId: UInt32) {
    pageLookup[pageId] = (windowId, numericPageId)
    if let queued = pendingOpsByPage.removeValue(forKey: pageId) {
      for opsJson in queued {
        applyOps(windowId: windowId, numericPageId: numericPageId, opsJson: opsJson)
      }
    }
  }

  func unregister(pageId: String) {
    pageLookup.removeValue(forKey: pageId)
    pendingOpsByPage.removeValue(forKey: pageId)
  }

  func resolve(pageId: String) -> (windowId: UInt32, numericPageId: UInt32)? {
    pageLookup[pageId]
  }

  func applyOrQueueOps(pageId: String, opsJson: String) {
    if let route = pageLookup[pageId] {
      applyOps(windowId: route.windowId, numericPageId: route.numericPageId, opsJson: opsJson)
    } else {
      pendingOpsByPage[pageId, default: []].append(opsJson)
    }
  }

  private func applyOps(windowId: UInt32, numericPageId: UInt32, opsJson: String) {
    skylineWithUtf8Bytes(opsJson) { ptr, len in
      _ = tiny_skyline_page_apply_ops_json(windowId, numericPageId, ptr, len)
    }
  }
}
