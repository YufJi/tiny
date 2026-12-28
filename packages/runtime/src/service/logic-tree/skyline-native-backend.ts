/**
 * Host-independent native Skyline backend contract (ADR-0036 Phase 3 / ADR-0037 Phase 2B).
 *
 * Native hosts (iOS via JSCore TypedArray C API, Desktop via Electron N-API,
 * Android via JNI) implement this interface directly against Rust `native/skyline-ffi`,
 * passing zero-copy `"TSNO"` v1 binary batches straight into `native/skyline-core`
 * without JSON serialization or HostCore bridge routing.
 */
export interface SkylineNativeBackend {
  ensurePage(pageId: string, width: number, height: number, dpr: number): void
  destroyPage(pageId: string): void
  clearStyleSheets(pageId: string): void
  appendSourceStylesheet(pageId: string, path: string, content: string, scopeId?: number): void
  appendBincodeStylesheet?(pageId: string, path: string, bincode: Uint8Array, scopeId?: number): void
  applyOperationsBinary(pageId: string, tsnoBytes: Uint8Array): void
  flush?(pageId: string): void
}
