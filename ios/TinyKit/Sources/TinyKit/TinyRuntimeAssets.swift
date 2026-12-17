import Foundation

/// Runtime assets bundled with TinyKit (the generic service engine and the
/// native render document). The generated `apps/` payload stays host-owned.
public enum TinyRuntimeAssets {
  public static let runtimeRoot: URL = {
    guard let url = Bundle.module.url(forResource: "Runtime", withExtension: nil) else {
      fatalError("TinyKit runtime resources are missing; run `pnpm ios:assets` before building.")
    }
    return url
  }()
}
