import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'

const runtimeRoot = path.resolve(__dirname, '../../packages/runtime')
const generatedRoot = path.resolve(__dirname, 'generated')

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}

/**
 * Serve compiled fixtures as raw static files.
 *
 * Letting Vite handle `/generated` would transform `.css` requests into JS
 * modules and rewrite `.js` requests, which is not what a production static
 * host (or the SDK loader) sees. The debugger uses its own raw middleware for
 * the same reason.
 */
function serveGeneratedArtifacts(): Plugin {
  return {
    name: 'tiny-host:serve-generated-artifacts',
    configureServer(server) {
      server.middlewares.use('/generated', (req, res) => {
        const pathname = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/')
        const relative = pathname.replace(/^\/+/, '')
        const target = path.resolve(generatedRoot, relative)
        if (target !== generatedRoot && !target.startsWith(`${generatedRoot}${path.sep}`)) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        fs.readFile(target, (error, data) => {
          if (error) {
            res.statusCode = 404
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end(`Not found: /generated/${relative}`)
            return
          }
          res.setHeader(
            'Content-Type',
            CONTENT_TYPES[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
          )
          res.setHeader('Cache-Control', 'no-store')
          res.end(req.method === 'HEAD' ? undefined : data)
        })
      })
    },
  }
}

export default defineConfig({
  root: __dirname,
  plugins: [serveGeneratedArtifacts()],
  resolve: {
    alias: {
      '@tiny-devkit/runtime/glass-easel': path.resolve(runtimeRoot, 'src/glass-easel.ts'),
      '@tiny-devkit/host-web': path.resolve(__dirname, '../../hosts/web/src/index.ts'),
      '@tiny-devkit/host-core-wasm': path.resolve(__dirname, '../../native/host-core-wasm/pkg/tiny_host_core_wasm.js'),
      '@tiny-devkit/components-web': path.resolve(__dirname, '../../components/web/src/index.ts'),
      '@tiny-devkit/runtime': path.resolve(runtimeRoot, 'src/index.ts'),
      '@tiny-devkit/api': path.resolve(__dirname, '../../packages/api/src/index.ts'),
      '@tiny-devkit/web-sdk': path.resolve(__dirname, '../../sdks/web/dist/index.js'),
      // The runtime imports naming helpers as values; resolve them from source
      // so the dev host does not mix ESM sources with the CommonJS manifest build.
      '@tiny-devkit/manifest': path.resolve(__dirname, '../../packages/manifest/src/index.ts'),
      'glass-easel': path.resolve(runtimeRoot, 'node_modules/glass-easel/dist/glass_easel.all.es.js'),
    },
    dedupe: ['glass-easel'],
  },
  server: {
    fs: {
      allow: ['.', '../../packages', '../../hosts', '../../sdks', '../../native'],
    },
  },
})
