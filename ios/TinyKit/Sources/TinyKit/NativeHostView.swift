import SwiftUI
import UIKit

/// UIView bridge for the Rust HostCore + per-page WKWebView runtime.
struct NativeHostView: UIViewRepresentable {
  @ObservedObject var program: TinyProgram

  func makeUIView(context: Context) -> UIView {
    program.makeNativeView()
  }

  func updateUIView(_ uiView: UIView, context: Context) {
    // Page surfaces are owned by HostCoreRuntime.
  }

  static func dismantleUIView(_ uiView: UIView, coordinator: ()) {
    // The program keeps this container warm for LRU reuse.
    uiView.removeFromSuperview()
  }
}
