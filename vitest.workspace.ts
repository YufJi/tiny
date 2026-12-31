import { defineWorkspace } from 'vitest/config'

export default defineWorkspace([
  'packages/api/vitest.config.ts',
  'packages/bridge/vitest.config.ts',
  'packages/compiler/vitest.config.ts',
  'packages/css-units/vitest.config.ts',
  'packages/manifest/vitest.config.ts',
  'packages/runtime/vitest.config.ts',
  'packages/stylesheet-compiler/vitest.config.ts',
  'packages/template-compiler/vitest.config.ts',
  'packages/wxs-runtime/vitest.config.ts',
  'components/web/vitest.config.ts',
  'components/skyline/vitest.config.ts',
  'renderers/webview/vitest.config.ts',
])
