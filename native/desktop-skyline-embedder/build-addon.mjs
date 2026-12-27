#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = path.dirname(fileURLToPath(import.meta.url))
const nativeDir = path.resolve(packageDir, '..')
const release = process.argv.includes('--release')
const profile = release ? 'release' : 'debug'

const cargoArgs = [
  'build',
  '--manifest-path',
  path.join(nativeDir, 'Cargo.toml'),
  '-p',
  'tiny-desktop-skyline-embedder',
]
if (release) cargoArgs.push('--release')

execFileSync('cargo', cargoArgs, { stdio: 'inherit', cwd: nativeDir })

const ext = process.platform === 'darwin' ? 'dylib' : process.platform === 'win32' ? 'dll' : 'so'
const prefix = process.platform === 'win32' ? '' : 'lib'
const builtLib = path.join(nativeDir, 'target', profile, `${prefix}tiny_desktop_skyline_embedder.${ext}`)
const pkgDir = path.join(packageDir, 'pkg')
fs.mkdirSync(pkgDir, { recursive: true })
const addonOut = path.join(pkgDir, 'tiny_desktop_skyline_embedder.node')

fs.copyFileSync(builtLib, addonOut)
console.log(`Built @tiny-devkit/desktop-skyline-embedder addon -> ${addonOut}`)
