import Foundation
import tiny_host_core_ffiFFI

/// Typed wrapper around `tiny_skyline_worklet_*` C ABI functions.
enum SkylineWorkletGateway {
  static func createShared(initialJson: String) -> UInt32 {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return 0 }
    return skylineWithUtf8Bytes(initialJson) { ptr, len in
      tiny_skyline_worklet_create_shared(winId, ptr, len)
    }
  }

  static func getSharedJson(sharedId: UInt32) -> String {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return "null" }
    return skylineReadOwnedRustString { outPtr, outLen in
      tiny_skyline_worklet_get_shared_json(winId, sharedId, outPtr, outLen)
    } ?? "null"
  }

  static func setShared(sharedId: UInt32, valueJson: String) {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return }
    skylineWithUtf8Bytes(valueJson) { ptr, len in
      _ = tiny_skyline_worklet_set_shared_json(winId, sharedId, ptr, len)
    }
  }

  static func startAnimation(sharedId: UInt32, specJson: String) {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return }
    skylineWithUtf8Bytes(specJson) { ptr, len in
      _ = tiny_skyline_worklet_start_animation_json(winId, sharedId, ptr, len)
    }
  }

  static func cancelAnimation(sharedId: UInt32) {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return }
    _ = tiny_skyline_worklet_cancel_animation(winId, sharedId)
  }

  static func registerMapper(
    numericPageId: UInt32,
    nodeStrId: String,
    deps: [UInt32],
    workletHash: UInt64,
    asString: String,
    closureJson: String
  ) -> UInt32 {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return 0 }
    return skylineWithUtf8Bytes(nodeStrId) { nPtr, nLen in
      deps.withUnsafeBufferPointer { dBuf in
        skylineWithUtf8Bytes(asString) { cPtr, cLen in
          skylineWithUtf8Bytes(closureJson) { clPtr, clLen in
            tiny_skyline_worklet_register_mapper(
              winId,
              max(1, numericPageId),
              nPtr, nLen,
              dBuf.baseAddress, dBuf.count,
              workletHash,
              cPtr, cLen,
              clPtr, clLen
            )
          }
        }
      }
    }
  }

  static func unregisterMapper(mapperId: UInt32) {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return }
    _ = tiny_skyline_worklet_unregister_mapper(winId, mapperId)
  }

  static func registerEventBinding(
    numericPageId: UInt32,
    nodeStrId: String,
    eventName: String,
    workletHash: UInt64,
    asString: String,
    closureJson: String
  ) {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return }
    skylineWithUtf8Bytes(nodeStrId) { nPtr, nLen in
      skylineWithUtf8Bytes(eventName) { ePtr, eLen in
        skylineWithUtf8Bytes(asString) { cPtr, cLen in
          skylineWithUtf8Bytes(closureJson) { clPtr, clLen in
            _ = tiny_skyline_worklet_register_event_binding(
              winId,
              max(1, numericPageId),
              nPtr, nLen,
              ePtr, eLen,
              workletHash,
              cPtr, cLen,
              clPtr, clLen
            )
          }
        }
      }
    }
  }

  static func unregisterEventBinding(
    numericPageId: UInt32,
    nodeStrId: String,
    eventName: String
  ) {
    let winId = tiny_skyline_latest_window_id()
    guard winId != 0 else { return }
    skylineWithUtf8Bytes(nodeStrId) { nPtr, nLen in
      skylineWithUtf8Bytes(eventName) { ePtr, eLen in
        _ = tiny_skyline_worklet_unregister_event_binding(
          winId,
          max(1, numericPageId),
          nPtr, nLen,
          ePtr, eLen
        )
      }
    }
  }
}
