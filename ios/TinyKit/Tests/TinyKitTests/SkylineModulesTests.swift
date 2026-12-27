import CoreGraphics
import Foundation
import UIKit
import XCTest
import tiny_host_core_ffiFFI
@testable import TinyKit

@MainActor
private final class MockSkylinePageGateway: SkylinePageCommandGateway {
  let windowId: UInt32 = 1
  let numericPageId: UInt32 = 1

  var hoverConfigs: [String: [String: Any]] = [:]
  var hoverTransitions: [(nodeId: String, active: Bool)] = []
  var hitTestResult: [String: Any]?
  var stringIds: [UInt32: String] = [:]
  var appliedOpsJson: [String] = []
  var lastViewport: (Float, Float, Float)?

  func setFeatureFlags(json: String) {}
  func clearStyleSheets() {}
  func appendBincodeStylesheet(path: String, data: Data, scopeId: UInt32) {}
  func appendSourceStylesheet(path: String, content: String, scopeId: UInt32) {}
  func setViewport(width: Float, height: Float, scale: Float) {
    lastViewport = (width, height, scale)
  }
  func applyOps(json: String) { appliedOpsJson.append(json) }
  func playAnimation(json: String) {}
  func clearAnimation(json: String) {}
  func setTextureId(nodeId: String, textureId: Int64) {}
  func setInputFocused(numericNodeId: UInt32) {}
  func setHoverActive(nodeId: String, active: Bool) {
    hoverTransitions.append((nodeId, active))
  }
  func hoverConfig(for nodeId: String) -> [String: Any]? { hoverConfigs[nodeId] }
  func hitTest(point: CGPoint) -> [String: Any]? { hitTestResult }
  func measure(ids: [String]) -> [String: Any] { ["count": ids.count] }
  func inspectTree() -> Any? { ["id": "root"] }
  func nodeStringId(for numericNodeId: UInt32) -> String? { stringIds[numericNodeId] }
}

final class SkylineModulesTests: XCTestCase {
  func testCanvasStyleParserParsesFontSizesAndColors() {
    XCTAssertEqual(SkylineCanvasStyleParser.parseFontSize("bold 18.5px PingFang SC"), 18.5)
    XCTAssertEqual(SkylineCanvasStyleParser.parseFontSize("sans-serif"), 14.0)

    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
    SkylineCanvasStyleParser.parseColor("#07c160").getRed(&r, green: &g, blue: &b, alpha: &a)
    XCTAssertEqual(r, 7.0 / 255.0, accuracy: 0.01)
    XCTAssertEqual(g, 193.0 / 255.0, accuracy: 0.01)
    XCTAssertEqual(b, 96.0 / 255.0, accuracy: 0.01)
    XCTAssertEqual(a, 1.0, accuracy: 0.01)

    SkylineCanvasStyleParser.parseColor("rgba(255, 0, 128, 0.5)").getRed(&r, green: &g, blue: &b, alpha: &a)
    XCTAssertEqual(r, 1.0, accuracy: 0.01)
    XCTAssertEqual(g, 0.0, accuracy: 0.01)
    XCTAssertEqual(b, 128.0 / 255.0, accuracy: 0.01)
    XCTAssertEqual(a, 0.5, accuracy: 0.01)
  }

  @MainActor
  func testHoverControllerHonorsZeroDelayAndStopPropagation() {
    let gw = MockSkylinePageGateway()
    gw.hoverConfigs["child"] = [
      "classes": ["btn-hover"],
      "startTime": 0,
      "stayTime": 0,
      "stopPropagation": true,
    ]
    gw.hoverConfigs["parent"] = [
      "classes": ["parent-hover"],
      "startTime": 0,
      "stayTime": 0,
      "stopPropagation": false,
    ]
    var touchActive = true
    let hover = SkylineHoverController(gateway: gw, isTouchActive: { touchActive })

    hover.startHover(path: ["child", "parent"])
    XCTAssertEqual(gw.hoverTransitions.count, 1)
    XCTAssertEqual(gw.hoverTransitions.first?.nodeId, "child")
    XCTAssertEqual(gw.hoverTransitions.first?.active, true)

    touchActive = false
    hover.endHover()
    XCTAssertEqual(gw.hoverTransitions.count, 2)
    XCTAssertEqual(gw.hoverTransitions.last?.nodeId, "child")
    XCTAssertEqual(gw.hoverTransitions.last?.active, false)
    hover.dispose()
  }

  @MainActor
  func testTouchGestureControllerEmitsTapAndPanLifecycle() {
    let gw = MockSkylinePageGateway()
    gw.hitTestResult = [
      "targetId": "btn-1",
      "path": ["btn-1"],
      "gestures": [
        ["id": "g-pan", "kind": "pan", "tag": "card"],
        ["id": "g-tap", "kind": "tap", "tag": "tap"],
      ],
    ]
    var pointers: [String] = []
    var gestureStates: [(String, Int)] = []

    let ctrl = SkylineTouchGestureController(
      gateway: gw,
      emitPointer: { name, _, _, _ in pointers.append(name) },
      emitGesture: { nodeId, state, _, _, _, _, _, _, _ in gestureStates.append((nodeId, state)) }
    )

    // Tap flow
    ctrl.handleTouchBegan(point: CGPoint(x: 20, y: 20), touchId: 1)
    ctrl.handleTouchEnded(point: CGPoint(x: 21, y: 20), touchId: 1)
    XCTAssertEqual(pointers, ["touchstart", "touchend", "tap"])
    XCTAssertEqual(gestureStates.map(\.0), ["g-tap", "g-tap", "g-tap"])
    XCTAssertEqual(gestureStates.map(\.1), [1, 2, 3])

    // Drag/Pan flow
    pointers.removeAll()
    gestureStates.removeAll()
    ctrl.handleTouchBegan(point: CGPoint(x: 20, y: 20), touchId: 2)
    ctrl.handleTouchMoved(point: CGPoint(x: 40, y: 20), touchId: 2)
    ctrl.handleTouchEnded(point: CGPoint(x: 50, y: 20), touchId: 2)
    XCTAssertEqual(pointers, ["touchstart", "touchmove", "touchend"])
    XCTAssertEqual(gestureStates.map(\.0), ["g-pan", "g-pan", "g-pan"])
    XCTAssertEqual(gestureStates.map(\.1), [1, 2, 3])
    ctrl.dispose()
  }

  @MainActor
  func testNativeEventTranslatorDecodesBinarySliverAndNavigateBack() {
    let gw = MockSkylinePageGateway()
    gw.stringIds[42] = "list-1"
    let codec = SkylineBridgeCodec(pageId: "page-1")
    var emittedFrames: [String] = []
    codec.onFrame = { emittedFrames.append($0) }

    let touch = SkylineTouchGestureController(
      gateway: gw,
      emitPointer: { _, _, _, _ in },
      emitGesture: { _, _, _, _, _, _, _, _, _ in }
    )
    let translator = SkylineNativeEventTranslator(
      pageId: "page-1",
      gateway: gw,
      codec: codec,
      touchController: touch
    )

    var navigatedBack = false
    translator.onRequestNavigateBack = { navigatedBack = true }
    translator.translate(
      windowId: 1,
      numericNodeId: 0,
      eventKind: TINY_SKYLINE_EVT_NAVIGATE_BACK,
      payloadData: Data()
    )
    XCTAssertTrue(navigatedBack)

    var idx = UInt32(7).littleEndian
    let rawIndex = Data(bytes: &idx, count: 4)
    translator.translate(
      windowId: 1,
      numericNodeId: 42,
      eventKind: TINY_SKYLINE_EVT_SLIVER_MOUNT,
      payloadData: rawIndex
    )
    XCTAssertEqual(emittedFrames.count, 1)
    XCTAssertTrue(emittedFrames[0].contains("\"slivermount\""))
    XCTAssertTrue(emittedFrames[0].contains("\"index\":7"))
    touch.dispose()
  }

  func testWorkletJSCoreEngineEvaluatesMapperAndEventClosure() {
    let engine = SkylineWorkletJSCoreEngine()
    defer { engine.dispose() }

    let styleOut = engine.evaluate(
      hash: 1001,
      code: "function() { return { opacity: this._closure.sv.value }; }",
      closureJson: "{\"sv\":{\"__tinySharedId\":1,\"value\":0.5}}"
    )
    XCTAssertEqual(styleOut, "{\"opacity\":0.5}")

    let evtOut = engine.evaluate(
      hash: 1002,
      code: "function(evt) { this._closure.sv.value = evt.scrollTop; }",
      closureJson: "{\"event\":{\"scrollTop\":48},\"closure\":{\"sv\":{\"__tinySharedId\":1,\"value\":0}}}"
    )
    XCTAssertEqual(evtOut, "{\"sharedUpdates\":{\"1\":48}}")
  }

  @MainActor
  func testPageContainerViewIsolatesDefaultAndCustomNavLayout() {
    let defaultContent = UIView()
    let defaultContainer = TinyPageContainerView(
      contentView: defaultContent,
      safeAreaTop: 59,
      nav: NavState(custom: false, backgroundColor: "#ffffff", textStyle: "black"),
      title: "Home",
      canBack: false,
      onBack: {}
    )
    defaultContainer.frame = CGRect(x: 0, y: 0, width: 430, height: 932)
    defaultContainer.layoutIfNeeded()
    XCTAssertEqual(defaultContent.frame, CGRect(x: 0, y: 103, width: 430, height: 829))

    let customContent = UIView()
    let customContainer = TinyPageContainerView(
      contentView: customContent,
      safeAreaTop: 59,
      nav: NavState(custom: true, backgroundColor: "#ffffff", textStyle: "black"),
      title: "Skyline",
      canBack: true,
      onBack: {}
    )
    customContainer.frame = CGRect(x: 0, y: 0, width: 430, height: 932)
    customContainer.layoutIfNeeded()
    XCTAssertEqual(customContent.frame, CGRect(x: 0, y: 0, width: 430, height: 932))
    // Default container stays untouched at y=103 even alongside a custom page.
    XCTAssertEqual(defaultContent.frame.origin.y, 103)
  }
}
