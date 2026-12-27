#!/usr/bin/env node
/**
 * Build the debugger shell that `tiny dev` serves from @tiny-devkit/cli.
 *
 * The devtool UI is built without the fixture runtime tree: the dev server
 * supplies `/runtime` for the one project being developed. The shell lives in
 * `tools/cli/dist/devtool-ui` so the packed CLI includes it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const outputDir = path.join(rootDir, 'tools/cli/dist/devtool-ui')
const noRuntimeDir = path.join(rootDir, '.cache/devtool-ui-no-runtime')
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

function fail(message) {
  console.error(`[devtool-ui] ${message}`)
  process.exit(1)
}

for (const relative of ['tools/cli/dist/index.js', 'sdks/web/dist/index.js']) {
  if (!fs.existsSync(path.join(rootDir, relative))) {
    fail(
      `missing ${relative}; build the workspace first ` +
        '(from the repository root run `pnpm build` or `pnpm build:glass-easel`).',
    )
  }
}

fs.rmSync(noRuntimeDir, { recursive: true, force: true })

const result = spawnSync(
  pnpm,
  ['--filter', 'devtool', 'exec', 'vite', 'build'],
  {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      TINY_DEVTOOL_OUT_DIR: outputDir,
      // Keep the shell fixture-free. The dev server serves the active project
      // at `/runtime`; the production site packaging supplies its own tree.
      TINY_DEVTOOL_RUNTIME_ROOT: noRuntimeDir,
    },
  },
)
if (result.error) fail(result.error.message)
if (result.status !== 0) fail(`devtool Vite build failed with exit code ${result.status}`)

for (const relative of ['index.html', 'nextHost.js', 'favicon.svg']) {
  if (!fs.existsSync(path.join(outputDir, relative))) {
    fail(`devtool build did not emit ${relative}`)
  }
}

console.log(`[devtool-ui] packaged ${path.relative(rootDir, outputDir)}`)
