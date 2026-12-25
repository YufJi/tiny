#!/usr/bin/env node
/**
 * Run the TinyKit Swift Package tests on an iOS Simulator.
 *
 * Use `--package <dir>` to test the extracted release archive. Without it the
 * in-repo package is tested, which requires `pnpm ios:assets` (or a complete
 * `pnpm release:tinykit`) first.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { activateFlutterFrameworks } from './flutter-framework-mode.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const iosDir = path.resolve(scriptDir, '..')
const rootDir = path.resolve(iosDir, '..')
let packageDir = path.join(iosDir, 'TinyKit')

const args = process.argv.slice(2)
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === '--package') {
    const value = args[index + 1]
    if (!value || value.startsWith('--')) throw new Error('--package needs a value')
    packageDir = path.resolve(rootDir, value)
    index += 1
    continue
  }
  if (arg === '--help' || arg === '-h') {
    console.log('Usage: node ios/scripts/test-tinykit.mjs [--package <dir>]')
    process.exit(0)
  }
  throw new Error(`unknown option: ${arg}`)
}

if (process.platform !== 'darwin') {
  console.error('TinyKit tests require macOS with Xcode.')
  process.exit(1)
}

function command(commandName, commandArgs, options = {}) {
  return spawnSync(commandName, commandArgs, {
    cwd: rootDir,
    encoding: 'utf8',
    ...options,
  })
}

function run(commandName, commandArgs, options = {}) {
  const result = command(commandName, commandArgs, options)
  if (result.status !== 0) {
    const detail = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
    throw new Error(`${commandName} ${commandArgs.join(' ')} failed\n${detail}`)
  }
  return result.stdout ?? ''
}

function findDevice() {
  const payload = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', 'available', '-j']))
  const devices = Object.values(payload.devices ?? {}).flat()
  if (devices.length === 0) {
    throw new Error('No iOS simulator devices are available.')
  }
  const requested = process.env.TINY_IOS_DEVICE
  if (requested) {
    const match = devices.find((device) => device.udid === requested || device.name === requested)
    if (!match) throw new Error(`No simulator matches TINY_IOS_DEVICE=${requested}`)
    return match
  }
  return devices.find((device) => device.name.startsWith('iPhone')) ?? devices[0]
}

if (packageDir === path.join(iosDir, 'TinyKit')) {
  activateFlutterFrameworks(iosDir, 'Debug')
}

for (const relative of [
  'Package.swift',
  'Sources/TinyKit/Resources/Runtime/service-engine.js',
  'Sources/TinyKit/HostCoreGenerated/tiny_host_core_ffi.swift',
  'Sources/tiny_host_core_ffiFFI/include/tiny_host_core_ffiFFI.h',
  'Vendor/TinyHostCoreFFI.xcframework',
  'Vendor/Flutter.xcframework',
]) {
  if (!fs.existsSync(path.join(packageDir, relative))) {
    throw new Error(
      `TinyKit is incomplete (missing ${relative}); run "pnpm release:tinykit" first.`,
    )
  }
}

const device = findDevice()
console.log(`Simulator: ${device.name} (${device.udid})`)
if (device.state !== 'Booted') {
  console.log('Booting simulator...')
  command('xcrun', ['simctl', 'boot', device.udid], { stdio: 'inherit' })
  run('xcrun', ['simctl', 'bootstatus', device.udid, '-b'], { stdio: 'inherit' })
}

const archArgs = process.arch === 'arm64' ? ['ARCHS=arm64', 'ONLY_ACTIVE_ARCH=YES'] : []
const result = command('xcodebuild', [
  '-scheme', 'TinyKit',
  '-destination', `platform=iOS Simulator,id=${device.udid}`,
  '-derivedDataPath', path.join(iosDir, '.derived-tinykit-tests'),
  'CODE_SIGNING_ALLOWED=NO',
  ...archArgs,
  'test',
], {
  cwd: packageDir,
  stdio: 'inherit',
})
if (result.status !== 0) {
  throw new Error('TinyKit tests failed')
}
