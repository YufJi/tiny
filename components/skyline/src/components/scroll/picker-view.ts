import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import {
  collectDescendantBuiltins,
  countDirectElements,
  createSkylineTemplate,
  findAncestorBuiltin,
  skylineBuiltinTag,
} from '../../runtime/template'
import type { RegisterFn, SkylineComponentPorts } from '../../runtime/types'

function resolveRpxScale(ports: SkylineComponentPorts): number {
  const width = Number(ports.getWxApi()?.getSystemInfoSync?.()?.windowWidth ?? 375)
  return (Number.isFinite(width) && width > 0 ? width : 375) / 750
}

function parseInlineHeightPx(rawStyle: string, rpxScale: number): number | null {
  const m = /(?:^|;)\s*height\s*:\s*(\d+(?:\.\d+)?)\s*(rpx|px)/i.exec(rawStyle)
  if (!m) return null
  const val = Number(m[1])
  if (!Number.isFinite(val) || val <= 0) return null
  return m[2]!.toLowerCase() === 'rpx' ? val * rpxScale : val
}

export function registerSkylinePickerViewComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
  ports: SkylineComponentPorts,
): void {
  register(
    'picker-view',
    space
      .defineWithMethodCaller(skylineBuiltinTag('picker-view'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const itemH = Math.max(20, Number(d._itemHeight ?? 44))
          const halfH = itemH * 0.5
          const indStyle = String(d.indicatorStyle || '')
          ctx.el(
            'view',
            {
              id: 'sky-pv-root',
              style: 'position: relative; display: flex; flex-direction: row; width: 100%; height: 100%; overflow: hidden;',
            },
            (c) => {
              c.slot()
              c.el('view', {
                style:
                  `position: absolute; left: 0; right: 0; top: 0; bottom: 50%; margin-bottom: ${halfH}px; ` +
                  'background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.88), rgba(255, 255, 255, 0.25)); pointer-events: none;',
              })
              c.el('view', {
                style:
                  `position: absolute; left: 0; right: 0; top: 50%; bottom: 0; margin-top: ${halfH}px; ` +
                  'background-image: linear-gradient(0deg, rgba(255, 255, 255, 0.88), rgba(255, 255, 255, 0.25)); pointer-events: none;',
              })
              c.el('view', {
                style:
                  `position: absolute; left: 0; right: 0; top: 50%; height: ${itemH}px; margin-top: -${halfH}px; ` +
                  `border-top: 0.5px solid rgba(0, 0, 0, 0.12); border-bottom: 0.5px solid rgba(0, 0, 0, 0.12); pointer-events: none; ${indStyle}`,
              })
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _value: [] as number[], _itemHeight: 44, _containerHeight: 220 }))
      .property('value', {
        type: Array,
        value: [],
        observer(this: glassEasel.GeneralComponent, nextVal: unknown) {
          const arr = Array.isArray(nextVal) ? nextVal.map((n) => Math.max(0, Math.round(Number(n) || 0))) : []
          const self = this as unknown as { _internalValue?: number[]; _pvAttached?: boolean }
          const prevInternal = self._internalValue
          const sameAsInternal =
            Array.isArray(prevInternal) &&
            prevInternal.length === arr.length &&
            arr.every((v, i) => prevInternal[i] === v)
          self._internalValue = [...arr]
          this.setData({ _value: arr })
          if (!sameAsInternal) {
            ;(this.getMethodCaller?.() as unknown as { _syncColumns?: (vals: number[], animate: boolean) => void })
              ?._syncColumns?.(arr, Boolean(self._pvAttached))
          }
        },
      })
      .property('indicatorStyle', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent) {
          const caller = this.getMethodCaller?.() as unknown as {
            _itemHeight?: () => number
            _syncColumns?: (vals: number[], animate: boolean) => void
          }
          const h = caller?._itemHeight?.() ?? 44
          this.setData({ _itemHeight: h })
          const arr = ((this.data as Record<string, unknown>)._value as number[] | undefined) ?? []
          caller?._syncColumns?.(arr, false)
        },
      })
      .property('name', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        const caller = this.getMethodCaller?.() as unknown as {
          _itemHeight?: () => number
          _syncColumns?: (vals: number[], animate: boolean) => void
          _measureContainer?: () => void
        }
        const h = caller?._itemHeight?.() ?? 44
        const hostStyle = String((this as unknown as { style?: string }).style ?? '')
        const containerH = parseInlineHeightPx(hostStyle, resolveRpxScale(ports)) ?? 220
        const arr = Array.isArray(d.value) ? d.value.map((n) => Math.max(0, Math.round(Number(n) || 0))) : []
        const self = this as unknown as { _internalValue?: number[]; _pvAttached?: boolean }
        self._internalValue = [...arr]
        this.setData({ _value: arr, _itemHeight: h, _containerHeight: containerH })
        caller?._syncColumns?.(arr, false)
        self._pvAttached = true
        caller?._measureContainer?.()
      })
      .methods({
        _itemHeight(this: glassEasel.GeneralComponent): number {
          const style = String((this.data as Record<string, unknown>).indicatorStyle || '')
          const m = /height\s*:\s*(\d+(?:\.\d+)?)\s*(rpx|px)?/i.exec(style)
          if (!m) return 44
          const n = Number(m[1]) || 44
          return m[2]?.toLowerCase() === 'rpx' ? n * resolveRpxScale(ports) : n
        },
        _measureContainer(this: glassEasel.GeneralComponent) {
          const self = this as unknown as {
            createSelectorQuery?: () => {
              select: (s: string) => {
                boundingClientRect: () => {
                  exec: (done?: (res: Array<Record<string, unknown> | null>) => void) => void
                }
              }
            }
          }
          const query = ports.getCreateSelectorQuery?.()?.(this)
            ?? (typeof self.createSelectorQuery === 'function' ? self.createSelectorQuery() : undefined)
          if (!query) return
          query.select('#sky-pv-root').boundingClientRect().exec((res) => {
            const rect = Array.isArray(res) ? res[0] : null
            const measuredH = Number(rect?.height ?? 0)
            const curH = Number((this.data as Record<string, unknown>)._containerHeight ?? 220)
            if (measuredH > 20 && Math.abs(measuredH - curH) > 1) {
              this.setData({ _containerHeight: measuredH })
              const arr = ((this.data as Record<string, unknown>)._value as number[] | undefined) ?? []
              ;(this.getMethodCaller?.() as unknown as { _syncColumns?: (vals: number[], animate: boolean) => void })
                ?._syncColumns?.(arr, false)
            }
          })
        },
        _syncSingleColumn(this: glassEasel.GeneralComponent, col: glassEasel.GeneralComponent) {
          const cols = collectDescendantBuiltins(this, new Set(['picker-view-column']))
          const idx = cols.indexOf(col)
          if (idx < 0) return
          const d = this.data as Record<string, unknown>
          const arr = Array.isArray(d._value) && (d._value as number[]).length > 0
            ? (d._value as number[])
            : (Array.isArray(d.value) ? (d.value as number[]) : [])
          const target = Math.max(0, Number(arr[idx] ?? 0) || 0)
          const itemHeight = (this.getMethodCaller?.() as unknown as { _itemHeight?: () => number })?._itemHeight?.() ?? 44
          const containerHeight = Number(d._containerHeight ?? 220)
          ;(col.getMethodCaller?.() as unknown as {
            _setIndexFromParent?: (i: number, h: number, containerH: number, anim: boolean) => void
          })?._setIndexFromParent?.(target, itemHeight, containerHeight, false)
        },
        _syncColumns(this: glassEasel.GeneralComponent, values: number[], animate = false) {
          const cols = collectDescendantBuiltins(this, new Set(['picker-view-column']))
          const itemHeight = (this.getMethodCaller?.() as unknown as { _itemHeight?: () => number })?._itemHeight?.() ?? 44
          const containerHeight = Number((this.data as Record<string, unknown>)._containerHeight ?? 220)
          cols.forEach((col, idx) => {
            const target = Math.max(0, Number(values[idx] ?? 0) || 0)
            ;(col.getMethodCaller?.() as unknown as {
              _setIndexFromParent?: (i: number, h: number, containerH: number, anim: boolean) => void
            })?._setIndexFromParent?.(target, itemHeight, containerHeight, animate)
          })
        },
        _onColumnPickStart(this: glassEasel.GeneralComponent) {
          this.triggerEvent('pickstart', {})
        },
        _onColumnChange(
          this: glassEasel.GeneralComponent,
          column: glassEasel.GeneralComponent,
          nextIdx: number,
          isScrollEnd: boolean,
        ) {
          const cols = collectDescendantBuiltins(this, new Set(['picker-view-column']))
          const colIdx = cols.indexOf(column)
          if (colIdx < 0) return
          const self = this as unknown as { _internalValue?: number[] }
          const current = Array.isArray(self._internalValue)
            ? [...self._internalValue]
            : cols.map(() => 0)
          while (current.length < cols.length) current.push(0)
          const changed = current[colIdx] !== nextIdx
          if (changed) {
            current[colIdx] = nextIdx
            self._internalValue = [...current]
            this.setData({ _value: current })
            this.triggerEvent('change', { value: current })
          }
          if (isScrollEnd) {
            this.triggerEvent('pickend', {})
          }
        },
        _resetField(this: glassEasel.GeneralComponent) {
          const cols = collectDescendantBuiltins(this, new Set(['picker-view-column']))
          const zeros = cols.map(() => 0)
          ;(this as unknown as { _internalValue?: number[] })._internalValue = [...zeros]
          this.setData({ _value: zeros })
          ;(this.getMethodCaller?.() as unknown as { _syncColumns?: (vals: number[], animate: boolean) => void })
            ?._syncColumns?.(zeros, true)
        },
      })
      .registerComponent(),
  )

  register(
    'picker-view-column',
    space
      .defineWithMethodCaller(skylineBuiltinTag('picker-view-column'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const pad = Math.max(0, Number(d._padHeight ?? 88))
          const itemH = Math.max(20, Number(d._itemHeight ?? 44))
          const scrollTop = Math.max(0, Number(d._scrollTop ?? 0))
          const animate = Boolean(d._scrollWithAnim)
          ctx.el(
            'scroll-view',
            {
              attrs: {
                'scroll-y': true,
                bounces: true,
                'show-scrollbar': false,
                'snap-interval': itemH,
                'scroll-top': scrollTop,
                'scroll-with-animation': animate,
              },
              style: 'width: 100%; height: 100%;',
              on: {
                scrollstart: '_onScrollStart',
                scroll: '_onScroll',
                scrollend: '_onScrollEnd',
              },
            },
            (sv) => {
              sv.el('view', { style: `width: 100%; height: ${pad}px; flex-shrink: 0;` })
              sv.slot()
              sv.el('view', { style: `width: 100%; height: ${pad}px; flex-shrink: 0;` })
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _scrollTop: 0, _scrollWithAnim: false, _padHeight: 88, _itemHeight: 44 }))
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const parent = findAncestorBuiltin(this, 'picker-view')
        ;(parent?.getMethodCaller?.() as unknown as {
          _syncSingleColumn?: (col: glassEasel.GeneralComponent) => void
        } | undefined)?._syncSingleColumn?.(this)
      })
      .methods({
        _setIndexFromParent(
          this: glassEasel.GeneralComponent,
          index: number,
          itemHeight: number,
          containerHeight = 220,
          animate = false,
        ) {
          const h = Math.max(20, Number(itemHeight) || 44)
          const pad = Math.max(0, Math.round((Math.max(h, containerHeight) - h) * 0.5))
          const count = countDirectElements(this)
          const maxIdx = count > 0 ? count - 1 : Math.max(0, Math.round(Number(index) || 0))
          const idx = Math.max(0, Math.min(maxIdx, Math.round(Number(index) || 0)))
          const self = this as unknown as {
            _isScrolling?: boolean
            _lastScrollTop?: number
            _liveIndex?: number
            _mountedOnce?: boolean
            _progParity?: number
          }
          const d = this.data as Record<string, unknown>
          const layoutChanged = Number(d._itemHeight) !== h || Number(d._padHeight) !== pad
          // A programmatic value jump from the parent `<picker-view>` always
          // supersedes any lingering inertia/scrollEnd debounce from a prior drag.
          self._isScrolling = false
          const targetTop = idx * h
          const needsScroll =
            !self._mountedOnce ||
            self._liveIndex !== idx ||
            Math.abs((self._lastScrollTop ?? 0) - targetTop) > 1.5
          if (needsScroll) {
            self._progParity = self._progParity ? 0 : 0.001
            self._liveIndex = idx
            self._lastScrollTop = targetTop
            const shouldAnim = Boolean(animate && self._mountedOnce)
            self._mountedOnce = true
            this.setData({
              _itemHeight: h,
              _padHeight: pad,
              _scrollWithAnim: shouldAnim,
              _scrollTop: targetTop + self._progParity,
            })
          } else if (layoutChanged) {
            this.setData({ _itemHeight: h, _padHeight: pad })
          }
        },
        _onScrollStart(this: glassEasel.GeneralComponent) {
          const self = this as unknown as { _isScrolling?: boolean }
          self._isScrolling = true
          const parent = findAncestorBuiltin(this, 'picker-view')
          ;(parent?.getMethodCaller?.() as unknown as { _onColumnPickStart?: () => void } | undefined)
            ?._onColumnPickStart?.()
        },
        _onScroll(this: glassEasel.GeneralComponent, evt: { detail?: { scrollTop?: number } }) {
          const scrollTop = Number(evt?.detail?.scrollTop ?? 0)
          const self = this as unknown as { _lastScrollTop?: number; _liveIndex?: number }
          self._lastScrollTop = scrollTop
          const d = this.data as Record<string, unknown>
          const h = Math.max(20, Number(d._itemHeight) || 44)
          const count = countDirectElements(this)
          const maxIdx = Math.max(0, count - 1)
          const idx = Math.max(0, Math.min(maxIdx, Math.round(scrollTop / h)))
          if (idx !== self._liveIndex) {
            self._liveIndex = idx
            const parent = findAncestorBuiltin(this, 'picker-view')
            ;(parent?.getMethodCaller?.() as unknown as {
              _onColumnChange?: (col: glassEasel.GeneralComponent, i: number, end: boolean) => void
            } | undefined)?._onColumnChange?.(this, idx, false)
          }
        },
        _onScrollEnd(this: glassEasel.GeneralComponent, evt: { detail?: { scrollTop?: number } }) {
          const d = this.data as Record<string, unknown>
          const h = Math.max(20, Number(d._itemHeight) || 44)
          const self = this as unknown as {
            _isScrolling?: boolean
            _lastScrollTop?: number
            _liveIndex?: number
          }
          self._isScrolling = false
          const rawTop = Number(evt?.detail?.scrollTop ?? self._lastScrollTop ?? 0)
          const count = countDirectElements(this)
          const maxIdx = Math.max(0, count - 1)
          const idx = Math.max(0, Math.min(maxIdx, Math.round(rawTop / h)))
          self._liveIndex = idx
          self._lastScrollTop = idx * h
          const parent = findAncestorBuiltin(this, 'picker-view')
          ;(parent?.getMethodCaller?.() as unknown as {
            _onColumnChange?: (col: glassEasel.GeneralComponent, i: number, end: boolean) => void
          } | undefined)?._onColumnChange?.(this, idx, true)
        },
      })
      .registerComponent(),
  )
}
