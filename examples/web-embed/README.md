# Tiny Web SDK 示例

一个最小但完整的接入：`miniprogram/` 是源小程序，`@tiny-devkit/cli` 负责编译，
`src/main.ts` 用 `@tiny-devkit/web-sdk` 把它挂进一个 375×667 的容器。

这个示例演示的是**运行时嵌入**，不是开发调试器。本地开发项目请用 `tiny dev <project>`，
它会启动随 CLI 分发的完整 devtool；SDK 接入方式仍以这里的公开 API 为准。

## 在仓库里运行

```bash
pnpm install
pnpm build:glass-easel       # 构建运行时、编译器和 @tiny-devkit/web-sdk
pnpm example:web             # 编译 miniprogram/ 并启动 Vite：http://127.0.0.1:5188
```

打开页面后点击「打开 detail 页」会调用：

```ts
await program.navigateTo('/pages/detail/detail?from=host')
```

页面也暴露了 `window.__tinyExample.program`，方便在控制台检查
`program.capabilities.apis`、`program.activePage` 或执行导航。

## 外部项目怎么接

本仓库当前不向公共 npm 发布包。把 `@tiny-devkit/web-sdk` 和 `@tiny-devkit/cli` 通过内部包源或
tarball 提供给外部项目后，代码用法不变：

```bash
pnpm add @tiny-devkit/web-sdk
pnpm add -D @tiny-devkit/cli
pnpm exec tiny build ./miniprogram --out public/miniprogram
```

```ts
import { mountTinyProgram } from '@tiny-devkit/web-sdk'

const program = await mountTinyProgram({
  container: document.getElementById('miniprogram')!,
  source: '/miniprogram',
})
```

约定：

- `source` 指向包含 `manifest.json` 的产物目录，浏览器必须能通过 HTTP 访问它；
- 产物目录里的 `.js` 和 `.css` 要按原始静态文件返回，不能经过会改写模块的开发服务器；
- SDK 的 service 线程通过同源同步通道读取系统信息和存储，因此线程文档需要同源；
  当前默认线程文档是 blob HTML，运行环境需要允许内联脚本和 WebAssembly。
- 需要严格 CSP 时，可把 `@tiny-devkit/web-sdk/dist/threads` 下的静态同源线程文档部署到站点，
  并在挂载时传入 `threads: { baseUrl }`；细节见 [SDK README](../../sdks/web/README.md)。

这个示例在工作区中通过 pnpm 链接到本仓库的 `@tiny-devkit/web-sdk`，代码使用的就是包对外的公开
API；把包分发到外部项目后，依赖声明仍是 `@tiny-devkit/web-sdk` 和 `@tiny-devkit/cli`，不需要本仓库的
构建配置。
如果把这个目录复制到仓库外，请把 `workspace:^` 换成实际安装版本（例如 `^0.1.0`），并去掉
`vite.config.ts` 里的 `optimizeDeps.include`：那一项只用于让工作区里的 CommonJS 宿主包
在本地 Vite 开发服务器里也走和正常安装（放在 `node_modules` 中）一致的预打包路径。
