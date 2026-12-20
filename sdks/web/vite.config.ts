import { defineConfig, type Plugin } from 'vite'
import {
  renderThreadSource,
  serviceThreadSource,
  skylineRenderThreadSource,
} from './src/generated/thread-sources'

function threadDocument(script: string): string {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Tiny runtime thread</title></head>
  <body>
    <div id="app"></div>
    <script type="module" crossorigin src="./${script}"></script>
  </body>
</html>`
}

function tinyThreads(): Plugin {
  return {
    name: 'tiny-threads',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'threads/service.js', source: serviceThreadSource })
      this.emitFile({ type: 'asset', fileName: 'threads/render.js', source: renderThreadSource })
      this.emitFile({
        type: 'asset',
        fileName: 'threads/skyline-render.js',
        source: skylineRenderThreadSource,
      })
      this.emitFile({
        type: 'asset',
        fileName: 'threads/service.html',
        source: threadDocument('service.js'),
      })
      this.emitFile({
        type: 'asset',
        fileName: 'threads/render.html',
        source: threadDocument('render.js'),
      })
      this.emitFile({
        type: 'asset',
        fileName: 'threads/skyline-render.html',
        source: threadDocument('skyline-render.js'),
      })
    },
  }
}

export default defineConfig({
  plugins: [tinyThreads()],
  build: {
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: () => 'index.js',
    },
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    minify: false,
    rollupOptions: {
      external: (id) => id.startsWith('@tiny/') && id !== '@tiny/host-core-wasm',
    },
  },
})
