/**
 * Capability model exposed by the SDK.
 *
 * `apis` holds the host-handler keys that can serve API calls. It is derived
 * from the handlers that are actually installed, so a host cannot advertise an
 * API it will fail to answer.
 */
export type TinyProgramCapabilities = {
  readonly apis: readonly string[]
}

export function collectApiCapabilities(
  handlers: Record<string, unknown>,
  syncHandlers: Record<string, unknown>,
  hostCoreKeys: readonly string[],
): TinyProgramCapabilities {
  const keys = new Set<string>()
  for (const [key, value] of Object.entries(handlers)) {
    if (typeof value === 'function') keys.add(key)
  }
  for (const [key, value] of Object.entries(syncHandlers)) {
    if (typeof value === 'function') keys.add(key)
  }
  for (const key of hostCoreKeys) keys.add(key)
  return {
    apis: Object.freeze([...keys].sort()),
  }
}
