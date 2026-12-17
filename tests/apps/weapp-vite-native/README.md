# weapp-vite 原生模板 demo（构建产物 fixture）

本目录是 [weapp-vite](https://vite.weapp.dev/) 官方 `default` 模板的**构建产物**，
用于验证 Tiny 宿主能否直接运行 weapp-vite 编译出的原生小程序。

- 生成方式：`create-weapp-vite@3.8.0` 选择 `default` 模板（`--toolchain=wv`），
  使用 `weapp-vite@7.13.0` 执行 `pnpm build`。
- 构建目标：微信小程序 + WebView 渲染 + glass-easel 组件框架。产物 `app.json`
  声明 `renderer: "webview"` / `componentFramework: "glass-easel"`。
- 本目录只提交 `dist/` 内容，不包含 weapp-vite 工程源码。`project.config.json`
  是 Tiny 测试 fixture 需要的 DevTools 基线，其中 `miniprogramRoot` 改为 `./`，
  `libVersion` 对齐 3.17.5。
- 产物特征：`dist.js` / `common.js` 是 rolldown 生成的 CommonJS 共享 chunk，
  页面通过 `require()` 引用；Tiny 编译器会沿 `require` 收集脚本并交给 esbuild 打包。
- 验证：`node scripts/build/compile-apps.mjs weapp-vite`，然后在 devtool 打开
  `?app=weapp-vite`（首页与 `pages/layouts/index` 布局演示页）。
