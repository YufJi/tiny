import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function collectFiles(dir, ext) {
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...collectFiles(full, ext))
    else if (entry.isFile() && entry.name.endsWith(ext)) files.push(full)
  }
  return files
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
}

const violations = []

// ---------------------------------------------------------------------------
// 1. Flutter `sdks/flutter/skyline_flutter/lib` — strict 6-layer DAG + dart:ffi quarantine
// ---------------------------------------------------------------------------
const flutterLibDir = path.join(rootDir, 'sdks/flutter/skyline_flutter/lib')
const dartFiles = collectFiles(flutterLibDir, '.dart')
const dartLayerRank = {
  protocol: 1,
  interaction: 2,
  rendering: 3,
  controller: 4,
  widgets: 5,
  ffi: 6,
}

function dartLayerOf(relPath) {
  const seg = relPath.split('/')[0]
  return seg in dartLayerRank ? seg : null
}

function readDartImports(file) {
  const clean = stripComments(fs.readFileSync(file, 'utf8'))
  const imports = []
  for (const m of clean.matchAll(/^(?:import|export)\s+['"]([^'"]+)['"]/gm)) {
    imports.push(m[1])
  }
  return imports
}

for (const file of dartFiles) {
  const rel = path.relative(flutterLibDir, file).split(path.sep).join('/')
  const fromLayer = dartLayerOf(rel)
  for (const spec of readDartImports(file)) {
    if (spec === 'dart:ffi' && fromLayer !== 'ffi') {
      violations.push(`flutter:${rel} imports dart:ffi (dart:ffi is strictly quarantined to lib/ffi/)`)
    }
    if (fromLayer === 'protocol' && spec.startsWith('package:flutter/')) {
      violations.push(`flutter:${rel} imports ${spec} (lib/protocol/ must stay pure Dart)`)
    }
    if (!spec.startsWith('dart:') && !spec.startsWith('package:')) {
      const targetFull = path.resolve(path.dirname(file), spec)
      const targetRel = path.relative(flutterLibDir, targetFull).split(path.sep).join('/')
      const targetLayer = dartLayerOf(targetRel)
      if (fromLayer && targetLayer && dartLayerRank[targetLayer] > dartLayerRank[fromLayer]) {
        violations.push(
          `flutter:${rel} (${fromLayer}) -> ${targetRel} (${targetLayer}) violates unidirectional 6-layer DAG`,
        )
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Rust `native/skyline-core/src` — acyclic layered module boundaries
// ---------------------------------------------------------------------------
const rustCoreSrcDir = path.join(rootDir, 'native/skyline-core/src')
const rustFiles = collectFiles(rustCoreSrcDir, '.rs')

function rustModuleOf(relPath) {
  if (relPath === 'lib.rs') return 'lib'
  const first = relPath.split('/')[0]
  return first.replace(/\.rs$/, '')
}

const rustForbidden = {
  geometry: new Set([
    'float_pigment_css',
    'float_pigment_forest',
    'float_pigment_layout',
    'style',
    'layout',
    'animation',
    'hit_test',
    'render_op',
    'render_commit',
    'worklet',
    'tree',
  ]),
  render_op: new Set(['style', 'layout', 'animation', 'hit_test', 'render_commit', 'worklet', 'tree']),
  style: new Set(['animation', 'layout', 'hit_test', 'render_commit', 'worklet', 'tree']),
  animation: new Set(['layout', 'hit_test', 'render_commit', 'worklet', 'tree']),
  layout: new Set(['animation', 'hit_test', 'render_commit', 'worklet', 'tree']),
  hit_test: new Set(['animation', 'layout', 'render_commit', 'worklet', 'tree']),
  render_commit: new Set(['animation', 'layout', 'hit_test', 'worklet', 'tree']),
  worklet: new Set(['layout', 'hit_test', 'tree']),
}

function readRustRefs(file) {
  const clean = stripComments(fs.readFileSync(file, 'utf8'))
  const refs = new Set()
  for (const m of clean.matchAll(/\bcrate::([a-zA-Z0-9_]+)/g)) {
    refs.add(m[1])
  }
  for (const m of clean.matchAll(/\b(float_pigment_[a-zA-Z0-9_]+)/g)) {
    refs.add(m[1])
  }
  return [...refs]
}

for (const file of rustFiles) {
  const rel = path.relative(rustCoreSrcDir, file).split(path.sep).join('/')
  const mod = rustModuleOf(rel)
  const forbidden = rustForbidden[mod]
  if (!forbidden) continue
  for (const ref of readRustRefs(file)) {
    if (forbidden.has(ref)) {
      violations.push(`rust:skyline-core/src/${rel} (${mod}) references forbidden dependency \`${ref}\``)
    }
  }
}

// ---------------------------------------------------------------------------
// 3. iOS `TinyKit` boundary — ServiceEngine must stay free of Skyline C FFI
// ---------------------------------------------------------------------------
const serviceEngineFile = path.join(rootDir, 'ios/TinyKit/Sources/TinyKit/ServiceEngine.swift')
if (fs.existsSync(serviceEngineFile)) {
  const src = stripComments(fs.readFileSync(serviceEngineFile, 'utf8'))
  if (/\bimport\s+tiny_host_core_ffiFFI\b/.test(src)) {
    violations.push('ios:ServiceEngine.swift imports tiny_host_core_ffiFFI (Skyline FFI belongs in Skyline/Worklet/SkylineServiceBridge.swift)')
  }
}

if (violations.length > 0) {
  console.error('Skyline architecture layer boundaries are broken:')
  for (const v of violations) console.error(`  ${v}`)
  process.exit(1)
}

console.log(`Skyline layer boundaries OK (${dartFiles.length} Dart files, ${rustFiles.length} Rust files checked).`)
