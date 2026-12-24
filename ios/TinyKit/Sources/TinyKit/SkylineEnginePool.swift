import Flutter
import Foundation
import UIKit
import tiny_host_core_ffiFFI

/// Shared `FlutterEngineGroup` pool for TinyKit Skyline pages (ADR-0036 Phase 2).
///
/// - Consecutive Skyline pages share ONE `SkylineWindowSession` (one `FlutterEngine`
///   with an internal Dart `SkylinePageStack` Navigator), enabling cross-page `<share-element>`
///   `Hero` flights, `CustomRoute` transitions, and zero extra engine memory.
/// - Mixed `Skyline -> WebView -> Skyline` stacks spawn lightweight child engines from
///   the shared `FlutterEngineGroup` (sharing Dart VM, AOT snapshot, and GPU RasterCache).
@MainActor
final class SkylineEnginePool {
  static let shared = SkylineEnginePool()

  private let engineGroup = FlutterEngineGroup(name: "tiny.skyline.group", project: nil)

  private init() {
    _ = tiny_skyline_ffi_ensure_linked()
    _ = SkylineWeuiFont.registerIfNeeded()
  }

  func createWindowSession(bounds: CGRect, scale: Float) throws -> SkylineWindowSession {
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
    options.initialRoute = "/window/\(winId)"
    let engine = engineGroup.makeEngine(with: options)
    return SkylineWindowSession(windowId: winId, engine: engine, bounds: bounds)
  }
}

private func skylineSessionHostEventTrampoline(
  windowId: UInt32,
  pageId: UInt32,
  nodeId: UInt32,
  eventKind: UInt32,
  payloadPtr: UnsafePointer<UInt8>?,
  payloadLen: Int,
  userData: UnsafeMutableRawPointer?
) {
  guard let userData else { return }
  let session = Unmanaged<SkylineWindowSession>.fromOpaque(userData).takeUnretainedValue()
  let payloadData: Data
  if let payloadPtr, payloadLen > 0 {
    payloadData = Data(bytes: payloadPtr, count: payloadLen)
  } else {
    payloadData = Data()
  }
  Task { @MainActor in
    session.dispatchNativeEvent(
      windowId: windowId,
      numericPageId: pageId,
      numericNodeId: nodeId,
      eventKind: eventKind,
      payloadData: payloadData
    )
  }
}

/// One shared `FlutterEngine` + Rust `windowId` hosting 1..N consecutive Skyline pages.
@MainActor
final class SkylineWindowSession {
  let windowId: UInt32
  let engine: FlutterEngine
  let viewController: FlutterViewController
  let hostView: UIView
  let workletEngine = SkylineWorkletJSCoreEngine()

  private var nextNumericPageId: UInt32 = 1
  private var pages: [UInt32: WeakSkylineSurface] = [:]
  private var pageStackOrder: [UInt32] = []
  private var disposed = false

  init(windowId: UInt32, engine: FlutterEngine, bounds: CGRect) {
    self.windowId = windowId
    self.engine = engine
    self.viewController = FlutterViewController(engine: engine, nibName: nil, bundle: nil)
    let container = UIView(frame: bounds)
    container.backgroundColor = .white
    container.clipsToBounds = true
    if let flutterView = viewController.view {
      flutterView.frame = container.bounds
      flutterView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      container.addSubview(flutterView)
    }
    self.hostView = container

    let opaqueSelf = Unmanaged.passUnretained(self).toOpaque()
    _ = tiny_skyline_register_host_event_callback(windowId, skylineSessionHostEventTrampoline, opaqueSelf)
    let opaqueWorklet = Unmanaged.passUnretained(workletEngine).toOpaque()
    _ = tiny_skyline_worklet_register_eval_callback(windowId, skylineWorkletEvalTrampoline, opaqueWorklet)
  }

  var pageCount: Int { pageStackOrder.count }

  func attachPage(_ surface: SkylineRenderSurface, width: Float, height: Float, scale: Float, routeConfigJson: String? = nil) throws -> UInt32 {
    let numericId = nextNumericPageId
    nextNumericPageId += 1
    let rc = tiny_skyline_page_create(windowId, numericId, width, height, scale)
    guard rc == TINY_SKYLINE_OK else {
      throw NSError(
        domain: "TinyKit.Skyline",
        code: Int(rc),
        userInfo: [NSLocalizedDescriptionKey: "tiny_skyline_page_create failed (\(rc))"]
      )
    }
    let isSubsequentPage = !pageStackOrder.isEmpty
    pages[numericId] = WeakSkylineSurface(surface)
    pageStackOrder.append(numericId)

    if isSubsequentPage {
      let cfg = routeConfigJson ?? "{\"transition\":\"cupertino\",\"allowSwipeBack\":true}"
      let bytes = Array(cfg.utf8)
      bytes.withUnsafeBufferPointer { buf in
        _ = tiny_skyline_window_push_page_route(windowId, numericId, buf.baseAddress, buf.count)
      }
    }
    return numericId
  }

  func detachPage(numericPageId: UInt32, animated: Bool = true) {
    guard !disposed else { return }
    let wasStackedAboveRoot = pageStackOrder.count > 1 && pageStackOrder.last == numericPageId
    pages.removeValue(forKey: numericPageId)
    pageStackOrder.removeAll { $0 == numericPageId }
    if wasStackedAboveRoot {
      _ = tiny_skyline_window_pop_page_route(windowId, 1, animated ? 1 : 0)
    }
    _ = tiny_skyline_page_destroy(windowId, numericPageId)

    if pageStackOrder.isEmpty {
      destroy()
    }
  }

  func dispatchNativeEvent(
    windowId: UInt32,
    numericPageId: UInt32,
    numericNodeId: UInt32,
    eventKind: UInt32,
    payloadData: Data
  ) {
    guard !disposed, windowId == self.windowId else { return }
    if let surface = pages[numericPageId]?.value {
      surface.handleNativeEvent(
        windowId: windowId,
        numericPageId: numericPageId,
        numericNodeId: numericNodeId,
        eventKind: eventKind,
        payloadData: payloadData
      )
    } else if let topId = pageStackOrder.last, let topSurface = pages[topId]?.value {
      topSurface.handleNativeEvent(
        windowId: windowId,
        numericPageId: topId,
        numericNodeId: numericNodeId,
        eventKind: eventKind,
        payloadData: payloadData
      )
    }
  }

  func destroy() {
    guard !disposed else { return }
    disposed = true
    pages.removeAll()
    pageStackOrder.removeAll()
    _ = tiny_skyline_register_host_event_callback(windowId, nil, nil)
    _ = tiny_skyline_worklet_register_eval_callback(windowId, nil, nil)
    workletEngine.dispose()
    _ = tiny_skyline_window_destroy(windowId)
    viewController.view.removeFromSuperview()
    engine.destroyContext()
    hostView.removeFromSuperview()
  }
}

private final class WeakSkylineSurface {
  weak var value: SkylineRenderSurface?
  init(_ value: SkylineRenderSurface) { self.value = value }
}
