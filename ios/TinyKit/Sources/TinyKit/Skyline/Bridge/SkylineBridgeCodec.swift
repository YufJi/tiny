import CoreGraphics
import Foundation

/// Encodes outgoing Tiny Bridge v1 frames and filters incoming glass-easel tree ops
/// for one Skyline page.
@MainActor
final class SkylineBridgeCodec {
  static let supportedOps: Set<String> = [
    "createElement", "createText", "createFragment",
    "appendChild", "insertBefore", "removeChild", "replaceChild", "spliceChildren", "release",
    "setId", "setStyleScope", "addClass", "removeClass",
    "setStyle", "setAnimatedStyle", "clearAnimatedStyle",
    "setAttribute", "removeAttribute", "setText", "setDataset", "setListenerStats",
  ]

  let pageId: String
  var onFrame: ((String) -> Void)?
  private var messageCounter = 0

  init(pageId: String) {
    self.pageId = pageId
  }

  static func filterSkylineOps(_ ops: [[String: Any]]) -> [[String: Any]] {
    ops.filter { op in
      guard let kind = op["op"] as? String else { return false }
      return supportedOps.contains(kind)
    }
  }

  func sendMessage(
    kind: String,
    domain: String,
    method: String,
    payload: [String: Any],
    replyTo: String? = nil
  ) {
    messageCounter += 1
    var message: [String: Any] = [
      "protocolVersion": 1,
      "messageId": "sky-\(pageId)-\(messageCounter)",
      "kind": kind,
      "domain": domain,
      "method": method,
      "source": "render",
      "target": "host",
      "pageId": pageId,
      "payload": payload,
      "timestamp": UInt64(Date().timeIntervalSince1970 * 1000),
    ]
    if let replyTo { message["replyTo"] = replyTo }
    let frame: [String: Any] = [
      "protocolVersion": 1,
      "messages": [message],
    ]
    if let json = skylineEncodeJSON(frame) {
      onFrame?(json)
    }
  }

  func sendReply(replyTo: String, domain: String, method: String, result: Any) {
    sendMessage(
      kind: "reply",
      domain: domain,
      method: method,
      payload: ["ok": true, "result": result],
      replyTo: replyTo
    )
  }

  func acknowledgeTokens(_ tokens: [String]?) {
    guard let tokens, !tokens.isEmpty else { return }
    sendMessage(
      kind: "event",
      domain: "tree",
      method: "ack",
      payload: ["pageId": pageId, "tokens": tokens]
    )
  }

  func emitTreeEvent(name: String, nodeId: String, detail: [String: Any]) {
    sendMessage(
      kind: "event",
      domain: "tree",
      method: "event",
      payload: [
        "id": nodeId,
        "targetId": nodeId,
        "name": name,
        "pageId": pageId,
        "detail": detail,
      ]
    )
  }

  func emitPointerEvent(name: String, hit: [String: Any], point: CGPoint, touchId: Int) {
    guard let targetId = hit["targetId"] as? String else { return }
    let rect = hit["rect"] as? [String: Any] ?? [:]
    let touchPoint: [String: Any] = [
      "identifier": touchId,
      "pageX": Double(point.x),
      "pageY": Double(point.y),
      "clientX": Double(point.x),
      "clientY": Double(point.y),
      "x": Double(point.x),
      "y": Double(point.y),
    ]
    let geometry: [String: Any] = [
      "viewId": targetId,
      "id": hit["domId"] as? String ?? "",
      "offsetLeft": rect["left"] ?? 0,
      "offsetTop": rect["top"] ?? 0,
      "offsetWidth": rect["width"] ?? 0,
      "offsetHeight": rect["height"] ?? 0,
    ]
    let isEnd = name == "touchend" || name == "touchcancel"
    sendMessage(
      kind: "event",
      domain: "tree",
      method: "event",
      payload: [
        "id": targetId,
        "targetId": targetId,
        "name": name,
        "pageId": pageId,
        "detail": ["x": Double(point.x), "y": Double(point.y)],
        "touches": isEnd ? [] : [touchPoint],
        "changedTouches": [touchPoint],
        "target": geometry,
        "currentTarget": geometry,
      ]
    )
  }

  func emitGestureEvent(
    nodeId: String,
    state: Int,
    point: CGPoint,
    start: CGPoint,
    delta: CGPoint,
    velocity: CGPoint,
    tag: String,
    scale: Double = 1.0,
    pointers: Int = 1
  ) {
    emitTreeEvent(name: "ongesture", nodeId: nodeId, detail: [
      "state": state,
      "absoluteX": Double(point.x),
      "absoluteY": Double(point.y),
      "translationX": Double(point.x - start.x),
      "translationY": Double(point.y - start.y),
      "deltaX": Double(delta.x),
      "deltaY": Double(delta.y),
      "velocityX": Double(velocity.x),
      "velocityY": Double(velocity.y),
      "scale": scale,
      "focalX": Double(point.x),
      "focalY": Double(point.y),
      "numberOfPointers": pointers,
      "tag": tag,
    ])
  }
}
