import Flutter
import SwiftUI

/// Owns the single Flutter Engine that renders the Skyline × Flutter PoC page.
///
/// WeChat Skyline's native rendering path is a customised Flutter Engine:
/// Dart UI + Flutter Sliver scrolling + Skia/Impeller rasterization. This PoC
/// embeds the same stack in TinyHost before we swap Skyline's CoreGraphics
/// painter for it.
@MainActor
final class SkylineFlutterPocEngine {
  static let shared = SkylineFlutterPocEngine()

  let engine: FlutterEngine
  private var channel: FlutterMethodChannel?

  private init() {
    let engine = FlutterEngine(name: "tiny.skyline.flutter", project: nil)
    engine.run(withEntrypoint: nil)
    self.engine = engine

    // Native → Dart navigation: the PoC calls 'ready' once its navigator is up,
    // then (when launched with -TINY_FLUTTER_DISPLAY_LIST) we push the
    // Skyline DisplayList → Flutter Canvas page for screenshot verification.
    let channel = FlutterMethodChannel(
      name: "tiny.skyline.flutter",
      binaryMessenger: engine.binaryMessenger
    )
    channel.setMethodCallHandler { call, result in
      guard call.method == "ready" else {
        result(FlutterMethodNotImplemented)
        return
      }
      result(nil)
      if ProcessInfo.processInfo.arguments.contains("-TINY_FLUTTER_DISPLAY_LIST") {
        channel.invokeMethod("showDisplayList", arguments: nil)
      }
    }
    self.channel = channel
  }
}

struct SkylineFlutterPocView: UIViewControllerRepresentable {
  func makeUIViewController(context: Context) -> FlutterViewController {
    FlutterViewController(
      engine: SkylineFlutterPocEngine.shared.engine,
      nibName: nil,
      bundle: nil
    )
  }

  func updateUIViewController(_ uiViewController: FlutterViewController, context: Context) {}
}