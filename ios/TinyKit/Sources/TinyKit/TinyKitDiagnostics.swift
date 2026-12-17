import Foundation

/// Test hooks used by the TinyHost simulator smoke. These are not needed for
/// normal embedding; they exercise the Rust HostCore and the native render
/// surface in isolation.
public enum TinyKitDiagnostics {
  public static func hostCoreSmoke() -> [String: Any] {
    HostCoreAdapter.smoke()
  }

  @MainActor
  public static func runRenderSurfaceSmoke(runtimeRoot: URL, appRoot: URL) {
    NativeRenderSurfaceSmoke.run(runtimeRoot: runtimeRoot, appRoot: appRoot)
  }

  @MainActor
  public static func runNativeHostCoreSmoke(
    app: AppInfo,
    runtimeRoot: URL,
    appRoot: URL
  ) {
    NativeHostCoreSmoke.run(app: app, runtimeRoot: runtimeRoot, appRoot: appRoot)
  }
}
