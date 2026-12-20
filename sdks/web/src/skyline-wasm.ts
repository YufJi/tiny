import { WasmSkylinePage, initSync } from '@tiny/skyline-wasm'
import type { WasmSkylinePageFactory, WasmSkylinePageLike } from '@tiny/host-web'
import { skylineWasmBase64 } from './generated/skyline-wasm'

let skylineWasmReady: Promise<void> | undefined

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

async function ensureSkylineWasm(): Promise<void> {
  if (!skylineWasmReady) {
    skylineWasmReady = (async () => {
      const module = await WebAssembly.compile(decodeBase64(skylineWasmBase64))
      initSync({ module })
    })()
    skylineWasmReady.catch(() => {
      skylineWasmReady = undefined
    })
  }
  await skylineWasmReady
}

/**
 * Default Skyline Rust/WASM page factory (`float-pigment-css` + `float-pigment-forest`).
 */
export function createDefaultSkylinePageFactory(): WasmSkylinePageFactory {
  return async (viewportJson, flagsJson): Promise<WasmSkylinePageLike> => {
    await ensureSkylineWasm()
    return new WasmSkylinePage(viewportJson, flagsJson)
  }
}
