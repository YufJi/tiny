import Flutter
import Foundation
import UIKit
import tiny_host_core_ffiFFI

/// Shared contract for one page render surface in TinyKit.
///
/// WebView pages use `NativeRenderSurface` (`WKWebView` + `render.html`);
/// Skyline pages use `SkylineRenderSurface` (Flutter Engine persistent
/// `RenderObject` tree driven directly by `native/skyline-ffi` via `dart:ffi`,
/// zero `WKWebView`, zero `MethodChannel`, zero CoreText/UIKit touch overlay).
@MainActor
protocol TinyRenderSurface: AnyObject {
  var pageId: String { get }
  var view: UIView { get }
  var rendererKind: String { get }
  var onReady: (() -> Void)? { get set }
  var onFrame: ((String) -> Void)? { get set }
  var onError: ((String) -> Void)? { get set }
  func receive(frame: String)
  func sendHostEvent(name: String, payload: [String: Any])
  func receiveCanvas(payload: String)
  func setVisible(_ visible: Bool)
  func destroy()
}

// MARK: - C ABI helpers for `native/skyline-ffi`

private func withUtf8Bytes<R>(_ string: String, _ body: (UnsafePointer<UInt8>?, Int) -> R) -> R {
  let bytes = Array(string.utf8)
  if bytes.isEmpty {
    return body(nil, 0)
  }
  return bytes.withUnsafeBufferPointer { buf in
    body(buf.baseAddress, buf.count)
  }
}

private func readOwnedRustString(_ call: (UnsafeMutablePointer<UnsafeMutablePointer<UInt8>?>, UnsafeMutablePointer<Int>) -> Int32) -> String? {
  var outPtr: UnsafeMutablePointer<UInt8>?
  var outLen: Int = 0
  let rc = call(&outPtr, &outLen)
  guard rc == TINY_SKYLINE_OK, let ptr = outPtr, outLen > 0 else {
    return nil
  }
  defer { tiny_skyline_free_buffer(ptr, outLen) }
  let data = Data(bytes: ptr, count: outLen)
  return String(data: data, encoding: .utf8)
}

// MARK: - Native Skyline render surface (Persistent Flutter RenderObject + dart:ffi)

@MainActor
final class SkylineRenderSurface: NSObject, TinyRenderSurface {
  let pageId: String
  let rendererKind = "skyline"
  let view: UIView
  var onReady: (() -> Void)?
  var onFrame: ((String) -> Void)?
  var onError: ((String) -> Void)?
  var onRequestNavigateBack: (() -> Void)?

  /// Shared Flutter window session (multiple consecutive Skyline pages share one engine).
  let session: SkylineWindowSession
  let ownsSessionView: Bool

  private let appId: String
  private let appRoot: URL
  private let windowId: UInt32
  private var numericPageId: UInt32 = 0

  private var pagePath = ""
  private var messageCounter = 0
  private var destroyed = false

  // Hover & gesture state driven by raw pointer events forwarded from Flutter over dart:ffi.
  private var activeHoverIds = Set<String>()
  private var hoverTimers: [String: Timer] = [:]
  private var activeTouch: (
    id: Int,
    start: CGPoint,
    last: CGPoint,
    lastTime: TimeInterval,
    hit: [String: Any],
    moved: Bool,
    longpressed: Bool,
    longpressTimer: Timer?,
    claimedPanId: String?
  )?

  init(
    pageId: String,
    appId: String,
    appRoot: URL,
    sharedSession: SkylineWindowSession? = nil
  ) throws {
    self.pageId = pageId
    self.appId = appId
    self.appRoot = appRoot

    let scale = Float(UIScreen.main.scale)
    let initBounds = UIScreen.main.bounds
    if let existing = sharedSession {
      self.session = existing
      self.ownsSessionView = false
      self.view = UIView(frame: initBounds)
      self.view.isUserInteractionEnabled = false
      self.view.backgroundColor = .clear
    } else {
      let created = try SkylineEnginePool.shared.createWindowSession(
        bounds: initBounds,
        scale: scale,
        appRoot: appRoot,
        appId: appId
      )
      self.session = created
      self.ownsSessionView = true
      self.view = created.hostView
    }
    self.windowId = self.session.windowId

    super.init()

    self.numericPageId = try self.session.attachPage(
      self,
      width: Float(initBounds.width),
      height: Float(initBounds.height),
      scale: scale
    )
    SkylineEnginePool.shared.registerPageRoute(
      pageId: pageId,
      windowId: windowId,
      numericPageId: numericPageId
    )
    HostDebug.log("skyline page=\(pageId) attached to shared session window=\(windowId) pageNum=\(numericPageId) shared=\(!ownsSessionView)")

    DispatchQueue.main.async { [weak self] in
      guard let self, !self.destroyed else { return }
      self.onReady?()
    }
  }

  func receive(frame: String) {
    guard
      !destroyed,
      let data = frame.data(using: .utf8),
      let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let messages = parsed["messages"] as? [[String: Any]]
    else { return }

    for message in messages {
      handleMessage(message)
    }
  }

  func sendHostEvent(name: String, payload: [String: Any] = [:]) {
    _ = (name, payload)
  }

  func receiveCanvas(payload: String) {
    _ = payload
  }

  func setVisible(_ visible: Bool) {
    session.setPageVisible(numericPageId, visible: visible)
  }

  func destroy() {
    guard !destroyed else { return }
    destroyed = true
    for timer in hoverTimers.values { timer.invalidate() }
    hoverTimers.removeAll()
    activeTouch?.longpressTimer?.invalidate()
    activeTouch = nil
    session.detachPage(numericPageId: numericPageId, animated: true)
    SkylineEnginePool.shared.unregisterPageRoute(pageId: pageId)
    if !ownsSessionView {
      view.removeFromSuperview()
    }
    onReady = nil
    onFrame = nil
    onError = nil
    onRequestNavigateBack = nil
  }

  /// Programmatic hit-test exposed internally for SwiftPM XCTest verification.
  func hitTestPoint(_ point: CGPoint) -> [String: Any]? {
    guard
      let raw = readOwnedRustString({ outPtr, outLen in
        tiny_skyline_page_hit_test_json(windowId, numericPageId, Float(point.x), Float(point.y), outPtr, outLen)
      }),
      raw != "null",
      let data = raw.data(using: .utf8),
      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    return obj
  }

  // MARK: - Native Events from Flutter (`dart:ffi` -> `tiny_skyline_dispatch_event`)

  func handleNativeEvent(
    windowId: UInt32,
    numericPageId: UInt32,
    numericNodeId: UInt32,
    eventKind: UInt32,
    payloadData: Data
  ) {
    guard !destroyed, windowId == self.windowId, numericPageId == self.numericPageId else { return }
    let jsonObj = (try? JSONSerialization.jsonObject(with: payloadData)) as? [String: Any] ?? [:]

    switch eventKind {
    case TINY_SKYLINE_EVT_ENGINE_READY:
      HostDebug.log("skyline flutter dart:ffi engine ready page=\(pageId) window=\(windowId)")

    case TINY_SKYLINE_EVT_POINTER_DOWN:
      let point = CGPoint(
        x: (jsonObj["x"] as? NSNumber)?.doubleValue ?? 0,
        y: (jsonObj["y"] as? NSNumber)?.doubleValue ?? 0
      )
      let touchId = (jsonObj["id"] as? NSNumber)?.intValue ?? 1
      handleTouchBegan(point: point, touchId: touchId)

    case TINY_SKYLINE_EVT_POINTER_MOVE:
      let point = CGPoint(
        x: (jsonObj["x"] as? NSNumber)?.doubleValue ?? 0,
        y: (jsonObj["y"] as? NSNumber)?.doubleValue ?? 0
      )
      let touchId = (jsonObj["id"] as? NSNumber)?.intValue ?? 1
      handleTouchMoved(point: point, touchId: touchId)

    case TINY_SKYLINE_EVT_POINTER_UP:
      let point = CGPoint(
        x: (jsonObj["x"] as? NSNumber)?.doubleValue ?? 0,
        y: (jsonObj["y"] as? NSNumber)?.doubleValue ?? 0
      )
      let touchId = (jsonObj["id"] as? NSNumber)?.intValue ?? 1
      handleTouchEnded(point: point, touchId: touchId)

    case TINY_SKYLINE_EVT_POINTER_CANCEL:
      let point = CGPoint(
        x: (jsonObj["x"] as? NSNumber)?.doubleValue ?? 0,
        y: (jsonObj["y"] as? NSNumber)?.doubleValue ?? 0
      )
      let touchId = (jsonObj["id"] as? NSNumber)?.intValue ?? 1
      handleTouchCancelled(point: point, touchId: touchId)

    case TINY_SKYLINE_EVT_SCROLL:
      if let id = jsonObj["id"] as? String {
        emitTreeEvent(name: "scroll", nodeId: id, detail: [
          "scrollLeft": jsonObj["scrollLeft"] ?? 0,
          "scrollTop": jsonObj["scrollTop"] ?? 0,
          "scrollWidth": jsonObj["scrollWidth"] ?? 0,
          "scrollHeight": jsonObj["scrollHeight"] ?? 0,
          "deltaX": jsonObj["deltaX"] ?? 0,
          "deltaY": jsonObj["deltaY"] ?? 0,
        ])
        if (jsonObj["hitUpper"] as? Bool) == true {
          emitTreeEvent(name: "scrolltoupper", nodeId: id, detail: ["direction": "top"])
        }
        if (jsonObj["hitLower"] as? Bool) == true {
          emitTreeEvent(name: "scrolltolower", nodeId: id, detail: ["direction": "bottom"])
        }
      }

    case TINY_SKYLINE_EVT_INPUT_CHANGE:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        let value = jsonObj["value"] as? String ?? ""
        emitTreeEvent(name: "input", nodeId: nodeStr, detail: ["value": value, "cursor": value.count])
      }

    case TINY_SKYLINE_EVT_INPUT_FOCUS:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "focus", nodeId: nodeStr, detail: ["value": ""])
      }

    case TINY_SKYLINE_EVT_INPUT_BLUR:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "blur", nodeId: nodeStr, detail: ["value": ""])
      }

    case TINY_SKYLINE_EVT_IMAGE_LOAD:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "load", nodeId: nodeStr, detail: [
          "width": jsonObj["width"] ?? 0,
          "height": jsonObj["height"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_IMAGE_ERROR:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "error", nodeId: nodeStr, detail: ["errMsg": jsonObj["errMsg"] ?? "load failed"])
      }

    case TINY_SKYLINE_EVT_NAVIGATE_BACK:
      onRequestNavigateBack?()

    case TINY_SKYLINE_EVT_SWIPER_CHANGE:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "change", nodeId: nodeStr, detail: [
          "current": jsonObj["current"] ?? 0,
          "source": "touch",
        ])
      }

    case TINY_SKYLINE_EVT_SHEET_SIZE_CHANGE:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "sizeupdate", nodeId: nodeStr, detail: [
          "size": jsonObj["size"] ?? 0.5,
        ])
      }

    default:
      break
    }
  }

  private func resolveNodeStringId(_ numericNodeId: UInt32) -> String? {
    guard numericNodeId != 0 else { return nil }
    return readOwnedRustString { outPtr, outLen in
      tiny_skyline_page_node_string_id(windowId, numericPageId, numericNodeId, outPtr, outLen)
    }
  }

  // MARK: - Bridge v1 Message Dispatch

  private func handleMessage(_ message: [String: Any]) {
    let kind = message["kind"] as? String ?? ""
    let domain = message["domain"] as? String ?? ""
    let method = message["method"] as? String ?? ""
    let messageId = message["messageId"] as? String ?? ""
    let payload = message["payload"] as? [String: Any] ?? [:]

    if domain == "runtime" && method == "hello" {
      sendBridgeMessage(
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
      sendReply(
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

    if domain == "tree" && method == "flow" {
      handleTreeFlow(payload)
      return
    }

    if domain == "tree" && method == "patch" {
      handleTreePatch(payload)
      return
    }

    if domain == "tree" && method == "measure" && kind == "control" {
      let ids = payload["ids"] as? [String] ?? []
      sendReply(replyTo: messageId, domain: domain, method: method, result: measureNodeIds(ids))
      return
    }

    if domain == "tree" && method == "inspectTree" && kind == "control" {
      sendReply(replyTo: messageId, domain: domain, method: method, result: inspectTreeObject() ?? NSNull())
      return
    }

    if kind == "control" && !messageId.isEmpty {
      sendReply(replyTo: messageId, domain: domain, method: method, result: [:])
    }
  }

  private func handleTreeFlow(_ payload: [String: Any]) {
    if let path = payload["pagePath"] as? String {
      pagePath = path
    }
    if let flags = payload["skylineOptions"], let json = encodeJSON(flags) {
      withUtf8Bytes(json) { ptr, len in
        _ = tiny_skyline_page_set_feature_flags_json(windowId, numericPageId, ptr, len)
      }
    }
    if let sheets = payload["skylineStyles"] as? [[String: Any]], !sheets.isEmpty {
      _ = tiny_skyline_page_clear_style_sheets(windowId, numericPageId)
      for sheet in sheets {
        let path = sheet["path"] as? String ?? ""
        let content = sheet["content"] as? String ?? ""
        let scope = UInt32(max(0, (sheet["scopeId"] as? NSNumber)?.intValue ?? 0))
        let bincodePath = sheet["bincodeOutputPath"] as? String ?? "styles/\(path).fpcssb"
        let bincodeURL = appRoot.appendingPathComponent("apps/\(appId)/\(bincodePath)")
        if let bincodeData = try? Data(contentsOf: bincodeURL), !bincodeData.isEmpty {
          withUtf8Bytes(path) { pPtr, pLen in
            bincodeData.withUnsafeBytes { raw in
              let base = raw.bindMemory(to: UInt8.self).baseAddress
              _ = tiny_skyline_page_append_bincode_stylesheet(
                windowId, numericPageId, pPtr, pLen, base, bincodeData.count, scope
              )
            }
          }
          continue
        }
        withUtf8Bytes(path) { pPtr, pLen in
          withUtf8Bytes(content) { cPtr, cLen in
            _ = tiny_skyline_page_append_source_stylesheet(
              windowId, numericPageId, pPtr, pLen, cPtr, cLen, scope
            )
          }
        }
      }
    }

    var ops = filterSkylineOps(payload["nodeOps"] as? [[String: Any]] ?? [])
    if let pageFrame = payload["pageFrame"] as? [String: Any],
       let rootViewId = pageFrame["rootViewId"] as? String,
       !rootViewId.isEmpty {
      ops.append(["op": "setRoot", "id": rootViewId])
    }
    let effectiveBounds = session.hostView.bounds
    if effectiveBounds.width > 0 && effectiveBounds.height > 0 {
      _ = tiny_skyline_page_set_viewport(
        windowId,
        numericPageId,
        Float(effectiveBounds.width),
        Float(effectiveBounds.height),
        Float(UIScreen.main.scale)
      )
    }
    if let opsJson = encodeJSON(ops) {
      withUtf8Bytes(opsJson) { ptr, len in
        _ = tiny_skyline_page_apply_ops_json(windowId, numericPageId, ptr, len)
      }
    }

    sendBridgeMessage(
      kind: "event",
      domain: "tree",
      method: "pageReady",
      payload: ["pageId": pageId]
    )
    acknowledgeTokens(payload["ack"] as? [String])
  }

  private func handleTreePatch(_ payload: [String: Any]) {
    let ops = filterSkylineOps(payload["nodeOps"] as? [[String: Any]] ?? [])
    if !ops.isEmpty, let opsJson = encodeJSON(ops) {
      withUtf8Bytes(opsJson) { ptr, len in
        _ = tiny_skyline_page_apply_ops_json(windowId, numericPageId, ptr, len)
      }
    }
    acknowledgeTokens(payload["ack"] as? [String])
  }

  private func measureNodeIds(_ ids: [String]) -> [String: Any] {
    guard
      let idsJson = encodeJSON(ids),
      let raw = withUtf8Bytes(idsJson, { ptr, len in
        readOwnedRustString { outPtr, outLen in
          tiny_skyline_page_measure_json(windowId, numericPageId, ptr, len, outPtr, outLen)
        }
      }),
      let data = raw.data(using: .utf8),
      let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return [:] }
    return parsed
  }

  private func inspectTreeObject() -> Any? {
    guard
      let raw = readOwnedRustString({ outPtr, outLen in
        tiny_skyline_page_inspect_tree_json(windowId, numericPageId, outPtr, outLen)
      }),
      raw != "null",
      let data = raw.data(using: .utf8)
    else { return nil }
    return try? JSONSerialization.jsonObject(with: data)
  }

  private func acknowledgeTokens(_ tokens: [String]?) {
    guard let tokens, !tokens.isEmpty else { return }
    sendBridgeMessage(
      kind: "event",
      domain: "tree",
      method: "ack",
      payload: ["pageId": pageId, "tokens": tokens]
    )
  }

  // MARK: - Touch, Hover & Gesture Routing (fed by Flutter `dart:ffi`)

  private func handleTouchBegan(point: CGPoint, touchId: Int) {
    guard let hit = hitTestPoint(point) else { return }
    activeTouch?.longpressTimer?.invalidate()

    let timer = Timer.scheduledTimer(withTimeInterval: 0.35, repeats: false) { [weak self] _ in
      Task { @MainActor in
        guard let self, var current = self.activeTouch, current.id == touchId, !current.moved else { return }
        current.longpressed = true
        self.activeTouch = current
        self.emitPointerEvent(name: "longpress", hit: hit, point: point, touchId: touchId)
      }
    }
    activeTouch = (
      id: touchId,
      start: point,
      last: point,
      lastTime: Date().timeIntervalSince1970,
      hit: hit,
      moved: false,
      longpressed: false,
      longpressTimer: timer,
      claimedPanId: nil
    )
    startHover(path: hit["path"] as? [String] ?? [])
    emitPointerEvent(name: "touchstart", hit: hit, point: point, touchId: touchId)
  }

  private func handleTouchMoved(point: CGPoint, touchId: Int) {
    guard var state = activeTouch, state.id == touchId else { return }
    let now = Date().timeIntervalSince1970
    let dt = max(0.001, now - state.lastTime)
    let stepDx = point.x - state.last.x
    let stepDy = point.y - state.last.y
    let totalDx = point.x - state.start.x
    let totalDy = point.y - state.start.y

    if hypot(totalDx, totalDy) > 10 {
      state.moved = true
      state.longpressTimer?.invalidate()
      state.longpressTimer = nil
    }

    if state.moved, let gestures = state.hit["gestures"] as? [[String: Any]] {
      if state.claimedPanId == nil {
        for g in gestures {
          guard let gid = g["id"] as? String, let kind = g["kind"] as? String else { continue }
          let matches = kind == "pan"
            || (kind == "horizontal-drag" && abs(totalDx) >= abs(totalDy))
            || (kind == "vertical-drag" && abs(totalDy) >= abs(totalDx))
          if matches {
            state.claimedPanId = gid
            emitGestureEvent(nodeId: gid, state: 1, point: point, start: state.start, delta: CGPoint(x: stepDx, y: stepDy), velocity: CGPoint(x: stepDx / dt, y: stepDy / dt), tag: g["tag"] as? String ?? "")
            break
          }
        }
      }
      if let gid = state.claimedPanId {
        let tag = gestures.first(where: { ($0["id"] as? String) == gid })?["tag"] as? String ?? ""
        emitGestureEvent(nodeId: gid, state: 2, point: point, start: state.start, delta: CGPoint(x: stepDx, y: stepDy), velocity: CGPoint(x: stepDx / dt, y: stepDy / dt), tag: tag)
      }
    }

    state.last = point
    state.lastTime = now
    activeTouch = state
    emitPointerEvent(name: "touchmove", hit: state.hit, point: point, touchId: touchId)
  }

  private func handleTouchEnded(point: CGPoint, touchId: Int) {
    guard let state = activeTouch, state.id == touchId else { return }
    activeTouch = nil
    state.longpressTimer?.invalidate()
    endHover()
    if let gid = state.claimedPanId {
      emitGestureEvent(nodeId: gid, state: 3, point: point, start: state.start, delta: .zero, velocity: .zero, tag: "")
    }
    emitPointerEvent(name: "touchend", hit: state.hit, point: point, touchId: touchId)
    if !state.moved && !state.longpressed {
      let releaseHit = hitTestPoint(point) ?? state.hit
      if let gestures = releaseHit["gestures"] as? [[String: Any]],
         let tapG = gestures.first(where: { ($0["kind"] as? String) == "tap" }),
         let gid = tapG["id"] as? String {
        let tag = tapG["tag"] as? String ?? ""
        emitGestureEvent(nodeId: gid, state: 1, point: point, start: state.start, delta: .zero, velocity: .zero, tag: tag)
        emitGestureEvent(nodeId: gid, state: 2, point: point, start: state.start, delta: .zero, velocity: .zero, tag: tag)
        emitGestureEvent(nodeId: gid, state: 3, point: point, start: state.start, delta: .zero, velocity: .zero, tag: tag)
      }
      emitPointerEvent(name: "tap", hit: releaseHit, point: point, touchId: touchId)
    }
  }

  private func handleTouchCancelled(point: CGPoint, touchId: Int) {
    guard let state = activeTouch, state.id == touchId else { return }
    activeTouch = nil
    state.longpressTimer?.invalidate()
    endHover()
    if let gid = state.claimedPanId {
      emitGestureEvent(nodeId: gid, state: 4, point: point, start: state.start, delta: .zero, velocity: .zero, tag: "")
    }
    emitPointerEvent(name: "touchcancel", hit: state.hit, point: point, touchId: touchId)
  }

  private func hoverConfig(for nodeId: String) -> [String: Any]? {
    guard
      let raw = withUtf8Bytes(nodeId, { ptr, len in
        readOwnedRustString { outPtr, outLen in
          tiny_skyline_page_hover_config_json(windowId, numericPageId, ptr, len, outPtr, outLen)
        }
      }),
      raw != "null",
      let data = raw.data(using: .utf8),
      let cfg = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    return cfg
  }

  private func setHoverActive(nodeId: String, active: Bool) {
    withUtf8Bytes(nodeId) { ptr, len in
      _ = tiny_skyline_page_set_hover_active(windowId, numericPageId, ptr, len, active ? 1 : 0)
    }
  }

  private func startHover(path: [String]) {
    for nodeId in path {
      guard
        let cfg = hoverConfig(for: nodeId),
        let classes = cfg["classes"] as? [String],
        !classes.isEmpty
      else { continue }
      hoverTimers[nodeId]?.invalidate()
      let startMs = (cfg["startTime"] as? NSNumber)?.doubleValue ?? 50
      let activate = { [weak self] in
        guard let self, !self.destroyed else { return }
        self.activeHoverIds.insert(nodeId)
        self.setHoverActive(nodeId: nodeId, active: true)
      }
      if startMs <= 0 {
        activate()
      } else {
        hoverTimers[nodeId] = Timer.scheduledTimer(withTimeInterval: startMs / 1000.0, repeats: false) { _ in
          Task { @MainActor in activate() }
        }
      }
      if (cfg["stopPropagation"] as? Bool) == true { break }
    }
  }

  private func endHover() {
    for nodeId in Array(activeHoverIds) {
      let stayMs = (hoverConfig(for: nodeId)?["stayTime"] as? NSNumber)?.doubleValue ?? 400
      hoverTimers[nodeId]?.invalidate()
      let deactivate = { [weak self] in
        guard let self, !self.destroyed else { return }
        self.activeHoverIds.remove(nodeId)
        self.setHoverActive(nodeId: nodeId, active: false)
      }
      if stayMs <= 0 {
        deactivate()
      } else {
        hoverTimers[nodeId] = Timer.scheduledTimer(withTimeInterval: stayMs / 1000.0, repeats: false) { _ in
          Task { @MainActor in deactivate() }
        }
      }
    }
  }

  private func emitPointerEvent(name: String, hit: [String: Any], point: CGPoint, touchId: Int) {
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
    sendBridgeMessage(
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

  private func emitGestureEvent(
    nodeId: String,
    state: Int,
    point: CGPoint,
    start: CGPoint,
    delta: CGPoint,
    velocity: CGPoint,
    tag: String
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
      "scale": 1.0,
      "focalX": Double(point.x),
      "focalY": Double(point.y),
      "numberOfPointers": 1,
      "tag": tag,
    ])
  }

  private func emitTreeEvent(name: String, nodeId: String, detail: [String: Any]) {
    sendBridgeMessage(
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

  // MARK: - Wire Helpers

  private static let supportedOps: Set<String> = [
    "createElement", "createText", "createFragment",
    "appendChild", "insertBefore", "removeChild", "replaceChild", "spliceChildren", "release",
    "setId", "setStyleScope", "addClass", "removeClass",
    "setStyle", "setAnimatedStyle", "clearAnimatedStyle",
    "setAttribute", "removeAttribute", "setText", "setDataset", "setListenerStats",
  ]

  private func filterSkylineOps(_ ops: [[String: Any]]) -> [[String: Any]] {
    ops.filter { op in
      guard let kind = op["op"] as? String else { return false }
      return Self.supportedOps.contains(kind)
    }
  }

  private func sendBridgeMessage(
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
    if let json = encodeJSON(frame) {
      onFrame?(json)
    }
  }

  private func sendReply(replyTo: String, domain: String, method: String, result: Any) {
    sendBridgeMessage(
      kind: "reply",
      domain: domain,
      method: method,
      payload: ["ok": true, "result": result],
      replyTo: replyTo
    )
  }

  private func encodeJSON(_ value: Any) -> String? {
    guard JSONSerialization.isValidJSONObject(value),
          let data = try? JSONSerialization.data(withJSONObject: value)
    else { return nil }
    return String(decoding: data, as: UTF8.self)
  }
}
