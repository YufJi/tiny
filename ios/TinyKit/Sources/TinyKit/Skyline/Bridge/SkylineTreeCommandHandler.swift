import CoreGraphics
import Foundation
import UIKit

/// Dispatches incoming Tiny Bridge v1 control/event messages (`runtime.*`, `tree.*`)
/// onto a `SkylinePageCommandGateway` and emits replies/acks via `SkylineBridgeCodec`.
@MainActor
final class SkylineTreeCommandHandler {
  private let pageId: String
  private let appId: String
  private let appRoot: URL
  private let gateway: any SkylinePageCommandGateway
  private let codec: SkylineBridgeCodec
  private let hostBoundsProvider: () -> CGRect

  private var pagePath = ""

  init(
    pageId: String,
    appId: String,
    appRoot: URL,
    gateway: any SkylinePageCommandGateway,
    codec: SkylineBridgeCodec,
    hostBoundsProvider: @escaping () -> CGRect
  ) {
    self.pageId = pageId
    self.appId = appId
    self.appRoot = appRoot
    self.gateway = gateway
    self.codec = codec
    self.hostBoundsProvider = hostBoundsProvider
  }

  func receive(frame: String) {
    guard
      let data = frame.data(using: .utf8),
      let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let messages = parsed["messages"] as? [[String: Any]]
    else { return }
    for message in messages {
      handleMessage(message)
    }
  }

  func handleMessage(_ message: [String: Any]) {
    let kind = message["kind"] as? String ?? ""
    let domain = message["domain"] as? String ?? ""
    let method = message["method"] as? String ?? ""
    let messageId = message["messageId"] as? String ?? ""
    let payload = message["payload"] as? [String: Any] ?? [:]

    if domain == "runtime" && method == "hello" {
      codec.sendMessage(
        kind: "control",
        domain: "runtime",
        method: "ready",
        payload: [
          "protocolVersion": 1,
          "role": "render",
          "capabilities": ["role": "render", "mode": "skyline"],
        ]
      )
      return
    }

    if domain == "runtime" && method == "bootstrap" && kind == "control" {
      if let initial = payload["initialPath"] as? String {
        pagePath = initial
      }
      codec.sendReply(
        replyTo: messageId,
        domain: domain,
        method: method,
        result: [
          "status": "ready",
          "currentPath": pagePath,
          "pageId": pageId,
          "components": [],
        ]
      )
      return
    }

    if domain == "tree" {
      switch method {
      case "flow":
        handleTreeFlow(payload)
        return
      case "patch":
        handleTreePatch(payload)
        return
      case "animate":
        if let json = skylineEncodeJSON(payload) {
          gateway.playAnimation(json: json)
        }
        return
      case "clearAnimate":
        if let json = skylineEncodeJSON(payload) {
          gateway.clearAnimation(json: json)
        }
        return
      case "measure" where kind == "control":
        let ids = payload["ids"] as? [String] ?? []
        codec.sendReply(replyTo: messageId, domain: domain, method: method, result: gateway.measure(ids: ids))
        return
      case "inspectTree" where kind == "control":
        codec.sendReply(replyTo: messageId, domain: domain, method: method, result: gateway.inspectTree() ?? NSNull())
        return
      default:
        break
      }
    }

    if kind == "control" && !messageId.isEmpty {
      codec.sendReply(replyTo: messageId, domain: domain, method: method, result: [:])
    }
  }

  private func handleTreeFlow(_ payload: [String: Any]) {
    if let path = payload["pagePath"] as? String {
      pagePath = path
    }
    if let flags = payload["skylineOptions"], let json = skylineEncodeJSON(flags) {
      gateway.setFeatureFlags(json: json)
    }
    if let sheets = payload["skylineStyles"] as? [[String: Any]], !sheets.isEmpty {
      gateway.clearStyleSheets()
      for sheet in sheets {
        let path = sheet["path"] as? String ?? ""
        let content = sheet["content"] as? String ?? ""
        let scope = UInt32(max(0, (sheet["scopeId"] as? NSNumber)?.intValue ?? 0))
        let bincodePath = sheet["bincodeOutputPath"] as? String ?? "styles/\(path).fpcssb"
        let bincodeURL = appRoot.appendingPathComponent("apps/\(appId)/\(bincodePath)")
        if let bincodeData = try? Data(contentsOf: bincodeURL), !bincodeData.isEmpty {
          gateway.appendBincodeStylesheet(path: path, data: bincodeData, scopeId: scope)
          continue
        }
        gateway.appendSourceStylesheet(path: path, content: content, scopeId: scope)
      }
    }

    var ops = SkylineBridgeCodec.filterSkylineOps(payload["nodeOps"] as? [[String: Any]] ?? [])
    if let pageFrame = payload["pageFrame"] as? [String: Any],
       let rootViewId = pageFrame["rootViewId"] as? String,
       !rootViewId.isEmpty {
      ops.append(["op": "setRoot", "id": rootViewId])
    }
    let effectiveBounds = hostBoundsProvider()
    if effectiveBounds.width > 0 && effectiveBounds.height > 0 {
      gateway.setViewport(
        width: Float(effectiveBounds.width),
        height: Float(effectiveBounds.height),
        scale: Float(UIScreen.main.scale)
      )
    }
    if let opsJson = skylineEncodeJSON(ops) {
      gateway.applyOps(json: opsJson)
    }

    codec.sendMessage(
      kind: "event",
      domain: "tree",
      method: "pageReady",
      payload: ["pageId": pageId]
    )
    codec.acknowledgeTokens(payload["ack"] as? [String])
  }

  private func handleTreePatch(_ payload: [String: Any]) {
    let ops = SkylineBridgeCodec.filterSkylineOps(payload["nodeOps"] as? [[String: Any]] ?? [])
    if !ops.isEmpty, let opsJson = skylineEncodeJSON(ops) {
      gateway.applyOps(json: opsJson)
    }
    codec.acknowledgeTokens(payload["ack"] as? [String])
  }
}
