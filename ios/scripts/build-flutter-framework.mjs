#!/usr/bin/env node
/**
 * Build the Flutter xcframeworks used by TinyHost's Skyline × Flutter PoC.
 *
 * Requires the Flutter SDK (stable 3.50.x) on PATH or `FLUTTER_BIN=/path/to/flutter`.
 * Outputs go to `ios/Vendor/Flutter` (gitignored), the same location the Xcode
 * project references for `Flutter.xcframework` and `App.xcframework`.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const iosDir = path.resolve(scriptDir, '..')
const moduleDir = path.join(iosDir, 'skyline_flutter')
const outDir = path.join(iosDir, 'Vendor/Flutter')

if (!fs.existsSync(path.join(moduleDir, 'pubspec.yaml'))) {
  console.error(`Flutter module not found: ${moduleDir}`)
  process.exit(1)
}

const flutterBin = process.env.FLUTTER_BIN ?? 'flutter'
const result = spawnSync(
  flutterBin,
  [
    'build',
    'ios-framework',
    // Release AOT frameworks: debug-mode FlutterEngine refuses to start on a
    // physical iPhone unless launched by Flutter tooling/Xcode.
    '--release',
    '--no-profile',
    '--no-debug',
    '--no-tree-shake-icons',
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
console.log(`Flutter frameworks written to ${path.relative(iosDir, outDir)}`)
