# weapp-vite + Wevu（Vue SFC）demo（构建产物 fixture）

本目录是 [weapp-vite](https://vite.weapp.dev/) 官方 `wevu` 模板（Vue SFC）的
**构建产物**，用于验证 Tiny 宿主能否直接运行 weapp-vite 编译出的 Vue 小程序。

- 生成方式：`pnpm create weapp-vite@latest wv-vue-demo wevu --toolchain=wv`，
  使用 `weapp-vite@7.13.0` 执行 `pnpm build`。
- 构建目标：微信小程序 + WebView 渲染 + glass-easel 组件框架。源码 `app.vue` 的
  `defineAppJson` 声明 `renderer: "webview"` / `componentFramework: "glass-easel"`。
- 本目录只提交 `dist/` 内容，不包含 weapp-vite 工程源码。`project.config.json`
  是 Tiny 测试 fixture 需要的 DevTools 基线，其中 `miniprogramRoot` 改为 `./`，
  `libVersion` 对齐 3.17.5。
- 产物特征：`weapp-vendors/wevu-runtime*.js` 是 wevu 运行时 chunk；页面 JS 通过
  `require()` 引用，使用 `setup()`、`setData.pick` 和 binding manifest；WXML 由
  Vue SFC 编译生成，事件统一走 `__weapp_vite_inline`。
- 验证：`node scripts/build/compile-apps.mjs weapp-vite`，然后在 devtool 打开
  `?app=weapp-vite`（首页 `+1` 计数验证 Vue 响应式；`pages/layouts/index`
  验证 `setPageLayout`）。
- 已知提示：wevu 会探测 `wx.__wevu*` 私有能力与 `wx.getCurrentPages`，Tiny 记录
  `UNSUPPORTED_API` 警告后走回退路径，功能不受影响。
