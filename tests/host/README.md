# Test host

Standalone Vite host for running compiled test mini programs with the Tiny runtime.

It contains no mini-program source. The compiler writes each fixture to
`tests/host/generated/apps/<id>/generated`, with a `tests/host/generated/apps.json`
registry; the host selects one fixture with `?app=<id>` and boots the
service/render iframes, with one render iframe per page. It is intentionally
UI-less, unlike the debugger in `apps/devtool`.

The browser host has no single-render fallback: every page owns a render iframe,
and only that page's transitive styles are registered in the frame. P0 exercises
app/page/component scoping, built-in host styling, private built-in internals,
and external-class entry points such as `placeholder-class`.

```bash
pnpm compile:glass-easel                 # tests/e2e/demo -> tests/host/generated/apps/demo
node scripts/build/compile-apps.mjs --all      # every fixture -> the same tree (gate path)
pnpm dev:glass-easel                     # compile demo + Vite on :5173
pnpm dev:wechat-demo                     # compile the WeChat subset + Vite on :5174
```

- `src/host.ts` mounts each fixture through `@tiny-devkit/web-sdk` and exposes
  `window.__tinyRuntime` with the diagnostics/storage surfaces Playwright reads.
- `src/test-app.ts` reads `generated/apps.json`, resolves `?app=` (default: the
  first registry entry) and loads that fixture's manifest.
- `index.html` is the only entry document. The SDK embeds the service/render
  thread documents and builds a unique blob URL per render page.
- The Vite dev server serves `/generated` as raw static files, so CSS and JS
  artifacts reach the SDK the same way a production static host would serve them.
- Use `?app=<id>` to pick a fixture and `?path=pages/...` to boot a specific page.
- `tests/host/generated` is gitignored and rebuilt by `pnpm compile:glass-easel`
  (or `pnpm accept:glass-easel`, which compiles every fixture once).
- This host is stage 3/4/5/6 of `pnpm accept:glass-easel` (P0, mini, Taro,
  WeChat demo). Those four stages run concurrently, each against its own
  `?app=`, and the debugger stage previews the same artifact tree.
