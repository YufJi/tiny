# TinyKit

可嵌入的 iOS 小程序宿主，以 Swift Package 形式提供。`ios/TinyHost` 是它的示例 App：
Launcher、应用清单和 smoke 凭据留在示例里，可复用的 service/render 运行时、原生宿主 API
和 SwiftUI chrome 在 TinyKit。

## 包结构

```text
ios/TinyKit/
  Package.swift
  Sources/
    TinyKit/
      TinyProgram.swift           # 一个程序的生命周期、视图容器和状态订阅
      TinyProgramView.swift       # 默认 SwiftUI 导航栏、胶囊、tabBar、加载/错误覆盖层
      HostCoreRuntime.swift       # UniFFI HostCore ↔ JSCore service ↔ 每页 WKWebView
      ServiceEngine.swift         # 单线程 JavaScriptCore service
      NativeRenderSurface.swift   # 每页一个 WKWebView render surface
      NativeKeyboardHost.swift / NativePickerController.swift / NativeSameLayer.swift
      TinySchemeHandler.swift     # tinyapp:// 资源服务
      HostModels.swift            # AppInfo、UIState、SystemInfo、HostDebug
      TinyRuntimeAssets.swift     # Bundle.module 中的 service/render 运行时资源
      TinyKitDiagnostics.swift    # 模拟器 smoke 钩子
      HostCoreGenerated/          # 生成的 UniFFI Swift 绑定（构建产物）
      Resources/Runtime/          # 生成的 service-engine.js 和 www/render.html（构建产物）
    tiny_host_core_ffiFFI/
      include/tiny_host_core_ffiFFI.h  # 生成的 C 头（构建产物）
  Tests/TinyKitTests/                  # SwiftPM 测试
  Vendor/
    TinyHostCoreFFI.xcframework        # 模拟器 + 真机 Rust XCFramework（构建产物）
  VERSION
  ```

`HostCoreGenerated/`、`tiny_host_core_ffiFFI/include/*.h` 和
`Resources/Runtime/`、`Vendor/TinyHostCoreFFI.xcframework` 由 `pnpm ios:assets` /
`pnpm ios:host-core` 生成，不提交。直接打开示例 Xcode 工程前需要先生成这些文件。

## 使用

程序运行时资源随包分发；宿主只需要提供编译后的 app 数据目录：

```text
<appRoot>/
  apps.json
  apps/<id>/app-data.json
  apps/<id>/meta.json
  apps/<id>/assets/...
```

```swift
import SwiftUI
import TinyKit

struct MyMiniProgramPage: View {
  @StateObject private var program: TinyProgram

  init(app: AppInfo, appRoot: URL) {
    _program = StateObject(wrappedValue: TinyProgram(app: app, appRoot: appRoot))
  }

  var body: some View {
    TinyProgramView(program: program) {
      // 用户选择“关闭当前小程序”
    }
  }
}
```

`TinyProgramView` 包含默认 chrome 和原生 input/textarea 接管。需要自行绘制 chrome 时，
可以只使用 `program.makeNativeView()`，并订阅 `program.uiState`、
`program.systemInfo` 和 `program.loading` / `program.errorMessage`。

`TinyProgram` 的主要入口：

```swift
let program = TinyProgram(app: app, appRoot: generatedRoot)

program.makeNativeView()
program.uiState            // HostUIState?
program.systemInfo         // HostSystemInfo
program.back()
program.switchTab(index)
program.setVisible(false)
program.close()
```

## HostCore 链接

UniFFI 的 Swift 绑定和 C 头由 TinyKit 编译。Rust HostCore 会同时构建模拟器
（`aarch64-apple-ios-sim`）和真机（`aarch64-apple-ios`）静态库，用 `xcodebuild` 打包为
`Vendor/TinyHostCoreFFI.xcframework`，并在 `Package.swift` 中作为 binary target 声明。
`TinyHost` 不再配置 `LIBRARY_SEARCH_PATHS` 或 `OTHER_LDFLAGS`，只依赖 Swift Package。

## 独立分发

源码仓库不提交生成物，但本地发布包是自包含的：

```bash
pnpm release:tinykit
```

产物在 `.cache/release-packages/`：

```text
tinykit-0.1.0/TinyKit/   # 可直接作为本地 Swift Package 添加
tinykit-0.1.0.zip        # 包含 TinyKit/ 顶层目录
tinykit-0.1.0.zip.sha256
```

归档包含生成的 FFI Swift/C 绑定、service/render 运行时资源、HostCore XCFramework、
`Package.swift` 和测试；消费方不需要 monorepo、pnpm 或 Rust 工具链。版本号来自
`VERSION`。

## 生成与验证

源码仓库中构建 XCFramework 需要 Rust targets `aarch64-apple-ios` 和
`aarch64-apple-ios-sim`；解压发布包的使用方不需要 Rust 工具链。

```bash
pnpm ios:assets          # 生成 FFI 绑定、TinyKit 运行时资源、fixture app 数据
pnpm ios:host-core       # 只生成 FFI 绑定、模拟器/真机静态库和 XCFramework
pnpm ios:tinykit:test    # 在 iOS Simulator 上运行 TinyKit 的 SwiftPM 测试
pnpm ios:sim             # 构建 TinyHost 并在模拟器运行全部 fixture smoke
node ios/scripts/test-tinykit.mjs --package .cache/release-packages/tinykit-0.1.0/TinyKit
```

在 Xcode 中打开 `ios/TinyHost.xcodeproj` 时，工程已经引用本地 package
`../TinyKit`；`TinyHost/` 只保留示例 Launcher、应用注册表和少量 smoke 接线。
