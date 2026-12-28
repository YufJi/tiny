import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      formats: ['es', 'cjs'],
      fileName: (format) => (format === 'es' ? 'index.js' : 'index.cjs'),
    },
    rollupOptions: {
      external: ['@tiny-devkit/css-units', '@tiny-devkit/manifest', '@tiny-devkit/runtime', '@tiny-devkit/runtime/glass-easel'],
    },
    minify: false,
    sourcemap: true,
    emptyOutDir: true,
  },
})
