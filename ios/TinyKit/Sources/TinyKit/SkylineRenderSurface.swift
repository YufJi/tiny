import CoreGraphics
import CoreText
import Flutter
import Foundation
import UIKit

/// Shared contract for one page render surface in TinyKit.
///
/// WebView pages use `NativeRenderSurface` (`WKWebView` + `render.html`);
/// Skyline pages use `SkylineRenderSurface` (pure native `UIView` + CoreGraphics
/// + CoreText backed by Rust `tiny-skyline-core` via UniFFI, zero `WKWebView`).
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

// MARK: - CoreText text measurer callback for Rust `float-pigment-forest`

private final class SkylineCoreTextMeasurer: SkylineTextMeasurer, @unchecked Sendable {
  func measureText(requestJson: String) -> String {
    guard
      let data = requestJson.data(using: .utf8),
      let req = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let text = req["text"] as? String
    else {
      return "{\"width\":0,\"height\":0}"
    }
    if text.isEmpty {
      return "{\"width\":0,\"height\":0}"
    }
    let fontSize = CGFloat((req["fontSize"] as? NSNumber)?.doubleValue ?? 16.0)
    let fontWeight = req["fontWeight"] as? String ?? "400"
    let fontStyle = req["fontStyle"] as? String ?? "normal"
    let fontFamily = req["fontFamily"] as? String
    let lineHeight = max(fontSize, CGFloat((req["lineHeight"] as? NSNumber)?.doubleValue ?? Double(fontSize * 1.35)))
    let nowrap = (req["nowrap"] as? Bool) ?? false
    let maxWidth: CGFloat
    if !nowrap, let limit = (req["maxWidth"] as? NSNumber)?.doubleValue, limit.isFinite, limit > 0 {
      maxWidth = CGFloat(limit)
    } else {
      maxWidth = CGFloat.greatestFiniteMagnitude
    }

    let font = skylineFont(size: fontSize, weight: fontWeight, style: fontStyle, family: fontFamily)
    let paragraph = NSMutableParagraphStyle()
    paragraph.minimumLineHeight = lineHeight
    paragraph.maximumLineHeight = lineHeight
    paragraph.lineBreakMode = nowrap ? .byClipping : .byWordWrapping

    let attributed = NSAttributedString(
      string: text,
      attributes: [
        .font: font,
        .paragraphStyle: paragraph,
      ]
    )
    let bounds = attributed.boundingRect(
      with: CGSize(width: maxWidth, height: CGFloat.greatestFiniteMagnitude),
      options: [.usesLineFragmentOrigin, .usesFontLeading],
      context: nil
    )
    let w = ceil(bounds.width * 100.0) / 100.0
    let h = max(lineHeight, ceil(bounds.height * 100.0) / 100.0)
    return "{\"width\":\(w),\"height\":\(h)}"
  }
}

private func skylineFont(size: CGFloat, weight: String, style: String, family: String? = nil) -> UIFont {
  let clamped = max(1, size)
  if let family, family.lowercased().contains("weui"), SkylineWeuiFont.registerIfNeeded(),
     let custom = UIFont(name: "weui", size: clamped) {
    return custom
  }
  let uiWeight: UIFont.Weight
  switch weight {
  case "100": uiWeight = .ultraLight
  case "200": uiWeight = .thin
  case "300": uiWeight = .light
  case "500": uiWeight = .medium
  case "600": uiWeight = .semibold
  case "700", "bold": uiWeight = .bold
  case "800": uiWeight = .heavy
  case "900": uiWeight = .black
  default: uiWeight = .regular
  }
  let base = UIFont.systemFont(ofSize: clamped, weight: uiWeight)
  if style == "italic" || style == "oblique",
     let desc = base.fontDescriptor.withSymbolicTraits([base.fontDescriptor.symbolicTraits, .traitItalic]) {
    return UIFont(descriptor: desc, size: clamped)
  }
  return base
}

private func skylineColor(_ rgba: [Any]?) -> UIColor {
  guard let rgba, rgba.count >= 4 else { return .clear }
  let r = CGFloat((rgba[0] as? NSNumber)?.doubleValue ?? 0) / 255.0
  let g = CGFloat((rgba[1] as? NSNumber)?.doubleValue ?? 0) / 255.0
  let b = CGFloat((rgba[2] as? NSNumber)?.doubleValue ?? 0) / 255.0
  let a = CGFloat((rgba[3] as? NSNumber)?.doubleValue ?? 0) / 255.0
  return UIColor(red: r, green: g, blue: b, alpha: a)
}

private func skylineCGFloat(_ value: Any?, default fallback: CGFloat = 0) -> CGFloat {
  if let num = value as? NSNumber { return CGFloat(num.doubleValue) }
  return fallback
}

private func skylineRadii(_ value: Any?) -> (CGFloat, CGFloat, CGFloat, CGFloat) {
  guard let arr = value as? [Any], arr.count >= 4 else { return (0, 0, 0, 0) }
  return (
    skylineCGFloat(arr[0]),
    skylineCGFloat(arr[1]),
    skylineCGFloat(arr[2]),
    skylineCGFloat(arr[3])
  )
}

private func makeRoundedRectPath(
  rect: CGRect,
  radii: (CGFloat, CGFloat, CGFloat, CGFloat)
) -> CGPath {
  let (tl, tr, br, bl) = radii
  if tl <= 0 && tr <= 0 && br <= 0 && bl <= 0 {
    return CGPath(rect: rect, transform: nil)
  }
  let path = CGMutablePath()
  let minX = rect.minX
  let maxX = rect.maxX
  let minY = rect.minY
  let maxY = rect.maxY
  path.move(to: CGPoint(x: minX + tl, y: minY))
  path.addLine(to: CGPoint(x: maxX - tr, y: minY))
  if tr > 0 { path.addArc(tangent1End: CGPoint(x: maxX, y: minY), tangent2End: CGPoint(x: maxX, y: minY + tr), radius: tr) }
  path.addLine(to: CGPoint(x: maxX, y: maxY - br))
  if br > 0 { path.addArc(tangent1End: CGPoint(x: maxX, y: maxY), tangent2End: CGPoint(x: maxX - br, y: maxY), radius: br) }
  path.addLine(to: CGPoint(x: minX + bl, y: maxY))
  if bl > 0 { path.addArc(tangent1End: CGPoint(x: minX, y: maxY), tangent2End: CGPoint(x: minX, y: maxY - bl), radius: bl) }
  path.addLine(to: CGPoint(x: minX, y: minY + tl))
  if tl > 0 { path.addArc(tangent1End: CGPoint(x: minX, y: minY), tangent2End: CGPoint(x: minX + tl, y: minY), radius: tl) }
  path.closeSubpath()
  return path
}

// MARK: - Native UIImage Cache for Skyline `<image>`

@MainActor
private final class SkylineNativeImageCache {
  private enum Entry {
    case loading(waiters: Set<String>)
    case loaded(image: UIImage, notified: Set<String>)
    case failed(message: String, notified: Set<String>)
  }

  private let appId: String
  private let appRoot: URL
  private var entries: [String: Entry] = [:]
  private var disposed = false
  var onImageLoaded: ((String, String, CGFloat, CGFloat) -> Void)?
  var onImageError: ((String, String, String) -> Void)?

  init(appId: String, appRoot: URL) {
    self.appId = appId
    self.appRoot = appRoot
  }

  func image(for src: String, nodeId: String) -> UIImage? {
    guard !disposed, !src.isEmpty else { return nil }
    if let existing = entries[src] {
      switch existing {
      case .loaded(let img, var notified):
        if !notified.contains(nodeId) {
          notified.insert(nodeId)
          entries[src] = .loaded(image: img, notified: notified)
          let w = img.size.width * img.scale
          let h = img.size.height * img.scale
          DispatchQueue.main.async { [weak self] in
            guard let self, !self.disposed else { return }
            self.onImageLoaded?(nodeId, src, w, h)
          }
        }
        return img
      case .failed(let msg, var notified):
        if !notified.contains(nodeId) {
          notified.insert(nodeId)
          entries[src] = .failed(message: msg, notified: notified)
          DispatchQueue.main.async { [weak self] in
            guard let self, !self.disposed else { return }
            self.onImageError?(nodeId, src, msg)
          }
        }
        return nil
      case .loading(var waiters):
        waiters.insert(nodeId)
        entries[src] = .loading(waiters: waiters)
        return nil
      }
    }

    // Attempt local bundle / file lookup synchronously first for instant first-frame paint.
    if let localURL = resolveLocalURL(src), let data = try? Data(contentsOf: localURL), let img = UIImage(data: data) {
      entries[src] = .loaded(image: img, notified: [nodeId])
      let w = img.size.width * img.scale
      let h = img.size.height * img.scale
      DispatchQueue.main.async { [weak self] in
        guard let self, !self.disposed else { return }
        self.onImageLoaded?(nodeId, src, w, h)
      }
      return img
    }

    // Data URI support.
    if src.hasPrefix("data:"), let url = URL(string: src), let data = try? Data(contentsOf: url), let img = UIImage(data: data) {
      entries[src] = .loaded(image: img, notified: [nodeId])
      let w = img.size.width * img.scale
      let h = img.size.height * img.scale
      DispatchQueue.main.async { [weak self] in
        guard let self, !self.disposed else { return }
        self.onImageLoaded?(nodeId, src, w, h)
      }
      return img
    }

    // Remote HTTP/HTTPS fetch.
    guard let remoteURL = URL(string: src), remoteURL.scheme == "http" || remoteURL.scheme == "https" else {
      let msg = "failed to resolve image: \(src)"
      entries[src] = .failed(message: msg, notified: [nodeId])
      DispatchQueue.main.async { [weak self] in
        guard let self, !self.disposed else { return }
        self.onImageError?(nodeId, src, msg)
      }
      return nil
    }

    entries[src] = .loading(waiters: [nodeId])
    URLSession.shared.dataTask(with: remoteURL) { [weak self] data, _, error in
      DispatchQueue.main.async {
        guard let self, !self.disposed else { return }
        let waiters: Set<String>
        if case .loading(let w) = self.entries[src] { waiters = w } else { waiters = [] }
        if let data, let img = UIImage(data: data) {
          self.entries[src] = .loaded(image: img, notified: waiters)
          let w = img.size.width * img.scale
          let h = img.size.height * img.scale
          for id in waiters {
            self.onImageLoaded?(id, src, w, h)
          }
        } else {
          let msg = error?.localizedDescription ?? "failed to load image: \(src)"
          self.entries[src] = .failed(message: msg, notified: waiters)
          for id in waiters {
            self.onImageError?(id, src, msg)
          }
        }
      }
    }.resume()
    return nil
  }

  func dispose() {
    disposed = true
    entries.removeAll()
  }

  func localImageData(for src: String) -> Data? {
    guard !disposed, let localURL = resolveLocalURL(src) else { return nil }
    return try? Data(contentsOf: localURL)
  }

  private func resolveLocalURL(_ src: String) -> URL? {
    if src.hasPrefix("file://"), let url = URL(string: src), FileManager.default.fileExists(atPath: url.path) {
      return url
    }
    var relative = src
    if let url = URL(string: src), url.scheme == "tinyapp" {
      relative = url.path
    }
    while relative.hasPrefix("/") { relative.removeFirst() }
    let candidates = [
      appRoot.appendingPathComponent(relative),
      appRoot.appendingPathComponent("apps/\(appId)/assets/\(relative)"),
      appRoot.appendingPathComponent("apps/\(appId)/\(relative)"),
    ]
    for candidate in candidates where FileManager.default.fileExists(atPath: candidate.path) {
      return candidate
    }
    return nil
  }
}

// MARK: - CoreGraphics Canvas View

@MainActor
private final class SkylineCanvasView: UIView {
  var displayList: [String: Any]?
  var paintsContent = true
  /// Regions (in canvas coordinates) owned by Flutter's SliverList; UIKit
  /// hit-testing returns nil there so Flutter receives the touch gestures.
  var flutterPassthroughRects: [CGRect] = []

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    if flutterPassthroughRects.contains(where: { $0.contains(point) }) { return nil }
    return super.hitTest(point, with: event)
  }
  var imageCache: SkylineNativeImageCache?
  var onLayoutSizeChanged: ((CGSize) -> Void)?
  var onTouchBeganPoint: ((CGPoint, Int) -> Void)?
  var onTouchMovedPoint: ((CGPoint, Int) -> Void)?
  var onTouchEndedPoint: ((CGPoint, Int) -> Void)?
  var onTouchCancelledPoint: ((CGPoint, Int) -> Void)?

  private var lastReportedSize: CGSize = .zero

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .white
    isOpaque = true
    contentMode = .redraw
    isMultipleTouchEnabled = true
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not implemented")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.size.width > 0, bounds.size.height > 0, bounds.size != lastReportedSize {
      lastReportedSize = bounds.size
      onLayoutSizeChanged?(bounds.size)
    }
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
    for touch in touches {
      onTouchBeganPoint?(touch.location(in: self), ObjectIdentifier(touch).hashValue)
    }
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
    for touch in touches {
      onTouchMovedPoint?(touch.location(in: self), ObjectIdentifier(touch).hashValue)
    }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
    for touch in touches {
      onTouchEndedPoint?(touch.location(in: self), ObjectIdentifier(touch).hashValue)
    }
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
    for touch in touches {
      onTouchCancelledPoint?(touch.location(in: self), ObjectIdentifier(touch).hashValue)
    }
  }

  override func draw(_ rect: CGRect) {
    guard paintsContent, let ctx = UIGraphicsGetCurrentContext() else { return }
    ctx.setFillColor(UIColor.white.cgColor)
    ctx.fill(bounds)

    guard let commands = displayList?["commands"] as? [[String: Any]] else { return }
    var alphaStack: [CGFloat] = [1.0]

    for cmd in commands {
      guard let op = cmd["op"] as? String else { continue }
      switch op {
      case "save":
        ctx.saveGState()
        alphaStack.append(alphaStack.last ?? 1.0)
      case "restore":
        ctx.restoreGState()
        if alphaStack.count > 1 { alphaStack.removeLast() }
      case "setOpacity":
        let factor = max(0, min(1, skylineCGFloat(cmd["opacity"], default: 1)))
        let next = (alphaStack.last ?? 1.0) * factor
        alphaStack[alphaStack.count - 1] = next
        ctx.setAlpha(next)
      case "transform":
        if let m = cmd["matrix"] as? [Any], m.count >= 6 {
          ctx.concatenate(CGAffineTransform(
            a: skylineCGFloat(m[0], default: 1),
            b: skylineCGFloat(m[1]),
            c: skylineCGFloat(m[2]),
            d: skylineCGFloat(m[3], default: 1),
            tx: skylineCGFloat(m[4]),
            ty: skylineCGFloat(m[5])
          ))
        }
      case "clipRect":
        let box = CGRect(
          x: skylineCGFloat(cmd["x"]),
          y: skylineCGFloat(cmd["y"]),
          width: skylineCGFloat(cmd["width"]),
          height: skylineCGFloat(cmd["height"])
        )
        let path = makeRoundedRectPath(rect: box, radii: skylineRadii(cmd["radii"]))
        ctx.addPath(path)
        ctx.clip()
      case "drawBoxShadow":
        let inset = (cmd["inset"] as? Bool) ?? false
        if !inset {
          let spread = skylineCGFloat(cmd["spread"])
          let x = skylineCGFloat(cmd["x"]) - spread
          let y = skylineCGFloat(cmd["y"]) - spread
          let w = max(0, skylineCGFloat(cmd["width"]) + spread * 2)
          let h = max(0, skylineCGFloat(cmd["height"]) + spread * 2)
          let r = skylineRadii(cmd["radii"])
          let expanded = (max(0, r.0 + spread), max(0, r.1 + spread), max(0, r.2 + spread), max(0, r.3 + spread))
          let shadowColor = skylineColor(cmd["color"] as? [Any])
          ctx.saveGState()
          ctx.setShadow(
            offset: CGSize(width: skylineCGFloat(cmd["offsetX"]), height: skylineCGFloat(cmd["offsetY"])),
            blur: skylineCGFloat(cmd["blur"]),
            color: shadowColor.cgColor
          )
          ctx.setFillColor(shadowColor.cgColor)
          ctx.addPath(makeRoundedRectPath(rect: CGRect(x: x, y: y, width: w, height: h), radii: expanded))
          ctx.fillPath()
          ctx.restoreGState()
        }
      case "drawRect":
        drawRectCommand(ctx, cmd)
      case "drawText":
        drawTextCommand(cmd)
      case "drawRichText":
        drawRichTextCommand(cmd)
      case "drawImage":
        drawImageCommand(ctx, cmd)
      case "drawInput":
        drawInputCommand(ctx, cmd)
      case "drawNativeSlot":
        drawNativeSlotCommand(ctx, cmd)
      default:
        break
      }
    }
  }

  private func drawRectCommand(_ ctx: CGContext, _ cmd: [String: Any]) {
    let box = CGRect(
      x: skylineCGFloat(cmd["x"]),
      y: skylineCGFloat(cmd["y"]),
      width: skylineCGFloat(cmd["width"]),
      height: skylineCGFloat(cmd["height"])
    )
    let radii = skylineRadii(cmd["radii"])
    if let fill = cmd["fill"] as? [String: Any], let fillType = fill["type"] as? String {
      ctx.saveGState()
      let path = makeRoundedRectPath(rect: box, radii: radii)
      if fillType == "solid" {
        ctx.addPath(path)
        ctx.setFillColor(skylineColor(fill["color"] as? [Any]).cgColor)
        ctx.fillPath()
      } else if fillType == "linearGradient",
                let stops = fill["stops"] as? [[String: Any]],
                !stops.isEmpty {
        ctx.addPath(path)
        ctx.clip()
        let angleDeg = skylineCGFloat(fill["angleDeg"], default: 180)
        let rad = (angleDeg - 90.0) * .pi / 180.0
        let dx = cos(rad)
        let dy = sin(rad)
        let halfLen = (abs(box.width * dx) + abs(box.height * dy)) * 0.5
        let cx = box.midX
        let cy = box.midY
        let start = CGPoint(x: cx - dx * halfLen, y: cy - dy * halfLen)
        let end = CGPoint(x: cx + dx * halfLen, y: cy + dy * halfLen)
        var colors: [CGColor] = []
        var locations: [CGFloat] = []
        for (idx, stop) in stops.enumerated() {
          colors.append(skylineColor(stop["color"] as? [Any]).cgColor)
          if let pos = stop["position"] as? NSNumber {
            locations.append(max(0, min(1, CGFloat(pos.doubleValue))))
          } else {
            locations.append(stops.count <= 1 ? 0 : CGFloat(idx) / CGFloat(stops.count - 1))
          }
        }
        if let gradient = CGGradient(
          colorsSpace: CGColorSpaceCreateDeviceRGB(),
          colors: colors as CFArray,
          locations: locations
        ) {
          ctx.drawLinearGradient(gradient, start: start, end: end, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        }
      }
      ctx.restoreGState()
    }

    if let borders = cmd["borders"] as? [String: Any] {
      drawBorders(ctx, box: box, radii: radii, borders: borders)
    }
  }

  private func drawBorders(
    _ ctx: CGContext,
    box: CGRect,
    radii: (CGFloat, CGFloat, CGFloat, CGFloat),
    borders: [String: Any]
  ) {
    func parseSide(_ key: String) -> (width: CGFloat, style: String, color: UIColor) {
      guard let side = borders[key] as? [String: Any] else { return (0, "none", .clear) }
      return (
        skylineCGFloat(side["width"]),
        side["style"] as? String ?? "solid",
        skylineColor(side["color"] as? [Any])
      )
    }
    let top = parseSide("top")
    let right = parseSide("right")
    let bottom = parseSide("bottom")
    let left = parseSide("left")

    let uniform = top.width > 0
      && top.width == right.width && right.width == bottom.width && bottom.width == left.width
      && top.style == right.style && right.style == bottom.style && bottom.style == left.style
      && top.color == right.color && right.color == bottom.color && bottom.color == left.color

    if uniform {
      let inset = top.width * 0.5
      let innerBox = box.insetBy(dx: inset, dy: inset)
      let innerRadii = (
        max(0, radii.0 - inset),
        max(0, radii.1 - inset),
        max(0, radii.2 - inset),
        max(0, radii.3 - inset)
      )
      ctx.saveGState()
      ctx.setStrokeColor(top.color.cgColor)
      ctx.setLineWidth(top.width)
      applyDash(ctx, style: top.style, width: top.width)
      ctx.addPath(makeRoundedRectPath(rect: innerBox, radii: innerRadii))
      ctx.strokePath()
      ctx.restoreGState()
      return
    }

    func strokeEdge(_ side: (width: CGFloat, style: String, color: UIColor), from p1: CGPoint, to p2: CGPoint) {
      guard side.width > 0 else { return }
      ctx.saveGState()
      ctx.setStrokeColor(side.color.cgColor)
      ctx.setLineWidth(side.width)
      applyDash(ctx, style: side.style, width: side.width)
      ctx.move(to: p1)
      ctx.addLine(to: p2)
      ctx.strokePath()
      ctx.restoreGState()
    }
    strokeEdge(top, from: CGPoint(x: box.minX, y: box.minY + top.width * 0.5), to: CGPoint(x: box.maxX, y: box.minY + top.width * 0.5))
    strokeEdge(right, from: CGPoint(x: box.maxX - right.width * 0.5, y: box.minY), to: CGPoint(x: box.maxX - right.width * 0.5, y: box.maxY))
    strokeEdge(bottom, from: CGPoint(x: box.minX, y: box.maxY - bottom.width * 0.5), to: CGPoint(x: box.maxX, y: box.maxY - bottom.width * 0.5))
    strokeEdge(left, from: CGPoint(x: box.minX + left.width * 0.5, y: box.minY), to: CGPoint(x: box.minX + left.width * 0.5, y: box.maxY))
  }

  private func applyDash(_ ctx: CGContext, style: String, width: CGFloat) {
    if style == "dashed" {
      ctx.setLineDash(phase: 0, lengths: [max(4, width * 3), max(3, width * 2)])
    } else if style == "dotted" {
      ctx.setLineDash(phase: 0, lengths: [max(1, width), max(2, width * 1.5)])
    }
  }

  private func drawTextCommand(_ cmd: [String: Any]) {
    guard let text = cmd["text"] as? String, !text.isEmpty else { return }
    let fontSize = skylineCGFloat(cmd["fontSize"], default: 16)
    let lineHeight = max(fontSize, skylineCGFloat(cmd["lineHeight"], default: fontSize * 1.35))
    let font = skylineFont(
      size: fontSize,
      weight: cmd["fontWeight"] as? String ?? "400",
      style: cmd["fontStyle"] as? String ?? "normal",
      family: cmd["fontFamily"] as? String
    )
    let color = skylineColor(cmd["color"] as? [Any])
    let paragraph = NSMutableParagraphStyle()
    paragraph.minimumLineHeight = lineHeight
    paragraph.maximumLineHeight = lineHeight
    paragraph.alignment = nsTextAlignment(cmd["textAlign"] as? String)
    let ellipsis = (cmd["ellipsis"] as? Bool) ?? false
    let nowrap = (cmd["nowrap"] as? Bool) ?? false
    paragraph.lineBreakMode = ellipsis ? .byTruncatingTail : (nowrap ? .byClipping : .byWordWrapping)

    let rect = CGRect(
      x: skylineCGFloat(cmd["x"]),
      y: skylineCGFloat(cmd["y"]),
      width: max(1, skylineCGFloat(cmd["width"])),
      height: max(lineHeight, skylineCGFloat(cmd["height"]))
    )
    let attr = NSAttributedString(
      string: text,
      attributes: [
        .font: font,
        .foregroundColor: color,
        .paragraphStyle: paragraph,
      ]
    )
    attr.draw(with: rect, options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
  }

  private func drawRichTextCommand(_ cmd: [String: Any]) {
    guard let runs = cmd["runs"] as? [[String: Any]], !runs.isEmpty else { return }
    let lineHeight = max(12, skylineCGFloat(cmd["lineHeight"], default: 20))
    let paragraph = NSMutableParagraphStyle()
    paragraph.minimumLineHeight = lineHeight
    paragraph.maximumLineHeight = lineHeight
    paragraph.alignment = nsTextAlignment(cmd["textAlign"] as? String)
    let ellipsis = (cmd["ellipsis"] as? Bool) ?? false
    paragraph.lineBreakMode = ellipsis ? .byTruncatingTail : .byWordWrapping

    let combined = NSMutableAttributedString()
    for run in runs {
      guard let text = run["text"] as? String, !text.isEmpty else { continue }
      let font = skylineFont(
        size: skylineCGFloat(run["fontSize"], default: 16),
        weight: run["fontWeight"] as? String ?? "400",
        style: run["fontStyle"] as? String ?? "normal",
        family: run["fontFamily"] as? String
      )
      let color = skylineColor(run["color"] as? [Any])
      combined.append(NSAttributedString(
        string: text,
        attributes: [
          .font: font,
          .foregroundColor: color,
          .paragraphStyle: paragraph,
        ]
      ))
    }
    let rect = CGRect(
      x: skylineCGFloat(cmd["x"]),
      y: skylineCGFloat(cmd["y"]),
      width: max(1, skylineCGFloat(cmd["width"])),
      height: max(lineHeight, skylineCGFloat(cmd["height"]))
    )
    combined.draw(with: rect, options: [.usesLineFragmentOrigin, .usesFontLeading, .truncatesLastVisibleLine], context: nil)
  }

  private func drawImageCommand(_ ctx: CGContext, _ cmd: [String: Any]) {
    guard
      let src = cmd["src"] as? String,
      let nodeId = cmd["nodeId"] as? String,
      let image = imageCache?.image(for: src, nodeId: nodeId)
    else { return }
    let box = CGRect(
      x: skylineCGFloat(cmd["x"]),
      y: skylineCGFloat(cmd["y"]),
      width: skylineCGFloat(cmd["width"]),
      height: skylineCGFloat(cmd["height"])
    )
    let radii = skylineRadii(cmd["radii"])
    let srcArr = cmd["srcRect"] as? [Any] ?? [0, 0, 0, 0]
    let dstArr = cmd["dstRect"] as? [Any] ?? [0, 0, box.width, box.height]
    let dstRect = CGRect(
      x: box.minX + skylineCGFloat(dstArr[0]),
      y: box.minY + skylineCGFloat(dstArr[1]),
      width: skylineCGFloat(dstArr[2], default: box.width),
      height: skylineCGFloat(dstArr[3], default: box.height)
    )
    guard dstRect.width > 0, dstRect.height > 0 else { return }
    ctx.saveGState()
    ctx.addPath(makeRoundedRectPath(rect: box, radii: radii))
    ctx.clip()

    if let cg = image.cgImage, srcArr.count >= 4 {
      let sx = skylineCGFloat(srcArr[0])
      let sy = skylineCGFloat(srcArr[1])
      let sw = skylineCGFloat(srcArr[2])
      let sh = skylineCGFloat(srcArr[3])
      if sw > 0, sh > 0,
         (sx > 0 || sy > 0 || abs(sw - CGFloat(cg.width)) > 0.5 || abs(sh - CGFloat(cg.height)) > 0.5),
         let cropped = cg.cropping(to: CGRect(x: sx, y: sy, width: sw, height: sh)) {
        UIImage(cgImage: cropped).draw(in: dstRect)
      } else {
        image.draw(in: dstRect)
      }
    } else {
      image.draw(in: dstRect)
    }
    ctx.restoreGState()
  }

  private func drawInputCommand(_ ctx: CGContext, _ cmd: [String: Any]) {
    if (cmd["focused"] as? Bool) == true { return }
    let rawValue = cmd["value"] as? String ?? ""
    let placeholder = cmd["placeholder"] as? String ?? ""
    let password = (cmd["password"] as? Bool) ?? false
    let multiline = (cmd["multiline"] as? Bool) ?? false
    let displayText: String
    let isValue: Bool
    if !rawValue.isEmpty {
      displayText = password ? String(repeating: "•", count: rawValue.count) : rawValue
      isValue = true
    } else {
      displayText = placeholder
      isValue = false
    }
    guard !displayText.isEmpty else { return }
    let box = CGRect(
      x: skylineCGFloat(cmd["x"]),
      y: skylineCGFloat(cmd["y"]),
      width: skylineCGFloat(cmd["width"]),
      height: skylineCGFloat(cmd["height"])
    )
    let fontSize = max(10, skylineCGFloat(cmd["fontSize"], default: 15))
    let font = skylineFont(size: fontSize, weight: cmd["fontWeight"] as? String ?? "400", style: "normal", family: cmd["fontFamily"] as? String)
    let color = isValue ? skylineColor(cmd["color"] as? [Any]) : skylineColor(cmd["placeholderColor"] as? [Any])
    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = nsTextAlignment(cmd["textAlign"] as? String)
    paragraph.lineBreakMode = multiline ? .byWordWrapping : .byClipping
    let padX: CGFloat = 3
    let padY: CGFloat = multiline ? 6 : max(0, (box.height - font.lineHeight) * 0.5) + 1
    let textRect = CGRect(
      x: box.minX + padX,
      y: box.minY + padY,
      width: max(1, box.width - padX * 2),
      height: max(font.lineHeight, box.height - padY)
    )
    ctx.saveGState()
    ctx.clip(to: box)
    NSAttributedString(
      string: displayText,
      attributes: [.font: font, .foregroundColor: color, .paragraphStyle: paragraph]
    ).draw(with: textRect, options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
    ctx.restoreGState()
  }

  private func drawNativeSlotCommand(_ ctx: CGContext, _ cmd: [String: Any]) {
    let box = CGRect(
      x: skylineCGFloat(cmd["x"]),
      y: skylineCGFloat(cmd["y"]),
      width: skylineCGFloat(cmd["width"]),
      height: skylineCGFloat(cmd["height"])
    )
    guard box.width > 0, box.height > 0 else { return }
    let path = makeRoundedRectPath(rect: box, radii: skylineRadii(cmd["radii"]))
    ctx.saveGState()
    ctx.addPath(path)
    ctx.setFillColor(UIColor(red: 0.95, green: 0.95, blue: 0.96, alpha: 1).cgColor)
    ctx.fillPath()
    ctx.addPath(path)
    ctx.setStrokeColor(UIColor(red: 0.82, green: 0.84, blue: 0.87, alpha: 1).cgColor)
    ctx.setLineWidth(1)
    ctx.strokePath()
    let label = "<\(cmd["tag"] as? String ?? "native")>"
    let attr = NSAttributedString(
      string: label,
      attributes: [
        .font: UIFont.systemFont(ofSize: 12),
        .foregroundColor: UIColor(red: 0.39, green: 0.42, blue: 0.45, alpha: 1),
      ]
    )
    let sz = attr.size()
    attr.draw(at: CGPoint(x: box.midX - sz.width * 0.5, y: box.midY - sz.height * 0.5))
    ctx.restoreGState()
  }

  private func nsTextAlignment(_ raw: String?) -> NSTextAlignment {
    switch raw {
    case "center": return .center
    case "right": return .right
    default: return .left
    }
  }
}

// MARK: - Zero-WKWebView Native Skyline Render Surface

/// Native iOS Skyline page surface powered directly by Rust `tiny-skyline-core` (UniFFI).
///
/// Renders into a pure `UIView` / CoreGraphics / CoreText canvas with **zero `WKWebView`**
/// and **zero render-thread JS VM**, speaking Tiny's Bridge v1 JSON protocol directly with
/// `HostCoreSession`.
@MainActor
final class SkylineRenderSurface: NSObject, TinyRenderSurface, UITextFieldDelegate, UITextViewDelegate {
  let pageId: String
  let appId: String
  let appRoot: URL
  let view = UIView()
  let rendererKind = "skyline"

  var onReady: (() -> Void)?
  var onFrame: ((String) -> Void)?
  var onError: ((String) -> Void)?

  private let canvasView = SkylineCanvasView()
  private let imageCache: SkylineNativeImageCache
  private let skylinePage: RustSkylinePage
  private let measurer = SkylineCoreTextMeasurer()
  private var messageCounter = 0
  private var pagePath = ""
  private var destroyed = false
  private var activeInputNodeId: String?
  private weak var activeTextField: UITextField?
  private weak var activeTextView: UITextView?

  // Optional Flutter Engine rendering path (Skyline × Flutter PoC, enabled by
  // -TINY_SKYLINE_FLUTTER_RENDER): Flutter paints the same Rust DisplayList via
  // Dart Canvas / Impeller while UIKit stays on top for touch handling.
  private var flutterEngine: FlutterEngine?
  private var flutterViewController: FlutterViewController?
  private var flutterChannel: FlutterMethodChannel?
  private var flutterDisplayList: String?
  private var flutterScene: String?
  private var lastFlutterDisplayList: String?
  /// Skyline's default iOS renderer is now the Flutter Engine path (Impeller
  /// Canvas + Flutter Sliver scroll). Use -TINY_SKYLINE_LEGACY_COREGRAPHICS to
  /// fall back to the previous CoreGraphics canvas for comparison.
  private let flutterRendering = !ProcessInfo.processInfo.arguments.contains("-TINY_SKYLINE_LEGACY_COREGRAPHICS")

  // Touch / hover / gesture / scroll state.
  private var activeHoverIds = Set<String>()
  private var hoverTimers: [String: Timer] = [:]
  private var activeTouch: (
    id: Int,
    start: CGPoint,
    last: CGPoint,
    lastTime: TimeInterval,
    hit: [String: Any],
    scrollNodeId: String?,
    moved: Bool,
    longpressed: Bool,
    longpressTimer: Timer?,
    claimedPanId: String?
  )?

  init(pageId: String, appId: String, appRoot: URL) throws {
    self.pageId = pageId
    self.appId = appId
    self.appRoot = appRoot
    self.imageCache = SkylineNativeImageCache(appId: appId, appRoot: appRoot)

    let scale = Float(UIScreen.main.scale)
    let initBounds = UIScreen.main.bounds
    let vpJson = "{\"width\":\(Float(initBounds.width)),\"height\":\(Float(initBounds.height)),\"pixelRatio\":\(scale),\"baseFontSize\":16}"
    self.skylinePage = try RustSkylinePage(viewportJson: vpJson, flagsJson: "{}")
    try self.skylinePage.setTextMeasurer(measurer: measurer)
    super.init()

    view.backgroundColor = .white
    view.clipsToBounds = true
    canvasView.frame = view.bounds
    canvasView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    canvasView.imageCache = imageCache
    view.addSubview(canvasView)

    wireCallbacks()
    if flutterRendering {
      installFlutterRenderer()
    }

    DispatchQueue.main.async { [weak self] in
      guard let self, !self.destroyed else { return }
      self.onReady?()
    }
  }

  private func wireCallbacks() {
    imageCache.onImageLoaded = { [weak self] nodeId, _, width, height in
      guard let self, !self.destroyed else { return }
      _ = try? self.skylinePage.setImageMetrics(
        id: nodeId,
        naturalWidth: Float(width),
        naturalHeight: Float(height)
      )
      self.layoutAndPaint()
      self.emitTreeEvent(name: "load", nodeId: nodeId, detail: ["width": width, "height": height])
    }
    imageCache.onImageError = { [weak self] nodeId, _, errMsg in
      guard let self, !self.destroyed else { return }
      self.emitTreeEvent(name: "error", nodeId: nodeId, detail: ["errMsg": errMsg])
    }

    canvasView.onLayoutSizeChanged = { [weak self] size in
      guard let self, !self.destroyed else { return }
      let scale = Float(UIScreen.main.scale)
      let vp = "{\"width\":\(Float(size.width)),\"height\":\(Float(size.height)),\"pixelRatio\":\(scale),\"baseFontSize\":16}"
      try? self.skylinePage.setViewport(viewportJson: vp)
      self.layoutAndPaint()
    }

    canvasView.onTouchBeganPoint = { [weak self] point, touchId in
      self?.handleTouchBegan(point: point, touchId: touchId)
    }
    canvasView.onTouchMovedPoint = { [weak self] point, touchId in
      self?.handleTouchMoved(point: point, touchId: touchId)
    }
    canvasView.onTouchEndedPoint = { [weak self] point, touchId in
      self?.handleTouchEnded(point: point, touchId: touchId)
    }
    canvasView.onTouchCancelledPoint = { [weak self] point, touchId in
      self?.handleTouchCancelled(point: point, touchId: touchId)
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
    view.isHidden = !visible
    view.alpha = visible ? 1 : 0
  }

  func destroy() {
    guard !destroyed else { return }
    destroyed = true
    dismissNativeInput(emitBlur: false)
    for timer in hoverTimers.values { timer.invalidate() }
    hoverTimers.removeAll()
    activeTouch?.longpressTimer?.invalidate()
    activeTouch = nil
    imageCache.dispose()
    canvasView.removeFromSuperview()
    view.removeFromSuperview()
    onReady = nil
    onFrame = nil
    onError = nil
  }

  /// Programmatic hit-test exposed internally for SwiftPM XCTest verification.
  func hitTestPoint(_ point: CGPoint) -> [String: Any]? {
    guard
      let raw = try? skylinePage.hitTest(x: Float(point.x), y: Float(point.y)),
      raw != "null",
      let data = raw.data(using: .utf8),
      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    return obj
  }

  // MARK: - Bridge v1 Message Dispatch (No JS VM)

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
      let result = measureNodeIds(ids)
      sendReply(replyTo: messageId, domain: domain, method: method, result: result)
      return
    }

    if domain == "tree" && method == "inspectTree" && kind == "control" {
      let tree = inspectTreeObject() ?? NSNull()
      sendReply(replyTo: messageId, domain: domain, method: method, result: tree)
      return
    }

    // Acknowledge any other control RPC cleanly so HostCore never times out waiting.
    if kind == "control" && !messageId.isEmpty {
      sendReply(replyTo: messageId, domain: domain, method: method, result: [:])
    }
  }

  private func handleTreeFlow(_ payload: [String: Any]) {
    if let path = payload["pagePath"] as? String {
      pagePath = path
    }
    if let flags = payload["skylineOptions"], let json = encodeJSON(flags) {
      try? skylinePage.setFeatureFlags(flagsJson: json)
    }
    if let sheets = payload["skylineStyles"] as? [[String: Any]], !sheets.isEmpty {
      try? skylinePage.clearStyleSheets()
      for sheet in sheets {
        var normalized: [String: Any] = [
          "path": sheet["path"] as? String ?? "",
          "content": sheet["content"] as? String ?? "",
        ]
        if let scopeId = (sheet["scopeId"] as? NSNumber)?.intValue, scopeId > 0 {
          normalized["scopeId"] = scopeId
        }
        if let json = encodeJSON(normalized) {
          try? skylinePage.appendStyleSheet(sheetJson: json)
        }
      }
    }

    var ops = filterSkylineOps(payload["nodeOps"] as? [[String: Any]] ?? [])
    if let pageFrame = payload["pageFrame"] as? [String: Any],
       let rootViewId = pageFrame["rootViewId"] as? String,
       !rootViewId.isEmpty {
      ops.append(["op": "setRoot", "id": rootViewId])
    }
    if canvasView.bounds.width > 0 && canvasView.bounds.height > 0 {
      let scale = Float(UIScreen.main.scale)
      let vp = "{\"width\":\(Float(canvasView.bounds.width)),\"height\":\(Float(canvasView.bounds.height)),\"pixelRatio\":\(scale),\"baseFontSize\":16}"
      try? skylinePage.setViewport(viewportJson: vp)
    }
    if let opsJson = encodeJSON(ops) {
      try? skylinePage.applyOps(opsJson: opsJson)
    }
    layoutAndPaint()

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
      try? skylinePage.applyOps(opsJson: opsJson)
      layoutAndPaint()
    }
    acknowledgeTokens(payload["ack"] as? [String])
  }

  private func installFlutterRenderer() {
    let engine = FlutterEngine(name: "tiny.skyline.live.\(pageId)", project: nil)
    engine.run(withEntrypoint: "skylineLiveMain")
    let controller = FlutterViewController(engine: engine, nibName: nil, bundle: nil)
    guard let flutterView = controller.view else { return }
    flutterView.frame = view.bounds
    flutterView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.insertSubview(flutterView, at: 0)

    let channel = FlutterMethodChannel(
      name: "tiny.skyline.live",
      binaryMessenger: engine.binaryMessenger
    )
    channel.setMethodCallHandler { [weak self] call, result in
      if call.method == "ready" {
        result(nil)
        self?.pushFlutterDisplayList()
        self?.scheduleFlutterScrollTestIfNeeded()
        self?.scheduleFlutterTapTestIfNeeded()
      } else if call.method == "loadImage", let src = call.arguments as? String {
        if let data = self?.imageCache.localImageData(for: src) {
          result(FlutterStandardTypedData(bytes: data))
        } else {
          result(nil)
        }
      } else if call.method == "tapAt",
                let args = call.arguments as? [String: Any],
                let self {
        // Pointer events inside a Flutter SliverList area are recognised by
        // Flutter's GestureDetector (tap, scroll...); feed the tap back into
        // the Skyline hit-test/tap dispatch pipeline.
        let point = CGPoint(x: skylineCGFloat(args["x"]), y: skylineCGFloat(args["y"]))
        self.handleTouchBegan(point: point, touchId: 999001)
        self.handleTouchEnded(point: point, touchId: 999001)
        result(nil)
      } else if call.method == "scrollTo",
                let args = call.arguments as? [String: Any],
                let id = args["id"] as? String,
                let self {
        let top = (args["top"] as? NSNumber)?.floatValue ?? 0
        if let raw = try? self.skylinePage.scrollNodeTo(id: id, scrollLeft: nil, scrollTop: top),
           raw != "null" {
          self.handleScrollChange(raw)
        }
        result(nil)
      } else {
        result(FlutterMethodNotImplemented)
      }
    }
    flutterEngine = engine
    flutterViewController = controller
    flutterChannel = channel

    // The UIKit canvas stays on top to keep the existing touch/gesture
    // handling, but no longer paints: Flutter renders underneath.
    canvasView.paintsContent = false
    canvasView.displayList = nil
    canvasView.backgroundColor = .clear
    canvasView.isOpaque = false
  }

  /// Walk drawImage commands and let the native image cache start loading so
  /// natural sizes (widthFix/etc) and load events still work in Flutter mode.
  private func primeFlutterImages(_ raw: String) {
    guard
      let data = raw.data(using: .utf8),
      let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let commands = parsed["commands"] as? [[String: Any]]
    else { return }
    for cmd in commands where (cmd["op"] as? String) == "drawImage" {
      guard let src = cmd["src"] as? String, let nodeId = cmd["nodeId"] as? String else { continue }
      _ = imageCache.image(for: src, nodeId: nodeId)
    }
  }

  /// Verification hook: with -TINY_SKYLINE_FLUTTER_SCROLL_TEST, scroll the first
  /// <scroll-view> by 30px from the native side after the scene arrived. This
  /// exercises the native → Flutter Sliver sync (didUpdateWidget jumpTo) and the
  /// resulting Flutter → native scrollTo round-trip.
  private func scheduleFlutterScrollTestIfNeeded() {
    guard ProcessInfo.processInfo.arguments.contains("-TINY_SKYLINE_FLUTTER_SCROLL_TEST") else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
      guard
        let self,
        let scene = self.flutterScene,
        let data = scene.data(using: .utf8),
        let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let views = root["scrollViews"] as? [[String: Any]],
        let id = views.first?["id"] as? String
      else { return }
      if let raw = try? self.skylinePage.scrollNodeTo(id: id, scrollLeft: nil, scrollTop: 30),
         raw != "null" {
        self.handleScrollChange(raw)
      }
    }
  }

  /// Verification hook: with -TINY_SKYLINE_FLUTTER_TAP_TEST, ask Dart to tap
  /// the last SliverList child (view-demo's sv-item-4 bindtap -> hit4=1).
  private func scheduleFlutterTapTestIfNeeded() {
    guard ProcessInfo.processInfo.arguments.contains("-TINY_SKYLINE_FLUTTER_TAP_TEST") else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
      self?.flutterChannel?.invokeMethod("debugTap", arguments: nil)
    }
  }

  private func pushFlutterDisplayList() {
    guard flutterRendering, let channel = flutterChannel else { return }
    if let scene = flutterScene {
      channel.invokeMethod("updateScene", arguments: scene)
    } else if let raw = flutterDisplayList {
      channel.invokeMethod("updateDisplayList", arguments: raw)
    }
  }

  /// Parse the Flutter Sliver scene and remember the scroll-view rects for
  /// UIKit hit-test passthrough (touches there go to Flutter's scroll view).
  private func updateFlutterPassthroughRegions(_ raw: String) {
    guard
      let data = raw.data(using: .utf8),
      let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let views = root["scrollViews"] as? [[String: Any]]
    else {
      canvasView.flutterPassthroughRects = []
      return
    }
    canvasView.flutterPassthroughRects = views.map { view in
      CGRect(
        x: skylineCGFloat(view["x"]),
        y: skylineCGFloat(view["y"]),
        width: skylineCGFloat(view["width"]),
        height: skylineCGFloat(view["height"])
      )
    }
  }

  private func layoutAndPaint() {
    guard let raw = try? skylinePage.layoutAndPaint() else { return }
    if flutterRendering {
      flutterDisplayList = raw
      if raw != lastFlutterDisplayList {
        lastFlutterDisplayList = raw
        primeFlutterImages(raw)
      }
      if let data = raw.data(using: .utf8),
         let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
        // Kept up to date for native input overlays (presentNativeInput looks up
        // drawInput commands); CanvasView.draw stays disabled in Flutter mode.
        canvasView.displayList = parsed
      }
      if let scene = try? skylinePage.flutterSliverSceneJson() {
        flutterScene = scene
        updateFlutterPassthroughRegions(scene)
      }
      pushFlutterDisplayList()
      return
    }
    guard
      let data = raw.data(using: .utf8),
      let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return }
    canvasView.displayList = parsed
    canvasView.setNeedsDisplay()
  }

  private func measureNodeIds(_ ids: [String]) -> [String: Any] {
    guard
      let idsJson = encodeJSON(ids),
      let raw = try? skylinePage.measure(idsJson: idsJson),
      let data = raw.data(using: .utf8),
      let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return [:] }
    return parsed
  }

  private func inspectTreeObject() -> Any? {
    guard
      let raw = try? skylinePage.inspectTree(),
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

  // MARK: - Touch, Hover, Scroll & Gesture Routing

  private func handleTouchBegan(point: CGPoint, touchId: Int) {
    guard let hit = hitTestPoint(point) else { return }
    activeTouch?.longpressTimer?.invalidate()
    let scrollId = (try? skylinePage.findScrollableAt(
      x: Float(point.x),
      y: Float(point.y),
      allowX: true,
      allowY: true
    )) ?? nil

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
      scrollNodeId: scrollId,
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
    let dist = hypot(totalDx, totalDy)

    if dist > 10 {
      state.moved = true
      state.longpressTimer?.invalidate()
      state.longpressTimer = nil
    }

    // Gesture recognition for pan / horizontal-drag / vertical-drag handlers along hit path.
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

    if state.moved, state.claimedPanId == nil, let svId = state.scrollNodeId {
      if let raw = try? skylinePage.scrollNodeBy(id: svId, deltaX: Float(-stepDx), deltaY: Float(-stepDy)) {
        handleScrollChange(raw)
      }
    } else if state.moved, state.claimedPanId == nil, state.scrollNodeId == nil {
      let curTop = (try? skylinePage.scrollTop()) ?? 0
      try? skylinePage.setScrollTop(scrollTop: curTop + Float(-stepDy))
      layoutAndPaint()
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
      let tag = releaseHit["tag"] as? String ?? ""
      if tag == "input" || tag == "textarea" {
        presentNativeInput(hit: releaseHit)
      } else if activeInputNodeId != nil {
        dismissNativeInput(emitBlur: true)
      }
      emitPointerEvent(name: "tap", hit: releaseHit, point: point, touchId: touchId)
    }
  }

  // MARK: - Native UIKit Input Overlay (UITextField / UITextView, Zero WKWebView)

  private func presentNativeInput(hit: [String: Any]) {
    guard
      let nodeId = hit["targetId"] as? String,
      let commands = canvasView.displayList?["commands"] as? [[String: Any]],
      let cmd = commands.first(where: { ($0["op"] as? String) == "drawInput" && ($0["nodeId"] as? String) == nodeId }),
      (cmd["disabled"] as? Bool) != true
    else { return }
    if activeInputNodeId == nodeId {
      activeTextField?.becomeFirstResponder()
      activeTextView?.becomeFirstResponder()
      return
    }
    dismissNativeInput(emitBlur: true)
    let rect = hit["rect"] as? [String: Any] ?? [:]
    let frame = CGRect(
      x: skylineCGFloat(rect["left"]),
      y: skylineCGFloat(rect["top"]),
      width: max(20, skylineCGFloat(rect["width"])),
      height: max(24, skylineCGFloat(rect["height"]))
    )
    let fontSize = max(10, skylineCGFloat(cmd["fontSize"], default: 15))
    let font = skylineFont(size: fontSize, weight: cmd["fontWeight"] as? String ?? "400", style: "normal", family: cmd["fontFamily"] as? String)
    let color = skylineColor(cmd["color"] as? [Any])
    let value = cmd["value"] as? String ?? ""
    let placeholder = cmd["placeholder"] as? String ?? ""
    let multiline = (cmd["multiline"] as? Bool) ?? false

    activeInputNodeId = nodeId
    try? skylinePage.setInputFocused(id: nodeId)
    layoutAndPaint()

    if multiline {
      let tv = UITextView(frame: frame)
      tv.text = value
      tv.font = font
      tv.textColor = color
      tv.backgroundColor = .clear
      tv.textContainerInset = UIEdgeInsets(top: 6, left: 2, bottom: 6, right: 2)
      tv.delegate = self
      canvasView.addSubview(tv)
      activeTextView = tv
      tv.becomeFirstResponder()
    } else {
      let tf = UITextField(frame: frame.insetBy(dx: 6, dy: 0))
      tf.text = value
      tf.placeholder = placeholder
      tf.font = font
      tf.textColor = color
      tf.backgroundColor = .clear
      tf.borderStyle = .none
      tf.isSecureTextEntry = (cmd["password"] as? Bool) == true
      let inputType = cmd["inputType"] as? String ?? "text"
      if inputType == "number" { tf.keyboardType = .numberPad }
      else if inputType == "digit" { tf.keyboardType = .decimalPad }
      tf.delegate = self
      tf.addTarget(self, action: #selector(handleTextFieldEditingChanged(_:)), for: .editingChanged)
      canvasView.addSubview(tf)
      activeTextField = tf
      tf.becomeFirstResponder()
    }
    emitTreeEvent(name: "focus", nodeId: nodeId, detail: ["value": value, "height": 0])
  }

  private func dismissNativeInput(emitBlur: Bool) {
    guard let nodeId = activeInputNodeId else { return }
    let finalValue = activeTextField?.text ?? activeTextView?.text ?? ""
    activeInputNodeId = nil
    activeTextField?.resignFirstResponder()
    activeTextField?.removeFromSuperview()
    activeTextField = nil
    activeTextView?.resignFirstResponder()
    activeTextView?.removeFromSuperview()
    activeTextView = nil
    try? skylinePage.setInputFocused(id: nil)
    _ = try? skylinePage.setInputValue(id: nodeId, value: finalValue)
    if emitBlur {
      emitTreeEvent(name: "blur", nodeId: nodeId, detail: ["value": finalValue])
    }
    layoutAndPaint()
  }

  @objc private func handleTextFieldEditingChanged(_ sender: UITextField) {
    guard let nodeId = activeInputNodeId else { return }
    let next = sender.text ?? ""
    _ = try? skylinePage.setInputValue(id: nodeId, value: next)
    emitTreeEvent(name: "input", nodeId: nodeId, detail: ["value": next, "cursor": next.count, "keyCode": 0])
  }

  func textFieldShouldReturn(_ textField: UITextField) -> Bool {
    if let nodeId = activeInputNodeId {
      emitTreeEvent(name: "confirm", nodeId: nodeId, detail: ["value": textField.text ?? ""])
    }
    dismissNativeInput(emitBlur: true)
    return true
  }

  func textViewDidChange(_ textView: UITextView) {
    guard let nodeId = activeInputNodeId else { return }
    let next = textView.text ?? ""
    _ = try? skylinePage.setInputValue(id: nodeId, value: next)
    emitTreeEvent(name: "input", nodeId: nodeId, detail: ["value": next, "cursor": next.count, "keyCode": 0])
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

  private func startHover(path: [String]) {
    for nodeId in path {
      guard
        let raw = try? skylinePage.hoverConfig(id: nodeId),
        raw != "null",
        let data = raw.data(using: .utf8),
        let cfg = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let classes = cfg["classes"] as? [String],
        !classes.isEmpty
      else { continue }
      hoverTimers[nodeId]?.invalidate()
      let startMs = (cfg["startTime"] as? NSNumber)?.doubleValue ?? 50
      let activate = { [weak self] in
        guard let self, !self.destroyed else { return }
        self.activeHoverIds.insert(nodeId)
        if (try? self.skylinePage.setHoverActive(id: nodeId, active: true)) == true {
          self.layoutAndPaint()
        }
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
      let stayMs: Double
      if let raw = try? skylinePage.hoverConfig(id: nodeId),
         raw != "null",
         let data = raw.data(using: .utf8),
         let cfg = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
        stayMs = (cfg["stayTime"] as? NSNumber)?.doubleValue ?? 400
      } else {
        stayMs = 400
      }
      hoverTimers[nodeId]?.invalidate()
      let deactivate = { [weak self] in
        guard let self, !self.destroyed else { return }
        self.activeHoverIds.remove(nodeId)
        if (try? self.skylinePage.setHoverActive(id: nodeId, active: false)) == true {
          self.layoutAndPaint()
        }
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

  private func handleScrollChange(_ raw: String) {
    guard
      raw != "null",
      let data = raw.data(using: .utf8),
      let change = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let id = change["id"] as? String
    else { return }
    layoutAndPaint()
    emitTreeEvent(name: "scroll", nodeId: id, detail: [
      "scrollLeft": change["scrollLeft"] ?? 0,
      "scrollTop": change["scrollTop"] ?? 0,
      "scrollWidth": change["scrollWidth"] ?? 0,
      "scrollHeight": change["scrollHeight"] ?? 0,
      "deltaX": change["deltaX"] ?? 0,
      "deltaY": change["deltaY"] ?? 0,
    ])
    if (change["hitUpper"] as? Bool) == true {
      emitTreeEvent(name: "scrolltoupper", nodeId: id, detail: ["direction": "top"])
    }
    if (change["hitLower"] as? Bool) == true {
      emitTreeEvent(name: "scrolltolower", nodeId: id, detail: ["direction": "bottom"])
    }
  }

  private func emitPointerEvent(name: String, hit: [String: Any], point: CGPoint, touchId: Int) {
    guard let targetId = hit["targetId"] as? String else { return }
    let rect = hit["rect"] as? [String: Any] ?? [:]
    let scrollTop = Double((try? skylinePage.scrollTop()) ?? 0)
    let touchPoint: [String: Any] = [
      "identifier": touchId,
      "pageX": Double(point.x),
      "pageY": Double(point.y) + scrollTop,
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
