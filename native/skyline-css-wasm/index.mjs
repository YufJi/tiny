import fs from 'node:fs'
import { compile_skyline_css_bincode, initSync } from './pkg/tiny_skyline_css_wasm.js'

let initialized = false

function ensureInitialized() {
  if (initialized) return
  const wasmBytes = fs.readFileSync(
    new URL('./pkg/tiny_skyline_css_wasm_bg.wasm', import.meta.url),
  )
  initSync({ module: wasmBytes })
  initialized = true
}

export function compileSkylineCssBincode(stylePath, css, globalScope) {
  ensureInitialized()
  const out = compile_skyline_css_bincode(String(stylePath), String(css), Boolean(globalScope))
  return out && out.byteLength > 0 ? out : null
}
