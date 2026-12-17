import SwiftUI
import TinyKit

@main
struct TinyHostApp: App {
  init() {
    let smoke = TinyKitDiagnostics.hostCoreSmoke()
    HostDebug.log("hostcore smoke \(smoke)")
    HostDebug.writeResult(smoke, name: "host-core-smoke.json")
  }

  var body: some Scene {
    WindowGroup {
      LauncherView()
        .preferredColorScheme(.light)
    }
  }
}
