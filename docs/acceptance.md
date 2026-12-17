# P0 acceptance path

The browser host lives in `tests/host`; mini-program sources live under
`tests/apps/` (upstream demos) and `tests/e2e/` (local e2e fixtures).
`tests/e2e/demo` is the P0 demo and `tests/apps/mini` the full sample.

From a clean checkout:

```bash
pnpm install
pnpm accept:glass-easel
```

Before building, the gate runs `pnpm check:fixture-platform`. Every fixture under
`tests/apps` and `tests/e2e` must declare the WebView renderer and glass-easel component framework
at app level, must not override them with Skyline in page/component configs, and
must use base library 3.17.5 in `project.config.json`. This keeps WeChat DevTools
and Tiny on the same rendering baseline for reference comparisons.

The gate builds the active glass-easel packages, runs bridge/compiler/template/
stylesheet/built-in-component/runtime tests, compiles the demo, starts the standalone
dual-thread host, and drives the full P0, existing-app, Taro 3, WeChat demo, and debugger flows
in a headless browser.

The browser stage verifies:

1. The host boots with no page or console errors, and the render frame fills the host.
2. The todos page renders the P0 component set (`scroll-view`, checkbox group, slider,
   progress, switch, swiper, icon, image, canvas).
3. Page-scoped classes, page-root selectors, universal selectors, `app.wxss` page styles,
   and built-in host block/inline layout apply without leaking into isolated components or
   built-in private internals. Tag marker selectors preserve class-over-tag cascade
   specificity, and public built-in host styles remain customizable.
4. `add-button` receives properties, renders its slot, and delivers its custom event to
   the page.
5. Checkbox, slider, and switch interactions update page data.
6. `todos → add-todo` navigation delivers the page query and releases the previous page;
   the `navigateTo` `EventChannel` also works opener → page (`success().eventChannel`
   emit is read back by `this.getOpenerEventChannel()` in `onLoad`).
7. Input changes reach page data, `Save and back` persists storage and restores the
   todos marker, and the page's `emit` reaches the opener's `events` handler (observed
   as page data and through host storage).
8. `this.pageRouter` navigates relative to the current page; the router page exposes
   `this.route`, `this.options`, and `this.router === this.pageRouter`.
9. A component navigates relative to its own path with `this.router` and relative to its
   owning page with `this.pageRouter`; the query proves which base each call used, and
   `this.router.navigateBack()` returns to the P0 page.
10. System info carries a non-zero window size and pixel ratio; `wx.canIUse` reports
    engine facts (generated component attribute, unsupported component option, bare API
    name) from the real service thread.
11. Canvas draws through the service/render bridge without fatal errors; the bridged
    canvas reports its advanced-API limitation as a structured `UNSUPPORTED_CANVAS` warning.
12. The component semantics page boots from the todos page and returns to it.
13. `Behavior` data/methods/lifetimes are merged; property observers and `observers`
    run on page-driven property changes; `selectComponent` resolves the behavior box
    and returns its `probe()` result.
14. Parent/child `relations` link on attach and unlink after `wx:if` removes the child.
15. `externalClasses` resolve the page class inside the component.
16. `styleIsolation` works for `isolated`, `apply-shared`/`addGlobalClass`, and
    `shared`: page styles and anchored `app.wxss` rules reach only apply-shared/shared
    components, shared component styles reach the page, and isolated/built-in internal
    DOM stays isolated. `:host`, `^`/`^^` ancestor classes, multi-level component style
    traversal, and external-class entry points such as `placeholder-class` are
    browser-verified. Component-as-page explicit isolation is resolved from the
    component definition, while ordinary Page roots remain shared.
17. `button` renders the WeChat 3.17.5 WebView default/primary/warn/plain/disabled/mini/
    loading/hover variants; computed block width, `14px` horizontal padding, `18px/400`
    typography, `46px` line-height, `5px` radius, the `::after` hairline border and the
    loading spinner are asserted. `wechat-parity` adds a 44-case DevTools style matrix.
18. Runtime state diagnostics observe the todos → add-todo → router → semantics → todos
    page transitions.
19. The `Reorder` page keeps the tapped element's identity across a keyed `wx:for`
    rotation: after rotating, tapping the same element again reports the same
    `event.target.id`/`dataset` and the new `currentTarget.dataset.index`.
20. The `Timing` page proves both ordering contracts: `onLoad` observes a
    component before its `ready` ran, `ready` measures a non-zero width, and a
    `setData` completion's selector query sees the new width. It also renders
    static, interpolated and `style:` inline `rpx` (each computed width is
    `innerWidth / 7.5`) and keeps a `url("/a-10rpx.png")` path untouched.
    It also asserts `event.mark` inheritance (inner mark + ancestor mark), that
    a 450 ms press on a plain view still fires `tap`, and that a longpress
    listener emits `longtap`/`longpress` and consumes the tap. Finally a
    `groupSetData` callback proves data ownership: after mutating the object it
    passed to `setData`, the rendered value is unchanged, the Date prototype
    survived, and the callback's `this` is the page. It also runs
    `animation="{{actions}}"` through `wx.createAnimation().export()` and
    checks the computed transform (P0-12).
21. The `Virtual host` page declares `options.virtualHost` and checks that the
    component has no host element in the DOM, its children are inserted into the
    parent, and a custom event from the component reaches the page binding.

The runtime unit suite also holds the tree-protocol payload budget
(`packages/runtime/tests/tree-payload-budget.test.ts`). It mounts a 2000-row
pageframe (4001 render nodes) and asserts that both a data-only update and a
one-component structural update stay under 5% of the `mount-only` payload;
current values are 0.02% and 0.06%, against 86% for the legacy `renderHints`
path. The same test asserts the default data-only mount carries no element
tree (58,478 vs 415,647 characters for the `mount-only` flow).

## Existing test app stage (mini)

After the P0 demo flow, the gate compiles `tests/apps/mini` (3 pages + 1 subpackage page,
2 components) into the same host and drives the real app:

1. Boots from `App.onLaunch` storage writes and renders the todos page from `getApp()`
   state.
2. Renders both `add-button` instances, slots, checkbox group, slider, progress, switch,
   swiper, the handed-off canvas, and a loaded image (static assets are resolved by the
   render asset hook; the compiler no longer inlines them).
3. Applies `app.wxss` page styling to the real app.
4. Drives page interactions: checkbox-group aggregation updates `app.todos`, the first
   component instance runs its own handler without navigating, the switch and sliders
   update page data, radio/icon state renders, the swiper moves to the selected dot,
   and `animation="{{...}}"` data produces a CSS transform.
5. Resolves WXML `import` / `include` and named templates.
6. Navigates to the Component-as-page `add-todo`, updates its input, and returns.
7. Renders the `bar` ECharts page: the render canvas is handed to the service thread as
   an OffscreenCanvas, the acceptance checks rendered canvas content, and dragging over
   the chart repaints without duplicate handler events.
8. Boots the `packageA/pages/c/c` subpackage page directly.
9. Runs `wx.createAnimation` and `wx.createSelectorQuery`, reports the OffscreenCanvas
   bridge as info, and keeps the canvas advanced-API limitation at warning level.

The P0 demo artifacts are recompiled after this stage, so `pnpm dev:glass-easel` keeps
serving the small demo.

## Taro 3 test app stage

The gate then compiles the prebuilt Taro 3 output in `tests/apps/todo` (webpack
`webpackJsonp` bundles, `base.wxml`, external WXS, recursive templates) and
drives `pages/index/index`:

1. Boots the Taro app and renders the Redux-backed todo list (`Use Redux`,
   `1 item left`).
2. Adds a todo through the Taro input by filling it and pressing Enter.
3. Toggles a checkbox, switches `Active` / `Completed` filters, and clears
   completed todos.
4. Keeps page, console, and runtime error output empty.

This stage also guards the compatibility pieces Taro depends on: `webpackJsonp`
on `wx`, `getCurrentPages`, callback-style `wx.getSystemInfo`, external WXS
modules, mutually recursive component metadata, and lifecycle methods exposed
on the page instance.

## WeChat demo stage

The gate compiles `tests/apps/wechat-demo`, a subset of the official
`wechat-miniprogram/miniprogram-demo` containing only the basic component and
API examples:

1. Boots the component index, renders its categories, and loads the dynamic
   `resources/kind/{{id}}.png` icons through the host `resolveAssetUrl` hook.
2. Boots a component example (`button`).
3. Boots an API example (`storage`).
4. Runs the canvas 2D node example: `selectorQuery().fields({ node, size })` returns a
   drawable node, `canvas.createImage()` resolves `./car.png` through the service asset
   hook, the `requestAnimationFrame` loop advances frames, and the service-side
   `measureText` / `getImageData` / `toDataURL` calls stay synchronous.
5. Runs the canvas WebGL example through the OffscreenCanvas handoff; both legacy
   `createCanvasContext` and selector-query canvas nodes require the handoff, with no PNG fallback.
6. Keeps page, console, and runtime error output empty.

The subset, adaptations, and excluded advanced packages are documented in
`tests/apps/wechat-demo/README.md`.

## API probe stage

`tests/e2e/api-probe` exercises the APIs added by the API roadmap through a real
mini program page. The page logs one line per probe and the stage asserts every
line plus a clean runtime:

1. Deterministic probes on load: storage get/set, batch storage, file-system
   write/read/readdir, `createOffscreenCanvas` + `canvasGetImageData`, and a
   `createWorker` round trip.
2. `wx.request` and `wx.downloadFile` against the host origin (the stage injects
   the base URL into the page data).
3. `chooseImage` / `chooseMedia` / `chooseVideo` driven through the hidden file
   input (or the Playwright file chooser).
4. `createInnerAudioContext` plays an inline WAV to `ended`.
5. `scanCode` fails honestly without a camera; a successful scan would also pass.
6. `createMapContext` reads the scale and moves the centre to 31.23/121.47.
7. No page errors and no error-level diagnostics.

## Runtime debugger stage

The gate scans every fixture with an `app.json` under `tests/apps` and `tests/e2e`, compiles the fixtures that
are listed in the launcher into `apps/devtool/static/runtime/apps/<app>/generated`, writes
the app registry to `apps/devtool/static/runtime/apps.json`, starts the devtool, and
verifies the runtime debugger. `tests/e2e/demo` is listed like every other fixture:

1. Opening `/` shows the **Mini programs** launcher by default: every fixture is listed with
   its `navigationBarTitleText` as the row title and the fixture id plus page count as
   metadata, no runtime iframe exists, and the warm-app counter reads `0 / 3`.
2. Clicking `mini` creates that app's service/render iframes, updates the URL to
   `?app=mini`, and `DevtoolRuntimeClient` reports `running`.
3. Page stack, current page, per-page render frames, structured diagnostics, and the
   rendered component tree are projected into Redux and surfaced in the right-bottom
   Console / Lifecycle / Elements panel.
4. The mini program renders inside the `375 × 812` iPhone X preview. Each page owns one
   SDK-created render iframe (`iframe[data-page-id]`); the active frame is visible and hidden
   pages stay mounted behind it. Each page frame registers only its own page WXSS and
   recursive component styles, not the other pages in the manifest. A host status bar and
   default navigation bar consume the top `88px` (content stays `375 × 724`, or `375 × 674`
   on tab pages with a `50px` tabBar). Custom-navigation pages keep the full `375 × 812`
   content area, with the status bar and `87 × 32` native capsule layered above it; the
   Elements tab shows the page root, built-in tags,
   classes, attributes, and text, with host DOM wrapper nodes collapsed away.
5. The host navigation bar projects the **active page** title and exposes back;
   `navigate.back` is disabled on the first page and drives the runtime after a
   navigation. The page stack chips show page paths, visibility, and `n / maxPageStack`.
6. Navigating to the add-todo page creates a second iframe and hides the first without
   destroying its DOM; going back removes only the popped page iframe and re-shows the
   first page with its previous data. The Lifecycle timeline records
   `onLoad/onShow/onReady/onHide/onUnload`, `onReachBottom`, `onResize`, and `onTabItemTap`.
7. The `mini` fixture renders its two-item native tabBar with icons and selected state.
   Tapping `Chart` calls `switchTab`, keeps the Todos frame cached and hidden, and shows
   the Chart frame; tapping `Todos` switches back with both frames still alive.
8. Every listed fixture boots from the launcher and renders representative content for
   `mini`, `todo`, `wechat-demo`, `echarts`, `vant`, and `weui`; page-relative dynamic
   images (for example the WeChat demo icons) load successfully. At most three apps stay
   warm; opening `echarts` evicts `mini`, opening `vant` evicts `todo`, and opening `weui`
   evicts `wechat-demo`.
9. The capsule ring calls `page.hide`, hides all page frames, and returns to the launcher;
   reopening the app resumes its page state. `Reload` restarts only the active app,
   `Close app` / list close buttons release their iframes, and deep links
   (`?app=wechat-demo&path=page/component/index`) still start the requested page.
10. `?maxPageStack=1` is honored by the host: navigating to a second page is rejected,
    the current page stays visible, and the toolbar surfaces the page stack limit error.
11. No console or page errors occur.

The devtool root is the mini-program launcher. Run it manually with:

```bash
pnpm dev:devtool
# open http://localhost:8080/
# deep link: http://localhost:8080/?app=wechat-demo&path=page/component/index
```

`dev:devtool` starts one watcher per test app plus the Vite dev server. Editing a
WXML/WXSS/JS file recompiles within ~250ms; open the app from the list and press `Reload`
to boot the new artifacts.

## Browser selection

The gate uses `playwright-core` with the system Chrome (`channel: 'chrome'`), falling
back to Edge. Override the binary with an environment variable when needed:

```bash
PLAYWRIGHT_CHROMIUM_PATH=/path/to/chromium pnpm accept:glass-easel
```

Known knobs:

- `SKIP_BROWSER=1` runs only build, tests, and compilation.
- `TINY_ACCEPT_PORT=5299` changes the temporary host port.
- `HEADED=1` shows the browser window.

## Manual debugging

```bash
pnpm dev:glass-easel
```

Open the printed Vite URL. The host exposes `window.__tinyRuntime` for inspecting
host diagnostics and storage in the devtools console.
