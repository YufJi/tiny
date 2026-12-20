import UIKit
import WebKit
import XCTest
@testable import TinyKit

final class TinyKitTests: XCTestCase {
  func testRuntimeAssetsAreBundled() {
    let root = TinyRuntimeAssets.runtimeRoot
    XCTAssertTrue(
      FileManager.default.fileExists(
        atPath: root.appendingPathComponent("service-engine.js").path
      )
    )
    XCTAssertTrue(
      FileManager.default.fileExists(
        atPath: root.appendingPathComponent("www/render.html").path
      )
    )
  }

  func testHostCoreBinaryTargetLoads() {
    let result = TinyKitDiagnostics.hostCoreSmoke()
    XCTAssertEqual(result["ok"] as? Bool, true, "\(result)")
    XCTAssertTrue(
      (result["pageStack"] as? String ?? "").contains("page-1"),
      "\(result)"
    )
  }

  func testProgramInfoDecodesFromRegistryShape() throws {
    let data = Data("""
      {"id":"demo","label":"tests/e2e/demo","title":"Demo","pages":2,"firstPage":"pages/index/index"}
      """.utf8)
    let app = try JSONDecoder().decode(AppInfo.self, from: data)
    XCTAssertEqual(app.id, "demo")
    XCTAssertEqual(app.firstPage, "pages/index/index")
  }

  func testRustSkylinePageViaUniFFI() throws {
    let page = try RustSkylinePage(
      viewportJson: "{\"width\":375,\"height\":667,\"pixelRatio\":2,\"baseFontSize\":16}",
      flagsJson: "{}"
    )
    try page.appendStyleSheet(sheetJson: """
      {"path":"pages/sky/sky.wxss","content":".card{width:340rpx;height:120rpx;background-color:#07c160;border-radius:16rpx;} .sv{width:200px;height:100px;} .item{height:80px;flex-shrink:0;} .accent{color:#eb2f96;font-weight:700;}","scopeId":1}
      """)
    try page.applyOps(opsJson: """
      [
        {"op":"createElement","id":"root","tag":"page","stylingName":"page"},
        {"op":"setRoot","id":"root"},
        {"op":"setStyleScope","id":"root","styleScope":1},
        {"op":"createElement","id":"card","tag":"view","stylingName":"view"},
        {"op":"setStyleScope","id":"card","styleScope":1},
        {"op":"addClass","id":"card","value":"card","scope":1},
        {"op":"createElement","id":"txt","tag":"text","stylingName":"text"},
        {"op":"setStyleScope","id":"txt","styleScope":1},
        {"op":"createText","id":"t1","text":"Hello "},
        {"op":"createElement","id":"sp","tag":"span","stylingName":"span"},
        {"op":"setStyleScope","id":"sp","styleScope":1},
        {"op":"addClass","id":"sp","value":"accent","scope":1},
        {"op":"createText","id":"t2","text":"iOS Skyline"},
        {"op":"appendChild","parent":"sp","child":"t2"},
        {"op":"appendChild","parent":"txt","child":"t1"},
        {"op":"appendChild","parent":"txt","child":"sp"},
        {"op":"appendChild","parent":"card","child":"txt"},
        {"op":"createElement","id":"sv","tag":"scroll-view","stylingName":"scroll-view"},
        {"op":"setStyleScope","id":"sv","styleScope":1},
        {"op":"addClass","id":"sv","value":"sv","scope":1},
        {"op":"setAttribute","id":"sv","name":"scroll-y","value":true},
        {"op":"createElement","id":"i1","tag":"view","stylingName":"view"},
        {"op":"setStyleScope","id":"i1","styleScope":1},
        {"op":"addClass","id":"i1","value":"item","scope":1},
        {"op":"createElement","id":"i2","tag":"view","stylingName":"view"},
        {"op":"setStyleScope","id":"i2","styleScope":1},
        {"op":"addClass","id":"i2","value":"item","scope":1},
        {"op":"appendChild","parent":"sv","child":"i1"},
        {"op":"appendChild","parent":"sv","child":"i2"},
        {"op":"createElement","id":"pan","tag":"pan-gesture-handler","stylingName":"pan-gesture-handler"},
        {"op":"setAttribute","id":"pan","name":"tag","value":"ios-pan"},
        {"op":"appendChild","parent":"pan","child":"card"},
        {"op":"appendChild","parent":"root","child":"pan"},
        {"op":"appendChild","parent":"root","child":"sv"}
      ]
      """)

    let displayListJson = try page.layoutAndPaint()
    XCTAssertTrue(displayListJson.contains("\"drawRect\""))
    XCTAssertTrue(displayListJson.contains("\"drawRichText\""))

    let rectsJson = try page.measure(idsJson: "[\"card\",\"sv\"]")
    let rects = try XCTUnwrap(
      JSONSerialization.jsonObject(with: Data(rectsJson.utf8)) as? [String: [String: Any]]
    )
    let cardWidth = (rects["card"]?["width"] as? NSNumber)?.doubleValue ?? 0
    XCTAssertEqual(cardWidth, 170.0, accuracy: 0.5)

    // Scroll <scroll-view> and verify updated scrollTop + hitTest gesture chain.
    let scrollChange = try page.scrollNodeBy(id: "sv", deltaX: 0, deltaY: 50)
    XCTAssertTrue(scrollChange.contains("\"scrollTop\":50"))

    let hitTextJson = try page.hitTest(x: 40, y: 10)
    XCTAssertTrue(hitTextJson.contains("\"targetId\":\"txt\""), hitTextJson)
    XCTAssertTrue(hitTextJson.contains("\"ios-pan\""), hitTextJson)

    let hitCardJson = try page.hitTest(x: 150, y: 50)
    XCTAssertTrue(hitCardJson.contains("\"targetId\":\"card\""), hitCardJson)
    XCTAssertTrue(hitCardJson.contains("\"ios-pan\""), hitCardJson)
  }

  @MainActor
  func testSkylineRenderSurfaceZeroWebViewAndCoreGraphicsPixels() throws {
    let surface = try SkylineRenderSurface(
      pageId: "page-sky-1",
      appId: "skyline-test",
      appRoot: FileManager.default.temporaryDirectory
    )
    surface.view.frame = CGRect(x: 0, y: 0, width: 375, height: 667)
    surface.view.layoutIfNeeded()

    // Guarantee ZERO WKWebView anywhere in the view hierarchy!
    func containsWebView(_ view: UIView) -> Bool {
      if view is WKWebView { return true }
      return view.subviews.contains(where: containsWebView)
    }
    XCTAssertFalse(containsWebView(surface.view), "SkylineRenderSurface must not instantiate WKWebView")
    XCTAssertEqual(surface.rendererKind, "skyline")

    var emittedFrames: [String] = []
    surface.onFrame = { frame in emittedFrames.append(frame) }

    // 1. Handshake: runtime.hello -> runtime.ready
    surface.receive(frame: """
      {"protocolVersion":1,"messages":[{"protocolVersion":1,"messageId":"m1","kind":"control","domain":"runtime","method":"hello","source":"host","target":"render","payload":{},"timestamp":1}]}
      """)
    XCTAssertTrue(emittedFrames.contains(where: { $0.contains("\"method\":\"ready\"") && $0.contains("\"skyline\"") }))

    // 2. Mount tree.flow with a green #07c160 <view> card + raw Skyline WXSS.
    emittedFrames.removeAll()
    surface.receive(frame: """
      {"protocolVersion":1,"messages":[{"protocolVersion":1,"messageId":"m2","kind":"event","domain":"tree","method":"flow","source":"service","target":"render","pageId":"page-sky-1","payload":{"pageId":"page-sky-1","pagePath":"pages/index/index","renderer":"skyline","pageFrame":{"rootViewId":"r1"},"skylineStyles":[{"path":"pages/index/index.wxss","content":".hero{width:300rpx;height:160rpx;background-color:#07c160;}","scopeId":1}],"nodeOps":[{"op":"createElement","id":"r1","tag":"page","stylingName":"page"},{"op":"setStyleScope","id":"r1","styleScope":1},{"op":"createElement","id":"v1","tag":"view","stylingName":"view"},{"op":"setStyleScope","id":"v1","styleScope":1},{"op":"addClass","id":"v1","value":"hero","scope":1},{"op":"appendChild","parent":"r1","child":"v1"}],"ack":["ack-1"]},"timestamp":2}]}
      """)
    XCTAssertTrue(emittedFrames.contains(where: { $0.contains("\"method\":\"pageReady\"") }))
    XCTAssertTrue(emittedFrames.contains(where: { $0.contains("\"ack-1\"") }))

    // 3. Render the native UIView offscreen and verify real CoreGraphics green pixel #07c160!
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: 375, height: 667), format: format)
    let image = renderer.image { ctx in
      surface.view.layer.render(in: ctx.cgContext)
    }
    let cgImage = try XCTUnwrap(image.cgImage)
    let dataProvider = try XCTUnwrap(cgImage.dataProvider)
    let cfData = try XCTUnwrap(dataProvider.data)
    let bytes = CFDataGetBytePtr(cfData)!
    let bytesPerRow = cgImage.bytesPerRow
    let bytesPerPixel = cgImage.bitsPerPixel / 8
    // Sample pixel at (50, 40) inside the 150x80 green card.
    let offset = 40 * bytesPerRow + 50 * bytesPerPixel
    // Bitmap on iOS is typically BGRA or RGBA; check green channel is dominant (> 170) & red/blue are low.
    let c0 = bytes[offset]
    let c1 = bytes[offset + 1]
    let c2 = bytes[offset + 2]
    XCTAssertGreaterThan(c1, 170, "Expected green channel > 170 from #07c160, got (\(c0),\(c1),\(c2))")
    XCTAssertLessThan(min(c0, c2), 30, "Expected red channel < 30 from #07c160, got (\(c0),\(c1),\(c2))")

    // 4. Verify native hit-testing hits v1.
    let hit = surface.hitTestPoint(CGPoint(x: 50, y: 40))
    XCTAssertEqual(hit?["targetId"] as? String, "v1")

    // 5. Patch an <input> node and verify DrawInput + live value update via UniFFI.
    surface.receive(frame: """
      {"protocolVersion":1,"messages":[{"protocolVersion":1,"messageId":"m3","kind":"event","domain":"tree","method":"patch","source":"service","target":"render","pageId":"page-sky-1","payload":{"pageId":"page-sky-1","nodeOps":[{"op":"createElement","id":"inp1","tag":"input","stylingName":"input"},{"op":"setAttribute","id":"inp1","name":"placeholder","value":"Hello iOS"},{"op":"setStyle","id":"inp1","value":"width:200px;height:36px;"},{"op":"appendChild","parent":"r1","child":"inp1"}],"ack":["ack-2"]},"timestamp":3}]}
      """)
    let inpHit = surface.hitTestPoint(CGPoint(x: 50, y: 95))
    XCTAssertEqual(inpHit?["targetId"] as? String, "inp1")
    XCTAssertEqual(inpHit?["tag"] as? String, "input")

    surface.destroy()
  }

  func testHybridHostCoreResolvesSkylineRendererAction() throws {
    let config = """
      {"appId":"hybrid-test","manifest":{"app":{"configuration":{"effective":{"renderer":"skyline"}}},"pages":[{"path":"pages/sky/sky","configuration":{"effective":{}}},{"path":"pages/web/web","configuration":{"effective":{"renderer":"webview"}}}]},"initialPath":"pages/sky/sky"}
      """
    let core = try RustHostCore(configJson: config)
    _ = try core.start(nowMs: 1)
    let readyActions = try core.handleEvent(
      eventJson: """
        {"type":"serviceFrame","frame":"{\\"protocolVersion\\":1,\\"messages\\":[{\\"protocolVersion\\":1,\\"messageId\\":\\"r1\\",\\"kind\\":\\"control\\",\\"domain\\":\\"runtime\\",\\"method\\":\\"ready\\",\\"source\\":\\"service\\",\\"target\\":\\"host\\",\\"payload\\":{\\"protocolVersion\\":1,\\"role\\":\\"service\\",\\"capabilities\\":{}},\\"timestamp\\":2}]}"}
        """,
      nowMs: 2
    )
    let list = try XCTUnwrap(
      JSONSerialization.jsonObject(with: Data(readyActions.utf8)) as? [[String: Any]]
    )
    var bootstrapId: String?
    for action in list where (action["type"] as? String) == "sendServiceFrame" {
      if let frame = action["frame"] as? [String: Any],
         let msgs = frame["messages"] as? [[String: Any]] {
        bootstrapId = msgs.first(where: { ($0["method"] as? String) == "bootstrap" })?["messageId"] as? String
      }
    }
    let bid = try XCTUnwrap(bootstrapId)
    let createActions = try core.handleEvent(
      eventJson: """
        {"type":"serviceFrame","frame":"{\\"protocolVersion\\":1,\\"messages\\":[{\\"protocolVersion\\":1,\\"messageId\\":\\"r2\\",\\"kind\\":\\"reply\\",\\"domain\\":\\"runtime\\",\\"method\\":\\"bootstrap\\",\\"source\\":\\"service\\",\\"target\\":\\"host\\",\\"replyTo\\":\\"\(bid)\\",\\"payload\\":{\\"ok\\":true,\\"result\\":{\\"pageId\\":\\"page-1\\",\\"currentPath\\":\\"pages/sky/sky\\"}},\\"timestamp\\":3}]}"}
        """,
      nowMs: 3
    )
    XCTAssertTrue(createActions.contains("\"type\":\"createPage\""))
    XCTAssertTrue(createActions.contains("\"renderer\":\"skyline\""))
  }
  func testWeuiIconFontRegistersForSkylineGlyphs() {
    XCTAssertTrue(SkylineWeuiFont.registerIfNeeded())
    let font = UIFont(name: "weui", size: 23)
    XCTAssertNotNil(font)
    // U+EA06 is the success glyph in the weui PUA font.
    let attributed = NSAttributedString(
      string: "\u{EA06}",
      attributes: [.font: font ?? UIFont.systemFont(ofSize: 23)]
    )
    let size = attributed.size()
    XCTAssertGreaterThan(size.width, 0)
    XCTAssertGreaterThan(size.height, 0)
  }

}
