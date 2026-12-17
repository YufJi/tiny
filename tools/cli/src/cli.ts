import fs from 'node:fs/promises'
import path from 'node:path'
import { compileMiniProgram } from './compile'
import type { Diagnostic } from '@tiny/manifest'

export type RunCliIO = {
  cwd?: string
  stdout?: (line: string) => void
  stderr?: (line: string) => void
}

const HELP = `Tiny mini-program CLI

Usage:
  tiny build [project] [options]
  tiny help
  tiny version

Commands:
  build              Compile a mini-program into runtime artifacts
  help               Show this help
  version            Print the CLI version

Build options:
  --out <dir>        Output directory (default: ./dist)
  --no-clean         Keep files already present in the output directory
  --no-typecheck     Skip TypeScript semantic checks

The output directory holds manifest.json and every runtime artifact. Serve it
over HTTP and pass its URL to mountTinyProgram({ container, source }).`

async function readCliVersion(): Promise<string> {
  try {
    const entry = process.argv[1]
    if (!entry) return '0.0.0'
    const packageJson = path.resolve(path.dirname(await fs.realpath(entry)), '../package.json')
    const parsed = JSON.parse(await fs.readFile(packageJson, 'utf8')) as { version?: string }
    return parsed.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function formatDiagnostic(diagnostic: Diagnostic): string {
  const location = diagnostic.file
    ? `${diagnostic.file}${diagnostic.location ? `:${diagnostic.location.line}:${diagnostic.location.column}` : ''}`
    : ''
  return `${location ? `${location} ` : ''}${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`
}

type BuildArgs = {
  project: string
  out: string
  clean: boolean
  typecheck: boolean | undefined
}

type ParsedBuildArgs = { ok: true; value: BuildArgs } | { ok: false; error: string }

function parseBuildArgs(args: string[], cwd: string): ParsedBuildArgs {
  let project: string | undefined
  let out = 'dist'
  let clean = true
  let typecheck: boolean | undefined
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!
    if (arg === '--out') {
      const value = args[index + 1]
      if (!value || value.startsWith('--')) return { ok: false, error: '--out needs a directory' }
      out = value
      index += 1
      continue
    }
    if (arg === '--no-clean') {
      clean = false
      continue
    }
    if (arg === '--no-typecheck') {
      typecheck = false
      continue
    }
    if (arg === '--help' || arg === '-h') {
      return { ok: false, error: '__help__' }
    }
    if (arg.startsWith('-')) return { ok: false, error: `unknown option: ${arg}` }
    if (project !== undefined) return { ok: false, error: `unexpected argument: ${arg}` }
    project = arg
  }
  return {
    ok: true,
    value: {
      project: path.resolve(cwd, project ?? '.'),
      out: path.resolve(cwd, out),
      clean,
      typecheck,
    },
  }
}

/**
 * Run one CLI invocation without touching `process.argv` or `process.exitCode`,
 * so the bin wrapper, tests and other tools can share it.
 */
export async function runCli(argv: string[], io: RunCliIO = {}): Promise<number> {
  const stdout = io.stdout ?? ((line: string) => process.stdout.write(`${line}\n`))
  const stderr = io.stderr ?? ((line: string) => process.stderr.write(`${line}\n`))
  const cwd = io.cwd ?? process.cwd()
  const [command, ...rest] = argv

  if (!command || command === 'help' || command === '--help' || command === '-h') {
    stdout(HELP)
    return 0
  }
  if (command === 'version' || command === '--version' || command === '-v') {
    stdout(await readCliVersion())
    return 0
  }
  if (command !== 'build') {
    stderr(`Unknown command: ${command}`)
    stderr('')
    stderr(HELP)
    return 1
  }

  const parsed = parseBuildArgs(rest, cwd)
  if (!parsed.ok) {
    if (parsed.error === '__help__') {
      stdout(HELP)
      return 0
    }
    stderr(parsed.error)
    return 1
  }

  const startedAt = Date.now()
  try {
    const result = await compileMiniProgram({
      sourceDir: parsed.value.project,
      outputDir: parsed.value.out,
      clean: parsed.value.clean,
      ...(parsed.value.typecheck === false ? { typecheck: false } : {}),
    })
    const diagnostics = result.diagnostics.filter((diagnostic) => diagnostic.severity !== 'info')
    for (const diagnostic of diagnostics) {
      (diagnostic.severity === 'error' ? stderr : stdout)(formatDiagnostic(diagnostic))
    }
    const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')
    const warnings = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'warning')
    const relativeOut = path.relative(cwd, result.outputDir) || '.'
    if (errors.length > 0) {
      stderr(
        `Build failed: ${errors.length} error(s), ${warnings.length} warning(s) ` +
          `(${Date.now() - startedAt}ms)`,
      )
      return 1
    }
    stdout(
      `Built ${result.manifest.pages.length} page(s) and ${result.manifest.components.length} ` +
        `component(s) into ${relativeOut} ` +
        `(${warnings.length} warning(s), ${Date.now() - startedAt}ms)`,
    )
    return 0
  } catch (error) {
    stderr(`Build failed: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
