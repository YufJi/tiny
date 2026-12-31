#!/usr/bin/env node
/**
 * Pack the publishable @tiny-devkit core package closure for local/offline or
 * private registry distribution.
 *
 * Packages are listed in topological dependency order so an internal registry
 * or archive can install them deterministically.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const PNPM = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

const CORE_PACKAGE_DIRS = [
  'packages/css-units',
  'packages/manifest',
  'packages/bridge',
  'packages/wxs-runtime',
  'packages/stylesheet-compiler',
  'packages/template-compiler',
  'native/skyline-css-wasm',
  'packages/compiler',
  'packages/api',
  'packages/runtime',
  'components/behaviors',
  'renderers/webview',
  'components/web',
  'components/skyline',
  'native/host-core-wasm',
]

const USAGE = `Usage:
  node scripts/release/release-packages.mjs pack [--out <dir>]

Packages are built first by the root script:
  pnpm release:pack`

function parseArgs(argv) {
  const [command, ...rest] = argv
  const options = {
    out: path.join(rootDir, '.cache/release-packages'),
  }
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]
    if (arg === '--out') {
      const value = rest[index + 1]
      if (!value || value.startsWith('--')) {
        throw new Error(`${arg} needs a value`)
      }
      options.out = path.resolve(rootDir, value)
      index += 1
      continue
    }
    throw new Error(`unknown option: ${arg}`)
  }
  if (command !== 'pack') {
    throw new Error(command ? `unknown command: ${command}` : 'missing command')
  }
  return { command, options }
}

function readPackage(packageDir) {
  const fullDir = path.join(rootDir, packageDir)
  const manifestPath = path.join(fullDir, 'package.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.private) {
    throw new Error(`${manifest.name} is still private; remove "private": true before packing`)
  }
  const hasDist = fs.existsSync(path.join(fullDir, 'dist'))
  const hasPkg = fs.existsSync(path.join(fullDir, 'pkg'))
  if (!hasDist && !hasPkg) {
    throw new Error(
      `${manifest.name} has no built output (dist/ or pkg/); run "pnpm build" first`,
    )
  }
  if (hasPkg) {
    fs.rmSync(path.join(fullDir, 'pkg/.gitignore'), { force: true })
  }
  return manifest
}

function runPnpm(args, cwd) {
  const result = spawnSync(PNPM, args, { cwd, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`pnpm ${args.join(' ')} failed with exit code ${result.status}`)
  }
}

function tarballName(manifest) {
  return `${manifest.name.replace(/^@/, '').replace('/', '-')}-${manifest.version}.tgz`
}

function pack(options) {
  fs.rmSync(options.out, { recursive: true, force: true })
  fs.mkdirSync(options.out, { recursive: true })
  const packed = []
  for (const packageDir of CORE_PACKAGE_DIRS) {
    const manifest = readPackage(packageDir)
    runPnpm(['pack', '--pack-destination', options.out], path.join(rootDir, packageDir))
    const tarball = path.join(options.out, tarballName(manifest))
    if (!fs.existsSync(tarball)) {
      throw new Error(`expected tarball not found: ${tarball}`)
    }
    packed.push(path.relative(rootDir, tarball))
  }
  console.log(`\nPacked ${packed.length} core packages into ${path.relative(rootDir, options.out)}:`)
  for (const file of packed) console.log(`  ${file}`)
}

try {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(USAGE)
    process.exit(0)
  }
  const { command, options } = parseArgs(process.argv.slice(2))
  if (command === 'pack') pack(options)
} catch (error) {
  console.error(`release-packages: ${error instanceof Error ? error.message : String(error)}`)
  console.error(USAGE)
  process.exit(1)
}
