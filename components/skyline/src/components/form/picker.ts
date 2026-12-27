import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn, SkylineComponentPorts } from '../../runtime/types'

type PickerResult =
  | { status: 'ok'; value: unknown }
  | { status: 'cancel' }
  | { status: 'error'; errMsg: string }

type SkylinePickerRuntime = {
  __pickerShow?: boolean
  __multiWatching?: boolean
  __pickerPoll?: ReturnType<typeof setTimeout>
  _defaultDateValue?: string
}

let skylinePickerSessionSeed = 0

/**
 * Shares the exact same host `showPicker` / `updatePicker` / `pollPicker`
 * contract as WebView `components/web/src/components/picker` (on iOS: native
 * UIKit `NativePickerController` with `UIPickerView` / `UIDatePicker`).
 */
export function registerSkylinePickerComponent(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
  ports: SkylineComponentPorts,
): void {
  register(
    'picker',
    space
      .defineWithMethodCaller(skylineBuiltinTag('picker'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _value: '' as unknown }))
      .property('mode', { type: String, value: 'selector' })
      .property('range', {
        type: Array,
        value: [],
        observer(this: glassEasel.GeneralComponent, nextRange: unknown, oldRange: unknown) {
          const rt = this as unknown as SkylinePickerRuntime
          if (!rt.__pickerShow || !rt.__multiWatching) return
          if (!Array.isArray(nextRange) || !Array.isArray(oldRange)) return
          const d = this.data as Record<string, unknown>
          const current = Array.isArray(d._value) ? d._value : (Array.isArray(d.value) ? d.value : [])
          const next = [...current]
          let changed = false
          for (let i = 0; i < nextRange.length; i += 1) {
            const col = nextRange[i]
            const prevCol = oldRange[i]
            if (!Array.isArray(col) || !Array.isArray(prevCol)) continue
            const same = col.length === prevCol.length && col.every((v, idx) => v === prevCol[idx])
            if (!same) {
              next[i] = Number(current[i] ?? 0) >= col.length ? 0 : Number(current[i] ?? 0)
              changed = true
            }
          }
          if (!changed) return
          ports.getHostRequest()?.('updatePicker', {
            mode: String(d.mode || 'selector'),
            range: nextRange,
            rangeKey: String(d.rangeKey ?? ''),
            value: next,
          }).catch(() => {})
        },
      })
      .property('rangeKey', { type: String, value: '' })
      .property('value', {
        type: null,
        value: '',
        observer(this: glassEasel.GeneralComponent, nextVal: unknown, oldVal: unknown) {
          this.setData({ _value: nextVal })
          const rt = this as unknown as SkylinePickerRuntime
          if (!rt.__pickerShow || !rt.__multiWatching) return
          if (!Array.isArray(nextVal) || !Array.isArray(oldVal)) return
          const d = this.data as Record<string, unknown>
          const range = Array.isArray(d.range) ? d.range : []
          const next = [...nextVal]
          let changed = false
          for (let i = 0; i < range.length; i += 1) {
            const col = range[i]
            if (!Array.isArray(col)) continue
            if (nextVal[i] !== oldVal[i]) {
              next[i] = Number(nextVal[i] ?? 0) >= col.length ? 0 : Number(nextVal[i] ?? 0)
              changed = true
            }
          }
          if (!changed) return
          ports.getHostRequest()?.('updatePicker', {
            mode: String(d.mode || 'selector'),
            range,
            rangeKey: String(d.rangeKey ?? ''),
            value: next,
          }).catch(() => {})
        },
      })
      .property('start', { type: String, value: '' })
      .property('end', { type: String, value: '' })
      .property('fields', { type: String, value: 'day' })
      .property('headerText', { type: String, value: '' })
      .property('customItem', { type: String, value: '' })
      .property('level', { type: String, value: '' })
      .property('disabled', { type: Boolean, value: false })
      .property('name', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        this.setData({ _value: d.value })
        if (String(d.mode || 'selector') === 'date') {
          const now = new Date()
          ;(this as unknown as SkylinePickerRuntime)._defaultDateValue =
            `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
        }
        this.addListener('tap', () => {
          ;(this.getMethodCaller?.() as unknown as { _showHostPicker?: () => void })?._showHostPicker?.()
        })
      })
      .lifetime('detached', function (this: glassEasel.GeneralComponent) {
        const rt = this as unknown as SkylinePickerRuntime
        if (rt.__pickerPoll) clearTimeout(rt.__pickerPoll)
        rt.__pickerPoll = undefined
        rt.__pickerShow = false
        rt.__multiWatching = false
      })
      .methods({
        _showHostPicker(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          if (d.disabled) return
          const rt = this as unknown as SkylinePickerRuntime
          if (rt.__pickerShow) return
          const hostRequest = ports.getHostRequest()
          if (!hostRequest) {
            this.triggerEvent('error', { errMsg: 'showPickerView:fail host picker is unavailable' })
            return
          }
          rt.__pickerShow = true
          const mode = String(d.mode || 'selector')
          const sessionId = String(++skylinePickerSessionSeed)
          rt.__multiWatching = mode === 'multiSelector'
          const rawValue = d._value !== '' && d._value !== undefined ? d._value : d.value
          const current = mode === 'date' && !rawValue
            ? rt._defaultDateValue ?? rawValue
            : rawValue
          const stopPolling = () => {
            if (rt.__pickerPoll) clearTimeout(rt.__pickerPoll)
            rt.__pickerPoll = undefined
          }
          const pollColumns = () => {
            if (!rt.__pickerShow || !rt.__multiWatching) return
            hostRequest('pollPicker', { sessionId }).then((raw) => {
              if (!rt.__pickerShow) return
              const events = (raw as { events?: Array<{ column?: number; value?: number }> } | null)?.events ?? []
              for (const ev of events) {
                if (typeof ev.column !== 'number' || typeof ev.value !== 'number') continue
                const cur = Array.isArray((this.data as Record<string, unknown>)._value)
                  ? [...((this.data as Record<string, unknown>)._value as unknown[])]
                  : []
                cur[ev.column] = ev.value
                this.setData({ _value: cur })
                this.triggerEvent('columnchange', { column: ev.column, value: ev.value })
              }
              rt.__pickerPoll = setTimeout(pollColumns, 40)
            }, () => {
              if (rt.__pickerShow) rt.__pickerPoll = setTimeout(pollColumns, 200)
            })
          }
          if (mode === 'multiSelector') rt.__pickerPoll = setTimeout(pollColumns, 0)
          hostRequest('showPicker', {
            mode,
            sessionId,
            range: Array.isArray(d.range) ? d.range : [],
            rangeKey: String(d.rangeKey ?? ''),
            value: current,
            start: String(d.start ?? ''),
            end: String(d.end ?? ''),
            fields: String(d.fields ?? 'day'),
            headerText: String(d.headerText ?? ''),
            customItem: String(d.customItem ?? ''),
            level: String(d.level ?? ''),
          }).then((raw) => {
            const res = (raw ?? { status: 'cancel' }) as PickerResult
            stopPolling()
            rt.__pickerShow = false
            rt.__multiWatching = false
            if (res.status === 'ok') {
              this.setData({ _value: res.value })
              this.triggerEvent('change', { value: res.value })
            } else if (res.status === 'error') {
              this.triggerEvent('error', { errMsg: res.errMsg })
            } else {
              this.triggerEvent('cancel', {})
            }
          }, (error: unknown) => {
            stopPolling()
            rt.__pickerShow = false
            rt.__multiWatching = false
            this.triggerEvent('error', {
              errMsg: error instanceof Error ? error.message : String(error ?? 'showPickerView:fail'),
            })
          })
        },
        _resetField(this: glassEasel.GeneralComponent) {
          const mode = String((this.data as Record<string, unknown>).mode || 'selector')
          this.setData({ _value: mode === 'selector' ? -1 : '' })
        },
      })
      .registerComponent(),
  )
}
