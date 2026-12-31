import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import {
  createSkylineTemplate,
  findAncestorBuiltin,
  skylineBuiltinTag,
} from '../../runtime/template'
import type { RegisterFn, SkylineComponentPorts } from '../../runtime/types'

type MovableViewState = {
  _mvAttached?: boolean
  _panning?: boolean
  _areaW?: number
  _areaH?: number
  _selfW?: number
  _selfH?: number
  _scaleOffsetX?: number
  _scaleOffsetY?: number
  _minX?: number
  _maxX?: number
  _minY?: number
  _maxY?: number
  createSelectorQuery?: () => {
    select: (s: string) => {
      boundingClientRect: () => {
        exec: (done?: (res: Array<{ width?: number; height?: number } | null>) => void) => void
      }
    }
  }
}

type MovableViewCaller = {
  _measureBounds?: (onReady?: () => void) => void
  _recomputeBounds?: (scaleOverride?: number) => boolean
  _clampTranslate?: (tx: number, ty: number) => [number, number]
  _toUserCoords?: (tx: number, ty: number) => [number, number]
  _applyTransform?: () => void
}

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
          const minS = Math.max(0.1, Number(d.scaleMin ?? 0.5))
          const maxS = Math.max(minS, Number(d.scaleMax ?? 10))
          const clampedScale = Math.max(minS, Math.min(maxS, Number(v) || 1))
          const prevScale = Number(d._scale ?? 1)
          const caller = this.getMethodCaller?.() as unknown as MovableViewCaller | undefined
          const hasBounds = caller?._recomputeBounds?.(clampedScale) ?? false
          const [nextTx, nextTy] = hasBounds
            ? (caller?._clampTranslate?.(Number(d._x ?? 0), Number(d._y ?? 0)) ?? [Number(d._x ?? 0), Number(d._y ?? 0)])
            : [Number(d._x ?? 0), Number(d._y ?? 0)]
          this.setData({ _scale: clampedScale, _x: nextTx, _y: nextTy })
          caller?._applyTransform?.()
          if (!hasBounds && (this as unknown as MovableViewState)._mvAttached) {
            caller?._measureBounds?.()
          }
          if ((this as unknown as MovableViewState)._mvAttached && Math.abs(clampedScale - prevScale) > 0.001) {
            const [ux, uy] = caller?._toUserCoords?.(nextTx, nextTy) ?? [nextTx, nextTy]
            this.triggerEvent('scale', { x: ux, y: uy, scale: clampedScale })
          }
        },
      })
      .property('x', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, v: number) {
          const caller = this.getMethodCaller?.() as unknown as MovableViewCaller | undefined
          const state = this as unknown as MovableViewState
          const d = this.data as Record<string, unknown>
          const scaleOffX = state._scaleOffsetX ?? 0
          const targetTx = (Number(v) || 0) + scaleOffX
          const [nextTx] = caller?._clampTranslate?.(targetTx, Number(d._y ?? 0)) ?? [Math.round(targetTx), Number(d._y ?? 0)]
          const prevTx = Number(d._x ?? 0)
          this.setData({ _x: nextTx })
          caller?._applyTransform?.()
          if (state._mvAttached && Math.abs(nextTx - prevTx) > 0.01) {
            const [ux, uy] = caller?._toUserCoords?.(nextTx, Number(d._y ?? 0)) ?? [nextTx, Number(d._y ?? 0)]
            this.triggerEvent('change', { x: ux, y: uy, source: '' })
          }
        },
      })
      .property('y', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, v: number) {
          const caller = this.getMethodCaller?.() as unknown as MovableViewCaller | undefined
          const state = this as unknown as MovableViewState
          const d = this.data as Record<string, unknown>
          const scaleOffY = state._scaleOffsetY ?? 0
          const targetTy = (Number(v) || 0) + scaleOffY
          const [, nextTy] = caller?._clampTranslate?.(Number(d._x ?? 0), targetTy) ?? [Number(d._x ?? 0), Math.round(targetTy)]
          const prevTy = Number(d._y ?? 0)
          this.setData({ _y: nextTy })
          caller?._applyTransform?.()
          if (state._mvAttached && Math.abs(nextTy - prevTy) > 0.01) {
            const [ux, uy] = caller?._toUserCoords?.(Number(d._x ?? 0), nextTy) ?? [Number(d._x ?? 0), nextTy]
            this.triggerEvent('change', { x: ux, y: uy, source: '' })
          }
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        ;(this as unknown as MovableViewState)._mvAttached = true
        const d = this.data as Record<string, unknown>
        const minS = Math.max(0.1, Number(d.scaleMin ?? 0.5))
        const maxS = Math.max(minS, Number(d.scaleMax ?? 10))
        const initScale = Math.max(minS, Math.min(maxS, Number(d.scaleValue ?? 1) || 1))
        this.setData({
          _x: Number(d.x ?? 0),
          _y: Number(d.y ?? 0),
          _scale: initScale,
        })
        const caller = this.getMethodCaller?.() as unknown as MovableViewCaller | undefined
        caller?._applyTransform?.()
        caller?._measureBounds?.()
      })
      .methods({
        _recomputeBounds(this: glassEasel.GeneralComponent, scaleOverride?: number): boolean {
          const self = this as unknown as MovableViewState
          const areaW = self._areaW ?? 0
          const areaH = self._areaH ?? 0
          const selfW = self._selfW ?? 0
          const selfH = self._selfH ?? 0
          if (!(areaW > 1 && areaH > 1 && selfW > 1 && selfH > 1)) {
            return false
          }
          const d = this.data as Record<string, unknown>
          const scale = scaleOverride ?? (Number(d._scale ?? 1) || 1)
          // Transform origin defaults to 50% 50% (box center), so scaling expands/contracts
          // symmetrically around the center by `scaleOffset = (size * scale - size) / 2`.
          const scaleOffsetX = (selfW * scale - selfW) / 2
          const scaleOffsetY = (selfH * scale - selfH) / 2
          const rawMinX = scaleOffsetX
          const rawMaxX = areaW - selfW - scaleOffsetX
          const rawMinY = scaleOffsetY
          const rawMaxY = areaH - selfH - scaleOffsetY
          self._scaleOffsetX = scaleOffsetX
          self._scaleOffsetY = scaleOffsetY
          self._minX = Math.min(rawMinX, rawMaxX)
          self._maxX = Math.max(rawMinX, rawMaxX)
          self._minY = Math.min(rawMinY, rawMaxY)
          self._maxY = Math.max(rawMinY, rawMaxY)
          return true
        },
        _measureBounds(this: glassEasel.GeneralComponent, onReady?: () => void) {
          const self = this as unknown as MovableViewState
          const area = findAncestorBuiltin(this, 'movable-area')
          const areaCaller = area?.getMethodCaller?.() as unknown as {
            _measureArea?: (cb: (w: number, h: number) => void) => void
          } | undefined
          const query = ports?.getCreateSelectorQuery?.()?.(this)
            ?? (typeof self.createSelectorQuery === 'function' ? self.createSelectorQuery() : undefined)
          if (!query || !areaCaller?._measureArea) return
          const caller = this.getMethodCaller?.() as unknown as MovableViewCaller | undefined
          query.select('#sky-movable-pan').boundingClientRect().exec((res) => {
            const rect = Array.isArray(res) ? res[0] : null
            if (rect && Number(rect.width) > 1 && Number(rect.height) > 1) {
              self._selfW = Number(rect.width)
              self._selfH = Number(rect.height)
            }
            areaCaller._measureArea?.((areaW, areaH) => {
              if (areaW > 1 && areaH > 1) {
                self._areaW = areaW
                self._areaH = areaH
              }
              const hadBounds = typeof self._minX === 'number'
              if (caller?._recomputeBounds?.()) {
                // Re-clamp current position when bounds first resolve or scale changed so a
                // scaled box (e.g. 2x) never remains clipped outside movable-area edges.
                if (!self._panning) {
                  const d = this.data as Record<string, unknown>
                  const curX = hadBounds
                    ? Number(d._x ?? 0)
                    : Number(d._x ?? 0) + (self._scaleOffsetX ?? 0)
                  const curY = hadBounds
                    ? Number(d._y ?? 0)
                    : Number(d._y ?? 0) + (self._scaleOffsetY ?? 0)
                  const [clampedX, clampedY] = caller._clampTranslate?.(curX, curY) ?? [curX, curY]
                  if (Math.abs(clampedX - Number(d._x ?? 0)) > 0.01 || Math.abs(clampedY - Number(d._y ?? 0)) > 0.01) {
                    this.setData({ _x: clampedX, _y: clampedY })
                    caller._applyTransform?.()
                  }
                }
              }
              onReady?.()
            })
          })
        },
        _clampTranslate(this: glassEasel.GeneralComponent, tx: number, ty: number): [number, number] {
          const self = this as unknown as MovableViewState
          const minX = typeof self._minX === 'number' ? self._minX : 0
          const maxX = typeof self._maxX === 'number' ? self._maxX : Infinity
          const minY = typeof self._minY === 'number' ? self._minY : 0
          const maxY = typeof self._maxY === 'number' ? self._maxY : Infinity
          return [
            Math.max(minX, Math.min(maxX, Math.round(tx))),
            Math.max(minY, Math.min(maxY, Math.round(ty))),
          ]
        },
        _toUserCoords(this: glassEasel.GeneralComponent, tx: number, ty: number): [number, number] {
          const self = this as unknown as MovableViewState
          return [
            Math.round(tx - (self._scaleOffsetX ?? 0)),
            Math.round(ty - (self._scaleOffsetY ?? 0)),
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
          const self = this as unknown as MovableViewState
          const caller = this.getMethodCaller?.() as unknown as MovableViewCaller | undefined
          if (detail?.state === 1) {
            self._panning = true
            this.setData({ _startX: Number(d._x ?? 0), _startY: Number(d._y ?? 0) })
            caller?._measureBounds?.()
            return
          }
          const allowX = dir === 'all' || dir === 'horizontal'
          const allowY = dir === 'all' || dir === 'vertical'
          const rawX = allowX ? Number(d._startX ?? 0) + Number(detail?.translationX ?? 0) : Number(d._x ?? 0)
          const rawY = allowY ? Number(d._startY ?? 0) + Number(detail?.translationY ?? 0) : Number(d._y ?? 0)
          const minX = typeof self._minX === 'number' ? self._minX : 0
          const maxX = typeof self._maxX === 'number' ? self._maxX : Infinity
          const minY = typeof self._minY === 'number' ? self._minY : 0
          const maxY = typeof self._maxY === 'number' ? self._maxY : Infinity
          const outOfBounds = Boolean(d.outOfBounds)

          const dampAxis = (val: number, minVal: number, maxVal: number): number => {
            if (val < minVal) return Math.max(minVal - 36, Math.round(minVal + (val - minVal) * 0.35))
            if (Number.isFinite(maxVal) && val > maxVal) {
              return Math.min(maxVal + 36, Math.round(maxVal + (val - maxVal) * 0.35))
            }
            return Math.round(val)
          }

          let nextTx: number
          let nextTy: number
          let source = 'touch'
          if (detail?.state === 3 || detail?.state === 4) {
            self._panning = false
            ;[nextTx, nextTy] = caller?._clampTranslate?.(rawX, rawY) ?? [Math.max(minX, Math.round(rawX)), Math.max(minY, Math.round(rawY))]
            if (outOfBounds && (nextTx !== Math.round(rawX) || nextTy !== Math.round(rawY))) {
              source = 'touch-out-of-bounds'
            }
          } else if (outOfBounds) {
            nextTx = allowX ? dampAxis(rawX, minX, maxX) : Number(d._x ?? 0)
            nextTy = allowY ? dampAxis(rawY, minY, maxY) : Number(d._y ?? 0)
          } else {
            ;[nextTx, nextTy] = caller?._clampTranslate?.(rawX, rawY) ?? [Math.max(minX, Math.round(rawX)), Math.max(minY, Math.round(rawY))]
          }
          this.setData({ _x: nextTx, _y: nextTy })
          caller?._applyTransform?.()
          const [ux, uy] = caller?._toUserCoords?.(nextTx, nextTy) ?? [nextTx, nextTy]
          this.triggerEvent('change', { x: ux, y: uy, source })
        },
      })
      .registerComponent(),
  )
}
