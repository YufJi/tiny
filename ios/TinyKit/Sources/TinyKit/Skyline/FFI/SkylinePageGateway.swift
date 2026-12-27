import CoreGraphics
import Foundation
import tiny_host_core_ffiFFI

/// Page-scoped command/query boundary to Rust `native/skyline-ffi`.
/// Abstracted behind a protocol so Bridge, Hover, and Touch/Gesture logic
/// can be unit-tested in SwiftPM without booting a live Flutter engine.
@MainActor
protocol SkylinePageCommandGateway: AnyObject {
  var windowId: UInt32 { get }
  var numericPageId: UInt32 { get }

  func setFeatureFlags(json: String)
  func clearStyleSheets()
  func appendBincodeStylesheet(path: String, data: Data, scopeId: UInt32)
  func appendSourceStylesheet(path: String, content: String, scopeId: UInt32)
  func setViewport(width: Float, height: Float, scale: Float)
  func applyOps(json: String)
  func playAnimation(json: String)
  func clearAnimation(json: String)
  func setTextureId(nodeId: String, textureId: Int64)
  func setInputFocused(numericNodeId: UInt32)
  func setHoverActive(nodeId: String, active: Bool)
  func hoverConfig(for nodeId: String) -> [String: Any]?
  func hitTest(point: CGPoint) -> [String: Any]?
  func measure(ids: [String]) -> [String: Any]
  func inspectTree() -> Any?
  func nodeStringId(for numericNodeId: UInt32) -> String?
}

@MainActor
final class RustSkylinePageGateway: SkylinePageCommandGateway {
  let windowId: UInt32
  let numericPageId: UInt32

  init(windowId: UInt32, numericPageId: UInt32) {
    self.windowId = windowId
    self.numericPageId = numericPageId
  }

  func setFeatureFlags(json: String) {
    skylineWithUtf8Bytes(json) { ptr, len in
      _ = tiny_skyline_page_set_feature_flags_json(windowId, numericPageId, ptr, len)
    }
  }

  func clearStyleSheets() {
    _ = tiny_skyline_page_clear_style_sheets(windowId, numericPageId)
  }

  func appendBincodeStylesheet(path: String, data: Data, scopeId: UInt32) {
    skylineWithUtf8Bytes(path) { pPtr, pLen in
      data.withUnsafeBytes { raw in
        let base = raw.bindMemory(to: UInt8.self).baseAddress
        _ = tiny_skyline_page_append_bincode_stylesheet(
          windowId, numericPageId, pPtr, pLen, base, data.count, scopeId
        )
      }
    }
  }

  func appendSourceStylesheet(path: String, content: String, scopeId: UInt32) {
    skylineWithUtf8Bytes(path) { pPtr, pLen in
      skylineWithUtf8Bytes(content) { cPtr, cLen in
        _ = tiny_skyline_page_append_source_stylesheet(
          windowId, numericPageId, pPtr, pLen, cPtr, cLen, scopeId
        )
      }
    }
  }

  func setViewport(width: Float, height: Float, scale: Float) {
    _ = tiny_skyline_page_set_viewport(windowId, numericPageId, width, height, scale)
  }

  func applyOps(json: String) {
    skylineWithUtf8Bytes(json) { ptr, len in
      _ = tiny_skyline_page_apply_ops_json(windowId, numericPageId, ptr, len)
    }
  }

  func playAnimation(json: String) {
    skylineWithUtf8Bytes(json) { ptr, len in
      _ = tiny_skyline_page_play_animation_json(windowId, numericPageId, ptr, len)
    }
  }

  func clearAnimation(json: String) {
    skylineWithUtf8Bytes(json) { ptr, len in
      _ = tiny_skyline_page_clear_animation_json(windowId, numericPageId, ptr, len)
    }
  }

  func setTextureId(nodeId: String, textureId: Int64) {
    skylineWithUtf8Bytes(nodeId) { ptr, len in
      _ = tiny_skyline_page_set_texture_id(windowId, numericPageId, ptr, len, textureId)
    }
  }

  func setInputFocused(numericNodeId: UInt32) {
    _ = tiny_skyline_page_set_input_focused(windowId, numericPageId, numericNodeId)
  }

  func setHoverActive(nodeId: String, active: Bool) {
    skylineWithUtf8Bytes(nodeId) { ptr, len in
      _ = tiny_skyline_page_set_hover_active(windowId, numericPageId, ptr, len, active ? 1 : 0)
    }
  }

  func hoverConfig(for nodeId: String) -> [String: Any]? {
    guard let raw = skylineWithUtf8Bytes(nodeId, { ptr, len in
      skylineReadOwnedRustString { outPtr, outLen in
        tiny_skyline_page_hover_config_json(windowId, numericPageId, ptr, len, outPtr, outLen)
      }
    }) else { return nil }
    return skylineDecodeJSONObject(raw)
  }

  func hitTest(point: CGPoint) -> [String: Any]? {
    guard let raw = skylineReadOwnedRustString({ outPtr, outLen in
      tiny_skyline_page_hit_test_json(windowId, numericPageId, Float(point.x), Float(point.y), outPtr, outLen)
    }) else { return nil }
    return skylineDecodeJSONObject(raw)
  }

  func measure(ids: [String]) -> [String: Any] {
    guard let idsJson = skylineEncodeJSON(ids),
          let raw = skylineWithUtf8Bytes(idsJson, { ptr, len in
            skylineReadOwnedRustString { outPtr, outLen in
              tiny_skyline_page_measure_json(windowId, numericPageId, ptr, len, outPtr, outLen)
            }
          })
    else { return [:] }
    return skylineDecodeJSONObject(raw) ?? [:]
  }

  func inspectTree() -> Any? {
    guard let raw = skylineReadOwnedRustString({ outPtr, outLen in
            tiny_skyline_page_inspect_tree_json(windowId, numericPageId, outPtr, outLen)
          }),
          raw != "null",
          let data = raw.data(using: .utf8)
    else { return nil }
    return try? JSONSerialization.jsonObject(with: data)
  }

  func nodeStringId(for numericNodeId: UInt32) -> String? {
    guard numericNodeId != 0 else { return nil }
    return skylineReadOwnedRustString { outPtr, outLen in
      tiny_skyline_page_node_string_id(windowId, numericPageId, numericNodeId, outPtr, outLen)
    }
  }
}
