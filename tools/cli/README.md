# @tiny-devkit/cli

Mini-program compiler: source directory → glass-easel runtime artifacts and a
versioned manifest.

The package exposes the library API (`compileMiniProgram`) and a `tiny` CLI.

```bash
tiny build ./miniprogram --out public/miniprogram
tiny dev ./miniprogram            # debugger on http://127.0.0.1:5189
```

`tiny dev` starts the full Tiny devtool in single-project mode: Console,
Lifecycle, Elements, simulator and native chrome, with the current project
opened automatically. It compiles into a temporary directory, watches the
project, sends successful rebuilds to the active debugger session, and shows
build failures in the terminal and in a debugger overlay. `--out <dir>` keeps
the artifacts at a fixed location, and `--port` / `--host` / `--no-typecheck`
are supported.

## Usage

```ts
import { compileMiniProgram } from '@tiny-devkit/cli'

const result = await compileMiniProgram({
  sourceDir: 'tests/apps/mini',
  outputDir: 'tests/host/generated/apps/mini/generated',
  clean: true,
  // Optional; omitted fields use WeChat conventions.
  compatibility: {
    extensions: { style: ['.wxss'] },
    directiveNamespace: 'wx',
    api: { global: 'wx' },
  },
})

if (result.diagnostics.some((item) => item.severity === 'error')) {
  process.exitCode = 1
}
```

## Output

The compiler writes:

- `manifest.json` — schema-v2 app/page/component/style/template/asset index plus runtime compatibility
- `service.js` — bundled service-thread entry (the render thread no longer gets a compiler bundle)
- `templates.js` — ProcGen group list executed by the service logic tree
- `styles/` — compiled WXSS (+ source maps)
- `scripts/` — transpiled scripts (+ source maps)

Manifest and artifact types live in `@tiny-devkit/manifest`, so runtime and tooling
share one contract.

## Development

```bash
pnpm --filter @tiny-devkit/cli build
pnpm --filter @tiny-devkit/cli test
pnpm --filter @tiny-devkit/cli typecheck
```

The source repository also needs the devtool shell for `tiny dev`:
after building the workspace, run `pnpm build` or `pnpm build:devtool-ui` from
the repository root. Packed CLI tarballs include `dist/devtool-ui` and need no
separate step.

Source layout:

- `src/index.ts` — public barrel (`compileMiniProgram`, types, path helpers)
- `src/cli.ts` — CLI command parsing and output
- `src/dev.ts` — watch server, runtime artifact routes, devtool shell serving and rebuild/error SSE
- `src/compile.ts` — orchestration only: runs the stages below in order
- `src/compiler/context.ts` — shared per-run state: options, extensions, diagnostics, artifact maps
- `src/compiler/project.ts` — `project.config.json` root, `app.json` pages, `usingComponents` graph
- `src/compiler/scripts.ts` — reachable-script walk, TypeScript transpile, source maps
- `src/compiler/templates.ts` — `TmplGroup` registration and `templates.js` emission
- `src/compiler/styles.ts` — scoped CSS, rpx, low-priority and page-scope stylesheets
- `src/compiler/manifest.ts` — schema-v2 manifest and page/component artifacts
- `src/compiler/output.ts` — asset copy plus the `service.js` entry and bundling
- `src/compiler/template-source.ts` — WXML pre-passes (image inlining, `animation`, scope markers)
- `src/compiler/module-specifiers.ts` — extensionless import rewriting for ESM hosts
- `src/compiler/extensions.ts` — extension matching helpers
- `src/types.ts` — compiler options/results; re-exports `@tiny-devkit/manifest`
- `src/utils.ts` — path/JSON helpers
