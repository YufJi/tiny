import { mountTinyProgram } from '@tiny-devkit/web-sdk'
import type { RuntimeDiagnostic } from '@tiny-devkit/runtime'
import { resolveTestApp } from './test-app'

const search = new URLSearchParams(window.location.search)
const { app, base } = await resolveTestApp(search.get('app'))
const diagnostics: RuntimeDiagnostic[] = []

/**
 * Playwright-facing harness.
 *
 * The product path is the SDK; the test host only retains the few surfaces the
 * acceptance scripts read from `window.__tinyRuntime.host` (diagnostic history,
 * storage and the global-event sink).
 */
const program = await mountTinyProgram({
  container: document.getElementById('app') ?? document.body,
  source: base,
  appId: app.id,
  initialPath: search.get('path') ?? undefined,
  // Keep the acceptance baseline stable: WeUI and other fixtures read the
  // theme/language from these host facts.
  device: {
    systemInfo: { language: 'zh_CN' },
    appBaseInfo: { theme: 'light' },
  },
  api: {
    onNavigationTitle: (title) => {
      document.title = title
    },
  },
  onState: (state) => {
    if (state && typeof state === 'object' && typeof (state as RuntimeDiagnostic).code === 'string') {
      diagnostics.push(state as RuntimeDiagnostic)
    }
  },
  onDiagnostic: (diagnostic) => {
    diagnostics.push(diagnostic)
  },
})

;(window as unknown as Record<string, unknown>).__tinyRuntime = {
  host: {
    diagnostics,
    get activePage() {
      return program.activePage
    },
    emitGlobalEvent: (name: string, payload?: unknown) => program.emitGlobalEvent(name, payload),
    apiRegistry: { storage: program.storage },
  },
  program,
}
