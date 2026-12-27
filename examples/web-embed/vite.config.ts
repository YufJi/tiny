import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: {
    // Inside this repository workspace the SDK is linked to sources instead of
    // an npm tarball, so Vite must prebundle the CommonJS host package the same
    // way it does for an installed dependency.
    include: ['@tiny-devkit/web-sdk > @tiny-devkit/host-web'],
  },
  server: {
    host: '127.0.0.1',
    port: 5188,
    strictPort: true,
  },
})
