import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@tiny-devkit/runtime/glass-easel': path.resolve(__dirname, '../../packages/runtime/src/glass-easel.ts'),
      '@tiny-devkit/components-web': path.resolve(__dirname, '../../components/web/src/index.ts'),
      '@tiny-devkit/runtime': path.resolve(__dirname, '../../packages/runtime/src/index.ts'),
      '@tiny-devkit/manifest': path.resolve(__dirname, '../../packages/manifest/src/index.ts'),
    },
    dedupe: ['glass-easel'],
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
