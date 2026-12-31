import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn, SkylineComponentPorts } from '../../runtime/types'

export function registerSkylineSliderComponent(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
  ports?: SkylineComponentPorts,
): void {
  register(
    'slider',
    space
      .defineWithMethodCaller(skylineBuiltinTag('slider'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const min = Number(d.min ?? 0)
          const max = Math.max(min + 1, Number(d.max ?? 100))
          const val = Math.max(min, Math.min(max, Number(d._value ?? d.value ?? min)))
          const ratio = (val - min) / (max - min)
          const pct = `${(ratio * 100).toFixed(2)}%`
          const activeColor = String(d.activeColor || d.selectedColor || '#1aad19')
          const bgColor = String(d.backgroundColor || d.color || '#e9e9e9')
          const blockSize = Math.max(12, Math.min(28, Number(d.blockSize ?? 28)))
          const blockColor = String(d.blockColor || '#ffffff')
          const disabled = Boolean(d.disabled)

          ctx.el(
            'view',
            {
              class: 'sky-slider-wrap',
            },
            (wrap) => {
              wrap.el(
                'horizontal-drag-gesture-handler',
                {
                  style: 'flex: 1;',
                  attrs: { tag: 'sky-slider-drag', 'on-gesture-event': '_onDrag' },
                },
                (gh) => {
                  gh.el(
                    'view',
                    {
                      id: 'sky-slider-touch',
                      style: 'position: relative; width: 100%; height: 36px; display: flex; flex-direction: row; align-items: center;',
                      catch: { tap: '_onTrackTap' },
                    },
                    (touchArea) => {
                      touchArea.el(
                        'view',
                        {
                          class: 'sky-slider-rail',
                          style: `background-color: ${bgColor}; height: 2px; width: 100%;`,
                        },
                        (rail) => {
                          rail.el('view', {
                            style: `width: ${pct}; height: 2px; border-radius: 6px; background-color: ${activeColor};`,
                          })
                          rail.el('view', {
                            class: 'sky-slider-thumb',
                            style: `left: ${pct}; width: ${blockSize}px; height: ${blockSize}px; margin-left: -${blockSize / 2}px; top: 50%; margin-top: -${blockSize / 2}px; background-color: ${blockColor};`,
                          })
                        },
                      )
                    },
                  )
                },
              )
              wrap.if(d.showValue ? 1 : 0, (sc) => {
                if (d.showValue) {
                  sc.el('text', { class: 'sky-slider-value' }, (t) => {
                    t.text(String(val))
                  })
                }
              })
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _value: 0, _dragStartValue: 0 }))
      .property('min', { type: Number, value: 0 })
      .property('max', { type: Number, value: 100 })
      .property('step', { type: Number, value: 1 })
      .property('disabled', { type: Boolean, value: false })
      .property('value', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          this.setData({ _value: Number(nextVal) || 0 })
        },
      })
      .property('color', { type: String, value: '#e9e9e9' })
      .property('selectedColor', { type: String, value: '#1aad19' })
      .property('activeColor', { type: String, value: '' })
      .property('backgroundColor', { type: String, value: '' })
      .property('blockSize', { type: Number, value: 28 })
      .property('blockColor', { type: String, value: '#ffffff' })
      .property('showValue', { type: Boolean, value: false })
      .property('name', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const data = this.data as Record<string, unknown>
        this.setData({ _value: Number(data.value ?? data.min ?? 0) })
        ;(this.getMethodCaller?.() as unknown as { _measureTrack?: () => void })?._measureTrack?.()
      })
      .methods({
        _measureTrack(this: glassEasel.GeneralComponent, onMeasured?: (left: number, width: number) => void) {
          const self = this as unknown as {
            _trackLeft?: number
            _trackWidth?: number
            createSelectorQuery?: () => {
              select: (s: string) => {
                boundingClientRect: (cb?: (r: Record<string, unknown> | null) => void) => {
                  exec: (cb?: (res: Array<Record<string, unknown> | null>) => void) => void
                }
              }
            }
          }
          const query = ports?.getCreateSelectorQuery?.()?.(this)
            ?? (typeof self.createSelectorQuery === 'function' ? self.createSelectorQuery() : undefined)
          if (!query) {
            onMeasured?.(self._trackLeft ?? 0, self._trackWidth ?? 240)
            return
          }
          query.select('#sky-slider-touch').boundingClientRect().exec((res) => {
            const rect = Array.isArray(res) ? res[0] : null
            if (rect && Number(rect.width) > 1) {
              self._trackLeft = Number(rect.left ?? 0)
              self._trackWidth = Number(rect.width)
            }
            onMeasured?.(self._trackLeft ?? 0, self._trackWidth ?? 240)
          })
        },
        _snap(this: glassEasel.GeneralComponent, raw: number): number {
          const d = this.data as Record<string, unknown>
          const min = Number(d.min ?? 0)
          const max = Math.max(min + 1, Number(d.max ?? 100))
          const step = Math.max(0.0001, Number(d.step ?? 1))
          const clamped = Math.max(min, Math.min(max, raw))
          const steps = Math.round((clamped - min) / step)
          return Math.min(max, Number((min + steps * step).toFixed(4)))
        },
        _onTrackTap(
          this: glassEasel.GeneralComponent,
          evt: { detail?: { x?: number }; currentTarget?: { offsetLeft?: number; offsetWidth?: number } },
        ) {
          const d = this.data as Record<string, unknown>
          if (d.disabled) return
          const min = Number(d.min ?? 0)
          const max = Math.max(min + 1, Number(d.max ?? 100))
          const tapX = Number(evt?.detail?.x ?? evt?.currentTarget?.offsetLeft ?? 0)
          const caller = this.getMethodCaller?.() as unknown as {
            _snap: (n: number) => number
            _measureTrack: (cb: (left: number, width: number) => void) => void
          }
          const applyAt = (left: number, width: number): void => {
            const ratio = Math.max(0, Math.min(1, (tapX - left) / Math.max(1, width)))
            const next = caller._snap(min + ratio * (max - min))
            this.setData({ _value: next })
            this.triggerEvent('change', { value: next })
          }
          const self = this as unknown as { _trackLeft?: number; _trackWidth?: number }
          if (self._trackWidth && self._trackWidth > 1) {
            applyAt(self._trackLeft ?? 0, self._trackWidth)
          } else if (typeof caller._measureTrack === 'function') {
            caller._measureTrack((left, width) => applyAt(left, width))
          } else {
            applyAt(
              Number(evt?.currentTarget?.offsetLeft ?? 0),
              Math.max(1, Number(evt?.currentTarget?.offsetWidth ?? 240)),
            )
          }
        },
        _onDrag(this: glassEasel.GeneralComponent, detail: { state?: number; translationX?: number }) {
          const d = this.data as Record<string, unknown>
          if (d.disabled) return
          const min = Number(d.min ?? 0)
          const max = Math.max(min + 1, Number(d.max ?? 100))
          const caller = this.getMethodCaller?.() as unknown as {
            _snap: (n: number) => number
            _measureTrack?: () => void
          }
          if (detail?.state === 1) {
            this.setData({ _dragStartValue: Number(d._value ?? min) })
            caller._measureTrack?.()
            return
          }
          const self = this as unknown as { _trackWidth?: number }
          const trackW = Math.max(40, Number(self._trackWidth ?? 240))
          const start = Number(d._dragStartValue ?? d._value ?? min)
          const dx = Number(detail?.translationX ?? 0)
          const ratioDelta = dx / trackW
          const next = caller._snap(start + ratioDelta * (max - min))
          this.setData({ _value: next })
          if (detail?.state === 2) {
            this.triggerEvent('changing', { value: next })
          } else if (detail?.state === 3) {
            this.triggerEvent('change', { value: next })
          }
        },
        _resetField(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          this.setData({ _value: Number(d.min ?? 0) })
        },
      })
      .registerComponent(),
  )
}
