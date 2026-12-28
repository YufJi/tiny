import fsPromises from 'node:fs/promises'
import path from 'node:path'
import type { Diagnostic, Manifest } from '@tiny-devkit/manifest'
import type { CompileOptions, CompileResult } from './types'
import { compileMiniProgram } from './compile'

export type HmrUpdateKind = 'style' | 'template' | 'script' | 'full-reload'

export type HmrStylePatch = {
  ownerPath: string
  outputPath: string
  css: string
  lowPriorityCss?: string
  bincodeBase64?: string
}

export type HmrUpdatePayload = {
  kind: HmrUpdateKind
  ok: boolean
  changedFiles: string[]
  ownerPath?: string
  reason?: string
  durationMs: number
  diagnostics: Diagnostic[]
  stylePatch?: HmrStylePatch
  /** Updated `templates.js` source for Tier 2 service-side template hot swap. */
  templatesSource?: string
  result?: CompileResult
}

type IndexedFile = {
  kind: 'style' | 'template' | 'script' | 'wxs' | 'config' | 'asset'
  ownerPath: string
  outputPath?: string
  lowPriorityOutputPath?: string
  bincodeOutputPath?: string
}

export type IncrementalCompilerSession = {
  /** Perform initial clean build and construct the in-memory dependency index. */
  initialBuild(): Promise<CompileResult>
  /** Classify and incrementally rebuild after one or more source files changed. */
  handleChange(changedPaths: string | readonly string[]): Promise<HmrUpdatePayload>
  /** Current manifest from the latest successful build. */
  manifest(): Manifest | null
}

function normalizeRel(sourceDir: string, filePath: string): string {
  const abs = path.isAbsolute(filePath) ? filePath : path.resolve(sourceDir, filePath)
  return path.relative(sourceDir, abs).split(path.sep).join('/')
}

function topologySignature(manifest: Manifest): string {
  return JSON.stringify({
    pages: manifest.pages.map((p) => ({
      path: p.path,
      subpackage: p.subpackage,
      using: (p.configuration?.effective as { usingComponents?: unknown } | undefined)?.usingComponents,
      renderer: (p.configuration?.effective as { renderer?: unknown } | undefined)?.renderer,
    })),
    components: manifest.components.map((c) => ({
      path: c.path,
      using: (c.configuration?.effective as { usingComponents?: unknown } | undefined)?.usingComponents,
    })),
    subPackages: (manifest.subPackages ?? []).map((s) => ({
      root: s.root,
      independent: s.independent,
      pages: s.pages,
    })),
    tabBar: (manifest.app?.configuration?.effective as { tabBar?: unknown } | undefined)?.tabBar,
  })
}

function buildFileIndex(manifest: Manifest): Map<string, IndexedFile> {
  const index = new Map<string, IndexedFile>()

  const registerStyle = (ownerPath: string, style?: {
    sourcePath?: string
    outputPath?: string
    lowPriorityOutputPath?: string
    bincodeOutputPath?: string
  }): void => {
    if (!style?.sourcePath) return
    index.set(style.sourcePath, {
      kind: 'style',
      ownerPath,
      ...(style.outputPath ? { outputPath: style.outputPath } : {}),
      ...(style.lowPriorityOutputPath ? { lowPriorityOutputPath: style.lowPriorityOutputPath } : {}),
      ...(style.bincodeOutputPath ? { bincodeOutputPath: style.bincodeOutputPath } : {}),
    })
  }

  if (manifest.app?.style) registerStyle('app', manifest.app.style)
  if (manifest.app?.script?.sourcePath) {
    index.set(manifest.app.script.sourcePath, { kind: 'script', ownerPath: 'app' })
  }
  if (manifest.app?.configuration?.sourcePath) {
    index.set(manifest.app.configuration.sourcePath, { kind: 'config', ownerPath: 'app' })
  }

  for (const page of manifest.pages) {
    registerStyle(page.path, page.style)
    if (page.template?.sourcePath) {
      index.set(page.template.sourcePath, { kind: 'template', ownerPath: page.path })
    }
    if (page.script?.sourcePath) {
      index.set(page.script.sourcePath, { kind: 'script', ownerPath: page.path })
    }
    if (page.configuration?.sourcePath) {
      index.set(page.configuration.sourcePath, { kind: 'config', ownerPath: page.path })
    }
  }

  for (const component of manifest.components) {
    registerStyle(component.path, component.style)
    if (component.template?.sourcePath) {
      index.set(component.template.sourcePath, { kind: 'template', ownerPath: component.path })
    }
    if (component.script?.sourcePath) {
      index.set(component.script.sourcePath, { kind: 'script', ownerPath: component.path })
    }
    if (component.configuration?.sourcePath) {
      index.set(component.configuration.sourcePath, { kind: 'config', ownerPath: component.path })
    }
  }

  for (const style of manifest.styles ?? []) {
    if (!index.has(style.sourcePath)) {
      registerStyle(style.sourcePath, style)
    }
  }
  for (const asset of manifest.assets ?? []) {
    if (!index.has(asset.sourcePath)) {
      index.set(asset.sourcePath, { kind: 'asset', ownerPath: asset.sourcePath })
    }
  }
  return index
}

/**
 * Incremental compiler session with an in-memory dependency index (ADR-0037 Phase 4A).
 *
 * Classifies edits into Tier 1 (`style`), Tier 2 (`template`), Tier 3 (`script`),
 * or safe `full-reload` while avoiding full directory wipes (`clean: false`) on rebuilds.
 */
export function createIncrementalCompiler(options: CompileOptions): IncrementalCompilerSession {
  const sourceDir = path.resolve(options.sourceDir)
  let currentManifest: Manifest | null = null
  let currentTopology = ''
  let fileIndex = new Map<string, IndexedFile>()

  const updateIndex = (manifest: Manifest): void => {
    currentManifest = manifest
    currentTopology = topologySignature(manifest)
    fileIndex = buildFileIndex(manifest)
  }

  return {
    manifest() {
      return currentManifest
    },

    async initialBuild(): Promise<CompileResult> {
      const result = await compileMiniProgram({
        ...options,
        clean: options.clean ?? true,
      })
      updateIndex(result.manifest)
      return result
    },

    async handleChange(changedPaths: string | readonly string[]): Promise<HmrUpdatePayload> {
      const started = Date.now()
      const list = (Array.isArray(changedPaths) ? changedPaths : [changedPaths])
        .map((p) => normalizeRel(sourceDir, p))
        .filter((p) => p.length > 0)

      const prevTopology = currentTopology
      const matchedEntries = list.map((rel) => ({ rel, entry: fileIndex.get(rel) }))

      // Rebuild incrementally without wiping outputDir (`clean: false`).
      let result: CompileResult
      try {
        result = await compileMiniProgram({
          ...options,
          clean: false,
        })
      } catch (error) {
        return {
          kind: 'full-reload',
          ok: false,
          changedFiles: list,
          reason: error instanceof Error ? error.message : String(error),
          durationMs: Date.now() - started,
          diagnostics: [],
        }
      }

      const hasErrors = result.diagnostics.some((d) => d.severity === 'error')
      if (hasErrors) {
        return {
          kind: 'full-reload',
          ok: false,
          changedFiles: list,
          reason: 'compile-errors',
          durationMs: Date.now() - started,
          diagnostics: result.diagnostics,
          result,
        }
      }

      const nextTopology = topologySignature(result.manifest)
      updateIndex(result.manifest)

      if (prevTopology && prevTopology !== nextTopology) {
        return {
          kind: 'full-reload',
          ok: true,
          changedFiles: list,
          reason: 'topology-changed',
          durationMs: Date.now() - started,
          diagnostics: result.diagnostics,
          result,
        }
      }

      // Single-file Tier 1 style hot swap (zero state loss, zero flicker)
      if (matchedEntries.length === 1 && matchedEntries[0]!.entry?.kind === 'style') {
        const refreshed = fileIndex.get(matchedEntries[0]!.rel) ?? matchedEntries[0]!.entry
        if (refreshed.outputPath) {
          const css = await fsPromises
            .readFile(path.join(result.outputDir, refreshed.outputPath), 'utf8')
            .catch(() => undefined)
          if (css !== undefined) {
            const lowPriorityCss = refreshed.lowPriorityOutputPath
              ? await fsPromises
                  .readFile(path.join(result.outputDir, refreshed.lowPriorityOutputPath), 'utf8')
                  .catch(() => undefined)
              : undefined
            const bincodeBase64 = refreshed.bincodeOutputPath
              ? await fsPromises
                  .readFile(path.join(result.outputDir, refreshed.bincodeOutputPath))
                  .then((buf) => buf.toString('base64'))
                  .catch(() => undefined)
              : undefined
            return {
              kind: 'style',
              ok: true,
              changedFiles: list,
              ownerPath: refreshed.ownerPath,
              durationMs: Date.now() - started,
              diagnostics: result.diagnostics,
              stylePatch: {
                ownerPath: refreshed.ownerPath,
                outputPath: refreshed.outputPath,
                css,
                ...(lowPriorityCss ? { lowPriorityCss } : {}),
                ...(bincodeBase64 ? { bincodeBase64 } : {}),
              },
              result,
            }
          }
        }
      }

      // Single-file Tier 2 template hot swap (service-authoritative WXML)
      if (matchedEntries.length === 1 && matchedEntries[0]!.entry?.kind === 'template') {
        const entry = matchedEntries[0]!.entry
        const templatesRel = result.manifest.entries.templates
        const templatesSource = templatesRel
          ? await fsPromises
              .readFile(path.join(result.outputDir, templatesRel), 'utf8')
              .catch(() => undefined)
          : undefined
        if (templatesSource) {
          return {
            kind: 'template',
            ok: true,
            changedFiles: list,
            ownerPath: entry.ownerPath,
            durationMs: Date.now() - started,
            diagnostics: result.diagnostics,
            templatesSource,
            result,
          }
        }
      }

      // Single-file Tier 3 script change (state-preserved reload boundary)
      if (matchedEntries.length === 1 && matchedEntries[0]!.entry?.kind === 'script') {
        return {
          kind: 'script',
          ok: true,
          changedFiles: list,
          ownerPath: matchedEntries[0]!.entry.ownerPath,
          durationMs: Date.now() - started,
          diagnostics: result.diagnostics,
          result,
        }
      }

      return {
        kind: 'full-reload',
        ok: true,
        changedFiles: list,
        reason: matchedEntries.some((m) => m.entry?.kind === 'config')
          ? 'config-changed'
          : 'multi-or-unindexed-change',
        durationMs: Date.now() - started,
        diagnostics: result.diagnostics,
        result,
      }
    },
  }
}
