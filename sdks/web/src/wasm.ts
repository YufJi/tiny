import { WasmHostCore, initSync } from '@tiny-devkit/host-core-wasm'
import type { WasmHostCoreFactory } from '@tiny-devkit/host-web'
import { TinyWebSdkError, describeError } from './errors'
import { hostCoreWasmBase64 } from './generated/host-core-wasm'

let wasmReady: Promise<void> | undefined

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

async function ensureWasm(): Promise<void> {
  if (!wasmReady) {
    wasmReady = (async () => {
      // Compile asynchronously, then install the module without importing the
      // bindings' default init path; that path contains a wasm asset URL the SDK
      // does not use (the bytes are already embedded above).
      const module = await WebAssembly.compile(decodeBase64(hostCoreWasmBase64))
      initSync({ module })
    })()
    wasmReady.catch(() => {
      // Allow a retry after a transient instantiation failure.
      wasmReady = undefined
    })
  }
  await wasmReady
}

/**
 * Default HostCore factory.
 *
 * The wasm module is embedded in the SDK bundle instead of being fetched from
 * a sibling asset, so an embedder does not have to wire an asset server or know
 * where the package lives on disk.
 */
export function createDefaultHostCoreFactory(): WasmHostCoreFactory {
  return async (configJson) => {
    try {
      await ensureWasm()
    } catch (error) {
      throw new TinyWebSdkError(
        'HOST_CORE_UNAVAILABLE',
        `The Tiny HostCore WebAssembly module could not be initialized: ${describeError(error)}`,
        { hint: 'Check that the browser permits WebAssembly and try reloading.' },
      )
    }
    const core = new WasmHostCore(configJson)
    return {
      start: (now) => core.start(now),
      handle_event: (event, now) => core.handle_event(event, now),
    }
  }
}
