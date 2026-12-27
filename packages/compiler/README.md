# @tiny-devkit/compiler

Host-independent glass-easel mini-program compiler and `schemaVersion: 2` runtime manifest producer.

```ts
import { compileMiniProgram } from '@tiny-devkit/compiler'

const result = await compileMiniProgram({
  sourceDir: './my-miniprogram',
  outputDir: './dist',
})
```

This package owns project discovery, script/template/style compilation, Skyline `.fpcssb` binary stylesheet emission (via `@tiny-devkit/skyline-css-wasm`), asset copying, and manifest generation. It must never depend on host SDKs, dev servers, or debugger UIs.
