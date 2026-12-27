import fs from 'node:fs'
import path from 'node:path'
import { compileMiniProgram, type CompileResult } from '@tiny-devkit/compiler'
import { resolvePageRenderer, type Manifest, type RendererKind } from '@tiny-devkit/manifest'

export type DesktopBuildEvent =
  | { type: 'ready'; outDir: string; manifest: Manifest; pageRenderers: Record<string, RendererKind> }
  | { type: 'error'; message: string }

/**
 * In-process `@tiny-devkit/cli` compiler & file watcher hosted inside Electron's Main process.
 *
 * Compiles mini-program projects into a local output directory and inspects the
 * emitted manifest to classify each page's renderer (`webview` vs `skyline`) so
 * `DesktopHybridRuntimePort` can route every page to the exact matching surface.
 */
export class DesktopCompilerService {
  private watcher?: fs.FSWatcher
  private debounceTimer?: ReturnType<typeof setTimeout>

  async buildOnce(projectDir: string, outDir: string): Promise<DesktopBuildEvent> {
    try {
      const result: CompileResult = await compileMiniProgram({
        sourceDir: projectDir,
        outputDir: outDir,
      })
      const manifest = result.manifest
      const pageRenderers: Record<string, RendererKind> = {}
      for (const page of manifest.pages) {
        pageRenderers[page.path] = resolvePageRenderer(manifest, page.path)
      }
      return { type: 'ready', outDir, manifest, pageRenderers }
    } catch (error) {
      return {
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  watch(
    projectDir: string,
    outDir: string,
    onEvent: (event: DesktopBuildEvent) => void,
  ): () => void {
    this.stop()
    const trigger = (): void => {
      if (this.debounceTimer) clearTimeout(this.debounceTimer)
      this.debounceTimer = setTimeout(() => {
        void this.buildOnce(projectDir, outDir).then(onEvent)
      }, 120)
    }

    trigger()
    this.watcher = fs.watch(projectDir, { recursive: true }, (_evt, filename) => {
      if (!filename) return
      const normalized = filename.split(path.sep).join('/')
      if (normalized.startsWith('node_modules/') || normalized.includes('/.git/')) return
      trigger()
    })

    return () => this.stop()
  }

  stop(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = undefined
    }
    this.watcher?.close()
    this.watcher = undefined
  }
}
