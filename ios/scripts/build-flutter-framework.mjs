#!/usr/bin/env node
/**
 * Build the Flutter xcframeworks used by the iOS Skyline renderer.
 *
 * Requires the Flutter SDK (stable 3.50.x) on PATH or `FLUTTER_BIN=/path/to/flutter`.
 * Outputs go to `ios/Vendor/Flutter/{Debug,Release}` (gitignored).
 *
 * Both variants are needed: the simulator needs the Debug (JIT) App.framework
 * with its `kernel_blob.bin`; a physical iPhone needs the Release AOT one (a
 * debug FlutterEngine crashes when launched outside Xcode/Flutter tooling).
 * sim.mjs / device.mjs point `ios/Vendor/Flutter/Active` at the right variant.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const iosDir = path.resolve(scriptDir, '..')
const rootDir = path.resolve(iosDir, '..')
const moduleDir = path.join(rootDir, 'sdks/flutter/skyline_flutter')
const outDir = path.join(iosDir, 'Vendor/Flutter')

if (!fs.existsSync(path.join(moduleDir, 'pubspec.yaml'))) {
  console.error(`Flutter module not found: ${moduleDir}`)
  process.exit(1)
}

const flutterBin = process.env.FLUTTER_BIN ?? 'flutter'
const modes = [
  ['--debug', '--no-release'],
  ['--release', '--no-debug'],
]
for (const [mode, other] of modes) {
  const result = spawnSync(
    flutterBin,
    [
      'build',
      'ios-framework',
      mode,
      other,
      '--no-profile',
      '--no-tree-shake-icons',
      ...(process.env.TINY_FLUTTER_CODESIGN === '1' ? [] : ['--no-codesign']),
      '--output',
      outDir,
    ],
    { cwd: moduleDir, stdio: 'inherit', env: process.env },
  )
  if (result.error) {
    console.error(
      `Unable to run "${flutterBin}". Install Flutter 3.50.x and add it to PATH, ` +
      'or set FLUTTER_BIN to the flutter executable.',
    )
    console.error(result.error.message)
    process.exit(1)
  }
  if (result.status !== 0) process.exit(result.status ?? 1)
}
console.log(`Flutter frameworks written to ${path.relative(iosDir, outDir)}/{Debug,Release}`)
