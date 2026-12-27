#!/usr/bin/env node
/**
 * Build a self-contained TinyKit Swift Package for local/offline distribution.
 *
 * The source checkout keeps generated FFI bindings, runtime JS resources and
 * the Rust XCFramework out of git. A release archive copies the current package
 * plus those generated artifacts, so consumers do not need the monorepo or its
 * pnpm scripts.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { activateFlutterFrameworks } from './flutter-framework-mode.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const iosDir = path.resolve(scriptDir, '..')
const rootDir = path.resolve(iosDir, '..')
const packageDir = path.join(iosDir, 'TinyKit')
const runtimeDist = path.join(rootDir, 'hosts/ios/dist')
const runtimeResources = path.join(packageDir, 'Sources/TinyKit/Resources/Runtime')
const xcframework = path.join(packageDir, 'Vendor/TinyHostCoreFFI.xcframework')
const flutterXcframework = path.join(packageDir, 'Vendor/Flutter.xcframework')
const ffiSwift = path.join(packageDir, 'Sources/TinyKit/HostCoreGenerated/tiny_host_core_ffi.swift')
const ffiHeader = path.join(
  packageDir,
  'Sources/tiny_host_core_ffiFFI/include/tiny_host_core_ffiFFI.h',
)
const defaultVersion = fs.readFileSync(path.join(packageDir, 'VERSION'), 'utf8').trim()
const rustTargets = 'aarch64-apple-ios-sim,aarch64-apple-ios'

function usage() {
  console.log(`Usage:
  node ios/scripts/package-tinykit.mjs [--out <dir>] [--skip-build]

Options:
  --out <dir>    release output directory (default: .cache/release-packages)
  --skip-build   reuse the generated TinyKit/FFI/runtime artifacts`)
}

function parseArgs(argv) {
  const options = {
    out: path.join(rootDir, '.cache/release-packages'),
    skipBuild: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      usage()
      process.exit(0)
    }
    if (arg === '--skip-build') {
      options.skipBuild = true
      continue
    }
    if (arg === '--out') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        throw new Error('--out needs a value')
      }
      options.out = path.resolve(rootDir, value)
      index += 1
      continue
    }
    throw new Error(`unknown option: ${arg}`)
  }
  return options
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    stdio: 'inherit',
    ...options,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed`)
  }
}

function ensureFile(file, hint) {
  if (!fs.existsSync(file)) {
    throw new Error(`Missing ${path.relative(rootDir, file)}. ${hint}`)
  }
}

async function buildGeneratedArtifacts() {
  console.log('Building @tiny-devkit/host-ios and its dependencies...')
  run('pnpm', ['--filter', '@tiny-devkit/host-ios...', 'build'])
  console.log('Building TinyKit HostCore XCFramework and UniFFI bindings...')
  run(process.execPath, [path.join(iosDir, 'scripts/build-host-core-ffi.mjs')], {
    env: {
      ...process.env,
      TINY_IOS_RUST_TARGETS: rustTargets,
    },
  })
  console.log('Building Flutter XCFrameworks for Skyline...')
  run(process.execPath, [path.join(iosDir, 'scripts/build-flutter-framework.mjs')])
  activateFlutterFrameworks(iosDir, 'Debug')

  const www = path.join(runtimeResources, 'www')
  await fsp.rm(www, { recursive: true, force: true })
  await fsp.rm(path.join(runtimeResources, 'service-engine.js'), { force: true })
  await fsp.mkdir(runtimeResources, { recursive: true })
  await fsp.cp(path.join(runtimeDist, 'web'), www, { recursive: true })
  await fsp.copyFile(
    path.join(runtimeDist, 'service/service-engine.js'),
    path.join(runtimeResources, 'service-engine.js'),
  )
}

function copyFilter(source) {
  const relative = path.relative(packageDir, source).split(path.sep).join('/')
  if (relative === '.build' || relative.startsWith('.build/')) return false
  if (relative === '.swiftpm' || relative.startsWith('.swiftpm/')) return false
  if (relative === 'Vendor/Flutter.xcframework' || relative.startsWith('Vendor/Flutter.xcframework/')) {
    return false
  }
  if (relative.endsWith('.DS_Store')) return false
  if (relative.endsWith('.gitkeep')) return false
  return true
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (!options.skipBuild) {
    await buildGeneratedArtifacts()
  }

  for (const [file, hint] of [
    [ffiSwift, 'Run without --skip-build first.'],
    [ffiHeader, 'Run without --skip-build first.'],
    [xcframework, 'Run without --skip-build first.'],
    [flutterXcframework, 'Run without --skip-build first.'],
    [path.join(runtimeResources, 'service-engine.js'), 'Run without --skip-build first.'],
    [path.join(runtimeResources, 'www/render.html'), 'Run without --skip-build first.'],
    [path.join(xcframework, 'ios-arm64-simulator/libtiny_host_core_ffi.a'), 'The XCFramework needs a simulator slice.'],
    [path.join(xcframework, 'ios-arm64/libtiny_host_core_ffi.a'), 'The XCFramework needs a device slice.'],
  ]) {
    ensureFile(file, hint)
  }

  const outputRoot = path.join(options.out, `tinykit-${defaultVersion}`)
  const targetDir = path.join(outputRoot, 'TinyKit')
  const zipPath = path.join(options.out, `tinykit-${defaultVersion}.zip`)
  await fsp.rm(outputRoot, { recursive: true, force: true })
  await fsp.rm(zipPath, { force: true })
  await fsp.mkdir(targetDir, { recursive: true })
  await fsp.cp(packageDir, targetDir, {
    recursive: true,
    filter: copyFilter,
  })
  // Copy the resolved Flutter.xcframework directory so the release archive is
  // self-contained instead of carrying a relative symlink outside the package.
  const resolvedFlutterXcframework = await fsp.realpath(flutterXcframework)
  await fsp.cp(
    resolvedFlutterXcframework,
    path.join(targetDir, 'Vendor/Flutter.xcframework'),
    { recursive: true },
  )
  await fsp.copyFile(path.join(rootDir, 'LICENSE'), path.join(targetDir, 'LICENSE'))

  const git = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: rootDir,
    encoding: 'utf8',
  })
  const release = {
    name: 'TinyKit',
    version: defaultVersion,
    commit: git.status === 0 ? git.stdout.trim() : undefined,
    builtAt: new Date().toISOString(),
    xcframework: [
      'ios-arm64-simulator',
      'ios-arm64',
    ],
  }
  await fsp.writeFile(
    path.join(targetDir, 'RELEASE.json'),
    `${JSON.stringify(release, null, 2)}\n`,
  )
  for (const file of ['README.md', 'VERSION', 'LICENSE', 'RELEASE.json']) {
    await fsp.chmod(path.join(targetDir, file), 0o644).catch(() => undefined)
  }

  if (process.platform !== 'darwin') {
    throw new Error('TinyKit archives currently require macOS (ditto).')
  }
  run('ditto', [
    '-c', '-k', '--norsrc', '--noextattr', '--noqtn', '--noacl', '--keepParent',
    targetDir,
    zipPath,
  ])
  const digest = crypto.createHash('sha256').update(await fsp.readFile(zipPath)).digest('hex')
  await fsp.writeFile(`${zipPath}.sha256`, `${digest}  ${path.basename(zipPath)}\n`)

  console.log(`\nTinyKit ${defaultVersion} packaged.`)
  console.log(`  package: ${path.relative(rootDir, targetDir)}`)
  console.log(`  archive: ${path.relative(rootDir, zipPath)}`)
  console.log(`  sha256:  ${digest}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
