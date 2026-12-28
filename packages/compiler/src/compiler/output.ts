import fs from 'node:fs/promises'
import path from 'node:path'
import { build as esbuild } from 'esbuild'
import type { Manifest } from '../types'
import {
  copyFile,
  diagnostic,
  toPosixPath,
  writeFileWithSourceMap,
} from '../utils'
import { outputPath, type CompilerContext } from './context'
import type { Project } from './project'

/**
 * Copies every packaged file that is not a compiler input, preserving its
 * app-root path. The compiler does not inspect sizes, MIME types or content:
 * the runtime resolves references and asks the host to load them.
 */
export async function copyAssets(context: CompilerContext, project: Project): Promise<void> {
  const sourceExtensions = [
    ...context.extensions.script,
    ...context.extensions.template,
    ...context.extensions.style,
    ...context.extensions.templateScript,
    ...context.extensions.config,
  ].map((extension) => extension.toLowerCase())
  // Worker scripts are shipped verbatim: they run in their own thread and are
  // not part of the service bundle.
  const workersRoot = project.appConfig.workers ? `${project.appConfig.workers}/` : undefined
  for (const [virtual, sourcePath] of project.files) {
    const lower = virtual.toLowerCase()
    const isWorker = workersRoot !== undefined && virtual.startsWith(workersRoot)
    if (!isWorker && sourceExtensions.some((extension) => lower.endsWith(extension))) continue
    await copyFile(sourcePath, outputPath(context, virtual))
    context.assets.push({ path: virtual, sourcePath: virtual })
  }
}

/**
 * Emits the service thread entry point: `service.js` imports every
 * page/component script and is bundled. The split-tree renderer consumes
 * `templates.js` directly, so no `render.js` wrapper is emitted.
 */
export async function writeEntryArtifacts(
  context: CompilerContext,
  manifest: Manifest,
): Promise<void> {
  const mainArtifacts = [
    ...manifest.pages.filter((page) => !page.subpackage),
    ...manifest.components.filter((component) => !component.subpackage),
  ]
  await emitServiceEntry(context, 'service.js', [
    manifest.app?.script?.path,
    ...mainArtifacts.map((artifact) => artifact.script?.path),
  ])

  const packageEntries: string[] = []
  for (const pkg of manifest.subPackages ?? []) {
    if (!pkg.service) continue
    const packageArtifacts = [
      ...manifest.pages.filter((page) => page.subpackage === pkg.root),
      ...manifest.components.filter((component) => component.subpackage === pkg.root),
    ]
    await emitServiceEntry(context, pkg.service, packageArtifacts.map((artifact) => artifact.script?.path))
    packageEntries.push(pkg.service)
  }

  await withNeutralModuleBoundary(context.options.outputDir, async () => {
    // Bundle the split entries together with code splitting: modules used by more
    // than one package land in `chunks/` and are imported once at runtime, so
    // cross-package module state stays single-instance (WeChat's main-package
    // module-table behaviour).
    await bundleServiceEntries(context, ['service.js', ...packageEntries])

    // iOS has no native ESM loader. Build one eager bundle for it so shared
    // modules still have a single instance; browser hosts use the split entries.
    const allScripts = [
      manifest.app?.script?.path,
      ...manifest.pages.map((page) => page.script?.path),
      ...manifest.components.map((component) => component.script?.path),
    ]
    await emitServiceEntry(context, 'service.all.js', allScripts)
    await bundleServiceEntry(context, 'service.all.js')
  })
}

/**
 * Prevents esbuild from inheriting `"type": "module"` from an ancestor host
 * repository's `package.json` (which would force CommonJS mini-program `.js`
 * files using `module.exports` / `require` to be wrapped as ESM without
 * `module` / `exports` bindings).
 */
async function withNeutralModuleBoundary<T>(
  outputDir: string,
  run: () => Promise<T>,
): Promise<T> {
  const boundaryPath = path.join(path.resolve(outputDir), 'package.json')
  let created = false
  try {
    await fs.writeFile(boundaryPath, '{}\n', { flag: 'wx' })
    created = true
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
  }
  try {
    return await run()
  } finally {
    if (created) {
      await fs.rm(boundaryPath, { force: true })
    }
  }
}

async function emitServiceEntry(
  context: CompilerContext,
  entryRelativePath: string,
  scripts: Array<string | undefined>,
): Promise<void> {
  const imports = scripts.filter((value): value is string => Boolean(value))
  const content = imports
    .map((scriptPath) => `import './${toPosixPath(scriptPath)}'`)
    .join('\n') + '\n'
  await writeFileWithSourceMap(outputPath(context, entryRelativePath), content)
}

async function bundleServiceEntries(
  context: CompilerContext,
  entryRelativePaths: string[],
): Promise<void> {
  if (entryRelativePaths.length === 0) return
  try {
    await esbuild({
      entryPoints: entryRelativePaths.map((entry) => outputPath(context, entry)),
      outdir: path.resolve(context.options.outputDir),
      entryNames: '[name]',
      chunkNames: 'chunks/[name]-[hash]',
      splitting: true,
      bundle: true,
      allowOverwrite: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2019',
      sourcemap: true,
      logLevel: 'silent',
      absWorkingDir: path.resolve(context.options.outputDir),
    })
  } catch (error) {
    context.diagnostics.push(diagnostic(
      'warning',
      'SCRIPT_BUNDLE_ERROR',
      `Unable to bundle service entries: ${error instanceof Error ? error.message : String(error)}`,
    ))
  }
}

async function bundleServiceEntry(
  context: CompilerContext,
  entryRelativePath: string,
): Promise<void> {
  const entry = outputPath(context, entryRelativePath)
  try {
    await esbuild({
      entryPoints: [entry],
      outfile: entry,
      bundle: true,
      allowOverwrite: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2019',
      sourcemap: true,
      logLevel: 'silent',
      absWorkingDir: path.resolve(context.options.outputDir),
    })
  } catch (error) {
    context.diagnostics.push(diagnostic(
      'warning',
      'SCRIPT_BUNDLE_ERROR',
      `Unable to bundle ${entryRelativePath}: ${error instanceof Error ? error.message : String(error)}`,
    ))
  }
}
