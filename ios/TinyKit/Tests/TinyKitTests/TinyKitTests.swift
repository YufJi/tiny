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
}
