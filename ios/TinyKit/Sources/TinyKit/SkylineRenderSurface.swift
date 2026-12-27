import CoreGraphics
import CoreVideo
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
  private var canvasTextures: [String: Int64] = [:]
  private var canvasContexts: [String: CanvasSurfaceState] = [:]

  private final class CanvasSurfaceState {
    var pb: CVPixelBuffer
    var width: Int
    var height: Int
    var transform: CGAffineTransform = .identity
    var fillColor: UIColor = .black
    var strokeColor: UIColor = .black
    var lineWidth: CGFloat = 1.0
    var alpha: CGFloat = 1.0
    var fontStr: String = "10px sans-serif"
    var stack: [(CGAffineTransform, UIColor, UIColor, CGFloat, CGFloat, String)] = []

    init(pb: CVPixelBuffer, width: Int, height: Int) {
      self.pb = pb
      self.width = width
      self.height = height
    }

    func resetState() {
      transform = .identity
      fillColor = .black
      strokeColor = .black
      lineWidth = 1.0
      alpha = 1.0
      fontStr = "10px sans-serif"
      stack.removeAll()
    }
  }

  // Hover & gesture state driven by raw pointer events forwarded from Flutter over dart:ffi.
  private var activeHoverIds = Set<String>()
  private var pendingHoverIds = Set<String>()
  private var hoverNodeGenerations: [String: UInt64] = [:]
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
    claimedPanIds: Set<String>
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
    guard
      !destroyed,
      let data = payload.data(using: .utf8),
      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let nodeId = (obj["viewId"] as? String) ?? (obj["canvasId"] as? String),
      !nodeId.isEmpty
    else { return }
    let dpr = max(1.0, (obj["dpr"] as? NSNumber)?.doubleValue ?? Double(UIScreen.main.scale))
    var width = max(1, Int((obj["width"] as? NSNumber)?.doubleValue ?? 300))
    var height = max(1, Int((obj["height"] as? NSNumber)?.doubleValue ?? 150))
    if let ops = obj["ops"] as? [[Any]] {
      for op in ops {
        if let cmd = op.first as? String, cmd == "resize", op.count >= 3 {
          width = max(1, Int((op[1] as? NSNumber)?.doubleValue ?? Double(width)))
          height = max(1, Int((op[2] as? NSNumber)?.doubleValue ?? Double(height)))
        }
      }
    }
    let texId: Int64
    if let existing = canvasTextures[nodeId] {
      texId = existing
    } else {
      let registered = session.textureHost.registerTexture()
      guard registered >= 0 else { return }
      canvasTextures[nodeId] = registered
      texId = registered
      withUtf8Bytes(nodeId) { ptr, len in
        _ = tiny_skyline_page_set_texture_id(windowId, numericPageId, ptr, len, texId)
      }
    }
    let state: CanvasSurfaceState
    if let cached = canvasContexts[nodeId], cached.width == width, cached.height == height {
      state = cached
    } else {
      var pixelBuffer: CVPixelBuffer?
      let attrs: [String: Any] = [
        kCVPixelBufferCGImageCompatibilityKey as String: true,
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
        kCVPixelBufferIOSurfacePropertiesKey as String: [:],
      ]
      guard CVPixelBufferCreate(
        kCFAllocatorDefault,
        width,
        height,
        kCVPixelFormatType_32BGRA,
        attrs as CFDictionary,
        &pixelBuffer
      ) == kCVReturnSuccess, let created = pixelBuffer else { return }
      let nextState = CanvasSurfaceState(pb: created, width: width, height: height)
      canvasContexts[nodeId] = nextState
      state = nextState
    }
    let pb = state.pb

    CVPixelBufferLockBaseAddress(pb, [])
    if let base = CVPixelBufferGetBaseAddress(pb),
       let ctx = CGContext(
         data: base,
         width: width,
         height: height,
         bitsPerComponent: 8,
         bytesPerRow: CVPixelBufferGetBytesPerRow(pb),
         space: CGColorSpaceCreateDeviceRGB(),
         bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
       ) {
      let baseTransform = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: CGFloat(height))
      ctx.concatenate(baseTransform)
      ctx.concatenate(state.transform)
      ctx.setFillColor(state.fillColor.cgColor)
      ctx.setStrokeColor(state.strokeColor.cgColor)
      ctx.setLineWidth(state.lineWidth)
      ctx.setAlpha(state.alpha)
      if let ops = obj["ops"] as? [[Any]] {
        for op in ops {
          guard let cmd = op.first as? String else { continue }
          let num = { (idx: Int) -> CGFloat in
            idx < op.count ? CGFloat((op[idx] as? NSNumber)?.doubleValue ?? 0) : 0
          }
          switch cmd {
          case "resize":
            state.resetState()
            let inv = ctx.ctm.inverted()
            ctx.concatenate(inv)
            ctx.clear(CGRect(x: 0, y: 0, width: width, height: height))
            ctx.concatenate(baseTransform)
            ctx.setFillColor(state.fillColor.cgColor)
            ctx.setStrokeColor(state.strokeColor.cgColor)
            ctx.setLineWidth(state.lineWidth)
            ctx.setAlpha(state.alpha)
          case "set":
            guard op.count >= 3, let prop = op[1] as? String else { continue }
            switch prop {
            case "fillStyle":
              if let hex = op[2] as? String {
                state.fillColor = parseCanvasColor(hex)
                ctx.setFillColor(state.fillColor.cgColor)
              }
            case "strokeStyle":
              if let hex = op[2] as? String {
                state.strokeColor = parseCanvasColor(hex)
                ctx.setStrokeColor(state.strokeColor.cgColor)
              }
            case "lineWidth":
              state.lineWidth = max(0.5, num(2))
              ctx.setLineWidth(state.lineWidth)
            case "globalAlpha":
              state.alpha = max(0, min(1, num(2)))
              ctx.setAlpha(state.alpha)
            case "font":
              if let f = op[2] as? String { state.fontStr = f }
            default:
              break
            }
          case "fillStyle":
            if op.count >= 2, let hex = op[1] as? String {
              state.fillColor = parseCanvasColor(hex)
              ctx.setFillColor(state.fillColor.cgColor)
            }
          case "save":
            state.stack.append((state.transform, state.fillColor, state.strokeColor, state.lineWidth, state.alpha, state.fontStr))
            ctx.saveGState()
          case "restore":
            if let prev = state.stack.popLast() {
              (state.transform, state.fillColor, state.strokeColor, state.lineWidth, state.alpha, state.fontStr) = prev
            }
            ctx.restoreGState()
          case "scale":
            let sx = num(1), sy = num(2)
            state.transform = state.transform.scaledBy(x: sx, y: sy)
            ctx.scaleBy(x: sx, y: sy)
          case "translate":
            let tx = num(1), ty = num(2)
            state.transform = state.transform.translatedBy(x: tx, y: ty)
            ctx.translateBy(x: tx, y: ty)
          case "rotate":
            let angle = num(1)
            state.transform = state.transform.rotated(by: angle)
            ctx.rotate(by: angle)
          case "fillRect":
            ctx.setFillColor(state.fillColor.cgColor)
            ctx.fill(CGRect(x: num(1), y: num(2), width: num(3), height: num(4)))
          case "strokeRect":
            ctx.setStrokeColor(state.strokeColor.cgColor)
            ctx.setLineWidth(state.lineWidth)
            ctx.stroke(CGRect(x: num(1), y: num(2), width: num(3), height: num(4)))
          case "clearRect":
            ctx.clear(CGRect(x: num(1), y: num(2), width: num(3), height: num(4)))
          case "beginPath":
            ctx.beginPath()
          case "closePath":
            ctx.closePath()
          case "moveTo":
            ctx.move(to: CGPoint(x: num(1), y: num(2)))
          case "lineTo":
            ctx.addLine(to: CGPoint(x: num(1), y: num(2)))
          case "quadraticCurveTo":
            ctx.addQuadCurve(to: CGPoint(x: num(3), y: num(4)), control: CGPoint(x: num(1), y: num(2)))
          case "bezierCurveTo":
            ctx.addCurve(to: CGPoint(x: num(5), y: num(6)), control1: CGPoint(x: num(1), y: num(2)), control2: CGPoint(x: num(3), y: num(4)))
          case "rect":
            ctx.addRect(CGRect(x: num(1), y: num(2), width: num(3), height: num(4)))
          case "arc":
            let ccw = op.count >= 7 && ((op[6] as? Bool) == true)
            ctx.addArc(
              center: CGPoint(x: num(1), y: num(2)),
              radius: num(3),
              startAngle: num(4),
              endAngle: num(5),
              clockwise: ccw
            )
          case "fill":
            ctx.setFillColor(state.fillColor.cgColor)
            ctx.fillPath()
          case "stroke":
            ctx.setStrokeColor(state.strokeColor.cgColor)
            ctx.setLineWidth(state.lineWidth)
            ctx.strokePath()
          case "clip":
            ctx.clip()
          case "fillText", "strokeText":
            guard op.count >= 4, let text = op[1] as? String else { continue }
            let tx = num(2)
            let ty = num(3)
            let fontSize = parseCanvasFontSize(state.fontStr)
            let isBold = state.fontStr.lowercased().contains("bold")
            let uiFont = isBold ? UIFont.boldSystemFont(ofSize: fontSize) : UIFont.systemFont(ofSize: fontSize)
            let attrs: [NSAttributedString.Key: Any] = [
              .font: uiFont,
              .foregroundColor: cmd == "strokeText" ? state.strokeColor : state.fillColor,
            ]
            UIGraphicsPushContext(ctx)
            (text as NSString).draw(at: CGPoint(x: tx, y: ty - uiFont.ascender), withAttributes: attrs)
            UIGraphicsPopContext()
          default:
            break
          }
        }
      }
      _ = dpr
    }
    CVPixelBufferUnlockBaseAddress(pb, [])
    session.textureHost.submitFrame(textureId: texId, pixelBuffer: pb)
  }

  func hideKeyboard() {
    guard !destroyed else { return }
    _ = tiny_skyline_page_set_input_focused(windowId, numericPageId, 0)
    session.hostView.endEditing(true)
  }

  private func parseCanvasFontSize(_ font: String) -> CGFloat {
    if let range = font.range(of: #"(\d+(?:\.\d+)?)px"#, options: [.regularExpression, .caseInsensitive]) {
      let token = font[range].dropLast(2)
      if let val = Double(token), val > 0 { return CGFloat(val) }
    }
    return 14.0
  }

  private func parseCanvasColor(_ raw: String) -> UIColor {
    let s = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if s.hasPrefix("#") {
      let hex = String(s.dropFirst())
      if hex.count == 3, let val = UInt32(hex, radix: 16) {
        let r = ((val >> 8) & 0xf) * 17
        let g = ((val >> 4) & 0xf) * 17
        let b = (val & 0xf) * 17
        return UIColor(red: CGFloat(r) / 255.0, green: CGFloat(g) / 255.0, blue: CGFloat(b) / 255.0, alpha: 1.0)
      }
      if hex.count == 6, let val = UInt32(hex, radix: 16) {
        return UIColor(
          red: CGFloat((val >> 16) & 0xff) / 255.0,
          green: CGFloat((val >> 8) & 0xff) / 255.0,
          blue: CGFloat(val & 0xff) / 255.0,
          alpha: 1.0
        )
      }
    }
    if s.hasPrefix("rgb(") || s.hasPrefix("rgba("),
       let open = s.firstIndex(of: "("),
       let close = s.lastIndex(of: ")") {
      let parts = s[s.index(after: open)..<close].split(separator: ",").compactMap {
        Double($0.trimmingCharacters(in: .whitespaces))
      }
      if parts.count >= 3 {
        let a = parts.count >= 4 ? parts[3] : 1.0
        return UIColor(
          red: CGFloat(max(0, min(255, parts[0]))) / 255.0,
          green: CGFloat(max(0, min(255, parts[1]))) / 255.0,
          blue: CGFloat(max(0, min(255, parts[2]))) / 255.0,
          alpha: CGFloat(max(0, min(1, a)))
        )
      }
    }
    return .black
  }

  func setVisible(_ visible: Bool) {
    session.setPageVisible(numericPageId, visible: visible)
  }

  func destroy() {
    guard !destroyed else { return }
    destroyed = true
    for timer in hoverTimers.values { timer.invalidate() }
    hoverTimers.removeAll()
    pendingHoverIds.removeAll()
    activeHoverIds.removeAll()
    hoverNodeGenerations.removeAll()
    for texId in canvasTextures.values {
      session.textureHost.unregisterTexture(texId)
    }
    canvasTextures.removeAll()
    canvasContexts.removeAll()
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
      let scale = (jsonObj["scale"] as? NSNumber)?.doubleValue ?? 1.0
      let pointers = (jsonObj["pointers"] as? NSNumber)?.intValue ?? 1
      handleTouchMoved(point: point, touchId: touchId, scale: scale, pointers: pointers)

    case TINY_SKYLINE_EVT_POINTER_UP:
      let point = CGPoint(
        x: (jsonObj["x"] as? NSNumber)?.doubleValue ?? 0,
        y: (jsonObj["y"] as? NSNumber)?.doubleValue ?? 0
      )
      let touchId = (jsonObj["id"] as? NSNumber)?.intValue ?? 1
      let isDoubleTap = (jsonObj["doubleTap"] as? Bool) == true
      handleTouchEnded(point: point, touchId: touchId, doubleTap: isDoubleTap)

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
          let dir = (jsonObj["upperDirection"] as? String) ?? "top"
          emitTreeEvent(name: "scrolltoupper", nodeId: id, detail: ["direction": dir])
        }
        if (jsonObj["hitLower"] as? Bool) == true {
          let dir = (jsonObj["lowerDirection"] as? String) ?? "bottom"
          emitTreeEvent(name: "scrolltolower", nodeId: id, detail: ["direction": dir])
        }
      }

    case TINY_SKYLINE_EVT_INPUT_CHANGE:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        let value = jsonObj["value"] as? String ?? ""
        emitTreeEvent(name: "input", nodeId: nodeStr, detail: ["value": value, "cursor": value.count])
        let lineCount = max(1, value.components(separatedBy: "\n").count)
        let lineH = 22 * lineCount
        emitTreeEvent(name: "linechange", nodeId: nodeStr, detail: [
          "height": lineH,
          "heightRpx": lineH * 2,
          "lineCount": lineCount,
        ])
      }

    case TINY_SKYLINE_EVT_INPUT_CONFIRM:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        let value = jsonObj["value"] as? String ?? ""
        emitTreeEvent(name: "confirm", nodeId: nodeStr, detail: ["value": value])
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
        let cur = jsonObj["current"] ?? 0
        let src = (jsonObj["source"] as? String) ?? "touch"
        emitTreeEvent(name: "change", nodeId: nodeStr, detail: [
          "current": cur,
          "currentItemId": "",
          "source": src,
        ])
        emitTreeEvent(name: "animationfinish", nodeId: nodeStr, detail: [
          "current": cur,
          "currentItemId": "",
          "source": src,
        ])
      }

    case TINY_SKYLINE_EVT_SHEET_SIZE_CHANGE:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "sizeupdate", nodeId: nodeStr, detail: [
          "size": jsonObj["size"] ?? 0.5,
        ])
      }

    case TINY_SKYLINE_EVT_SLIVER_MOUNT, TINY_SKYLINE_EVT_SLIVER_UNMOUNT:
      if payloadData.count >= 4, let nodeStr = resolveNodeStringId(numericNodeId) {
        let index = payloadData.withUnsafeBytes { raw -> UInt32 in
          raw.loadUnaligned(as: UInt32.self).littleEndian
        }
        let evtName = eventKind == TINY_SKYLINE_EVT_SLIVER_MOUNT ? "slivermount" : "sliverunmount"
        emitTreeEvent(name: evtName, nodeId: nodeStr, detail: ["index": Int(index)])
      }

    case TINY_SKYLINE_EVT_REFRESHER_PULLING:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "refresherpulling", nodeId: nodeStr, detail: [
          "dy": jsonObj["dy"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_REFRESHER_REFRESH:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "refresherrefresh", nodeId: nodeStr, detail: [
          "dy": jsonObj["dy"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_REFRESHER_RESTORE:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "refresherrestore", nodeId: nodeStr, detail: [
          "dy": jsonObj["dy"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_REFRESHER_ABORT:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "refresherabort", nodeId: nodeStr, detail: [
          "dy": jsonObj["dy"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_SCROLL_START:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "scrollstart", nodeId: nodeStr, detail: [
          "scrollLeft": jsonObj["scrollLeft"] ?? 0,
          "scrollTop": jsonObj["scrollTop"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_SCROLL_END:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "scrollend", nodeId: nodeStr, detail: [
          "scrollLeft": jsonObj["scrollLeft"] ?? 0,
          "scrollTop": jsonObj["scrollTop"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_DRAG_START:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "dragstart", nodeId: nodeStr, detail: [
          "scrollLeft": jsonObj["scrollLeft"] ?? 0,
          "scrollTop": jsonObj["scrollTop"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_DRAGGING:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "dragging", nodeId: nodeStr, detail: [
          "scrollLeft": jsonObj["scrollLeft"] ?? 0,
          "scrollTop": jsonObj["scrollTop"] ?? 0,
          "deltaX": jsonObj["deltaX"] ?? 0,
          "deltaY": jsonObj["deltaY"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_DRAG_END:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "dragend", nodeId: nodeStr, detail: [
          "scrollLeft": jsonObj["scrollLeft"] ?? 0,
          "scrollTop": jsonObj["scrollTop"] ?? 0,
        ])
      }

    case TINY_SKYLINE_EVT_SNAPSHOT_READY:
      if let nodeStr = resolveNodeStringId(numericNodeId) {
        emitTreeEvent(name: "snapshotready", nodeId: nodeStr, detail: [
          "requestId": jsonObj["requestId"] ?? 0,
          "pngBase64": jsonObj["pngBase64"] ?? "",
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

    if domain == "tree" && method == "animate" {
      handleTreeAnimate(payload)
      return
    }

    if domain == "tree" && method == "clearAnimate" {
      handleTreeClearAnimate(payload)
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

  private func handleTreeAnimate(_ payload: [String: Any]) {
    if let json = encodeJSON(payload) {
      withUtf8Bytes(json) { ptr, len in
        _ = tiny_skyline_page_play_animation_json(windowId, numericPageId, ptr, len)
      }
    }
  }

  private func handleTreeClearAnimate(_ payload: [String: Any]) {
    if let json = encodeJSON(payload) {
      withUtf8Bytes(json) { ptr, len in
        _ = tiny_skyline_page_clear_animation_json(windowId, numericPageId, ptr, len)
      }
    }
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
        if (hit["disabled"] as? Bool) == true { return }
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
      claimedPanIds: []
    )
    startHover(path: hit["path"] as? [String] ?? [])
    emitPointerEvent(name: "touchstart", hit: hit, point: point, touchId: touchId)
  }

  private func handleTouchMoved(point: CGPoint, touchId: Int, scale: Double = 1.0, pointers: Int = 1) {
    guard var state = activeTouch, state.id == touchId else { return }
    let now = Date().timeIntervalSince1970
    let dt = max(0.001, now - state.lastTime)
    let stepDx = point.x - state.last.x
    let stepDy = point.y - state.last.y
    let totalDx = point.x - state.start.x
    let totalDy = point.y - state.start.y

    if hypot(totalDx, totalDy) > 6 || pointers >= 2 {
      if !state.moved {
        endHover()
      }
      state.moved = true
      state.longpressTimer?.invalidate()
      state.longpressTimer = nil
    }

    if state.moved, let gestures = state.hit["gestures"] as? [[String: Any]] {
      if state.claimedPanIds.isEmpty {
        var primarySimultaneous = Set<String>()
        var primaryTag = ""
        for g in gestures {
          guard let gid = g["id"] as? String, let kind = g["kind"] as? String else { continue }
          let tag = g["tag"] as? String ?? ""
          let simList = Set(g["simultaneousHandlers"] as? [String] ?? [])
          let matches = kind == "pan"
            || (kind == "scale" && pointers >= 2)
            || (kind == "horizontal-drag" && abs(totalDx) >= abs(totalDy))
            || (kind == "vertical-drag" && abs(totalDy) >= abs(totalDx))
          guard matches else { continue }
          if state.claimedPanIds.isEmpty {
            state.claimedPanIds.insert(gid)
            primaryTag = tag
            primarySimultaneous = simList
            emitGestureEvent(
              nodeId: gid, state: 1, point: point, start: state.start,
              delta: CGPoint(x: stepDx, y: stepDy),
              velocity: CGPoint(x: stepDx / dt, y: stepDy / dt),
              tag: tag, scale: scale, pointers: pointers
            )
          } else if (!tag.isEmpty && primarySimultaneous.contains(tag))
            || (!primaryTag.isEmpty && simList.contains(primaryTag)) {
            state.claimedPanIds.insert(gid)
            emitGestureEvent(
              nodeId: gid, state: 1, point: point, start: state.start,
              delta: CGPoint(x: stepDx, y: stepDy),
              velocity: CGPoint(x: stepDx / dt, y: stepDy / dt),
              tag: tag, scale: scale, pointers: pointers
            )
          }
        }
      }
      for gid in state.claimedPanIds {
        let tag = gestures.first(where: { ($0["id"] as? String) == gid })?["tag"] as? String ?? ""
        emitGestureEvent(
          nodeId: gid, state: 2, point: point, start: state.start,
          delta: CGPoint(x: stepDx, y: stepDy),
          velocity: CGPoint(x: stepDx / dt, y: stepDy / dt),
          tag: tag, scale: scale, pointers: pointers
        )
      }
    }

    state.last = point
    state.lastTime = now
    activeTouch = state
    emitPointerEvent(name: "touchmove", hit: state.hit, point: point, touchId: touchId)
  }

  private func handleTouchEnded(point: CGPoint, touchId: Int, doubleTap: Bool = false) {
    guard let state = activeTouch, state.id == touchId else { return }
    activeTouch = nil
    state.longpressTimer?.invalidate()
    endHover()
    for gid in state.claimedPanIds {
      emitGestureEvent(nodeId: gid, state: 3, point: point, start: state.start, delta: .zero, velocity: .zero, tag: "")
    }
    emitPointerEvent(name: "touchend", hit: state.hit, point: point, touchId: touchId)
    if !state.moved && !state.longpressed {
      let releaseHit = hitTestPoint(point) ?? state.hit
      if (releaseHit["disabled"] as? Bool) == true {
        return
      }
      if let gestures = releaseHit["gestures"] as? [[String: Any]] {
        let targetKind = doubleTap ? "double-tap" : "tap"
        if let g = gestures.first(where: { ($0["kind"] as? String) == targetKind })
            ?? gestures.first(where: { ($0["kind"] as? String) == "tap" }),
           let gid = g["id"] as? String {
          let tag = g["tag"] as? String ?? ""
          emitGestureEvent(nodeId: gid, state: 1, point: point, start: state.start, delta: .zero, velocity: .zero, tag: tag)
          emitGestureEvent(nodeId: gid, state: 2, point: point, start: state.start, delta: .zero, velocity: .zero, tag: tag)
          emitGestureEvent(nodeId: gid, state: 3, point: point, start: state.start, delta: .zero, velocity: .zero, tag: tag)
        }
      }
      emitPointerEvent(name: "tap", hit: releaseHit, point: point, touchId: touchId)
    }
  }

  private func handleTouchCancelled(point: CGPoint, touchId: Int) {
    guard let state = activeTouch, state.id == touchId else { return }
    activeTouch = nil
    state.longpressTimer?.invalidate()
    endHover()
    for gid in state.claimedPanIds {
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

  private func nextHoverGeneration(for nodeId: String) -> UInt64 {
    let next = (hoverNodeGenerations[nodeId] ?? 0) &+ 1
    hoverNodeGenerations[nodeId] = next
    return next
  }

  private func startHover(path: [String]) {
    for nodeId in path {
      guard
        let cfg = hoverConfig(for: nodeId),
        let classes = cfg["classes"] as? [String],
        !classes.isEmpty
      else { continue }
      let gen = nextHoverGeneration(for: nodeId)
      hoverTimers[nodeId]?.invalidate()
      hoverTimers[nodeId] = nil
      if activeHoverIds.contains(nodeId) {
        pendingHoverIds.remove(nodeId)
        if (cfg["stopPropagation"] as? Bool) == true { break }
        continue
      }
      let startMs = (cfg["startTime"] as? NSNumber)?.doubleValue ?? 50
      let activate = { [weak self] in
        guard
          let self,
          !self.destroyed,
          self.hoverNodeGenerations[nodeId] == gen,
          self.activeTouch != nil
        else { return }
        self.pendingHoverIds.remove(nodeId)
        self.hoverTimers[nodeId] = nil
        self.activeHoverIds.insert(nodeId)
        self.setHoverActive(nodeId: nodeId, active: true)
      }
      if startMs <= 0 {
        activate()
      } else {
        pendingHoverIds.insert(nodeId)
        hoverTimers[nodeId] = Timer.scheduledTimer(withTimeInterval: startMs / 1000.0, repeats: false) { _ in
          Task { @MainActor in activate() }
        }
      }
      if (cfg["stopPropagation"] as? Bool) == true { break }
    }
  }

  private func endHover() {
    for nodeId in Array(pendingHoverIds) {
      _ = nextHoverGeneration(for: nodeId)
      hoverTimers[nodeId]?.invalidate()
      hoverTimers[nodeId] = nil
    }
    pendingHoverIds.removeAll()

    for nodeId in Array(activeHoverIds) {
      let endGen = nextHoverGeneration(for: nodeId)
      let stayMs = (hoverConfig(for: nodeId)?["stayTime"] as? NSNumber)?.doubleValue ?? 400
      hoverTimers[nodeId]?.invalidate()
      hoverTimers[nodeId] = nil
      let deactivate = { [weak self] in
        guard
          let self,
          !self.destroyed,
          self.hoverNodeGenerations[nodeId] == endGen
        else { return }
        self.activeHoverIds.remove(nodeId)
        self.hoverTimers[nodeId] = nil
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
