import CoreGraphics
import CoreVideo
import Foundation
import UIKit

/// Snapshot of 2D canvas drawing state pushed/popped by `save` / `restore`.
struct CanvasGraphicsState {
  var transform: CGAffineTransform = .identity
  var fillColor: UIColor = .black
  var strokeColor: UIColor = .black
  var lineWidth: CGFloat = 1.0
  var alpha: CGFloat = 1.0
  var fontStr: String = "10px sans-serif"
}

/// Renders mini-program `<canvas>` 2D command streams into `CVPixelBuffer` textures
/// registered on `SkylineTextureHost` and bound to Skyline nodes via `setTextureId`.
@MainActor
final class SkylineCanvasRenderer {
  private final class CanvasSurfaceState {
    var pb: CVPixelBuffer
    var width: Int
    var height: Int
    var graphics = CanvasGraphicsState()
    var stack: [CanvasGraphicsState] = []

    init(pb: CVPixelBuffer, width: Int, height: Int) {
      self.pb = pb
      self.width = width
      self.height = height
    }

    func resetState() {
      graphics = CanvasGraphicsState()
      stack.removeAll()
    }
  }

  private let textureHost: SkylineTextureHost
  private let gateway: any SkylinePageCommandGateway
  private var canvasTextures: [String: Int64] = [:]
  private var canvasContexts: [String: CanvasSurfaceState] = [:]

  init(textureHost: SkylineTextureHost, gateway: any SkylinePageCommandGateway) {
    self.textureHost = textureHost
    self.gateway = gateway
  }

  func receiveCanvas(payload: String) {
    guard
      let data = payload.data(using: .utf8),
      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let nodeId = (obj["viewId"] as? String) ?? (obj["canvasId"] as? String),
      !nodeId.isEmpty
    else { return }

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
      let registered = textureHost.registerTexture()
      guard registered >= 0 else { return }
      canvasTextures[nodeId] = registered
      texId = registered
      gateway.setTextureId(nodeId: nodeId, textureId: texId)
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
      applyGraphicsState(state.graphics, baseTransform: baseTransform, to: ctx)
      if let ops = obj["ops"] as? [[Any]] {
        for op in ops {
          executeOp(op, state: state, width: width, height: height, baseTransform: baseTransform, ctx: ctx)
        }
      }
    }
    CVPixelBufferUnlockBaseAddress(pb, [])
    textureHost.submitFrame(textureId: texId, pixelBuffer: pb)
  }

  func dispose() {
    for texId in canvasTextures.values {
      textureHost.unregisterTexture(texId)
    }
    canvasTextures.removeAll()
    canvasContexts.removeAll()
  }

  private func applyGraphicsState(
    _ g: CanvasGraphicsState,
    baseTransform: CGAffineTransform,
    to ctx: CGContext
  ) {
    ctx.concatenate(baseTransform)
    ctx.concatenate(g.transform)
    ctx.setFillColor(g.fillColor.cgColor)
    ctx.setStrokeColor(g.strokeColor.cgColor)
    ctx.setLineWidth(g.lineWidth)
    ctx.setAlpha(g.alpha)
  }

  private func executeOp(
    _ op: [Any],
    state: CanvasSurfaceState,
    width: Int,
    height: Int,
    baseTransform: CGAffineTransform,
    ctx: CGContext
  ) {
    guard let cmd = op.first as? String else { return }
    let num = { (idx: Int) -> CGFloat in
      idx < op.count ? CGFloat((op[idx] as? NSNumber)?.doubleValue ?? 0) : 0
    }
    switch cmd {
    case "resize":
      state.resetState()
      ctx.concatenate(ctx.ctm.inverted())
      ctx.clear(CGRect(x: 0, y: 0, width: width, height: height))
      applyGraphicsState(state.graphics, baseTransform: baseTransform, to: ctx)
    case "set":
      guard op.count >= 3, let prop = op[1] as? String else { return }
      switch prop {
      case "fillStyle":
        if let hex = op[2] as? String {
          state.graphics.fillColor = SkylineCanvasStyleParser.parseColor(hex)
          ctx.setFillColor(state.graphics.fillColor.cgColor)
        }
      case "strokeStyle":
        if let hex = op[2] as? String {
          state.graphics.strokeColor = SkylineCanvasStyleParser.parseColor(hex)
          ctx.setStrokeColor(state.graphics.strokeColor.cgColor)
        }
      case "lineWidth":
        state.graphics.lineWidth = max(0.5, num(2))
        ctx.setLineWidth(state.graphics.lineWidth)
      case "globalAlpha":
        state.graphics.alpha = max(0, min(1, num(2)))
        ctx.setAlpha(state.graphics.alpha)
      case "font":
        if let f = op[2] as? String { state.graphics.fontStr = f }
      default:
        break
      }
    case "fillStyle":
      if op.count >= 2, let hex = op[1] as? String {
        state.graphics.fillColor = SkylineCanvasStyleParser.parseColor(hex)
        ctx.setFillColor(state.graphics.fillColor.cgColor)
      }
    case "save":
      state.stack.append(state.graphics)
      ctx.saveGState()
    case "restore":
      if let prev = state.stack.popLast() {
        state.graphics = prev
      }
      ctx.restoreGState()
    case "scale":
      let sx = num(1), sy = num(2)
      state.graphics.transform = state.graphics.transform.scaledBy(x: sx, y: sy)
      ctx.scaleBy(x: sx, y: sy)
    case "translate":
      let tx = num(1), ty = num(2)
      state.graphics.transform = state.graphics.transform.translatedBy(x: tx, y: ty)
      ctx.translateBy(x: tx, y: ty)
    case "rotate":
      let angle = num(1)
      state.graphics.transform = state.graphics.transform.rotated(by: angle)
      ctx.rotate(by: angle)
    case "fillRect":
      ctx.setFillColor(state.graphics.fillColor.cgColor)
      ctx.fill(CGRect(x: num(1), y: num(2), width: num(3), height: num(4)))
    case "strokeRect":
      ctx.setStrokeColor(state.graphics.strokeColor.cgColor)
      ctx.setLineWidth(state.graphics.lineWidth)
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
      ctx.addCurve(
        to: CGPoint(x: num(5), y: num(6)),
        control1: CGPoint(x: num(1), y: num(2)),
        control2: CGPoint(x: num(3), y: num(4))
      )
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
      ctx.setFillColor(state.graphics.fillColor.cgColor)
      ctx.fillPath()
    case "stroke":
      ctx.setStrokeColor(state.graphics.strokeColor.cgColor)
      ctx.setLineWidth(state.graphics.lineWidth)
      ctx.strokePath()
    case "clip":
      ctx.clip()
    case "fillText", "strokeText":
      guard op.count >= 4, let text = op[1] as? String else { return }
      let tx = num(2)
      let ty = num(3)
      let fontSize = SkylineCanvasStyleParser.parseFontSize(state.graphics.fontStr)
      let isBold = state.graphics.fontStr.lowercased().contains("bold")
      let uiFont = isBold ? UIFont.boldSystemFont(ofSize: fontSize) : UIFont.systemFont(ofSize: fontSize)
      let attrs: [NSAttributedString.Key: Any] = [
        .font: uiFont,
        .foregroundColor: cmd == "strokeText" ? state.graphics.strokeColor : state.graphics.fillColor,
      ]
      UIGraphicsPushContext(ctx)
      (text as NSString).draw(at: CGPoint(x: tx, y: ty - uiFont.ascender), withAttributes: attrs)
      UIGraphicsPopContext()
    default:
      break
    }
  }
}
