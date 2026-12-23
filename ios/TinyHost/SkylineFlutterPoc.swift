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

  private init() {
    let engine = FlutterEngine(name: "tiny.skyline.flutter", project: nil)
    engine.run(withEntrypoint: nil)
    self.engine = engine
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