import Flutter
import Foundation
import UIKit
import tiny_host_core_ffiFFI

/// Shared `FlutterEngineGroup` pool for TinyKit Skyline pages (ADR-0036 Phase 2).
///
/// - Consecutive Skyline pages share ONE `SkylineWindowSession` (one `FlutterEngine`
///   with an internal Dart `SkylinePageStack` Navigator).
/// - Mixed `Skyline -> WebView -> Skyline` stacks spawn lightweight child engines
///   from the shared `FlutterEngineGroup`.
@MainActor
final class SkylineEnginePool {
  static let shared = SkylineEnginePool()

  private let engineGroup = FlutterEngineGroup(name: "tiny.skyline.group", project: nil)
  let router = SkylinePageRouter()

  private init() {
    _ = tiny_skyline_ffi_ensure_linked()
    _ = SkylineWeuiFont.registerIfNeeded()
  }

  func createWindowSession(
    bounds: CGRect,
    scale: Float,
    appRoot: URL,
    appId: String
  ) throws -> SkylineWindowSession {
    let winId = tiny_skyline_window_create(Float(bounds.width), Float(bounds.height), scale)
    guard winId != 0 else {
      throw NSError(
        domain: "TinyKit.Skyline",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "tiny_skyline_window_create failed"]
      )
    }
    let options = FlutterEngineGroupOptions()
    options.entrypoint = "skylineLiveMain"
    var comps = URLComponents()
    comps.path = "/window/\(winId)"
    comps.queryItems = [
      URLQueryItem(name: "appRoot", value: appRoot.path),
      URLQueryItem(name: "appId", value: appId),
    ]
    options.initialRoute = comps.string ?? "/window/\(winId)"
    let engine = engineGroup.makeEngine(with: options)
    return SkylineWindowSession(windowId: winId, engine: engine, bounds: bounds)
  }

  func registerPageRoute(pageId: String, windowId: UInt32, numericPageId: UInt32) {
    router.register(pageId: pageId, windowId: windowId, numericPageId: numericPageId)
  }

  func unregisterPageRoute(pageId: String) {
    router.unregister(pageId: pageId)
  }

  func resolvePageRoute(pageId: String) -> (windowId: UInt32, numericPageId: UInt32)? {
    router.resolve(pageId: pageId)
  }

  func applyOrQueueOps(pageId: String, opsJson: String) {
    router.applyOrQueueOps(pageId: pageId, opsJson: opsJson)
  }
}
