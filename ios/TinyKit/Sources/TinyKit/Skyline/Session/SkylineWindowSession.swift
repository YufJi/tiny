import Flutter
import Foundation
import UIKit
import tiny_host_core_ffiFFI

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

private final class WeakSkylineEventSink {
  weak var value: (any SkylineNativeEventSink)?
  init(_ value: any SkylineNativeEventSink) { self.value = value }
}

/// One shared `FlutterEngine` + Rust `windowId` hosting 1..N consecutive Skyline pages.
@MainActor
final class SkylineWindowSession {
  let windowId: UInt32
  private(set) var engine: FlutterEngine?
  private(set) var viewController: FlutterViewController?
  let hostView: UIView
  let workletEngine = SkylineWorkletJSCoreEngine()
  let textureHost: SkylineTextureHost

  private var onDestroy: (() -> Void)?
  private var nextNumericPageId: UInt32 = 1
  private var pages: [UInt32: WeakSkylineEventSink] = [:]
  private var pageStackOrder: [UInt32] = []
  private var visiblePageIds: Set<UInt32> = []
  private var disposed = false

  var isDisposed: Bool { disposed }

  init(
    windowId: UInt32,
    engine: FlutterEngine,
    bounds: CGRect,
    onDestroy: (() -> Void)? = nil
  ) {
    self.windowId = windowId
    self.engine = engine
    self.onDestroy = onDestroy
    let vc = FlutterViewController(engine: engine, nibName: nil, bundle: nil)
    self.viewController = vc
    let container = SkylineSessionHostView(frame: bounds)
    container.backgroundColor = .white
    container.clipsToBounds = true
    if let flutterView = vc.view {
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

  func attachPage(
    _ sink: any SkylineNativeEventSink,
    width: Float,
    height: Float,
    scale: Float,
    routeConfigJson: String? = nil
  ) throws -> UInt32 {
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
    pages[numericId] = WeakSkylineEventSink(sink)
    pageStackOrder.append(numericId)

    if isSubsequentPage {
      let cfg = routeConfigJson ?? "{\"transition\":\"cupertino\",\"allowSwipeBack\":true}"
      skylineWithUtf8Bytes(cfg) { ptr, len in
        _ = tiny_skyline_window_push_page_route(windowId, numericId, ptr, len)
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
    if let sink = pages[numericPageId]?.value {
      sink.handleNativeEvent(
        windowId: windowId,
        numericPageId: numericPageId,
        numericNodeId: numericNodeId,
        eventKind: eventKind,
        payloadData: payloadData
      )
    } else if numericPageId == 0, let topId = pageStackOrder.last, let topSink = pages[topId]?.value {
      // Only fall back to the active top page for window-scoped events (`pageId == 0`);
      // never misroute a stale popped page's event onto the newly active page.
      topSink.handleNativeEvent(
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
    visiblePageIds.removeAll()
    _ = tiny_skyline_register_host_event_callback(windowId, nil, nil)
    _ = tiny_skyline_worklet_register_eval_callback(windowId, nil, nil)
    workletEngine.dispose()
    textureHost.dispose()
    _ = tiny_skyline_window_destroy(windowId)
    viewController?.viewIfLoaded?.removeFromSuperview()
    if let eng = engine {
      eng.viewController = nil
      eng.destroyContext()
    }
    viewController = nil
    engine = nil
    hostView.removeFromSuperview()
    let notifyDestroy = onDestroy
    onDestroy = nil
    notifyDestroy?()
  }
}
