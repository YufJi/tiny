'use strict'

const fs = require('node:fs')
const path = require('node:path')

let cachedAddon

function resolveAddonCandidates() {
  const list = []
  if (process.env.TINY_DESKTOP_EMBEDDER_ADDON) {
    list.push(process.env.TINY_DESKTOP_EMBEDDER_ADDON)
  }
  list.push(path.join(__dirname, 'pkg', 'tiny_desktop_skyline_embedder.node'))
  return list
}

function loadDesktopSkylineAddon() {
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

function compileSkylineCssBincode(stylePath, css, globalScope) {
  const addon = loadDesktopSkylineAddon()
  if (!addon || typeof addon.compileCssBincode !== 'function') return null
  const out = addon.compileCssBincode(stylePath, css, Boolean(globalScope))
  return out && out.byteLength > 0 ? out : null
}

module.exports = {
  loadDesktopSkylineAddon,
  compileSkylineCssBincode,
}
