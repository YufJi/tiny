import type { NodeOperation } from '../../tree-protocol/protocol'

/**
 * Host-independent native Skyline backend contract (ADR-0036 Phase 3).
 *
 * Native hosts (iOS via JSCore C API, Desktop via Electron N-API, Android via JNI)
 * implement this interface directly against Rust `native/skyline-ffi`, bypassing
 * JSON serialization through the HostCore bridge for high-frequency Composed
 * `glass-easel` tree mutations.
 */
export interface SkylineNativeBackend {
  ensurePage(pageId: string, width: number, height: number, dpr: number): void
  destroyPage(pageId: string): void
  clearStyleSheets(pageId: string): void
  appendSourceStylesheet(pageId: string, path: string, content: string, scopeId?: number): void
  appendBincodeStylesheet?(pageId: string, path: string, bincode: Uint8Array, scopeId?: number): void
  applyOperations(pageId: string, ops: readonly NodeOperation[]): void
  flush?(pageId: string): void
}

/**
 * Adapter turning a `SkylineNativeBackend` into a `ComposedLogicBackendContext`
 * operation sink so `glass-easel` Composed nodes write directly into Rust `skyline-core`.
 */
export function createSkylineNativeOperationSink(
  backend: SkylineNativeBackend,
  pageId: string,
): {
  emit: (op: NodeOperation) => void
  flush: () => void
  pendingCount: () => number
} {
  let queue: NodeOperation[] = []
  return {
    emit(op: NodeOperation): void {
      queue.push(op)
    },
    flush(): void {
      if (queue.length === 0) return
      const batch = queue
      queue = []
      backend.applyOperations(pageId, batch)
      backend.flush?.(pageId)
    },
    pendingCount(): number {
      return queue.length
    },
  }
}
