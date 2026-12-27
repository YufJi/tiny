# Tiny Dual-Renderer Parity Demo

面向 **WeChat 3.17.5（WebView + Skyline 双渲染模式）** 与 **Tiny（WebView + Skyline）** 对拍的统一基准工程，覆盖 Tiny WebView 当前已支持的全部 39 个内置组件标签（30 个原子用例，按 `P0`–`P3` 分级）。

## 设计约定

1. **单一真相源**：每个组件的测试内容全部写在 `components/cases/<id>/`（均开启 `styleIsolation: "isolated"`）。
2. **双渲染器薄壳页**：
   - `pages/webview/<id>/index`：声明 `renderer: "webview"`，使用原生导航栏与页面滚动。
   - `pages/skyline/<id>/index`：声明 `renderer: "skyline"`、`navigationStyle: "custom"`、`disableScroll: true`，外包轻量 `<nav-bar>` 与根 `<scroll-view scroll-y>`。
3. **无全局侵入式 reset**：禁止改写 `view / text / button / scroll-view` 的默认 `display`，每个容器按需显式声明 `display: flex; flex-direction: row | column; box-sizing: border-box;`。
4. **开启现代隔离配置**：`app.json` 固定启用 `lazyCodeLoading: "requiredComponents"`、`style: "v2"`、`componentFramework: "glass-easel"`、`glassEaselWebview: true`，以及 `rendererOptions.skyline`（`defaultDisplayBlock: true`、`defaultContentBox: true`、`tagNameStyleIsolation: "isolated"`）。

## 在微信开发者工具中使用

直接用微信开发者工具打开 `tests/parity-demo`（确保基础库 `3.17.5` 且已开启 Skyline 渲染调试），首页每一行均提供 **WebView** / **Skyline** 两个直达入口，无需修改配置即可实时切换对拍。
