import CoreGraphics
import Foundation
import UIKit

/// Thin coordinator facade for one native Skyline page surface (Persistent Flutter
/// `RenderObject` tree driven directly by `native/skyline-ffi` via `dart:ffi`).
///
/// Delegates command/query FFI to `RustSkylinePageGateway`, Bridge v1 protocol to
/// `SkylineBridgeCodec` + `SkylineTreeCommandHandler`, native event translation to
/// `SkylineNativeEventTranslator`, touch/hover gestures to `SkylineTouchGestureController`,
/// and `<canvas>` 2D rendering to `SkylineCanvasRenderer`.
@MainActor
final class SkylineRenderSurface: NSObject, TinyRenderSurface, SkylineNativeEventSink {
  let pageId: String
  let rendererKind = "skyline"
  let view: UIView
  var onReady: (() -> Void)?
  var onFrame: ((String) -> Void)? {
    didSet { codec.onFrame = onFrame }
  }
  var onError: ((String) -> Void)?
  var onRequestNavigateBack: (() -> Void)? {
    didSet { eventTranslator.onRequestNavigateBack = onRequestNavigateBack }
  }

  /// Shared Flutter window session (multiple consecutive Skyline pages share one engine).
  let session: SkylineWindowSession
  let ownsSessionView: Bool

  private let windowId: UInt32
  private var numericPageId: UInt32 = 0
  private var destroyed = false

  private let codec: SkylineBridgeCodec
  private var gateway: RustSkylinePageGateway!
  private var commandHandler: SkylineTreeCommandHandler!
  private var touchController: SkylineTouchGestureController!
  private var eventTranslator: SkylineNativeEventTranslator!
  private var canvasRenderer: SkylineCanvasRenderer!

  init(
    pageId: String,
    appId: String,
    appRoot: URL,
    sharedSession: SkylineWindowSession? = nil
  ) throws {
    self.pageId = pageId
    self.codec = SkylineBridgeCodec(pageId: pageId)

    let scale = Float(UIScreen.main.scale)
    let initBounds = UIScreen.main.bounds
    if let existing = sharedSession {
      self.session = existing
      self.ownsSessionView = false
      self.view = UIView(frame: initBounds)
      self.view.isUserInteractionEnabled = false
      self.view.backgroundColor = .clear
    } else {
      let created = try SkylineEnginePool.shared.createWindowSession(
        bounds: initBounds,
        scale: scale,
        appRoot: appRoot,
        appId: appId
      )
      self.session = created
      self.ownsSessionView = true
      self.view = created.hostView
    }
    self.windowId = self.session.windowId

    super.init()

    self.numericPageId = try self.session.attachPage(
      self,
      width: Float(initBounds.width),
      height: Float(initBounds.height),
      scale: scale
    )

    let gw = RustSkylinePageGateway(windowId: windowId, numericPageId: numericPageId)
    self.gateway = gw
    self.commandHandler = SkylineTreeCommandHandler(
      pageId: pageId,
      appId: appId,
      appRoot: appRoot,
      gateway: gw,
      codec: codec,
      hostBoundsProvider: { [weak session] in session?.hostView.bounds ?? .zero }
    )
    self.touchController = SkylineTouchGestureController(
      gateway: gw,
      emitPointer: { [weak codec] name, hit, point, touchId in
        codec?.emitPointerEvent(name: name, hit: hit, point: point, touchId: touchId)
      },
      emitGesture: { [weak codec] nodeId, state, point, start, delta, velocity, tag, scale, pointers in
        codec?.emitGestureEvent(
          nodeId: nodeId,
          state: state,
          point: point,
          start: start,
          delta: delta,
          velocity: velocity,
          tag: tag,
          scale: scale,
          pointers: pointers
        )
      }
    )
    self.eventTranslator = SkylineNativeEventTranslator(
      pageId: pageId,
      gateway: gw,
      codec: codec,
      touchController: touchController
    )
    self.canvasRenderer = SkylineCanvasRenderer(
      textureHost: session.textureHost,
      gateway: gw
    )

    SkylineEnginePool.shared.registerPageRoute(
      pageId: pageId,
      windowId: windowId,
      numericPageId: numericPageId
    )
    HostDebug.log("skyline page=\(pageId) attached to shared session window=\(windowId) pageNum=\(numericPageId) shared=\(!ownsSessionView)")

    DispatchQueue.main.async { [weak self] in
      guard let self, !self.destroyed else { return }
      self.onReady?()
    }
  }

  func receive(frame: String) {
    guard !destroyed else { return }
    commandHandler.receive(frame: frame)
  }

  func sendHostEvent(name: String, payload: [String: Any] = [:]) {
    _ = (name, payload)
  }

  func receiveCanvas(payload: String) {
    guard !destroyed else { return }
    canvasRenderer.receiveCanvas(payload: payload)
  }

  func dismissKeyboard() {
    guard !destroyed else { return }
    gateway.setInputFocused(numericNodeId: 0)
    session.hostView.endEditing(true)
  }

  func sharesRenderHost(with other: any TinyRenderSurface) -> Bool {
    guard let otherSkyline = other as? SkylineRenderSurface else { return false }
    return session === otherSkyline.session
  }

  func presentSharedHost(in container: UIView) {
    let hostRoot = session.hostView.superview ?? session.hostView
    hostRoot.frame = container.bounds
    hostRoot.transform = .identity
    hostRoot.alpha = 1
    hostRoot.isHidden = false
    container.bringSubviewToFront(hostRoot)
  }

  func setVisible(_ visible: Bool) {
    session.setPageVisible(numericPageId, visible: visible)
  }

  func destroy() {
    guard !destroyed else { return }
    destroyed = true
    touchController.dispose()
    canvasRenderer.dispose()
    session.detachPage(numericPageId: numericPageId, animated: true)
    SkylineEnginePool.shared.unregisterPageRoute(pageId: pageId)
    if !ownsSessionView {
      view.removeFromSuperview()
    }
    onReady = nil
    onFrame = nil
    onError = nil
    onRequestNavigateBack = nil
  }

  /// Programmatic hit-test exposed internally for SwiftPM XCTest verification.
  func hitTestPoint(_ point: CGPoint) -> [String: Any]? {
    gateway.hitTest(point: point)
  }

  func handleNativeEvent(
    windowId: UInt32,
    numericPageId: UInt32,
    numericNodeId: UInt32,
    eventKind: UInt32,
    payloadData: Data
  ) {
    guard !destroyed, windowId == self.windowId, numericPageId == self.numericPageId else { return }
    eventTranslator.translate(
      windowId: windowId,
      numericNodeId: numericNodeId,
      eventKind: eventKind,
      payloadData: payloadData
    )
  }
}
