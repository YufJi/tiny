import Foundation
import UIKit

/// Shared contract for one page render surface in TinyKit.
///
/// WebView pages use `NativeRenderSurface` (`WKWebView` + `render.html`);
/// Skyline pages use `SkylineRenderSurface` (Flutter Engine persistent
/// `RenderObject` tree driven directly by `native/skyline-ffi` via `dart:ffi`).
@MainActor
protocol TinyRenderSurface: AnyObject {
  var pageId: String { get }
  var view: UIView { get }
  var rendererKind: String { get }
  var onReady: (() -> Void)? { get set }
  var onFrame: ((String) -> Void)? { get set }
  var onError: ((String) -> Void)? { get set }
  var onRequestNavigateBack: (() -> Void)? { get set }

  func receive(frame: String)
  func sendHostEvent(name: String, payload: [String: Any])
  func receiveCanvas(payload: String)
  func setVisible(_ visible: Bool)
  func dismissKeyboard()
  func sharesRenderHost(with other: any TinyRenderSurface) -> Bool
  func presentSharedHost(in container: UIView)
  func destroy()
}

extension TinyRenderSurface {
  func sharesRenderHost(with other: any TinyRenderSurface) -> Bool {
    false
  }

  func presentSharedHost(in container: UIView) {}
}
