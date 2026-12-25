import fs from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)

let cachedAddon

function resolveAddonCandidates() {
  const list = []
  if (process.env.TINY_DESKTOP_EMBEDDER_ADDON) {
    list.push(process.env.TINY_DESKTOP_EMBEDDER_ADDON)
  }
  list.push(fileURLToPath(new URL('./pkg/tiny_desktop_skyline_embedder.node', import.meta.url)))
  return list
}

export function loadDesktopSkylineAddon() {
  if (cachedAddon !== undefined) return cachedAddon
  for (const candidate of resolveAddonCandidates()) {
    if (!fs.existsSync(candidate)) continue
    try {
      cachedAddon = require(candidate)
      return cachedAddon
    } catch {
      // Try next candidate.
    }
  }
  cachedAddon = null
  return null
}

export function compileSkylineCssBincode(stylePath, css, globalScope) {
  const addon = loadDesktopSkylineAddon()
  if (!addon || typeof addon.compileCssBincode !== 'function') return null
  const out = addon.compileCssBincode(stylePath, css, Boolean(globalScope))
  return out && out.byteLength > 0 ? out : null
}
