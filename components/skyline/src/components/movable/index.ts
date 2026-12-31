import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import {
  createSkylineTemplate,
  findAncestorBuiltin,
  skylineBuiltinTag,
} from '../../runtime/template'
import type { RegisterFn, SkylineComponentPorts } from '../../runtime/types'

export function registerSkylineMovableComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
  ports?: SkylineComponentPorts,
): void {
  register(
    'movable-area',
    space
      .defineWithMethodCaller(skylineBuiltinTag('movable-area'))
      .template(
        createSkylineTemplate((ctx) => {
          ctx.el(
            'view',
            { id: 'sky-movable-area-box', style: 'position: relative; width: 100%; height: 100%;' },
            (c) => c.slot(),
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('scaleArea', { type: Boolean, value: false })
      .methods({
        _measureArea(this: glassEasel.GeneralComponent, cb: (w: number, h: number) => void) {
          const self = this as unknown as {
            _areaW?: number
            _areaH?: number
            createSelectorQuery?: () => {
              select: (s: string) => {
                boundingClientRect: () => {
                  exec: (done?: (res: Array<{ width?: number; height?: number } | null>) => void) => void
                }
              }
            }
          }
          const query = ports?.getCreateSelectorQuery?.()?.(this)
            ?? (typeof self.createSelectorQuery === 'function' ? self.createSelectorQuery() : undefined)
          if (!query) {
            cb(self._areaW ?? 0, self._areaH ?? 0)
            return
          }
          query.select('#sky-movable-area-box').boundingClientRect().exec((res) => {
            const rect = Array.isArray(res) ? res[0] : null
            if (rect && Number(rect.width) > 1 && Number(rect.height) > 1) {
              self._areaW = Number(rect.width)
              self._areaH = Number(rect.height)
            }
            cb(self._areaW ?? 0, self._areaH ?? 0)
          })
        },
      })
      .registerComponent(),
  )

  register(
    'movable-view',
    space
      .defineWithMethodCaller(skylineBuiltinTag('movable-view'))
      .template(
        createSkylineTemplate((ctx) => {
          ctx.el(
            'pan-gesture-handler',
            {
              id: 'sky-movable-pan',
              style: 'width: 100%; height: 100%; display: flex; flex-direction: row; align-items: center; justify-content: center;',
              attrs: { tag: 'sky-movable-pan', 'on-gesture-event': '_onPan' },
            },
            (c) => c.slot(),
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _x: 0, _y: 0, _scale: 1, _startX: 0, _startY: 0 }))
      .property('direction', { type: String, value: 'none' })
      .property('inertia', { type: Boolean, value: false })
      .property('outOfBounds', { type: Boolean, value: false })
      .property('disabled', { type: Boolean, value: false })
      .property('scale', { type: Boolean, value: false })
      .property('scaleMin', { type: Number, value: 0.5 })
      .property('scaleMax', { type: Number, value: 10 })
      .property('scaleValue', {
        type: Number,
        value: 1,
        observer(this: glassEasel.GeneralComponent, v: number) {
          const d = this.data as Record<string, unknown>
          const minS = Number(d.scaleMin ?? 0.5)
          const maxS = Number(d.scaleMax ?? 10)
          const clamped = Math.max(minS, Math.min(maxS, Number(v) || 1))
          const prev = Number(d._scale ?? 1)
          this.setData({ _scale: clamped })
          ;(this.getMethodCaller?.() as unknown as { _applyTransform?: () => void })?._applyTransform?.()
          if ((this as unknown as { _mvAttached?: boolean })._mvAttached && Math.abs(clamped - prev) > 0.001) {
            this.triggerEvent('scale', { x: Number(d._x ?? 0), y: Number(d._y ?? 0), scale: clamped })
          }
        },
      })
      .property('x', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, v: number) {
          const caller = this.getMethodCaller?.() as unknown as {
            _clampCoords?: (x: number, y: number) => [number, number]
            _applyTransform?: () => void
          }
          const d = this.data as Record<string, unknown>
          const [next] = caller?._clampCoords?.(Number(v) || 0, Number(d._y ?? 0)) ?? [Number(v) || 0, Number(d._y ?? 0)]
          const prev = Number(d._x ?? 0)
          this.setData({ _x: next })
          caller?._applyTransform?.()
          if ((this as unknown as { _mvAttached?: boolean })._mvAttached && Math.abs(next - prev) > 0.01) {
            this.triggerEvent('change', { x: next, y: Number(d._y ?? 0), source: '' })
          }
        },
      })
      .property('y', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, v: number) {
          const caller = this.getMethodCaller?.() as unknown as {
            _clampCoords?: (x: number, y: number) => [number, number]
            _applyTransform?: () => void
          }
          const d = this.data as Record<string, unknown>
          const [, next] = caller?._clampCoords?.(Number(d._x ?? 0), Number(v) || 0) ?? [Number(d._x ?? 0), Number(v) || 0]
          const prev = Number(d._y ?? 0)
          this.setData({ _y: next })
          caller?._applyTransform?.()
          if ((this as unknown as { _mvAttached?: boolean })._mvAttached && Math.abs(next - prev) > 0.01) {
            this.triggerEvent('change', { x: Number(d._x ?? 0), y: next, source: '' })
          }
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        ;(this as unknown as { _mvAttached?: boolean })._mvAttached = true
        const d = this.data as Record<string, unknown>
        this.setData({
          _x: Number(d.x ?? 0),
          _y: Number(d.y ?? 0),
          _scale: Number(d.scaleValue ?? 1) || 1,
        })
        const caller = this.getMethodCaller?.() as unknown as {
          _applyTransform?: () => void
          _measureBounds?: () => void
        }
        caller?._applyTransform?.()
        caller?._measureBounds?.()
      })
      .methods({
        _measureBounds(this: glassEasel.GeneralComponent) {
          const self = this as unknown as {
            _maxX?: number
            _maxY?: number
            _selfW?: number
            _selfH?: number
            createSelectorQuery?: () => {
              select: (s: string) => {
                boundingClientRect: () => {
                  exec: (done?: (res: Array<{ width?: number; height?: number } | null>) => void) => void
                }
              }
            }
          }
          const area = findAncestorBuiltin(this, 'movable-area')
          const areaCaller = area?.getMethodCaller?.() as unknown as {
            _measureArea?: (cb: (w: number, h: number) => void) => void
          } | undefined
          const query = ports?.getCreateSelectorQuery?.()?.(this)
            ?? (typeof self.createSelectorQuery === 'function' ? self.createSelectorQuery() : undefined)
          if (!query || !areaCaller?._measureArea) return
          query.select('#sky-movable-pan').boundingClientRect().exec((res) => {
            const rect = Array.isArray(res) ? res[0] : null
            if (rect && Number(rect.width) > 1 && Number(rect.height) > 1) {
              self._selfW = Number(rect.width)
              self._selfH = Number(rect.height)
            }
            areaCaller._measureArea?.((areaW, areaH) => {
              if (areaW > 1 && areaH > 1 && (self._selfW ?? 0) > 1 && (self._selfH ?? 0) > 1) {
                self._maxX = Math.max(0, Math.round(areaW - self._selfW!))
                self._maxY = Math.max(0, Math.round(areaH - self._selfH!))
              }
            })
          })
        },
        _clampCoords(this: glassEasel.GeneralComponent, x: number, y: number): [number, number] {
          const self = this as unknown as { _maxX?: number; _maxY?: number }
          const maxX = typeof self._maxX === 'number' ? self._maxX : Infinity
          const maxY = typeof self._maxY === 'number' ? self._maxY : Infinity
          return [
            Math.max(0, Math.min(maxX, Math.round(x))),
            Math.max(0, Math.min(maxY, Math.round(y))),
          ]
        },
        _applyTransform(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const x = Number(d._x ?? 0)
          const y = Number(d._y ?? 0)
          const scale = Number(d._scale ?? 1) || 1
          const backend = this.getBackendElement?.() as {
            setAnimatedStyle?: (css: string) => void
          } | null
          const css = scale !== 1
            ? `transform: translate(${x}px, ${y}px) scale(${scale});`
            : `transform: translate(${x}px, ${y}px);`
          backend?.setAnimatedStyle?.(css)
        },
        _onPan(
          this: glassEasel.GeneralComponent,
          detail: { state?: number; translationX?: number; translationY?: number },
        ) {
          const d = this.data as Record<string, unknown>
          const dir = String(d.direction || 'none')
          if (d.disabled || dir === 'none') return
          const caller = this.getMethodCaller?.() as unknown as {
            _measureBounds?: () => void
            _clampCoords?: (x: number, y: number) => [number, number]
            _applyTransform?: () => void
          }
          if (detail?.state === 1) {
            this.setData({ _startX: Number(d._x ?? 0), _startY: Number(d._y ?? 0) })
            caller._measureBounds?.()
            return
          }
          const allowX = dir === 'all' || dir === 'horizontal'
          const allowY = dir === 'all' || dir === 'vertical'
          const rawX = allowX ? Number(d._startX ?? 0) + Number(detail?.translationX ?? 0) : Number(d._x ?? 0)
          const rawY = allowY ? Number(d._startY ?? 0) + Number(detail?.translationY ?? 0) : Number(d._y ?? 0)
          const self = this as unknown as { _maxX?: number; _maxY?: number }
          const maxX = typeof self._maxX === 'number' ? self._maxX : Infinity
          const maxY = typeof self._maxY === 'number' ? self._maxY : Infinity
          const outOfBounds = Boolean(d.outOfBounds)

          const dampAxis = (val: number, maxVal: number): number => {
            if (val < 0) return Math.max(-36, Math.round(val * 0.35))
            if (Number.isFinite(maxVal) && val > maxVal) {
              return Math.min(maxVal + 36, Math.round(maxVal + (val - maxVal) * 0.35))
            }
            return Math.round(val)
          }

          let nextX: number
          let nextY: number
          let source = 'touch'
          if (detail?.state === 3) {
            ;[nextX, nextY] = caller._clampCoords?.(rawX, rawY) ?? [Math.max(0, Math.round(rawX)), Math.max(0, Math.round(rawY))]
            if (outOfBounds && (nextX !== Math.round(rawX) || nextY !== Math.round(rawY))) {
              source = 'touch-out-of-bounds'
            }
          } else if (outOfBounds) {
            nextX = allowX ? dampAxis(rawX, maxX) : Number(d._x ?? 0)
            nextY = allowY ? dampAxis(rawY, maxY) : Number(d._y ?? 0)
          } else {
            ;[nextX, nextY] = caller._clampCoords?.(rawX, rawY) ?? [Math.max(0, Math.round(rawX)), Math.max(0, Math.round(rawY))]
          }
          this.setData({ _x: nextX, _y: nextY })
          caller._applyTransform?.()
          this.triggerEvent('change', { x: nextX, y: nextY, source })
        },
      })
      .registerComponent(),
  )
}
