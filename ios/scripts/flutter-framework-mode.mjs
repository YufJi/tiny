import fs from 'node:fs'
import path from 'node:path'

/**
 * Point `ios/Vendor/Flutter/Active` at the framework variant matching the
 * build target: Debug has the simulator JIT `kernel_blob.bin`, Release has the
 * device AOT binary that can be launched outside Xcode/Flutter tooling.
 */
export function activateFlutterFrameworks(iosDir, mode) {
  const base = path.join(iosDir, 'Vendor/Flutter')
  const target = path.join(base, mode)
  if (!fs.existsSync(path.join(target, 'Flutter.xcframework'))) {
    throw new Error(
      `Flutter frameworks for ${mode} not found at ${target}. Run "pnpm ios:assets" first.`,
    )
  }
  const active = path.join(base, 'Active')
  fs.rmSync(active, { recursive: true, force: true })
  fs.symlinkSync(mode, active, 'dir')

  // Mirror active Flutter.xcframework into TinyKit/Vendor so standalone SwiftPM
  // builds and `pnpm ios:tinykit:test` resolve `import Flutter` cleanly.
  const tinyKitVendor = path.join(iosDir, 'TinyKit/Vendor')
  fs.mkdirSync(tinyKitVendor, { recursive: true })
  const tinyKitFlutter = path.join(tinyKitVendor, 'Flutter.xcframework')
  fs.rmSync(tinyKitFlutter, { recursive: true, force: true })
  fs.symlinkSync('../../Vendor/Flutter/Active/Flutter.xcframework', tinyKitFlutter, 'dir')
  return active
}
