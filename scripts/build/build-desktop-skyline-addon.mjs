#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const release = process.argv.includes('--release')
const profile = release ? 'release' : 'debug'

const cargoArgs = [
  'build',
  '--manifest-path',
  path.join(root, 'native/Cargo.toml'),
  '-p',
  'tiny-desktop-skyline-embedder',
]
if (release) cargoArgs.push('--release')

execFileSync('cargo', cargoArgs, { stdio: 'inherit', cwd: root })

const ext = process.platform === 'darwin' ? 'dylib' : process.platform === 'win32' ? 'dll' : 'so'
const prefix = process.platform === 'win32' ? '' : 'lib'
const builtLib = path.join(root, 'native/target', profile, `${prefix}tiny_desktop_skyline_embedder.${ext}`)
const addonOut = path.join(root, 'native/target', profile, 'tiny_desktop_skyline_embedder.node')

fs.copyFileSync(builtLib, addonOut)
console.log(`Built desktop Skyline Node-API addon -> ${path.relative(root, addonOut)}`)
