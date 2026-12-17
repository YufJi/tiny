#!/usr/bin/env node
/**
 * Pack the public @tiny package closure for local/offline distribution.
 *
 * This repository does not publish to the public npm registry. Packages are
 * listed in dependency order so an internal registry or archive can consume
 * them in a deterministic order. `@tiny/host-core-wasm` is intentionally
 * absent: the web SDK embeds its wasm.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const PNPM = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

const PACKAGE_DIRS = [
  'packages/css-units',
  'packages/manifest',
  'packages/bridge',
  'packages/wxs-runtime',
  'packages/stylesheet-compiler',
  'packages/template-compiler',
  'packages/api',
  'packages/runtime',
  'hosts/web-components',
  'hosts/web',
  'sdks/web',
  'tools/cli',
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
  const manifestPath = path.join(rootDir, packageDir, 'package.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.private) {
    throw new Error(`${manifest.name} is still private; remove "private": true before packing`)
  }
  if (!fs.existsSync(path.join(rootDir, packageDir, 'dist'))) {
    throw new Error(
      `${manifest.name} has no dist directory; run "pnpm build:glass-easel" first`,
    )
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
  for (const packageDir of PACKAGE_DIRS) {
    const manifest = readPackage(packageDir)
    runPnpm(['pack', '--pack-destination', options.out], path.join(rootDir, packageDir))
    const tarball = path.join(options.out, tarballName(manifest))
    if (!fs.existsSync(tarball)) {
      throw new Error(`expected tarball not found: ${tarball}`)
    }
    packed.push(path.relative(rootDir, tarball))
  }
  console.log(`\nPacked ${packed.length} packages into ${path.relative(rootDir, options.out)}:`)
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
