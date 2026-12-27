import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const packageRoot = path.dirname(fileURLToPath(import.meta.url))
const workspaceRoot = path.resolve(packageRoot, '../..')
const aliases = [
  ['@tiny-devkit/runtime/glass-easel', 'packages/runtime/src/glass-easel.ts'],
  ['@tiny-devkit/runtime', 'packages/runtime/src/index.ts'],
  ['@tiny-devkit/api', 'packages/api/src/index.ts'],
  ['@tiny-devkit/manifest', 'packages/manifest/src/index.ts'],
  ['@tiny-devkit/bridge', 'packages/bridge/src/index.ts'],
  ['@tiny-devkit/wxs-runtime', 'packages/wxs-runtime/src/index.ts'],
  ['@tiny-devkit/css-units', 'packages/css-units/src/index.ts'],
  ['@tiny-devkit/host-web', 'hosts/web/src/index.ts'],
  ['@tiny-devkit/components-web', 'components/web/src/index.ts'],
  ['glass-easel', 'packages/runtime/node_modules/glass-easel/dist/glass_easel.all.es.js'],
].map(([find, relative]) => ({
  find,
  replacement: path.join(workspaceRoot, relative),
}))

/**
 * Standalone browser build for static hosts without a bundler, plus the
 * strict-CSP browser smoke.
 *
 * Unlike the package build, this bundle includes every runtime dependency and
 * is referenced with a plain <script type="module">, so the embedding page
 * needs neither a bundler nor bare-specifier resolution for the SDK itself.
 */
export default defineConfig({
  resolve: {
    alias: aliases,
    dedupe: ['glass-easel'],
  },
  build: {
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: () => 'browser.js',
    },
    outDir: 'dist',
    emptyOutDir: false,
    target: 'es2022',
    minify: 'esbuild',
    sourcemap: false,
  },
})
