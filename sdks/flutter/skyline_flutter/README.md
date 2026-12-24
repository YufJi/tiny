# skyline_flutter — Tiny Skyline 的跨端 Flutter 渲染层

本目录是 **平台无关** 的 Dart/Flutter 渲染层（`sdks/flutter/`），不再是 iOS 的一部分。
iOS 只是第一个宿主：`ios/TinyKit` 的 `SkylineRenderSurface` 嵌入一个 `FlutterEngine`，以
`skylineLiveMain` 启动这个模块。Android（以及其它 Flutter 嵌入宿主）复用同一份模块。

## 文件

- `lib/skyline_display_list_painter.dart` — 把 Rust skyline-core 的 DisplayList JSON 画进
  Flutter Canvas/Impeller：drawRect/border/radius/gradient/boxShadow/clip/transform/opacity/
  drawText/drawRichText/drawImage/drawInput/drawNativeSlot。
- `lib/skyline_live.dart` — `SkylineLiveApp` / `SkylineLiveDisplayListPage`：按 Scene JSON 建页面，
  基础 DisplayList 走 `CustomPaint`，scroll-view 走 `SkylineFlutterSliverView`
  （vertical/horizontal `CustomScrollView` + `SliverList`，支持嵌套、gap/leading padding、scale 1.0），
  负责鼠标/touch pointer 转发、scroll offset 回写、图片加载。
- `lib/main.dart` — Dart entrypoint `skylineLiveMain`（宿主 FlutterEngine 用这个 entrypoint 启动）。
  `main()` 只是 `flutter build ios-framework` 需要的默认入口别名。
- `test/widget_test.dart` — DisplayList 绘制、Sliver 竖直/水平拖动与 pointer 转发测试。

## 宿主协议

MethodChannel: **`tiny.skyline.live`**

Dart → 宿主：

| 方法 | 参数 | 说明 |
| --- | --- | --- |
| `ready` | — | 首帧后调用；宿主随后推第一帧 scene |
| `loadImage` | `src: String` | 返回图片 bytes（`Uint8List` / `FlutterStandardTypedData`）；本地或 http(s) 均可 |
| `scrollTo` | `{id, left?, top?}` | 调用 Rust `SkylinePage.scrollNodeTo(id, scrollLeft, scrollTop)`（触发 bindscroll/scrolltoupper/lower） |
| `pointerDown/Move/Up/Cancel` | `{x, y, id}` | 转给 Skyline 触摸/手势仲裁；`Move` 时宿主不应再执行原生 scroll（由 Flutter Scrollable 负责） |
| `tapAt` | `{x, y}` | 验证钩子用（模拟一次 tap） |

宿主 → Dart：

| 方法 | 参数 | 说明 |
| --- | --- | --- |
| `updateScene` | JSON string | 每帧 scene，由 Rust `SkylinePage::flutter_sliver_scene_json()` 生成 |
| `debugTap` / `debugDrag` | — | 验证钩子（点击最后一个子项 / GestureBinding 合成拖拽） |

Scene JSON：

```json
{
  "displayList": { "width": 375, "height": 812, "contentHeight": 812, "scrollTop": 0, "commands": [] },
  "scrollViews": [{
    "id": "view-s1", "x": 0, "y": 0, "width": 375, "height": 720,
    "scrollLeft": 0, "scrollTop": 0, "scrollX": false, "scrollY": true,
    "contentWidth": 375, "contentHeight": 1200,
    "children": [{ "id": "view-s2", "x": 0, "y": 0, "width": 375, "height": 1200,
                   "commands": [], "scrollViews": [] }]
  }]
}
```

- 顶层 `displayList` 已剔除所有 scroll-view 子树；每个 child 的 `commands` 已剔除其嵌套
  scroll-view（嵌套的放在 child `scrollViews` 里，坐标是页面绝对坐标，Dart 在子项 Stack 内做相对定位）。
- 宿主还要做两件 Flutter 做不到的事：
  1. UIKit/Android 的 hit-test 把 scene 中所有 scroll-view 矩形（递归展平）让给 Flutter 视图；
  2. 收到 `scrollTo` 后调用 Rust，并把 `pointer*` 交给 Skyline 的 touch/gesture 仲裁
     （`fromFlutter` 的 move 不重复滚动）。

## 构建

- iOS：`pnpm ios:assets` → `ios/scripts/build-flutter-framework.mjs` 执行
  `flutter build ios-framework {debug,release}`，产物进 `ios/Vendor/Flutter`，
  `ios/scripts/sim.mjs` / `device.mjs` 选 Debug（模拟器）/ Release（真机）。
- Android/其它宿主：按 Flutter add-to-app 引入本模块，实现上面的 MethodChannel 协议与
  同一套 Rust scene JSON 即可，无需改 Dart。
- 本地测试：在本目录 `flutter test`。
