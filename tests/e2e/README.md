# End-to-end fixtures

Mini-program fixtures that exist only to drive the acceptance gate (and local
debugging of it). Upstream/WeChat-derived demos stay in `tests/apps`.

| Fixture | Used by |
| --- | --- |
| `demo` | P0 gate (`runBrowserAcceptance`): engine, built-in components, navigation, canvas diagnostics |
| `wechat-parity` | WXS / component-semantics parity scripts (`pnpm parity:wechat:*`) |
| `api-probe` | API probe stage (`runApiProbeAcceptance`): storage, fs, canvas, worker, network, pickers, audio, scanner failure, map context |

## Discovery

`scripts/lib/devtool-apps.mjs` scans `tests/apps/*` and `tests/e2e/*` and returns one
entry per fixture directory. The id is the directory name and must be unique
across both roots. `node scripts/build/compile-apps.mjs --all`, `pnpm dev:devtool`,
`pnpm check:fixture-platform` and the acceptance gate all use that discovery, so
moving a fixture between the roots needs no registry edits.

## Rules

- Same platform baseline as `tests/apps`: `renderer: "webview"`,
  `componentFramework: "glass-easel"` in `app.json`, `libVersion: "3.17.5"` in
  `project.config.json`.
- Keep fixtures deterministic: the gate runs them in headless Chrome and asserts
  exact result lines.
- Interactive steps may rely on Playwright (`filechooser` / hidden file input),
  but the page itself must report failures through rendered text so a failed
  step shows up in the stage error.
