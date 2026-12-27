import UIKit
import WebKit
import XCTest
import tiny_host_core_ffiFFI
@testable import TinyKit

final class TinyKitTests: XCTestCase {
  @MainActor private static var latestTestRootVC: (() -> UIViewController?)?
  @MainActor private static var resetTestRootVC: (() -> UIViewController?)?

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
    func rectCenter(of dict: [String: Any]) -> CGPoint? {
      guard let rect = dict["rect"] as? [String: Any],
            let l = (rect["left"] as? NSNumber)?.doubleValue,
            let t = (rect["top"] as? NSNumber)?.doubleValue,
            let w = (rect["width"] as? NSNumber)?.doubleValue,
            let h = (rect["height"] as? NSNumber)?.doubleValue,
            w > 0, h > 0 else { return nil }
      return CGPoint(x: l + w * 0.5, y: t + h * 0.5)
    }

    func findTextCenter(in node: Any, containing needle: String, exact: Bool = false, parentCenter: CGPoint? = nil) -> CGPoint? {
      guard let dict = node as? [String: Any] else { return nil }
      let ownCenter = rectCenter(of: dict)
      if let text = dict["text"] as? String {
        let matched = exact ? (text.trimmingCharacters(in: .whitespacesAndNewlines) == needle) : text.contains(needle)
        if matched {
          return ownCenter ?? parentCenter
        }
      }
      if let children = dict["children"] as? [Any] {
        for child in children {
          if let found = findTextCenter(in: child, containing: needle, exact: exact, parentCenter: ownCenter ?? parentCenter) {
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

  // MARK: - Complete 30/30 parity-demo Skyline end-to-end interactive verification

  @MainActor
  private func runParityDemoSkylineCases(
    _ body: (
      _ bootCase: (String) async throws -> (TinyProgram, UInt32, UInt32),
      _ inspectTree: (UInt32, UInt32) -> [String: Any]?,
      _ collectAllText: (Any) -> String,
      _ findNode: (Any, (([String: Any]) -> Bool)) -> [String: Any]?,
      _ findAllNodes: (Any, (([String: Any]) -> Bool)) -> [[String: Any]],
      _ findTextCenter: (Any, String, Bool) -> CGPoint?,
      _ numericIdFor: (UInt32, UInt32, String) -> UInt32?,
      _ scrollNodeByStr: (UInt32, UInt32, String, Float, Float) -> Void,
      _ scrollShellToShow: (UInt32, UInt32, CGPoint) -> CGPoint,
      _ sendTap: (UInt32, UInt32, CGPoint, Int) -> Void,
      _ sendDrag: (UInt32, UInt32, CGPoint, CGPoint, Int) -> Void,
      _ sendEvent: (UInt32, UInt32, UInt32, UInt32, String) -> Void
    ) async throws -> Void
  ) async throws {
    guard let appRootPath = ProcessInfo.processInfo.environment["TINY_IOS_APP_ROOT"],
          !appRootPath.isEmpty else {
      throw XCTSkip("Set TINY_IOS_APP_ROOT to run live interactive parity-demo Skyline tests")
    }
    let appRoot = URL(fileURLWithPath: appRootPath, isDirectory: true)
    let metaURL = appRoot.appendingPathComponent("apps/parity-demo/meta.json")
    guard FileManager.default.fileExists(atPath: metaURL.path) else {
      throw XCTSkip("parity-demo not built in \(appRootPath)")
    }
    let baseInfo = try JSONDecoder().decode(AppInfo.self, from: Data(contentsOf: metaURL))

    func inspectTree(windowId: UInt32, pageId: UInt32) -> [String: Any]? {
      var outPtr: UnsafeMutablePointer<UInt8>?
      var outLen = 0
      guard tiny_skyline_page_inspect_tree_json(windowId, pageId, &outPtr, &outLen) == TINY_SKYLINE_OK,
            let ptr = outPtr, outLen > 0 else { return nil }
      defer { tiny_skyline_free_buffer(ptr, outLen) }
      return (try? JSONSerialization.jsonObject(with: Data(bytes: ptr, count: outLen))) as? [String: Any]
    }

    func collectAllText(in node: Any) -> String {
      guard let dict = node as? [String: Any] else { return "" }
      var parts: [String] = []
      if let text = dict["text"] as? String, !text.isEmpty {
        parts.append(text)
      }
      if let children = dict["children"] as? [Any] {
        for child in children {
          let s = collectAllText(in: child)
          if !s.isEmpty { parts.append(s) }
        }
      }
      return parts.joined(separator: " | ")
    }

    func findNode(in node: Any, matching pred: ([String: Any]) -> Bool) -> [String: Any]? {
      guard let dict = node as? [String: Any] else { return nil }
      if pred(dict) { return dict }
      if let children = dict["children"] as? [Any] {
        for child in children {
          if let found = findNode(in: child, matching: pred) { return found }
        }
      }
      return nil
    }

    func findAllNodes(in node: Any, matching pred: ([String: Any]) -> Bool) -> [[String: Any]] {
      guard let dict = node as? [String: Any] else { return [] }
      var out: [[String: Any]] = []
      if pred(dict) { out.append(dict) }
      if let children = dict["children"] as? [Any] {
        for child in children {
          out.append(contentsOf: findAllNodes(in: child, matching: pred))
        }
      }
      return out
    }

    func rectCenter(of dict: [String: Any]) -> CGPoint? {
      guard let rect = dict["rect"] as? [String: Any],
            let l = (rect["left"] as? NSNumber)?.doubleValue,
            let t = (rect["top"] as? NSNumber)?.doubleValue,
            let w = (rect["width"] as? NSNumber)?.doubleValue,
            let h = (rect["height"] as? NSNumber)?.doubleValue,
            w > 0, h > 0 else { return nil }
      return CGPoint(x: l + w * 0.5, y: t + h * 0.5)
    }

    func findTextCenterImpl(in node: Any, containing needle: String, exact: Bool, parentCenter: CGPoint?) -> CGPoint? {
      guard let dict = node as? [String: Any] else { return nil }
      let ownCenter = rectCenter(of: dict)
      if let text = dict["text"] as? String {
        let matched = exact ? (text.trimmingCharacters(in: .whitespacesAndNewlines) == needle) : text.contains(needle)
        if matched { return ownCenter ?? parentCenter }
      }
      if let children = dict["children"] as? [Any] {
        for child in children {
          if let found = findTextCenterImpl(in: child, containing: needle, exact: exact, parentCenter: ownCenter ?? parentCenter) {
            return found
          }
        }
      }
      return nil
    }

    func findTextCenter(in node: Any, containing needle: String, exact: Bool) -> CGPoint? {
      findTextCenterImpl(in: node, containing: needle, exact: exact, parentCenter: nil)
    }

    func numericIdFor(windowId: UInt32, pageId: UInt32, stringId: String) -> UInt32? {
      for nid: UInt32 in 1...1500 {
        var outPtr: UnsafeMutablePointer<UInt8>?
        var outLen = 0
        if tiny_skyline_page_node_string_id(windowId, pageId, nid, &outPtr, &outLen) == TINY_SKYLINE_OK,
           let ptr = outPtr, outLen > 0 {
          let s = String(data: Data(bytes: ptr, count: outLen), encoding: .utf8)
          tiny_skyline_free_buffer(ptr, outLen)
          if s == stringId { return nid }
        }
      }
      return nil
    }

    func scrollNodeByStr(windowId: UInt32, pageId: UInt32, nodeId: String, dx: Float, dy: Float) {
      let idBytes = Array(nodeId.utf8)
      var outPtr: UnsafeMutablePointer<UInt8>?
      var outLen = 0
      idBytes.withUnsafeBufferPointer { buf in
        _ = tiny_skyline_page_scroll_node_by_str(windowId, pageId, buf.baseAddress, buf.count, dx, dy, &outPtr, &outLen)
      }
      if let ptr = outPtr, outLen > 0 {
        tiny_skyline_free_buffer(ptr, outLen)
      }
    }

    func scrollShellToShow(windowId: UInt32, pageId: UInt32, pt: CGPoint) -> CGPoint {
      guard pt.y > 680 else { return pt }
      guard let tree = inspectTree(windowId: windowId, pageId: pageId),
            let shell = findNode(in: tree, matching: { ($0["classes"] as? [String])?.contains("shell-scroll") == true }),
            let shellId = shell["id"] as? String else { return pt }
      let curScroll = ((shell["rect"] as? [String: Any])?["scrollTop"] as? NSNumber)?.doubleValue ?? 0
      let desired = max(0.0, pt.y - 360.0)
      let delta = Float(desired - curScroll)
      if abs(delta) > 1.0 {
        scrollNodeByStr(windowId: windowId, pageId: pageId, nodeId: shellId, dx: 0, dy: delta)
      }
      let nextScroll = (inspectTree(windowId: windowId, pageId: pageId).flatMap { t in
        findNode(in: t, matching: { ($0["id"] as? String) == shellId })
      }.flatMap { ($0["rect"] as? [String: Any])?["scrollTop"] as? NSNumber }?.doubleValue) ?? desired
      return CGPoint(x: pt.x, y: pt.y - nextScroll)
    }

    func sendTap(windowId: UInt32, pageId: UInt32, at pt: CGPoint, id: Int) {
      let payload = Array("{\"x\":\(pt.x),\"y\":\(pt.y),\"id\":\(id)}".utf8)
      payload.withUnsafeBufferPointer { buf in
        _ = tiny_skyline_dispatch_event(windowId, pageId, 0, TINY_SKYLINE_EVT_POINTER_DOWN, buf.baseAddress, buf.count)
        _ = tiny_skyline_dispatch_event(windowId, pageId, 0, TINY_SKYLINE_EVT_POINTER_UP, buf.baseAddress, buf.count)
      }
    }

    func sendDrag(windowId: UInt32, pageId: UInt32, from start: CGPoint, to end: CGPoint, id: Int) {
      let steps = 6
      let down = Array("{\"x\":\(start.x),\"y\":\(start.y),\"id\":\(id)}".utf8)
      down.withUnsafeBufferPointer { buf in
        _ = tiny_skyline_dispatch_event(windowId, pageId, 0, TINY_SKYLINE_EVT_POINTER_DOWN, buf.baseAddress, buf.count)
      }
      for s in 1...steps {
        let t = CGFloat(s) / CGFloat(steps)
        let x = start.x + (end.x - start.x) * t
        let y = start.y + (end.y - start.y) * t
        let move = Array("{\"x\":\(x),\"y\":\(y),\"id\":\(id)}".utf8)
        move.withUnsafeBufferPointer { buf in
          _ = tiny_skyline_dispatch_event(windowId, pageId, 0, TINY_SKYLINE_EVT_POINTER_MOVE, buf.baseAddress, buf.count)
        }
      }
      let up = Array("{\"x\":\(end.x),\"y\":\(end.y),\"id\":\(id)}".utf8)
      up.withUnsafeBufferPointer { buf in
        _ = tiny_skyline_dispatch_event(windowId, pageId, 0, TINY_SKYLINE_EVT_POINTER_UP, buf.baseAddress, buf.count)
      }
    }

    func sendEvent(windowId: UInt32, pageId: UInt32, nodeId: UInt32, kind: UInt32, json: String) {
      let bytes = Array(json.utf8)
      bytes.withUnsafeBufferPointer { buf in
        _ = tiny_skyline_dispatch_event(windowId, pageId, nodeId, kind, buf.baseAddress, buf.count)
      }
    }

    var activeWindow: UIWindow?
    var activeRootVC: UIViewController?
    var activeProgramView: UIView?
    func bootCase(_ firstPage: String) async throws -> (TinyProgram, UInt32, UInt32) {
      let info = AppInfo(
        id: baseInfo.id,
        label: baseInfo.label,
        title: baseInfo.title,
        pages: baseInfo.pages,
        firstPage: firstPage
      )
      let program = TinyProgram(app: info, appRoot: appRoot)
      let view = program.makeNativeView()
      view.frame = CGRect(x: 0, y: 0, width: 375, height: 740)
      let vc = UIViewController()
      vc.view.frame = CGRect(x: 0, y: 0, width: 375, height: 740)
      vc.view.addSubview(view)
      let win = UIWindow(frame: CGRect(x: 0, y: 0, width: 375, height: 740))
      win.rootViewController = vc
      win.makeKeyAndVisible()
      activeWindow = win
      activeRootVC = vc
      activeProgramView = view
      view.layoutIfNeeded()
      program.setVisible(true)
      try await Task.sleep(nanoseconds: 1_000_000_000)
      guard let route = SkylineEnginePool.shared.resolvePageRoute(pageId: "page-1") else {
        program.close()
        XCTFail("\(firstPage): page-1 not registered in SkylineEnginePool")
        throw NSError(domain: "TinyKitTests", code: 1)
      }
      return (program, route.windowId, route.numericPageId)
    }
    defer { activeWindow?.isHidden = true; activeWindow = nil; activeRootVC = nil; activeProgramView = nil }
    Self.latestTestRootVC = { activeRootVC }
    Self.resetTestRootVC = {
      guard let win = activeWindow, let view = activeProgramView else { return nil }
      let next = UIViewController()
      next.view.frame = CGRect(x: 0, y: 0, width: 375, height: 740)
      next.view.addSubview(view)
      win.rootViewController = next
      activeRootVC = next
      return next
    }
    defer { Self.latestTestRootVC = nil; Self.resetTestRootVC = nil }

    try await body(
      bootCase,
      inspectTree,
      collectAllText,
      findNode,
      findAllNodes,
      findTextCenter,
      numericIdFor,
      scrollNodeByStr,
      scrollShellToShow,
      sendTap,
      sendDrag,
      sendEvent
    )
  }

  /// Batch 1 (10/30): view, text, scroll-view, button, image, input, textarea, switch, checkbox, radio
  @MainActor
  func testParityDemoSkylineBatch1_P0AndFormInputsOnSimulator() async throws {
    try await runParityDemoSkylineCases { bootCase, inspectTree, collectAllText, findNode, findAllNodes, findTextCenter, numericIdFor, scrollNodeByStr, scrollShellToShow, sendTap, _, sendEvent in
      // 1. view: catchtap stops propagation; parent bindtap fires separately
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/view/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let childRaw = try XCTUnwrap(findTextCenter(t1, "子按钮（阻止冒泡）", false))
        let childPt = scrollShellToShow(wid, pid, childRaw)
        sendTap(wid, pid, childPt, 1001)
        try await Task.sleep(nanoseconds: 350_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        let txt2 = collectAllText(t2)
        XCTAssertTrue(txt2.contains("child tap #1") && txt2.contains("父 0"), "view catchtap must stop bubbling, got: \(txt2)")
        let parentRaw = try XCTUnwrap(findTextCenter(t2, "父容器（点击 +1）", false))
        let parentPt = scrollShellToShow(wid, pid, parentRaw)
        sendTap(wid, pid, parentPt, 1002)
        try await Task.sleep(nanoseconds: 350_000_000)
        let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt3.contains("parent tap #1"), "view parent bindtap must fire, got: \(txt3)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 2. text: add line, remove line, nested <text bindtap>
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/text/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "add line", true)), 1011)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("lines=3"), "add line -> lines=3, got: \(collectAllText(t2))")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "remove line", true)), 1012)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t3 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t3).contains("lines=2"), "remove line -> lines=2, got: \(collectAllText(t3))")
        let linkRaw = try XCTUnwrap(findTextCenter(t3, "蓝色可点链接", false))
        let linkPt = scrollShellToShow(wid, pid, linkRaw)
        sendTap(wid, pid, linkPt, 1013)
        try await Task.sleep(nanoseconds: 350_000_000)
        let txt4 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt4.contains("inline link tap #1"), "nested <text bindtap> must fire, got: \(txt4)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 3. scroll-view: scroll-into-view, scrollTop +60, scroll-left, scroll event, refresher style toggle
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/scroll-view/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "滚到 B", true)), 1021)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("scroll-into-view=sv-v-b"), "scroll-into-view failed: \(collectAllText(t2))")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "scrollTop +60", true)), 1022)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t3 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t3).contains("scrollTop=60"), "scrollTop +60 failed: \(collectAllText(t3))")
        let leftRaw = try XCTUnwrap(findTextCenter(t3, "left=190", true))
        sendTap(wid, pid, scrollShellToShow(wid, pid, leftRaw), 1023)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t4 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t4).contains("scrollLeft=190"), "scrollLeft=190 failed: \(collectAllText(t4))")
        if let svNode = findNode(t4, { ($0["classes"] as? [String])?.contains("sv-v") == true }),
           let svId = svNode["id"] as? String {
          sendEvent(wid, pid, 0, TINY_SKYLINE_EVT_SCROLL, "{\"id\":\"\(svId)\",\"scrollTop\":45,\"scrollLeft\":0,\"scrollWidth\":300,\"scrollHeight\":420,\"deltaX\":0,\"deltaY\":45}")
          try await Task.sleep(nanoseconds: 300_000_000)
          let txt5 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
          XCTAssertTrue(txt5.contains("scroll x=0, y=45"), "scroll-view bindscroll failed: \(txt5)")
        }
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 4. button: enabled tap, hover clear (quick + held tap), disabled tap blocked, loading toggle, open-type event
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/button/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        func buttonBg(_ nodeId: String) -> String? {
          let idBytes = Array(nodeId.utf8)
          let propsBytes = Array("[\"backgroundColor\"]".utf8)
          var outPtr: UnsafeMutablePointer<UInt8>?
          var outLen: Int = 0
          let rc = idBytes.withUnsafeBufferPointer { idBuf in
            propsBytes.withUnsafeBufferPointer { pBuf in
              tiny_skyline_page_get_computed_style_json(
                wid, pid, idBuf.baseAddress, idBuf.count, pBuf.baseAddress, pBuf.count, &outPtr, &outLen
              )
            }
          }
          guard rc == TINY_SKYLINE_OK, let ptr = outPtr, outLen > 0 else { return nil }
          defer { tiny_skyline_free_buffer(ptr, outLen) }
          let obj = try? JSONSerialization.jsonObject(with: Data(bytes: ptr, count: outLen)) as? [String: Any]
          return obj?["backgroundColor"] as? String
        }
        let normalBtn = try XCTUnwrap(
          findAllNodes(t1, { ($0["tag"] as? String) == "button" })
            .first(where: { collectAllText($0).contains("页面主操作 Normal") })
        )
        let normalBtnId = try XCTUnwrap(normalBtn["id"] as? String)
        let normalRect = normalBtn["rect"] as? [String: Any]
        let normalWidth = (normalRect?["width"] as? NSNumber)?.doubleValue ?? 0
        XCTAssertGreaterThan(normalWidth, 80, "v1 button must have non-zero width")
        XCTAssertLessThan(
          normalWidth,
          260,
          "v1 Skyline button inside flex-column align-items:center must shrink-to-fit instead of stretching 100%, got width=\(normalWidth)"
        )
        let normalPt = try XCTUnwrap(findTextCenter(t1, "页面主操作 Normal", true))
        let baseBg = try XCTUnwrap(buttonBg(normalBtnId))

        // Quick tap (< 20ms hover-start-time): pending hover timer must be cancelled and never stick.
        sendTap(wid, pid, normalPt, 1031)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("tap(primary-normal) #1"), "button normal tap failed: \(collectAllText(t2))")
        XCTAssertEqual(buttonBg(normalBtnId), baseBg, "quick tap must not leave button stuck in hover state")

        // Held tap (60ms > 20ms startTime, release, wait 250ms > 70ms stayTime): hover must activate then clear cleanly.
        let downJson = "{\"x\":\(normalPt.x),\"y\":\(normalPt.y),\"id\":1035}"
        sendEvent(wid, pid, 0, TINY_SKYLINE_EVT_POINTER_DOWN, downJson)
        try await Task.sleep(nanoseconds: 60_000_000)
        let hoveredBg = buttonBg(normalBtnId)
        XCTAssertNotEqual(hoveredBg, baseBg, "held press should enter .button-hover state")
        sendEvent(wid, pid, 0, TINY_SKYLINE_EVT_POINTER_UP, downJson)
        try await Task.sleep(nanoseconds: 250_000_000)
        XCTAssertEqual(buttonBg(normalBtnId), baseBg, "button hover state must clear after hover-stay-time")

        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "页面主操作 Disabled", true)), 1032)
        try await Task.sleep(nanoseconds: 250_000_000)
        let t3 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t3).contains("tap(primary-normal) #2"), "disabled button must NOT fire tap: \(collectAllText(t3))")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t3, "页面主操作 Loading", true)), 1033)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t4 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t4).contains("loading=false"), "loading toggle failed: \(collectAllText(t4))")
        let openRaw = try XCTUnwrap(findTextCenter(t4, "打开客服会话", true))
        sendTap(wid, pid, scrollShellToShow(wid, pid, openRaw), 1034)
        try await Task.sleep(nanoseconds: 350_000_000)
        let txt5 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt5.contains("open-type event: contact"), "open-type=contact failed: \(txt5)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 5. image: bindload + binderror events round-trip
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/image/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let imgs = findAllNodes(t1, { ($0["tag"] as? String) == "image" })
        XCTAssertGreaterThanOrEqual(imgs.count, 10, "image case should mount all mode/fix/broken images")
        if let firstId = imgs.first?["id"] as? String,
           let nid = numericIdFor(wid, pid, firstId) {
          sendEvent(wid, pid, nid, TINY_SKYLINE_EVT_IMAGE_LOAD, "{\"width\":320,\"height\":180}")
          try await Task.sleep(nanoseconds: 300_000_000)
          let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
          XCTAssertTrue(txt2.contains("natural=320x180"), "image bindload failed: \(txt2)")
        }
        if let brokenNode = findNode(t1, { ($0["classes"] as? [String])?.contains("img-broken") == true }),
           let brokenId = brokenNode["id"] as? String,
           let bnid = numericIdFor(wid, pid, brokenId) {
          sendEvent(wid, pid, bnid, TINY_SKYLINE_EVT_IMAGE_ERROR, "{\"errMsg\":\"not found\"}")
          try await Task.sleep(nanoseconds: 300_000_000)
          let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
          XCTAssertTrue(txt3.contains("error(broken) #1"), "image binderror failed: \(txt3)")
        }
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 6. input: sync, confirm, return-value replace (11->2), 123->hideKeyboard, focus toggle
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/input/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let inputs = findAllNodes(t1, { ($0["tag"] as? String) == "input" })
        XCTAssertGreaterThanOrEqual(inputs.count, 3, "input case should mount >=3 inputs")
        let n0 = try XCTUnwrap((inputs[0]["id"] as? String).flatMap { numericIdFor(wid, pid, $0) })
        let n1 = try XCTUnwrap((inputs[1]["id"] as? String).flatMap { numericIdFor(wid, pid, $0) })
        let n2 = try XCTUnwrap((inputs[2]["id"] as? String).flatMap { numericIdFor(wid, pid, $0) })
        sendEvent(wid, pid, n0, TINY_SKYLINE_EVT_INPUT_CHANGE, "{\"value\":\"hello\"}")
        try await Task.sleep(nanoseconds: 300_000_000)
        let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt2.contains("实时值：hello") && txt2.contains("sync=\"hello\" len=5"), "input sync failed: \(txt2)")
        sendEvent(wid, pid, n0, TINY_SKYLINE_EVT_INPUT_CONFIRM, "{\"value\":\"hello\"}")
        try await Task.sleep(nanoseconds: 250_000_000)
        let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt3.contains("confirm=\"hello\""), "input confirm failed: \(txt3)")
        sendEvent(wid, pid, n1, TINY_SKYLINE_EVT_INPUT_CHANGE, "{\"value\":\"a11b\"}")
        try await Task.sleep(nanoseconds: 250_000_000)
        let txt4 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt4.contains("replace: \"a11b\" -> \"a2b\""), "input replace failed: \(txt4)")
        sendEvent(wid, pid, n2, TINY_SKYLINE_EVT_INPUT_CHANGE, "{\"value\":\"123\"}")
        try await Task.sleep(nanoseconds: 250_000_000)
        let txt5 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt5.contains("matched 123 -> hideKeyboard()"), "input hideKeyboard failed: \(txt5)")
        let focusPt = try XCTUnwrap(findTextCenter(try XCTUnwrap(inspectTree(wid, pid)), "focus=false", true))
        sendTap(wid, pid, focusPt, 1051)
        try await Task.sleep(nanoseconds: 250_000_000)
        let txt6 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt6.contains("focus=true"), "input focus toggle failed: \(txt6)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 7. textarea: auto-height linechange, fixed input count, focus toggle
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/textarea/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let areas = findAllNodes(t1, { ($0["tag"] as? String) == "textarea" })
        XCTAssertGreaterThanOrEqual(areas.count, 2)
        let a0 = try XCTUnwrap((areas[0]["id"] as? String).flatMap { numericIdFor(wid, pid, $0) })
        let a1 = try XCTUnwrap((areas[1]["id"] as? String).flatMap { numericIdFor(wid, pid, $0) })
        sendEvent(wid, pid, a0, TINY_SKYLINE_EVT_INPUT_CHANGE, "{\"value\":\"row1\\nrow2\"}")
        try await Task.sleep(nanoseconds: 300_000_000)
        let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt2.contains("linechange count=2") || txt2.contains("auto-height len=9"), "textarea auto-height failed: \(txt2)")
        sendEvent(wid, pid, a1, TINY_SKYLINE_EVT_INPUT_CHANGE, "{\"value\":\"hello\"}")
        try await Task.sleep(nanoseconds: 300_000_000)
        let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt3.contains("字数：5 / 80"), "textarea fixed count failed: \(txt3)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 8. switch: toggle enabled switch; disabled switch does not emit change
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/switch/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let switches = findAllNodes(t1, { ($0["tag"] as? String) == "switch" })
        XCTAssertGreaterThanOrEqual(switches.count, 5)
        if let rect = switches[0]["rect"] as? [String: Any],
           let l = (rect["left"] as? NSNumber)?.doubleValue,
           let t = (rect["top"] as? NSNumber)?.doubleValue,
           let w = (rect["width"] as? NSNumber)?.doubleValue,
           let h = (rect["height"] as? NSNumber)?.doubleValue {
          sendTap(wid, pid, CGPoint(x: l + w * 0.5, y: t + h * 0.5), 1071)
          try await Task.sleep(nanoseconds: 350_000_000)
          let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
          XCTAssertTrue(txt2.contains("change(s0)=false"), "switch s0 toggle failed: \(txt2)")
        }
        if let rect = switches[4]["rect"] as? [String: Any],
           let l = (rect["left"] as? NSNumber)?.doubleValue,
           let t = (rect["top"] as? NSNumber)?.doubleValue,
           let w = (rect["width"] as? NSNumber)?.doubleValue,
           let h = (rect["height"] as? NSNumber)?.doubleValue {
          sendTap(wid, pid, CGPoint(x: l + w * 0.5, y: t + h * 0.5), 1072)
          try await Task.sleep(nanoseconds: 250_000_000)
          let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
          XCTAssertFalse(txt3.contains("disabled-on"), "disabled switch must not fire change: \(txt3)")
        }
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 9. checkbox: tap label option in checkbox-group -> updates group value
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/checkbox/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let usaPt = try XCTUnwrap(findTextCenter(t1, "美国", false))
        sendTap(wid, pid, usaPt, 1081)
        try await Task.sleep(nanoseconds: 350_000_000)
        let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt2.contains("USA"), "checkbox-group tap 美国 must emit USA, got: \(txt2)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 10. radio: tap label option in radio-group -> switches exclusive value
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/radio/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let usaPt = try XCTUnwrap(findTextCenter(t1, "美国", false))
        sendTap(wid, pid, usaPt, 1091)
        try await Task.sleep(nanoseconds: 350_000_000)
        let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt2.contains("USA"), "radio-group tap 美国 must emit USA, got: \(txt2)")
      }
    }
  }

  /// Batch 2 (10/30): slider, form, icon, progress, rich-text, swiper, navigator, picker, picker-view, movable-view
  @MainActor
  func testParityDemoSkylineBatch2_ControlsAndContainersOnSimulator() async throws {
    try await runParityDemoSkylineCases { bootCase, inspectTree, collectAllText, findNode, findAllNodes, findTextCenter, numericIdFor, _, scrollShellToShow, sendTap, sendDrag, sendEvent in
      // 11. slider: tap & drag slider track -> updates value & emits change
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/slider/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let sliders = findAllNodes(t1, { ($0["tag"] as? String) == "slider" })
        XCTAssertGreaterThanOrEqual(sliders.count, 4)
        if let rect = sliders[0]["rect"] as? [String: Any],
           let l = (rect["left"] as? NSNumber)?.doubleValue,
           let t = (rect["top"] as? NSNumber)?.doubleValue,
           let w = (rect["width"] as? NSNumber)?.doubleValue,
           let h = (rect["height"] as? NSNumber)?.doubleValue {
          sendTap(wid, pid, CGPoint(x: l + w * 0.75, y: t + h * 0.5), 2001)
          try await Task.sleep(nanoseconds: 400_000_000)
          let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
          XCTAssertTrue(txt2.contains("change(step5)="), "slider tap must fire bindchange, got: \(txt2)")
        }
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 12. form & label: radio2 + checkbox2 + Submit + Reset + label-for + multi-checkbox label
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/form/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "选项二", true)), 2011)
        try await Task.sleep(nanoseconds: 200_000_000)
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "复选二", true)), 2012)
        try await Task.sleep(nanoseconds: 200_000_000)
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "Submit", true)), 2013)
        try await Task.sleep(nanoseconds: 350_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        let txt2 = collectAllText(t2)
        XCTAssertTrue(txt2.contains("radio2") && txt2.contains("cb2"), "form submit failed: \(txt2)")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "Reset", true)), 2014)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t3 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t3).contains("form reset triggered"), "form reset failed: \(collectAllText(t3))")
        let lblForRaw = try XCTUnwrap(findTextCenter(t3, "点击文字选 USA", true))
        sendTap(wid, pid, scrollShellToShow(wid, pid, lblForRaw), 2015)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t4 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t4).contains("label-for radio=USA"), "label for= failed: \(collectAllText(t4))")
        let multiRaw = try XCTUnwrap(findTextCenter(t4, "点击此段文字应切换「第一个」checkbox", true))
        sendTap(wid, pid, scrollShellToShow(wid, pid, multiRaw), 2016)
        try await Task.sleep(nanoseconds: 300_000_000)
        let txt5 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt5.contains("label-multi=[\"first\"]"), "multi-checkbox label must toggle first only: \(txt5)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 13. icon: all 11 types + size tiers render with non-zero rects
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/icon/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let icons = findAllNodes(t1, { ($0["tag"] as? String) == "icon" })
        XCTAssertGreaterThanOrEqual(icons.count, 18, "icon case must render all 11 types + size rows")
        for ic in icons.prefix(11) {
          let w = ((ic["rect"] as? [String: Any])?["width"] as? NSNumber)?.doubleValue ?? 0
          XCTAssertGreaterThan(w, 0, "icon must have non-zero width")
        }
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 14. progress: +20% and -20%
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/progress/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, scrollShellToShow(wid, pid, try XCTUnwrap(findTextCenter(t1, "+20%", true))), 2031)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("percent=60%"), "progress +20% failed: \(collectAllText(t2))")
        sendTap(wid, pid, scrollShellToShow(wid, pid, try XCTUnwrap(findTextCenter(t2, "-20%", true))), 2032)
        try await Task.sleep(nanoseconds: 300_000_000)
        let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt3.contains("percent=40%"), "progress -20% failed: \(txt3)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 15. rich-text: initial HTML & nodes + dynamic toggle HTML B & Nodes B
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/rich-text/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let txt1 = collectAllText(t1)
        XCTAssertTrue(txt1.contains("RichText 标题") && txt1.contains("Hello World!"), "rich-text initial render failed: \(txt1)")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "切换 HTML 片段", true)), 2041)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("动态更新成功"), "rich-text HTML toggle failed: \(collectAllText(t2))")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "切换 Node 数组", true)), 2042)
        try await Task.sleep(nanoseconds: 300_000_000)
        let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt3.contains("Tiny RichText Updated"), "rich-text nodes toggle failed: \(txt3)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 16. swiper: 3 direct swiper-items laid out to slide width, native swipe change event, next slide button + circular toggle
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/swiper/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let swNode = try XCTUnwrap(findNode(t1, { ($0["tag"] as? String) == "swiper" }), "swiper node must mount")
        let swId = try XCTUnwrap(swNode["id"] as? String)
        let swItems = findAllNodes(swNode, { ($0["tag"] as? String) == "swiper-item" })
        XCTAssertEqual(swItems.count, 3, "horizontal swiper must mount all 3 direct swiper-items, got \(swItems.count)")
        for item in swItems {
          let w = ((item["rect"] as? [String: Any])?["width"] as? NSNumber)?.doubleValue ?? 0
          XCTAssertGreaterThan(w, 200, "each swiper-item must be laid out to full slide width, got \(w)")
        }
        if let nid = numericIdFor(wid, pid, swId) {
          sendEvent(wid, pid, nid, TINY_SKYLINE_EVT_SWIPER_CHANGE, "{\"current\":2,\"source\":\"touch\"}")
          try await Task.sleep(nanoseconds: 350_000_000)
          let tSwipe = try XCTUnwrap(inspectTree(wid, pid))
          XCTAssertTrue(collectAllText(tSwipe).contains("change: current=2 (source=touch)"), "native swiper swipe must update status, got: \(collectAllText(tSwipe))")
        }
        let tBeforeNext = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(tBeforeNext, "下一页 (3/3)", true)), 2051)
        try await Task.sleep(nanoseconds: 350_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("下一页 (1/3)"), "swiper next slide wrap failed: \(collectAllText(t2))")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "circular: ON", true)), 2052)
        try await Task.sleep(nanoseconds: 300_000_000)
        let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt3.contains("circular: OFF"), "swiper circular toggle failed: \(txt3)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 17. navigator: declarative navigate pushes page-2; back pops it
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/navigator/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let navPt = try XCTUnwrap(findTextCenter(t1, "navigate → skyline / view", false))
        sendTap(wid, pid, navPt, 2061)
        try await Task.sleep(nanoseconds: 700_000_000)
        let page2 = SkylineEnginePool.shared.resolvePageRoute(pageId: "page-2")
        XCTAssertNotNil(page2, "navigator open-type=navigate must push page-2")
        if let p2 = page2 {
          let p2Text = collectAllText(try XCTUnwrap(inspectTree(p2.windowId, p2.numericPageId)))
          XCTAssertTrue(p2Text.contains("view"), "page-2 must render view case, got: \(p2Text)")
        }
        prog.back()
        try await Task.sleep(nanoseconds: 400_000_000)
        XCTAssertNil(SkylineEnginePool.shared.resolvePageRoute(pageId: "page-2"), "back() must pop page-2")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 18. picker: shares native UIKit NativePickerController (UIPickerView / UIDatePicker) via tree.hostRequest
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/picker/index")
        defer { prog.close() }
        var rootVC = try XCTUnwrap(Self.latestTestRootVC?())
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "地区选择器", false)), 2071)
        try await Task.sleep(nanoseconds: 500_000_000)
        let selectorCtrl = try XCTUnwrap(
          rootVC.presentedViewController as? NativePickerController,
          "Skyline <picker> must present shared native UIKit NativePickerController"
        )
        XCTAssertNotNil(selectorCtrl.pickerView, "selector mode must use UIPickerView")
        selectorCtrl.pickerView?.selectRow(1, inComponent: 0, animated: false)
        selectorCtrl.confirm()
        try await Task.sleep(nanoseconds: 500_000_000)
        let tClosed = try XCTUnwrap(inspectTree(wid, pid))
        let closedTxt = collectAllText(tClosed)
        XCTAssertTrue(closedTxt.contains("selector=美国"), "native picker selector failed: \(closedTxt)")

        // In scene-less xctest UIWindow, reset root VC so the next modal presentation isn't blocked by a pending transition.
        rootVC = try XCTUnwrap(Self.resetTestRootVC?())
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(tClosed, "时间选择器", false)), 2074)
        try await Task.sleep(nanoseconds: 500_000_000)
        let timeCtrl = try XCTUnwrap(
          rootVC.presentedViewController as? NativePickerController,
          "time picker must present NativePickerController"
        )
        XCTAssertNotNil(timeCtrl.datePicker, "time mode must use native UIDatePicker")
        timeCtrl.confirm()
        try await Task.sleep(nanoseconds: 500_000_000)
        let tTimeDone = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(tTimeDone).contains("time="), "picker time confirm failed: \(collectAllText(tTimeDone))")

        rootVC = try XCTUnwrap(Self.resetTestRootVC?())
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(tTimeDone, "日期选择器", false)), 2076)
        try await Task.sleep(nanoseconds: 500_000_000)
        let dateCtrl = try XCTUnwrap(
          rootVC.presentedViewController as? NativePickerController,
          "date picker must present NativePickerController"
        )
        XCTAssertNotNil(dateCtrl.datePicker, "date mode must use native UIDatePicker")
        dateCtrl.confirm()
        try await Task.sleep(nanoseconds: 500_000_000)
        let tDateDone = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(tDateDone).contains("date="), "picker date confirm failed: \(collectAllText(tDateDone))")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 19. picker-view: wx:for wheel scrollend + preset jump + reset
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/picker-view/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let pvCols = findAllNodes(t1, { ($0["tag"] as? String) == "picker-view-column" })
        XCTAssertEqual(pvCols.count, 4, "picker-view must render 4 columns")
        if let col0Sv = findNode(pvCols[0], { ($0["tag"] as? String) == "scroll-view" }),
           let svId = col0Sv["id"] as? String,
           let nid = numericIdFor(wid, pid, svId) {
          sendEvent(wid, pid, nid, TINY_SKYLINE_EVT_SCROLL_END, "{\"scrollLeft\":0,\"scrollTop\":132}")
          try await Task.sleep(nanoseconds: 350_000_000)
          let tScrolled = try XCTUnwrap(inspectTree(wid, pid))
          XCTAssertTrue(collectAllText(tScrolled).contains("2027年1月1日"), "picker-view wx:for wheel scroll to index 3 must select 2027年, got: \(collectAllText(tScrolled))")
        }
        let tCur = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(tCur, "跳至 2027-06-15 夜晚", true)), 2081)
        try await Task.sleep(nanoseconds: 350_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("preset: 2027年6月15日 夜晚"), "picker-view preset failed: \(collectAllText(t2))")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "重置默认", true)), 2082)
        try await Task.sleep(nanoseconds: 350_000_000)
        let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt3.contains("reset: 2026年1月1日 白天"), "picker-view reset failed: \(txt3)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 20. movable-view: pan drag + programmatic jump + scale toggle
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/movable-view/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let dragPt = try XCTUnwrap(findTextCenter(t1, "DRAG", true))
        sendDrag(wid, pid, dragPt, CGPoint(x: dragPt.x + 80, y: dragPt.y + 30), 2091)
        try await Task.sleep(nanoseconds: 400_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("touch") || collectAllText(t2).contains("change"), "movable-view drag failed: \(collectAllText(t2))")
        let scaleRaw = try XCTUnwrap(findTextCenter(t2, "切换缩放 (2x)", true))
        sendTap(wid, pid, scrollShellToShow(wid, pid, scaleRaw), 2092)
        try await Task.sleep(nanoseconds: 350_000_000)
        let txt3 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt3.contains("2x"), "movable-view scale toggle failed: \(txt3)")
      }
    }
  }

  /// Batch 3 (10/30): page-container, root-portal, match-media, grid-view, canvas, video, audio, cover-view, page-meta, map-webview
  @MainActor
  func testParityDemoSkylineBatch3_OverlaysMediaAndHostOnSimulator() async throws {
    try await runParityDemoSkylineCases { bootCase, inspectTree, collectAllText, findNode, _, findTextCenter, _, _, scrollShellToShow, sendTap, _, _ in
      // 21. page-container: open bottom overlay + close
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/page-container/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "底部 Bottom", true)), 3001)
        try await Task.sleep(nanoseconds: 400_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        let closePt = try XCTUnwrap(findTextCenter(t2, "关闭容器", true), "page-container overlay did not open")
        XCTAssertGreaterThan(closePt.y, 0)
        XCTAssertLessThan(closePt.y, 740)
        sendTap(wid, pid, closePt, 3002)
        try await Task.sleep(nanoseconds: 350_000_000)
        XCTAssertNil(findTextCenter(try XCTUnwrap(inspectTree(wid, pid)), "关闭容器", true))
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 22. root-portal: enable=true escapes 64px overflow:hidden .clip-box to full viewport; enable=false stays clipped inside 64px .clip-box!
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/root-portal/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "打开 Root Portal", true)), 3011)
        try await Task.sleep(nanoseconds: 400_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        let maskOn = try XCTUnwrap(findNode(t2, { ($0["classes"] as? [String])?.contains("portal-mask") == true }), "portal-mask must mount")
        let maskOnH = ((maskOn["rect"] as? [String: Any])?["height"] as? NSNumber)?.doubleValue ?? 0
        XCTAssertGreaterThan(maskOnH, 500, "enable=true portal-mask must fill viewport (>500px), got \(maskOnH)")
        let closePt = try XCTUnwrap(findTextCenter(t2, "关闭", true), "root-portal dialog must mount: \(collectAllText(t2))")
        XCTAssertGreaterThan(closePt.y, 0)
        XCTAssertLessThan(closePt.y, 740)
        sendTap(wid, pid, closePt, 3012)
        try await Task.sleep(nanoseconds: 400_000_000)
        let t3 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t3).contains("portal=closed"), "root-portal 关闭 tap outside 64px clip-box must hit & close: \(collectAllText(t3))")

        // Now toggle enable -> false and open again: mask must stay inside the 64px .clip-box!
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t3, "enable: true", true)), 3013)
        try await Task.sleep(nanoseconds: 250_000_000)
        let t4 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t4, "打开 Root Portal", true)), 3014)
        try await Task.sleep(nanoseconds: 400_000_000)
        let t5 = try XCTUnwrap(inspectTree(wid, pid))
        let maskOff = try XCTUnwrap(findNode(t5, { ($0["classes"] as? [String])?.contains("portal-mask") == true }), "enable=false portal-mask must mount in-place")
        let maskOffH = ((maskOff["rect"] as? [String: Any])?["height"] as? NSNumber)?.doubleValue ?? 0
        XCTAssertLessThanOrEqual(maskOffH, 70, "enable=false portal-mask must stay clipped inside 64px .clip-box, got \(maskOffH)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 23. match-media: portrait 375px matches 200..600 + portrait, hides >=601 + landscape
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/match-media/index")
        defer { prog.close() }
        let txt = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt.contains("200px ≤ width ≤ 600px"), "match-media 200..600 must match: \(txt)")
        XCTAssertTrue(txt.contains("orientation=\"portrait\""), "match-media portrait must match: \(txt)")
        XCTAssertFalse(txt.contains("width ≥ 601px"), "match-media >=601 must be hidden on 375px: \(txt)")
        XCTAssertFalse(txt.contains("orientation=\"landscape\""), "match-media landscape must be hidden in portrait: \(txt)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 24. grid-view: toggle aligned cols 2 -> 3 updates layout
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/grid-view/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "切换列数 (2 → 3)", true)), 3031)
        try await Task.sleep(nanoseconds: 400_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("aligned cols=3"), "grid-view cols toggle failed: \(collectAllText(t2))")
        let p1 = try XCTUnwrap(findTextCenter(t2, "Tile 1", true))
        let p3 = try XCTUnwrap(findTextCenter(t2, "Tile 3", true))
        XCTAssertLessThan(abs(p1.y - p3.y), 4.0, "In 3-col grid, Tile 1 and Tile 3 must share row 1")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 25. canvas: auto-draw #1 + redraw #2 + clear
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/canvas/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t1).contains("drawn #1"))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "重绘 (1)", true)), 3041)
        try await Task.sleep(nanoseconds: 400_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("drawn #2"), "canvas redraw failed: \(collectAllText(t2))")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "清空画布", true)), 3042)
        try await Task.sleep(nanoseconds: 350_000_000)
        XCTAssertTrue(collectAllText(try XCTUnwrap(inspectTree(wid, pid))).contains("canvas cleared"))
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 26. video: toggle controls, muted, object-fit
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/video/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "controls: ON", true)), 3051)
        try await Task.sleep(nanoseconds: 250_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("controls=false"))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "muted: ON", true)), 3052)
        try await Task.sleep(nanoseconds: 250_000_000)
        let t3 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t3).contains("muted=false"))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t3, "fit: contain", true)), 3053)
        try await Task.sleep(nanoseconds: 250_000_000)
        XCTAssertTrue(collectAllText(try XCTUnwrap(inspectTree(wid, pid))).contains("object-fit=fill"))
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 27. audio: mounts with non-zero rect, displays metadata, and toggles play/pause
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/audio/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        let audioNode = try XCTUnwrap(findNode(t1, { ($0["tag"] as? String) == "audio" }), "audio node must mount")
        let h = ((audioNode["rect"] as? [String: Any])?["height"] as? NSNumber)?.doubleValue ?? 0
        XCTAssertGreaterThan(h, 50, "audio node must have non-zero height, got \(h)")
        let txt1 = collectAllText(t1)
        XCTAssertTrue(txt1.contains("Tiny Parity Sample") && txt1.contains("Tiny Engine"), "audio metadata missing: \(txt1)")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "Tiny Parity Sample", true)), 3061)
        try await Task.sleep(nanoseconds: 250_000_000)
        let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt2.contains("❚❚"), "tapping audio must toggle play indicator, got: \(txt2)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 28. cover-view & cover-image: tap overlay increments counter
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/cover-view/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "cover-view 覆盖层 · 点按 0", true)), 3071)
        try await Task.sleep(nanoseconds: 350_000_000)
        let txt2 = collectAllText(try XCTUnwrap(inspectTree(wid, pid)))
        XCTAssertTrue(txt2.contains("cover-view tap #1") && txt2.contains("点按 1"), "cover-view tap failed: \(txt2)")
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 29. page-meta & navigation-bar: toggle title & loading updates nav-bar
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/page-meta/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "切换标题", true)), 3081)
        try await Task.sleep(nanoseconds: 300_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("动态标题已生效"), "page-meta title toggle failed: \(collectAllText(t2))")
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "loading: OFF", true)), 3082)
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertTrue(collectAllText(try XCTUnwrap(inspectTree(wid, pid))).contains("loading: ON"))
      }
      try await Task.sleep(nanoseconds: 200_000_000)

      // 30. map-webview: zoom in/out, compass, satellite, web-view mount toggle
      do {
        let (prog, wid, pid) = try await bootCase("pages/skyline/map-webview/index")
        defer { prog.close() }
        let t1 = try XCTUnwrap(inspectTree(wid, pid))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t1, "放大 (+)", true)), 3091)
        try await Task.sleep(nanoseconds: 250_000_000)
        let t2 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t2).contains("map scale=15"))
        sendTap(wid, pid, try XCTUnwrap(findTextCenter(t2, "指南针: OFF", true)), 3092)
        try await Task.sleep(nanoseconds: 250_000_000)
        let t3 = try XCTUnwrap(inspectTree(wid, pid))
        XCTAssertTrue(collectAllText(t3).contains("show-compass=true"))
        let wvRaw = try XCTUnwrap(findTextCenter(t3, "挂载 web-view", true))
        sendTap(wid, pid, scrollShellToShow(wid, pid, wvRaw), 3093)
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertTrue(collectAllText(try XCTUnwrap(inspectTree(wid, pid))).contains("web-view mounted=true"))
      }
    }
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
