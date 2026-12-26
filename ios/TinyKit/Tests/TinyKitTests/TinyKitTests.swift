import UIKit
import WebKit
import XCTest
import tiny_host_core_ffiFFI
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

  func testRustSkylinePageViaPureCAbi() throws {
    XCTAssertEqual(tiny_skyline_abi_version(), TINY_SKYLINE_FFI_ABI_VERSION)
    let winId = tiny_skyline_window_create(375, 667, 2)
    XCTAssertNotEqual(winId, 0)
    defer { _ = tiny_skyline_window_destroy(winId) }

    XCTAssertEqual(tiny_skyline_page_create(winId, 1, 375, 667, 2), TINY_SKYLINE_OK)

    let path = Array("pages/sky/sky.wxss".utf8)
    let css = Array(".card{width:340rpx;height:120rpx;background-color:#07c160;border-radius:16rpx;} .sv{width:200px;height:100px;} .item{height:80px;flex-shrink:0;} .accent{color:#eb2f96;font-weight:700;}".utf8)
    var binPtr: UnsafeMutablePointer<UInt8>?
    var binLen = 0
    XCTAssertEqual(
      path.withUnsafeBufferPointer { pBuf in
        css.withUnsafeBufferPointer { cBuf in
          tiny_skyline_compile_css_bincode(pBuf.baseAddress, pBuf.count, cBuf.baseAddress, cBuf.count, 0, &binPtr, &binLen)
        }
      },
      TINY_SKYLINE_OK
    )
    let compiledPtr = try XCTUnwrap(binPtr)
    defer { tiny_skyline_free_buffer(compiledPtr, binLen) }
    XCTAssertGreaterThan(binLen, 0)

    XCTAssertEqual(
      path.withUnsafeBufferPointer { pBuf in
        tiny_skyline_page_append_bincode_stylesheet(winId, 1, pBuf.baseAddress, pBuf.count, compiledPtr, binLen, 1)
      },
      TINY_SKYLINE_OK
    )

    let opsJson = Array("""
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
      """.utf8)
    XCTAssertEqual(
      opsJson.withUnsafeBufferPointer { buf in
        tiny_skyline_page_apply_ops_json(winId, 1, buf.baseAddress, buf.count)
      },
      TINY_SKYLINE_OK
    )

    let idsJson = Array("[\"card\",\"sv\"]".utf8)
    var rectsPtr: UnsafeMutablePointer<UInt8>?
    var rectsLen = 0
    XCTAssertEqual(
      idsJson.withUnsafeBufferPointer { buf in
        tiny_skyline_page_measure_json(winId, 1, buf.baseAddress, buf.count, &rectsPtr, &rectsLen)
      },
      TINY_SKYLINE_OK
    )
    let rPtr = try XCTUnwrap(rectsPtr)
    defer { tiny_skyline_free_buffer(rPtr, rectsLen) }
    let rects = try XCTUnwrap(
      JSONSerialization.jsonObject(with: Data(bytes: rPtr, count: rectsLen)) as? [String: [String: Any]]
    )
    let cardWidth = (rects["card"]?["width"] as? NSNumber)?.doubleValue ?? 0
    XCTAssertEqual(cardWidth, 170.0, accuracy: 0.5)

    // Scroll <scroll-view> and verify updated scrollTop + hitTest gesture chain.
    let svId = Array("sv".utf8)
    var scrollPtr: UnsafeMutablePointer<UInt8>?
    var scrollLen = 0
    XCTAssertEqual(
      svId.withUnsafeBufferPointer { buf in
        tiny_skyline_page_scroll_node_by_str(winId, 1, buf.baseAddress, buf.count, 0, 50, &scrollPtr, &scrollLen)
      },
      TINY_SKYLINE_OK
    )
    let sPtr = try XCTUnwrap(scrollPtr)
    defer { tiny_skyline_free_buffer(sPtr, scrollLen) }
    let scrollChange = String(decoding: Data(bytes: sPtr, count: scrollLen), as: UTF8.self)
    XCTAssertTrue(scrollChange.contains("\"scrollTop\":50"), scrollChange)

    var hitPtr: UnsafeMutablePointer<UInt8>?
    var hitLen = 0
    XCTAssertEqual(tiny_skyline_page_hit_test_json(winId, 1, 150, 50, &hitPtr, &hitLen), TINY_SKYLINE_OK)
    let hPtr = try XCTUnwrap(hitPtr)
    defer { tiny_skyline_free_buffer(hPtr, hitLen) }
    let hitCardJson = String(decoding: Data(bytes: hPtr, count: hitLen), as: UTF8.self)
    XCTAssertTrue(hitCardJson.contains("\"targetId\":\"card\""), hitCardJson)
    XCTAssertTrue(hitCardJson.contains("\"ios-pan\""), hitCardJson)
  }

  @MainActor
  func testSkylineRenderSurfaceZeroWebViewAndFfiPipeline() throws {
    let surface = try SkylineRenderSurface(
      pageId: "page-sky-1",
      appId: "skyline-test",
      appRoot: FileManager.default.temporaryDirectory
    )
    surface.view.frame = CGRect(x: 0, y: 0, width: 375, height: 667)
    surface.view.layoutIfNeeded()

    func containsWebView(_ view: UIView) -> Bool {
      if view is WKWebView { return true }
      return view.subviews.contains(where: containsWebView)
    }
    XCTAssertFalse(containsWebView(surface.view), "SkylineRenderSurface must not instantiate WKWebView")
    XCTAssertEqual(surface.rendererKind, "skyline")

    var emittedFrames: [String] = []
    surface.onFrame = { frame in emittedFrames.append(frame) }

    surface.receive(frame: """
      {"protocolVersion":1,"messages":[{"protocolVersion":1,"messageId":"m1","kind":"control","domain":"runtime","method":"hello","source":"host","target":"render","payload":{},"timestamp":1}]}
      """)
    XCTAssertTrue(emittedFrames.contains(where: { $0.contains("\"method\":\"ready\"") && $0.contains("\"skyline\"") }))

    emittedFrames.removeAll()
    surface.receive(frame: """
      {"protocolVersion":1,"messages":[{"protocolVersion":1,"messageId":"m2","kind":"event","domain":"tree","method":"flow","source":"service","target":"render","pageId":"page-sky-1","payload":{"pageId":"page-sky-1","pagePath":"pages/index/index","renderer":"skyline","pageFrame":{"rootViewId":"r1"},"skylineStyles":[{"path":"pages/index/index.wxss","content":".hero{width:300rpx;height:160rpx;background-color:#07c160;}","scopeId":1}],"nodeOps":[{"op":"createElement","id":"r1","tag":"page","stylingName":"page"},{"op":"setStyleScope","id":"r1","styleScope":1},{"op":"createElement","id":"v1","tag":"view","stylingName":"view"},{"op":"setStyleScope","id":"v1","styleScope":1},{"op":"addClass","id":"v1","value":"hero","scope":1},{"op":"appendChild","parent":"r1","child":"v1"}],"ack":["ack-1"]},"timestamp":2}]}
      """)
    XCTAssertTrue(emittedFrames.contains(where: { $0.contains("\"method\":\"pageReady\"") }))
    XCTAssertTrue(emittedFrames.contains(where: { $0.contains("\"ack-1\"") }))

    let hit = surface.hitTestPoint(CGPoint(x: 50, y: 40))
    XCTAssertEqual(hit?["targetId"] as? String, "v1")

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

  @MainActor
  func testInteractiveSkylineTapSetDataNavigateAndBackOnSimulator() async throws {
    guard let appRootPath = ProcessInfo.processInfo.environment["TINY_IOS_APP_ROOT"],
          !appRootPath.isEmpty else {
      throw XCTSkip("Set TINY_IOS_APP_ROOT to run live interactive Skyline app tests")
    }
    let appRoot = URL(fileURLWithPath: appRootPath, isDirectory: true)

    // Helper: recursively search inspectTree JSON for a node whose text contains `needle`
    // and return the center point of its rect.
    func findTextCenter(in node: Any, containing needle: String) -> CGPoint? {
      guard let dict = node as? [String: Any] else { return nil }
      if let text = dict["text"] as? String, text.contains(needle),
         let rect = dict["rect"] as? [String: Any],
         let l = (rect["left"] as? NSNumber)?.doubleValue,
         let t = (rect["top"] as? NSNumber)?.doubleValue,
         let w = (rect["width"] as? NSNumber)?.doubleValue,
         let h = (rect["height"] as? NSNumber)?.doubleValue,
         w > 0, h > 0 {
        return CGPoint(x: l + w * 0.5, y: t + h * 0.5)
      }
      if let children = dict["children"] as? [Any] {
        for child in children {
          if let found = findTextCenter(in: child, containing: needle) {
            return found
          }
        }
      }
      return nil
    }

    func dispatchTap(on surface: SkylineRenderSurface, at pt: CGPoint) {
      let payload = Data("{\"x\":\(pt.x),\"y\":\(pt.y),\"id\":1}".utf8)
      surface.session.dispatchNativeEvent(
        windowId: surface.session.windowId,
        numericPageId: 1,
        numericNodeId: 0,
        eventKind: TINY_SKYLINE_EVT_POINTER_DOWN,
        payloadData: payload
      )
      surface.session.dispatchNativeEvent(
        windowId: surface.session.windowId,
        numericPageId: 1,
        numericNodeId: 0,
        eventKind: TINY_SKYLINE_EVT_POINTER_UP,
        payloadData: payload
      )
    }

    // 1. Boot skyline-demo and tap "Tap +1", "Animate", "To WebView" -> back!
    let demoMetaURL = appRoot.appendingPathComponent("apps/skyline-demo/meta.json")
    let demoData = try Data(contentsOf: demoMetaURL)
    let demoInfo = try JSONDecoder().decode(AppInfo.self, from: demoData)
    let demoProgram = TinyProgram(app: demoInfo, appRoot: appRoot)
    let demoView = demoProgram.makeNativeView()
    demoView.frame = CGRect(x: 0, y: 0, width: 375, height: 720)
    demoView.layoutIfNeeded()
    demoProgram.setVisible(true)
    try await Task.sleep(nanoseconds: 1_200_000_000)

    guard let skyRoute = SkylineEnginePool.shared.resolvePageRoute(pageId: "page-1") else {
      XCTFail("skyline-demo page-1 not registered in SkylineEnginePool")
      return
    }
    func inspectTree(windowId: UInt32, pageId: UInt32) -> [String: Any]? {
      var outPtr: UnsafeMutablePointer<UInt8>?
      var outLen = 0
      guard tiny_skyline_page_inspect_tree_json(windowId, pageId, &outPtr, &outLen) == TINY_SKYLINE_OK,
            let ptr = outPtr, outLen > 0 else { return nil }
      defer { tiny_skyline_free_buffer(ptr, outLen) }
      return (try? JSONSerialization.jsonObject(with: Data(bytes: ptr, count: outLen))) as? [String: Any]
    }

    let initialTree = try XCTUnwrap(inspectTree(windowId: skyRoute.windowId, pageId: skyRoute.numericPageId))
    XCTAssertNotNil(findTextCenter(in: initialTree, containing: "Count: 0"), "Initial Count: 0 should exist")
    let tapBtnPt = try XCTUnwrap(findTextCenter(in: initialTree, containing: "Tap +1"), "Tap +1 button should exist")

    // Dispatch REAL tap through tiny_skyline_dispatch_event -> Rust -> Swift -> ServiceEngine -> setData -> Rust!
    let tapPayload = Array("{\"x\":\(tapBtnPt.x),\"y\":\(tapBtnPt.y),\"id\":1}".utf8)
    tapPayload.withUnsafeBufferPointer { buf in
      _ = tiny_skyline_dispatch_event(skyRoute.windowId, skyRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_DOWN, buf.baseAddress, buf.count)
      _ = tiny_skyline_dispatch_event(skyRoute.windowId, skyRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_UP, buf.baseAddress, buf.count)
    }
    try await Task.sleep(nanoseconds: 600_000_000)

    let afterTapTree = try XCTUnwrap(inspectTree(windowId: skyRoute.windowId, pageId: skyRoute.numericPageId))
    XCTAssertNotNil(findTextCenter(in: afterTapTree, containing: "Count: 1"), "Tapping Tap +1 must increment Count: 0 -> Count: 1!")

    // Rapid-tap stress test (regression for off-isolate Dart measure_text crash on fast taps):
    // Fire 20 rapid taps (20ms apart) while hover-class timers, setData patches, and Flutter VSync
    // layout interleave on the real engine.
    for i in 0..<20 {
      let rapidPayload = Array("{\"x\":\(tapBtnPt.x),\"y\":\(tapBtnPt.y),\"id\":\(10 + i)}".utf8)
      rapidPayload.withUnsafeBufferPointer { buf in
        _ = tiny_skyline_dispatch_event(skyRoute.windowId, skyRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_DOWN, buf.baseAddress, buf.count)
        _ = tiny_skyline_dispatch_event(skyRoute.windowId, skyRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_UP, buf.baseAddress, buf.count)
      }
      try await Task.sleep(nanoseconds: 20_000_000)
    }
    try await Task.sleep(nanoseconds: 600_000_000)

    let afterRapidTree = try XCTUnwrap(inspectTree(windowId: skyRoute.windowId, pageId: skyRoute.numericPageId))
    XCTAssertNotNil(findTextCenter(in: afterRapidTree, containing: "Count: 21"), "20 rapid taps on Tap +1 must reach Count: 21 without crashing!")

    // Tap "Animate" button -> Worklet animation runs without crash!
    let animBtnPt = try XCTUnwrap(findTextCenter(in: afterTapTree, containing: "Animate"))
    let animPayload = Array("{\"x\":\(animBtnPt.x),\"y\":\(animBtnPt.y),\"id\":2}".utf8)
    animPayload.withUnsafeBufferPointer { buf in
      _ = tiny_skyline_dispatch_event(skyRoute.windowId, skyRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_DOWN, buf.baseAddress, buf.count)
      _ = tiny_skyline_dispatch_event(skyRoute.windowId, skyRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_UP, buf.baseAddress, buf.count)
    }
    try await Task.sleep(nanoseconds: 500_000_000)

    // Cleanly close demoProgram before booting skyline-wechat-demo.
    demoProgram.close()
    try await Task.sleep(nanoseconds: 300_000_000)

    // 2. Boot skyline-wechat-demo, tap "视图容器" accordion, tap "view" -> page-2 -> back!
    let wechatMetaURL = appRoot.appendingPathComponent("apps/skyline-wechat-demo/meta.json")
    let wechatData = try Data(contentsOf: wechatMetaURL)
    let wechatInfo = try JSONDecoder().decode(AppInfo.self, from: wechatData)
    let wechatProgram = TinyProgram(app: wechatInfo, appRoot: appRoot)
    let wechatView = wechatProgram.makeNativeView()
    wechatView.frame = CGRect(x: 0, y: 0, width: 375, height: 720)
    wechatView.layoutIfNeeded()
    wechatProgram.setVisible(true)
    try await Task.sleep(nanoseconds: 1_500_000_000)

    guard let wcRoute = SkylineEnginePool.shared.resolvePageRoute(pageId: "page-1") else {
      XCTFail("skyline-wechat-demo page-1 not registered")
      return
    }
    let wcTree1 = try XCTUnwrap(inspectTree(windowId: wcRoute.windowId, pageId: wcRoute.numericPageId))
    let viewContainerPt = try XCTUnwrap(findTextCenter(in: wcTree1, containing: "视图容器"), "视图容器 row should exist")
    let expandPayload = Array("{\"x\":\(viewContainerPt.x),\"y\":\(viewContainerPt.y),\"id\":3}".utf8)
    expandPayload.withUnsafeBufferPointer { buf in
      _ = tiny_skyline_dispatch_event(wcRoute.windowId, wcRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_DOWN, buf.baseAddress, buf.count)
      _ = tiny_skyline_dispatch_event(wcRoute.windowId, wcRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_UP, buf.baseAddress, buf.count)
    }
    try await Task.sleep(nanoseconds: 600_000_000)

    let wcTree2 = try XCTUnwrap(inspectTree(windowId: wcRoute.windowId, pageId: wcRoute.numericPageId))
    let viewItemPt = try XCTUnwrap(findTextCenter(in: wcTree2, containing: "view"), "Tapping 视图容器 must expand and expose 'view' link")
    let navPayload = Array("{\"x\":\(viewItemPt.x),\"y\":\(viewItemPt.y),\"id\":4}".utf8)
    navPayload.withUnsafeBufferPointer { buf in
      _ = tiny_skyline_dispatch_event(wcRoute.windowId, wcRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_DOWN, buf.baseAddress, buf.count)
      _ = tiny_skyline_dispatch_event(wcRoute.windowId, wcRoute.numericPageId, 0, TINY_SKYLINE_EVT_POINTER_UP, buf.baseAddress, buf.count)
    }
    try await Task.sleep(nanoseconds: 900_000_000)

    // Page 2 should now be attached to the SAME windowId (`page-2` -> numericPageId 2)!
    let page2Route = SkylineEnginePool.shared.resolvePageRoute(pageId: "page-2")
    XCTAssertNotNil(page2Route, "Tapping 'view' must navigate to page-2 inside Skyline")
    if let p2 = page2Route {
      XCTAssertEqual(p2.windowId, wcRoute.windowId, "Consecutive Skyline pages share one windowId")
      let p2Tree = try XCTUnwrap(inspectTree(windowId: p2.windowId, pageId: p2.numericPageId))
      let p2Json = String(data: try JSONSerialization.data(withJSONObject: p2Tree), encoding: .utf8) ?? ""
      XCTAssertTrue(p2Json.contains("flex-direction"), "Page 2 must contain flex-direction text, got: \(p2Json.prefix(400))")
    }

    // Navigate back -> must cleanly pop page-2 without crashing!
    wechatProgram.back()
    try await Task.sleep(nanoseconds: 500_000_000)
    XCTAssertNil(SkylineEnginePool.shared.resolvePageRoute(pageId: "page-2"), "Back navigation must pop and destroy page-2")

    wechatProgram.close()
    _ = dispatchTap
  }

  func testWeuiIconFontRegistersForSkylineGlyphs() {
    XCTAssertTrue(SkylineWeuiFont.registerIfNeeded())
    let font = UIFont(name: "weui", size: 23)
    XCTAssertNotNil(font)
    let attributed = NSAttributedString(
      string: "\u{EA06}",
      attributes: [.font: font ?? UIFont.systemFont(ofSize: 23)]
    )
    let size = attributed.size()
    XCTAssertGreaterThan(size.width, 0)
    XCTAssertGreaterThan(size.height, 0)
  }
}
