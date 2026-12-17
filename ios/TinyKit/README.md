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
  ```

`HostCoreGenerated/`、`tiny_host_core_ffiFFI/include/*.h` 和
`Resources/Runtime/` 由 `pnpm ios:assets` / `pnpm ios:host-core` 生成，不提交。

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

UniFFI 的 Swift 绑定和 C 头由 TinyKit 编译；生成的 Rust 静态库当前仍由宿主 Xcode target
链接。`TinyHost` target 使用这些设置：

```text
LIBRARY_SEARCH_PATHS[sdk=iphonesimulator*] = $(PROJECT_DIR)/Vendor/sim
LIBRARY_SEARCH_PATHS[sdk=iphoneos*]        = $(PROJECT_DIR)/Vendor/device
OTHER_LDFLAGS                              = -ltiny_host_core_ffi
```

后续可以把模拟器和真机静态库打成 XCFramework，作为 package 的 binary target 一起分发。

## 生成与验证

```bash
pnpm ios:assets          # 生成 FFI 绑定、TinyKit 运行时资源、fixture app 数据
pnpm ios:host-core       # 只生成 FFI 绑定和静态库
pnpm ios:sim             # 构建 TinyHost 并在模拟器运行全部 fixture smoke
```

在 Xcode 中打开 `ios/TinyHost.xcodeproj` 时，工程已经引用本地 package
`../TinyKit`；`TinyHost/` 只保留示例 Launcher、应用注册表和少量 smoke 接线。
