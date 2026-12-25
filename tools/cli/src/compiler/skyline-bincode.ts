import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

type CssBincodeCompiler = {
  compileCssBincode(stylePath: string, css: string, globalScope: boolean): Uint8Array
}

const require = createRequire(import.meta.url)

let cachedCompiler: CssBincodeCompiler | null | undefined

function loadBincodeCompiler(): CssBincodeCompiler | null {
  if (cachedCompiler !== undefined) return cachedCompiler
  const here = path.dirname(fileURLToPath(import.meta.url))
  const repoRoot = path.resolve(here, '../../../..')
  const candidates = [
    process.env.TINY_SKYLINE_BINCODE_ADDON,
    process.env.TINY_DESKTOP_EMBEDDER_ADDON,
    path.join(repoRoot, 'native/target/release/tiny_desktop_skyline_embedder.node'),
    path.join(repoRoot, 'native/target/debug/tiny_desktop_skyline_embedder.node'),
  ].filter((p): p is string => Boolean(p))

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    try {
      const mod = require(candidate) as Partial<CssBincodeCompiler>
      if (typeof mod.compileCssBincode === 'function') {
        cachedCompiler = mod as CssBincodeCompiler
        return cachedCompiler
      }
    } catch {
      // Try next candidate.
    }
  }
  cachedCompiler = null
  return null
}

/**
 * Compile raw WXSS into `float-pigment-css` `.fpcssb` binary bincode at build time
 * (ADR-0036 Phase 0 / P1-5). Returns `null` when the native compiler addon is not built.
 */
export function compileSkylineCssBincode(
  stylePath: string,
  css: string,
  globalScope: boolean,
): Uint8Array | null {
  const compiler = loadBincodeCompiler()
  if (!compiler) return null
  const out = compiler.compileCssBincode(stylePath, css, globalScope)
  return out && out.byteLength > 0 ? out : null
}
