import { mountTinyProgram } from '@tiny-devkit/web-sdk'
import './style.css'

async function main(): Promise<void> {
  const container = document.getElementById('miniprogram')
  const status = document.getElementById('status')
  const pageLabel = document.getElementById('page-label')
  if (!container) throw new Error('missing #miniprogram container')

  const program = await mountTinyProgram({
    container,
    source: '/miniprogram',
    appId: 'tiny-web-embed',
    device: {
      appBaseInfo: { theme: 'light' },
    },
    onDiagnostic(diagnostic) {
      if (diagnostic.severity === 'error') {
        console.error(`[tiny] ${diagnostic.code}: ${diagnostic.message}`)
      }
    },
  })

  const updateStatus = (): void => {
    if (status) {
      status.textContent = `已启动 · ${program.capabilities.apis.length} 个宿主 API handler 可用`
    }
    if (pageLabel) pageLabel.textContent = program.activePage ?? '—'
  }

  const syncPageLabel = (): void => {
    if (pageLabel) pageLabel.textContent = program.activePage ?? '—'
  }

  program.onState((state) => {
    if (state && typeof state === 'object' && 'pageStack' in state) syncPageLabel()
  })

  document.getElementById('open-detail')?.addEventListener('click', async () => {
    try {
      await program.navigateTo('/pages/detail/detail?from=host')
      syncPageLabel()
    } catch (error) {
      console.error('[tiny] navigate failed', error)
    }
  })

  updateStatus()
  ;(window as unknown as Record<string, unknown>).__tinyExample = { program }
}

void main()
