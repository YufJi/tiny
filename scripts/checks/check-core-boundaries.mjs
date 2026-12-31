#!/usr/bin/env node
/**
 * Static architecture guard for the host-independent core engine (`tiny-devkit/tiny`).
 *
 * Ensures every core package, Rust crate, and Skyline Flutter renderer has:
 *   1. Zero dependency or source import on host adapters, SDKs, CLI/DevTools,
 *      iOS native code, website, examples, tests, or desktop-only embedders.
 *   2. Zero hardcoded cross-package relative path escapes (`../../..`) into
 *      non-core workspace directories.
 *   3. A complete, publishable JS/TS/WASM package closure (no `"private": true`
 *      left on core packages).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const CORE_JS_PACKAGE_DIRS = [
  'packages/css-units',
  'packages/manifest',
  'packages/bridge',
  'packages/wxs-runtime',
  'packages/stylesheet-compiler',
  'packages/template-compiler',
  'packages/compiler',
  'packages/api',
  'packages/runtime',
  'components/behaviors',
  'components/web',
  'components/skyline',
  'renderers/webview',
  'native/host-core-wasm',
  'native/skyline-css-wasm',
]

const CORE_RUST_CRATE_DIRS = [
  'native/host-core',
  'native/host-core-wasm',
  'native/host-core-ffi',
  'native/skyline-core',
  'native/skyline-css-wasm',
  'native/skyline-ffi',
]

const FORBIDDEN_PACKAGES = new Set([
  '@tiny-devkit/host-kit',
  '@tiny-devkit/host-native',
  '@tiny-devkit/host-web',
  '@tiny-devkit/host-ios',
  '@tiny-devkit/host-android',
  '@tiny-devkit/web-sdk',
  '@tiny-devkit/cli',
  '@tiny-devkit/devtool-simulator',
  '@tiny-devkit/devtool-desktop',
  '@tiny-devkit/desktop-skyline-embedder',
  '@tiny-devkit/website',
  'devtool',
  'tiny-example-web-embed',
])

const FORBIDDEN_ROOT_PREFIXES = [
  'hosts/',
  'host-native/',
  'sdks/',
  'apps/',
  'tools/',
  'ios/',
  'tests/',
  'website/',
  'examples/',
  'native/desktop-skyline-embedder/',
]

const FORBIDDEN_RUST_CRATES = [
  'tiny-desktop-skyline-embedder',
  'tiny_desktop_skyline_embedder',
]

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs'])
const SKIP_DIRS = new Set(['node_modules', 'dist', 'pkg', '.turbo', 'generated', 'target', 'build', '.dart_tool'])

const violations = []

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
}

function collectSourceFiles(dir) {
  const files = []
  if (!fs.existsSync(dir)) return files
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full))
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(full)
    }
  }
  return files
}

function readSpecifiers(source) {
  const clean = stripComments(source)
  const specifiers = []
  for (const match of clean.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) {
    specifiers.push(match[1])
  }
  for (const match of clean.matchAll(/\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    specifiers.push(match[1])
  }
  return [...new Set(specifiers)]
}

function isForbiddenPackage(specifier) {
  for (const pkg of FORBIDDEN_PACKAGES) {
    if (specifier === pkg || specifier.startsWith(`${pkg}/`)) return pkg
  }
  return null
}

function toPosix(p) {
  return p.split(path.sep).join('/')
}

// 1. Check all core JS/TS/WASM packages exist, are publishable, and have no non-core deps.
const corePkgDirSet = new Set(CORE_JS_PACKAGE_DIRS)
for (const root of ['packages', 'components']) {
  const rootPath = path.join(rootDir, root)
  if (!fs.existsSync(rootPath)) continue
  for (const entry of fs.readdirSync(rootPath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const rel = `${root}/${entry.name}`
    if (fs.existsSync(path.join(rootDir, rel, 'package.json')) && !corePkgDirSet.has(rel)) {
      violations.push(`${rel}: unregistered core package directory (add to check-core-boundaries.mjs)`)
    }
  }
}

for (const pkgDir of CORE_JS_PACKAGE_DIRS) {
  const fullPkgDir = path.join(rootDir, pkgDir)
  const manifestPath = path.join(fullPkgDir, 'package.json')
  if (!fs.existsSync(manifestPath)) {
    violations.push(`${pkgDir}: missing package.json`)
    continue
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.private === true) {
    violations.push(`${pkgDir}/package.json (${manifest.name}): core package must not be private`)
  }
  if (!String(manifest.name ?? '').startsWith('@tiny-devkit/')) {
    violations.push(`${pkgDir}/package.json: expected @tiny-devkit/* scope, got "${manifest.name}"`)
  }
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const depName of Object.keys(manifest[field] ?? {})) {
      if (FORBIDDEN_PACKAGES.has(depName)) {
        violations.push(`${pkgDir}/package.json (${field}): forbidden non-core dependency "${depName}"`)
      }
    }
  }

  // Scan package source files (`src/` and top-level `index.*`)
  const filesToScan = [
    ...collectSourceFiles(path.join(fullPkgDir, 'src')),
    ...['index.mjs', 'index.cjs', 'index.js', 'index.ts']
      .map((name) => path.join(fullPkgDir, name))
      .filter((full) => fs.existsSync(full)),
  ]
  for (const file of filesToScan) {
    const relFile = toPosix(path.relative(rootDir, file))
    const source = fs.readFileSync(file, 'utf8')
    for (const specifier of readSpecifiers(source)) {
      const forbiddenPkg = isForbiddenPackage(specifier)
      if (forbiddenPkg) {
        violations.push(`${relFile}: imports forbidden non-core package "${specifier}"`)
        continue
      }
      if (specifier.startsWith('.')) {
        const resolved = toPosix(path.relative(rootDir, path.resolve(path.dirname(file), specifier)))
        if (FORBIDDEN_ROOT_PREFIXES.some((prefix) => resolved === prefix.slice(0, -1) || resolved.startsWith(prefix))) {
          violations.push(`${relFile}: relative import "${specifier}" escapes into non-core "${resolved}"`)
        }
      }
    }
  }
}

// 2. Check core Rust crates have no dependency on desktop embedder or non-core directories.
for (const crateDir of CORE_RUST_CRATE_DIRS) {
  const cargoTomlPath = path.join(rootDir, crateDir, 'Cargo.toml')
  if (!fs.existsSync(cargoTomlPath)) {
    violations.push(`${crateDir}: missing Cargo.toml`)
    continue
  }
  const cargoToml = fs.readFileSync(cargoTomlPath, 'utf8')
  for (const forbiddenCrate of FORBIDDEN_RUST_CRATES) {
    if (cargoToml.includes(forbiddenCrate)) {
      violations.push(`${crateDir}/Cargo.toml: references forbidden non-core crate "${forbiddenCrate}"`)
    }
  }
  for (const match of cargoToml.matchAll(/path\s*=\s*"([^"]+)"/g)) {
    const resolved = toPosix(path.relative(rootDir, path.resolve(path.join(rootDir, crateDir), match[1])))
    if (FORBIDDEN_ROOT_PREFIXES.some((prefix) => resolved === prefix.slice(0, -1) || resolved.startsWith(prefix))) {
      violations.push(`${crateDir}/Cargo.toml: path dependency "${match[1]}" escapes into non-core "${resolved}"`)
    }
  }
}

// 3. Check Skyline Flutter renderer lives in core `renderers/skyline-flutter` (and old `sdks/flutter` is gone).
const skylineFlutterPubspec = path.join(rootDir, 'renderers/skyline-flutter/pubspec.yaml')
if (!fs.existsSync(skylineFlutterPubspec)) {
  violations.push('renderers/skyline-flutter/pubspec.yaml: missing core Skyline Flutter renderer')
} else {
  const pubspec = fs
    .readFileSync(skylineFlutterPubspec, 'utf8')
    .replace(/#.*$/gm, '')
  for (const match of pubspec.matchAll(/\bpath\s*:\s*['"]?([^\s'"]+)['"]?/g)) {
    const resolved = toPosix(
      path.relative(rootDir, path.resolve(path.dirname(skylineFlutterPubspec), match[1])),
    )
    if (FORBIDDEN_ROOT_PREFIXES.some((prefix) => resolved === prefix.slice(0, -1) || resolved.startsWith(prefix))) {
      violations.push(`renderers/skyline-flutter/pubspec.yaml: path dependency "${match[1]}" escapes into non-core "${resolved}"`)
    }
  }
}
if (fs.existsSync(path.join(rootDir, 'sdks/flutter'))) {
  violations.push('sdks/flutter still exists; Skyline Flutter renderer must live only at renderers/skyline-flutter')
}

// 4. Assert no host/tooling/site/test directories live in the pure core repository.
for (const forbiddenDir of [
  'hosts',
  'host-native',
  'sdks',
  'apps',
  'tools',
  'ios',
  'tests',
  'website',
  'examples',
  'native/desktop-skyline-embedder',
]) {
  if (fs.existsSync(path.join(rootDir, forbiddenDir))) {
    violations.push(`${forbiddenDir}/ must not exist in the pure core repository tiny-devkit/tiny`)
  }
}

// 5. Enforce renderer/component decoupling: `renderers/webview` is pure DOM rendering
//    and must never depend on concrete component libraries or `@tiny-devkit/api`.
const webviewRendererPkg = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'renderers/webview/package.json'), 'utf8'),
)
for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
  for (const dep of Object.keys(webviewRendererPkg[section] ?? {})) {
    if (
      dep === '@tiny-devkit/components-web'
      || dep === '@tiny-devkit/components-skyline'
      || dep === '@tiny-devkit/api'
    ) {
      violations.push(
        `renderers/webview/package.json: ${section} must not depend on "${dep}" (compose in host-native / host-web)`,
      )
    }
  }
}
for (const file of collectSourceFiles(path.join(rootDir, 'renderers/webview/src'))) {
  const relFile = toPosix(path.relative(rootDir, file))
  const source = fs.readFileSync(file, 'utf8')
  for (const specifier of readSpecifiers(source)) {
    if (
      specifier === '@tiny-devkit/components-web'
      || specifier.startsWith('@tiny-devkit/components-web/')
      || specifier === '@tiny-devkit/components-skyline'
      || specifier.startsWith('@tiny-devkit/components-skyline/')
      || specifier === '@tiny-devkit/api'
      || specifier.startsWith('@tiny-devkit/api/')
    ) {
      violations.push(`${relFile}: renderers/webview must not import "${specifier}" (inject via WebViewBuiltinComponentProvider)`)
    }
  }
}

if (violations.length > 0) {
  console.error('Core boundary check failed:')
  for (const violation of violations) console.error(`  ${violation}`)
  process.exit(1)
}

console.log(
  `Core boundaries OK (${CORE_JS_PACKAGE_DIRS.length} JS/WASM packages, ` +
    `${CORE_RUST_CRATE_DIRS.length} Rust crates, renderers/skyline-flutter verified).`,
)
