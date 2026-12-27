# @tiny-devkit/devtool-desktop

Tiny 桌面端开发者工具（[ADR-0036](../../docs/adr/0036-skyline-render-object-and-ffi.md) Phase 4），同时支持 **WebView 渲染** 与 **Skyline 原生级渲染**。

## 架构

```text
Electron Main Process (src/main/index.ts)
├─ CompilerService (内嵌 @tiny-devkit/cli 编译 + 文件 watch 热重载)
├─ WebViewPageManager (WebView 页面 -> 独立 Electron WebContentsView)
└─ BrowserWindow (复用 apps/devtool React 面板 + @tiny-devkit/devtool-simulator 设备壳)
      ├─ Preload (src/preload/index.ts): 沙盒安全 contextBridge + SharedMemory 帧读取
      └─ Renderer (src/renderer/):
            ├─ DesktopHybridRuntimePort (实现 SimulatorRuntimePort，按页切换渲染面)
            └─ SkylineWebGLSurface (WebGL texImage2D 合成 + Pointer/Wheel + 1×1 IME shim + DomHighLighter)

Electron UtilityProcess (src/utility/skyline-worker.ts)
├─ 小程序 Service 线程 (@tiny-devkit/runtime + @tiny-devkit/components-skyline)
├─ UI 线程 Worklet JS 评估器 (node:vm 隔离上下文)
└─ native/desktop-skyline-embedder (官方 flutter_embedder.h Headless Flutter + Rust skyline-core)
      └─ 离屏光栅化 -> 双缓冲 TSFM SharedMemory 文件 -> 通知 Renderer 拉取上屏
```

## 构建与测试

```bash
# 1. 编译桌面端 Skyline 原生嵌入器
cargo build --manifest-path native/Cargo.toml -p tiny-desktop-skyline-embedder --release

# 2. 编译并测试桌面端 TypeScript 模块
pnpm --filter @tiny-devkit/devtool-desktop build
pnpm --filter @tiny-devkit/devtool-desktop test

# 3. 启动 Electron 桌面端（需已安装 electron 及上游 libflutter_engine）
TINY_FLUTTER_ENGINE_LIB=/path/to/libflutter_engine.dylib \
TINY_FLUTTER_ASSETS=/path/to/flutter_assets \
pnpm --filter @tiny-devkit/devtool-desktop start
```
