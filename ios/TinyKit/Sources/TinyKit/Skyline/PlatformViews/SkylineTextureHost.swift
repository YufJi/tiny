import CoreVideo
import Flutter
import Foundation

/// Zero-copy `FlutterTexture` backed by a `CVPixelBuffer` so native `<video>`,
/// `<camera>`, and `<canvas>` frames composite directly inside Skyline's
/// `RenderSkylineBox` layer tree via `SetTextureIdOp` (`TextureLayer`).
final class SkylinePixelBufferTexture: NSObject, FlutterTexture {
  private let lock = NSLock()
  private var latestBuffer: CVPixelBuffer?

  func updatePixelBuffer(_ buffer: CVPixelBuffer?) {
    lock.lock()
    latestBuffer = buffer
    lock.unlock()
  }

  func copyPixelBuffer() -> Unmanaged<CVPixelBuffer>? {
    lock.lock()
    defer { lock.unlock() }
    guard let buf = latestBuffer else { return nil }
    return Unmanaged.passRetained(buf)
  }
}

/// Manages registered `FlutterTexture` handles per `SkylineWindowSession`.
@MainActor
final class SkylineTextureHost {
  private weak var registry: FlutterTextureRegistry?
  private var textures: [Int64: SkylinePixelBufferTexture] = [:]

  init(registry: FlutterTextureRegistry) {
    self.registry = registry
  }

  func registerTexture() -> Int64 {
    guard let registry else { return -1 }
    let tex = SkylinePixelBufferTexture()
    let id = registry.register(tex)
    textures[id] = tex
    return id
  }

  func submitFrame(textureId: Int64, pixelBuffer: CVPixelBuffer) {
    guard let tex = textures[textureId] else { return }
    tex.updatePixelBuffer(pixelBuffer)
    registry?.textureFrameAvailable(textureId)
  }

  func unregisterTexture(_ textureId: Int64) {
    textures.removeValue(forKey: textureId)
    registry?.unregisterTexture(textureId)
  }

  func dispose() {
    for id in Array(textures.keys) {
      unregisterTexture(id)
    }
  }
}
