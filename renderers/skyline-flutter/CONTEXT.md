# Skyline Flutter Renderer Context (`renderers/skyline-flutter`)

Platform-independent Flutter rendering and interaction layer for Skyline consuming binary `RenderOp` v1 batches from `native/skyline-ffi`.

## Strict 6-Layer Unidirectional DAG

Enforced by `pnpm check:skyline-layers`:

```text
1. lib/protocol/     Pure Dart ABI constants, value types, RenderOp sealed hierarchy & binary codec
2. lib/interaction/  Pure gesture arbitration, scroll physics, Sliver virtualizer, swiper/sheet/refresher math
3. lib/rendering/    RenderSkylineBox, RenderSkylineRootBox, SkylineNodeRegistry, box/scroll/image/SVG/text painters, hit-test walker, bounded LRU SkylineImageCache
4. lib/controller/   SkylinePageController, SkylinePointerDispatcher, Scroll/Refresher/Swiper interaction controllers
5. lib/widgets/      SkylinePageSurface, SkylinePageStackView/Controller, SkylineInputOverlay, DomHighLighterOverlay
6. lib/ffi/          ONLY layer allowed to import `dart:ffi`: ABI structs, NativeArena, TinySkylineFfi, SkylineEngineEventBridge, SkylineEngineApp
```

## Public Barrels

- `lib/skyline_flutter.dart`: pure Flutter/Dart surface (layers 1–5, zero `dart:ffi`).
- `lib/ffi.dart`: native host surface (layers 1–6).
- `lib/main.dart`: `skylineLiveMain()` entrypoint invoked by iOS, Android, and Desktop Embedder hosts.
- Host asset & font conventions: `SkylineEngineApp` (`lib/ffi/skyline_engine_app.dart`) resolves local project image roots from launch route query params (`appRoot`/`appId`) or `TINY_SKYLINE_APP_ROOT`; `render_skyline_text.dart` configures macOS font fallbacks (`Helvetica Neue` + `PingFang SC`) so desktop embedder text metrics match WeChat on macOS.
