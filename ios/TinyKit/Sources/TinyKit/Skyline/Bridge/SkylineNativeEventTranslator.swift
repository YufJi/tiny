import CoreGraphics
import Foundation
import tiny_host_core_ffiFFI

/// Translates `TINY_SKYLINE_EVT_*` events arriving from Flutter `dart:ffi` into
/// touch/gesture actions, navigate-back requests, or Bridge v1 tree events.
@MainActor
final class SkylineNativeEventTranslator {
  private let pageId: String
  private let gateway: any SkylinePageCommandGateway
  private let codec: SkylineBridgeCodec
  private let touchController: SkylineTouchGestureController
  var onRequestNavigateBack: (() -> Void)?

  init(
    pageId: String,
    gateway: any SkylinePageCommandGateway,
    codec: SkylineBridgeCodec,
    touchController: SkylineTouchGestureController
  ) {
    self.pageId = pageId
    self.gateway = gateway
    self.codec = codec
    self.touchController = touchController
  }

  func translate(
    windowId: UInt32,
    numericNodeId: UInt32,
    eventKind: UInt32,
    payloadData: Data
  ) {
    // Handle binary / payload-less events before JSON decoding so 4-byte Sliver
    // mount payloads never pay for failed `JSONSerialization` attempts.
    switch eventKind {
    case TINY_SKYLINE_EVT_ENGINE_READY:
      HostDebug.log("skyline flutter dart:ffi engine ready page=\(pageId) window=\(windowId)")
      return
    case TINY_SKYLINE_EVT_NAVIGATE_BACK:
      onRequestNavigateBack?()
      return
    case TINY_SKYLINE_EVT_SLIVER_MOUNT, TINY_SKYLINE_EVT_SLIVER_UNMOUNT:
      if payloadData.count >= 4, let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        let index = payloadData.withUnsafeBytes { raw -> UInt32 in
          raw.loadUnaligned(as: UInt32.self).littleEndian
        }
        let evtName = eventKind == TINY_SKYLINE_EVT_SLIVER_MOUNT ? "slivermount" : "sliverunmount"
        codec.emitTreeEvent(name: evtName, nodeId: nodeStr, detail: ["index": Int(index)])
      }
      return
    default:
      break
    }

    let jsonObj = payloadData.isEmpty
      ? [:]
      : ((try? JSONSerialization.jsonObject(with: payloadData)) as? [String: Any] ?? [:])

    switch eventKind {
    case TINY_SKYLINE_EVT_POINTER_DOWN:
      touchController.handleTouchBegan(
        point: extractPoint(jsonObj),
        touchId: (jsonObj["id"] as? NSNumber)?.intValue ?? 1
      )

    case TINY_SKYLINE_EVT_POINTER_MOVE:
      touchController.handleTouchMoved(
        point: extractPoint(jsonObj),
        touchId: (jsonObj["id"] as? NSNumber)?.intValue ?? 1,
        scale: (jsonObj["scale"] as? NSNumber)?.doubleValue ?? 1.0,
        pointers: (jsonObj["pointers"] as? NSNumber)?.intValue ?? 1
      )

    case TINY_SKYLINE_EVT_POINTER_UP:
      touchController.handleTouchEnded(
        point: extractPoint(jsonObj),
        touchId: (jsonObj["id"] as? NSNumber)?.intValue ?? 1,
        doubleTap: (jsonObj["doubleTap"] as? Bool) == true
      )

    case TINY_SKYLINE_EVT_POINTER_CANCEL:
      touchController.handleTouchCancelled(
        point: extractPoint(jsonObj),
        touchId: (jsonObj["id"] as? NSNumber)?.intValue ?? 1
      )

    case TINY_SKYLINE_EVT_SCROLL:
      if let id = jsonObj["id"] as? String {
        codec.emitTreeEvent(name: "scroll", nodeId: id, detail: [
          "scrollLeft": jsonObj["scrollLeft"] ?? 0,
          "scrollTop": jsonObj["scrollTop"] ?? 0,
          "scrollWidth": jsonObj["scrollWidth"] ?? 0,
          "scrollHeight": jsonObj["scrollHeight"] ?? 0,
          "deltaX": jsonObj["deltaX"] ?? 0,
          "deltaY": jsonObj["deltaY"] ?? 0,
        ])
        if (jsonObj["hitUpper"] as? Bool) == true {
          let dir = (jsonObj["upperDirection"] as? String) ?? "top"
          codec.emitTreeEvent(name: "scrolltoupper", nodeId: id, detail: ["direction": dir])
        }
        if (jsonObj["hitLower"] as? Bool) == true {
          let dir = (jsonObj["lowerDirection"] as? String) ?? "bottom"
          codec.emitTreeEvent(name: "scrolltolower", nodeId: id, detail: ["direction": dir])
        }
      }

    case TINY_SKYLINE_EVT_INPUT_CHANGE:
      if let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        let value = jsonObj["value"] as? String ?? ""
        codec.emitTreeEvent(name: "input", nodeId: nodeStr, detail: ["value": value, "cursor": value.count])
        let lineCount = max(1, value.components(separatedBy: "\n").count)
        let lineH = 22 * lineCount
        codec.emitTreeEvent(name: "linechange", nodeId: nodeStr, detail: [
          "height": lineH,
          "heightRpx": lineH * 2,
          "lineCount": lineCount,
        ])
      }

    case TINY_SKYLINE_EVT_INPUT_CONFIRM:
      if let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        codec.emitTreeEvent(name: "confirm", nodeId: nodeStr, detail: ["value": jsonObj["value"] as? String ?? ""])
      }

    case TINY_SKYLINE_EVT_INPUT_FOCUS:
      if let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        codec.emitTreeEvent(name: "focus", nodeId: nodeStr, detail: ["value": ""])
      }

    case TINY_SKYLINE_EVT_INPUT_BLUR:
      if let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        codec.emitTreeEvent(name: "blur", nodeId: nodeStr, detail: ["value": ""])
      }

    case TINY_SKYLINE_EVT_IMAGE_LOAD:
      if let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        codec.emitTreeEvent(name: "load", nodeId: nodeStr, detail: [
          "width": jsonObj["width"] ?? 0,
          "height": jsonObj["height"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_IMAGE_ERROR:
      if let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        codec.emitTreeEvent(name: "error", nodeId: nodeStr, detail: ["errMsg": jsonObj["errMsg"] ?? "load failed"])
      }

    case TINY_SKYLINE_EVT_SWIPER_CHANGE:
      if let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        let cur = jsonObj["current"] ?? 0
        let src = (jsonObj["source"] as? String) ?? "touch"
        let detail: [String: Any] = ["current": cur, "currentItemId": "", "source": src]
        codec.emitTreeEvent(name: "change", nodeId: nodeStr, detail: detail)
        codec.emitTreeEvent(name: "animationfinish", nodeId: nodeStr, detail: detail)
      }

    case TINY_SKYLINE_EVT_SHEET_SIZE_CHANGE:
      if let nodeStr = gateway.nodeStringId(for: numericNodeId) {
        codec.emitTreeEvent(name: "sizeupdate", nodeId: nodeStr, detail: ["size": jsonObj["size"] ?? 0.5])
      }

    case TINY_SKYLINE_EVT_REFRESHER_PULLING:
      emitSimpleNodeEvent(numericNodeId: numericNodeId, name: "refresherpulling", detail: ["dy": jsonObj["dy"] ?? 0])

    case TINY_SKYLINE_EVT_REFRESHER_REFRESH:
      emitSimpleNodeEvent(numericNodeId: numericNodeId, name: "refresherrefresh", detail: ["dy": jsonObj["dy"] ?? 0])

    case TINY_SKYLINE_EVT_REFRESHER_RESTORE:
      emitSimpleNodeEvent(numericNodeId: numericNodeId, name: "refresherrestore", detail: ["dy": jsonObj["dy"] ?? 0])

    case TINY_SKYLINE_EVT_REFRESHER_ABORT:
      emitSimpleNodeEvent(numericNodeId: numericNodeId, name: "refresherabort", detail: ["dy": jsonObj["dy"] ?? 0])

    case TINY_SKYLINE_EVT_SCROLL_START:
      emitScrollLifecycleEvent(numericNodeId: numericNodeId, name: "scrollstart", jsonObj: jsonObj)

    case TINY_SKYLINE_EVT_SCROLL_END:
      emitScrollLifecycleEvent(numericNodeId: numericNodeId, name: "scrollend", jsonObj: jsonObj)

    case TINY_SKYLINE_EVT_DRAG_START:
      emitScrollLifecycleEvent(numericNodeId: numericNodeId, name: "dragstart", jsonObj: jsonObj)

    case TINY_SKYLINE_EVT_DRAGGING:
      emitSimpleNodeEvent(numericNodeId: numericNodeId, name: "dragging", detail: [
        "scrollLeft": jsonObj["scrollLeft"] ?? 0,
        "scrollTop": jsonObj["scrollTop"] ?? 0,
        "deltaX": jsonObj["deltaX"] ?? 0,
        "deltaY": jsonObj["deltaY"] ?? 0,
      ])

    case TINY_SKYLINE_EVT_DRAG_END:
      emitScrollLifecycleEvent(numericNodeId: numericNodeId, name: "dragend", jsonObj: jsonObj)

    case TINY_SKYLINE_EVT_SNAPSHOT_READY:
      emitSimpleNodeEvent(numericNodeId: numericNodeId, name: "snapshotready", detail: [
        "requestId": jsonObj["requestId"] ?? 0,
        "pngBase64": jsonObj["pngBase64"] ?? "",
      ])

    default:
      break
    }
  }

  private func extractPoint(_ jsonObj: [String: Any]) -> CGPoint {
    CGPoint(
      x: (jsonObj["x"] as? NSNumber)?.doubleValue ?? 0,
      y: (jsonObj["y"] as? NSNumber)?.doubleValue ?? 0
    )
  }

  private func emitSimpleNodeEvent(numericNodeId: UInt32, name: String, detail: [String: Any]) {
    guard let nodeStr = gateway.nodeStringId(for: numericNodeId) else { return }
    codec.emitTreeEvent(name: name, nodeId: nodeStr, detail: detail)
  }

  private func emitScrollLifecycleEvent(numericNodeId: UInt32, name: String, jsonObj: [String: Any]) {
    emitSimpleNodeEvent(numericNodeId: numericNodeId, name: name, detail: [
      "scrollLeft": jsonObj["scrollLeft"] ?? 0,
      "scrollTop": jsonObj["scrollTop"] ?? 0,
    ])
  }
}
