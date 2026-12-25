import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export interface TinyDesktopNativeAddon {
  abiVersion(): number
  compileCssBincode(path: string, css: string, globalScope: boolean): Uint8Array
  createSession(
    width: number,
    height: number,
    dpr: number,
    shmPath: string,
    engineLibPath: string,
    assetsPath: string,
    icuPath: string,
  ): number
  destroySession(sessionId: number): number
  windowIdOf(sessionId: number): number
  resizeSession(sessionId: number, width: number, height: number, dpr: number): number
  sendPointer(
    sessionId: number,
    phase: number,
    x: number,
    y: number,
    scrollDx: number,
    scrollDy: number,
    signalKind: number,
    timestampUs: number,
  ): number
  sendTextInput(sessionId: number, jsonPayload: string): number
  copyLatestFrame(
    sessionId: number,
    lastFrameId: number,
    target: Uint8Array,
  ): { updated: boolean; frameId: number; width: number; height: number }
  createPage(windowId: number, pageId: number, width: number, height: number, dpr: number): number
  destroyPage(windowId: number, pageId: number): number
  clearStyleSheets(windowId: number, pageId: number): number
  appendSourceStylesheet(
    windowId: number,
    pageId: number,
    stylePath: string,
    content: string,
    scopeId: number,
  ): number
  appendBincodeStylesheet(
    windowId: number,
    pageId: number,
    stylePath: string,
    bincode: Uint8Array,
    scopeId: number,
  ): number
  applyOpsJson(windowId: number, pageId: number, opsJson: string): number
  measureJson(windowId: number, pageId: number, idsJson: string): string
  hitTestJson(windowId: number, pageId: number, x: number, y: number): string
  inspectTreeJson(windowId: number, pageId: number): string
  beginFrame(windowId: number, timestampUs: number): number
  workletCreateShared(windowId: number, initialJson: string): number
  workletGetSharedJson(windowId: number, sharedId: number): string
  workletSetSharedJson(windowId: number, sharedId: number, valueJson: string): number
  workletStartAnimationJson(windowId: number, sharedId: number, specJson: string): number
  workletCancelAnimation(windowId: number, sharedId: number): number
  workletRegisterMapper(
    windowId: number,
    pageId: number,
    nodeStrId: string,
    deps: number[],
    hash: number,
    asString: string,
    closureJson: string,
  ): number
  workletUnregisterMapper(windowId: number, mapperId: number): number
}

const require = createRequire(import.meta.url)

function candidateAddonPaths(): string[] {
  const fromEnv = process.env.TINY_DESKTOP_EMBEDDER_ADDON
  const here = path.dirname(fileURLToPath(import.meta.url))
  const repoRoot = path.resolve(here, '../../../..')
  const list: string[] = []
  if (fromEnv) list.push(fromEnv)
  list.push(
    path.join(repoRoot, 'native/target/release/tiny_desktop_skyline_embedder.node'),
    path.join(repoRoot, 'native/target/debug/tiny_desktop_skyline_embedder.node'),
  )
  return list
}

let cachedAddon: TinyDesktopNativeAddon | null | undefined

/**
 * Load the compiled Rust Node-API addon (`tiny_desktop_skyline_embedder.node`)
 * when available on disk. Returns `null` if the native target has not been built yet.
 */
export function loadDesktopSkylineAddon(): TinyDesktopNativeAddon | null {
  if (cachedAddon !== undefined) return cachedAddon
  for (const candidate of candidateAddonPaths()) {
    if (!fs.existsSync(candidate)) continue
    try {
      cachedAddon = require(candidate) as TinyDesktopNativeAddon
      return cachedAddon
    } catch {
      // Try next candidate path.
    }
  }
  cachedAddon = null
  return null
}
