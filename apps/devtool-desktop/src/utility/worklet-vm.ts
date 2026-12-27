import vm from 'node:vm'

function wrapWorkletClosure(
  obj: unknown,
  updates: Record<string, unknown>,
): unknown {
  if (!obj || typeof obj !== 'object') return obj
  const rec = obj as Record<string, unknown>
  if (typeof rec.__tinySharedId === 'number') {
    const sid = rec.__tinySharedId
    let current = rec.value
    const proxy: Record<string, unknown> = { __tinySharedId: sid }
    Object.defineProperty(proxy, 'value', {
      enumerable: true,
      get: () => current,
      set: (next: unknown) => {
        current = next
        updates[String(sid)] = next
      },
    })
    return proxy
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => wrapWorkletClosure(item, updates))
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(rec)) {
    out[k] = wrapWorkletClosure(v, updates)
  }
  return out
}

/**
 * Isolated Worklet JS evaluator running inside the Electron `utilityProcess`
 * via `node:vm` (desktop counterpart to iOS `SkylineWorkletJSCoreEngine`).
 */
export class DesktopWorkletVmEvaluator {
  private readonly context = vm.createContext({
    _WORKLET: true,
    Math,
    Number,
    String,
    Boolean,
    Object,
    Array,
    JSON,
    Date,
  })
  private readonly compiled = new Map<
    number,
    (jsThis: { _closure: Record<string, unknown> }, evt?: unknown) => unknown
  >()

  evaluate(workletHash: number, asString: string, closureJson: string): string | null {
    let fn = this.compiled.get(workletHash)
    if (!fn) {
      const script = new vm.Script(`(function(jsThis, evt){ return (${asString}).call(jsThis, evt); })`)
      fn = script.runInContext(this.context) as (
        jsThis: { _closure: Record<string, unknown> },
        evt?: unknown,
      ) => unknown
      this.compiled.set(workletHash, fn)
    }
    const parsed = closureJson ? (JSON.parse(closureJson) as Record<string, unknown>) : {}
    const updates: Record<string, unknown> = {}
    if (parsed && typeof parsed === 'object' && 'event' in parsed && 'closure' in parsed) {
      const wrapped = wrapWorkletClosure(parsed.closure, updates) as Record<string, unknown>
      const rawEvt = (parsed.event && typeof parsed.event === 'object' ? parsed.event : {}) as Record<string, unknown>
      const res = fn({ _closure: wrapped }, { detail: rawEvt, ...rawEvt })
      if (Object.keys(updates).length > 0) {
        return JSON.stringify({ sharedUpdates: updates })
      }
      return res && typeof res === 'object' ? JSON.stringify(res) : null
    }
    const wrapped = wrapWorkletClosure(parsed, updates) as Record<string, unknown>
    const res = fn({ _closure: wrapped }, undefined)
    return res && typeof res === 'object' ? JSON.stringify(res) : null
  }
}
