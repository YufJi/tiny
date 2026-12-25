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
  private var pageLookup: [String: (windowId: UInt32, numericPageId: UInt32)] = [:]
  private var pendingOpsByPage: [String: [String]] = [:]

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
    pageLookup[pageId] = (windowId, numericPageId)
    if let queued = pendingOpsByPage.removeValue(forKey: pageId) {
      for opsJson in queued {
        let bytes = Array(opsJson.utf8)
        bytes.withUnsafeBufferPointer { buf in
          _ = tiny_skyline_page_apply_ops_json(windowId, numericPageId, buf.baseAddress, buf.count)
        }
      }
    }
  }

  func unregisterPageRoute(pageId: String) {
    pageLookup.removeValue(forKey: pageId)
    pendingOpsByPage.removeValue(forKey: pageId)
  }

  func resolvePageRoute(pageId: String) -> (windowId: UInt32, numericPageId: UInt32)? {
    pageLookup[pageId]
  }

  func applyOrQueueOps(pageId: String, opsJson: String) {
    if let route = pageLookup[pageId] {
      let bytes = Array(opsJson.utf8)
      bytes.withUnsafeBufferPointer { buf in
        _ = tiny_skyline_page_apply_ops_json(route.windowId, route.numericPageId, buf.baseAddress, buf.count)
      }
    } else {
      pendingOpsByPage[pageId, default: []].append(opsJson)
    }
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

private final class SkylineSessionHostView: UIView {
  var onBoundsChanged: ((CGSize) -> Void)?
  private var lastSize: CGSize = .zero

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.size.width > 0 && bounds.size.height > 0 && bounds.size != lastSize {
      lastSize = bounds.size
      onBoundsChanged?(bounds.size)
    }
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
  let textureHost: SkylineTextureHost

  private var nextNumericPageId: UInt32 = 1
  private var pages: [UInt32: WeakSkylineSurface] = [:]
  private var pageStackOrder: [UInt32] = []
  private var visiblePageIds: Set<UInt32> = []
  private var disposed = false

  init(windowId: UInt32, engine: FlutterEngine, bounds: CGRect) {
    self.windowId = windowId
    self.engine = engine
    self.viewController = FlutterViewController(engine: engine, nibName: nil, bundle: nil)
    let container = SkylineSessionHostView(frame: bounds)
    container.backgroundColor = .white
    container.clipsToBounds = true
    if let flutterView = viewController.view {
      flutterView.frame = container.bounds
      flutterView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      container.addSubview(flutterView)
    }
    self.hostView = container
    self.textureHost = SkylineTextureHost(registry: engine.textureRegistry)
    container.onBoundsChanged = { [weak self] size in
      guard let self, !self.disposed else { return }
      let dpr = Float(UIScreen.main.scale)
      for pid in self.pageStackOrder {
        _ = tiny_skyline_page_set_viewport(self.windowId, pid, Float(size.width), Float(size.height), dpr)
      }
    }
    if let registrar = engine.registrar(forPlugin: "TinySkylineMapPlatformView") {
      registrar.register(SkylineMapPlatformViewFactory(), withId: "tiny/skyline-map")
    }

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

  func setPageVisible(_ numericPageId: UInt32, visible: Bool) {
    guard !disposed else { return }
    if visible {
      visiblePageIds.insert(numericPageId)
    } else {
      visiblePageIds.remove(numericPageId)
    }
    let anyVisible = !visiblePageIds.isEmpty
    hostView.isHidden = !anyVisible
    hostView.alpha = anyVisible ? 1 : 0
    if anyVisible {
      hostView.transform = .identity
      hostView.superview?.bringSubviewToFront(hostView)
    }
  }

  func detachPage(numericPageId: UInt32, animated: Bool = true) {
    guard !disposed else { return }
    let wasStackedAboveRoot = pageStackOrder.count > 1 && pageStackOrder.last == numericPageId
    pages.removeValue(forKey: numericPageId)
    visiblePageIds.remove(numericPageId)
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
    textureHost.dispose()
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
