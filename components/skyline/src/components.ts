import type * as glassEasel from '@tiny/runtime/glass-easel'
import {
  collectDescendantBuiltins,
  createSkylineTemplate,
  skylineBuiltinTag,
} from './template'

type RegisterFn = (tag: string, definition: glassEasel.GeneralComponentDefinition) => void

const ICON_PRESETS: Record<string, { glyph: string; color: string }> = {
  success: { glyph: '\uEA06', color: '#09bb07' },
  info: { glyph: '\uEA03', color: '#10aeff' },
  warn: { glyph: '\uEA0B', color: '#f76260' },
  waiting: { glyph: '\uEA09', color: '#10aeff' },
  safe_success: { glyph: '\uEA04', color: '#09bb07' },
  safe_warn: { glyph: '\uEA05', color: '#ffbe00' },
  success_circle: { glyph: '\uEA07', color: '#09bb07' },
  success_no_circle: { glyph: '\uEA08', color: '#09bb07' },
  waiting_circle: { glyph: '\uEA0A', color: '#10aeff' },
  circle: { glyph: '\uEA01', color: '#c9c9c9' },
  download: { glyph: '\uEA02', color: '#09bb07' },
  info_circle: { glyph: '\uEA0C', color: '#09bb07' },
  cancel: { glyph: '\uEA0D', color: '#f43530' },
  search: { glyph: '\uEA0E', color: '#b2b2b2' },
  clear: { glyph: '\uEA0F', color: '#b2b2b2' },
}

type RichBlock = {
  kind: 'text' | 'image'
  text?: string
  style?: string
  src?: string
}

const IMG_SRC_RE = /<img[^>]*src=["']([^"']+)["'][^>]*>/gi

function parseRichTextNodes(nodes: unknown): RichBlock[] {
  if (!nodes) return []
  if (typeof nodes === 'string') {
    const blocks: RichBlock[] = []
    const cleaned = nodes
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li)>/gi, '\n')
      .replace(IMG_SRC_RE, (_m, src: string) => {
        blocks.push({ kind: 'image', src })
        return ''
      })
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim()
    if (cleaned.length > 0) blocks.unshift({ kind: 'text', text: cleaned })
    return blocks
  }
  if (!Array.isArray(nodes)) return []
  const out: RichBlock[] = []
  const walk = (item: unknown, inheritedStyle: string): void => {
    if (!item || typeof item !== 'object') return
    const node = item as Record<string, unknown>
    if (node.type === 'text' || typeof node.text === 'string') {
      const text = String(node.text ?? '')
      if (text) out.push({ kind: 'text', text, style: inheritedStyle })
      return
    }
    const name = String(node.name ?? '').toLowerCase()
    const attrs = (node.attrs && typeof node.attrs === 'object' ? node.attrs : {}) as Record<string, unknown>
    const ownStyle = typeof attrs.style === 'string' ? attrs.style : ''
    let extra = ''
    if (name === 'h1') extra = 'font-size: 24px; font-weight: 700;'
    else if (name === 'h2') extra = 'font-size: 20px; font-weight: 700;'
    else if (name === 'h3') extra = 'font-size: 18px; font-weight: 700;'
    else if (name === 'b' || name === 'strong') extra = 'font-weight: 700;'
    else if (name === 'i' || name === 'em') extra = 'font-style: italic;'
    const nextStyle = `${inheritedStyle} ${extra} ${ownStyle}`.trim()
    if (name === 'img' && typeof attrs.src === 'string') {
      out.push({ kind: 'image', src: attrs.src, style: nextStyle })
      return
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) walk(child, nextStyle)
    }
  }
  for (const item of nodes) walk(item, '')
  return out
}

export function registerSkylineCoreComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  // --- icon ---
  register(
    'icon',
    space
      .defineWithMethodCaller(skylineBuiltinTag('icon'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const type = String(d.type || 'info')
          const size = Math.max(10, Number(d.size ?? 23))
          const preset = ICON_PRESETS[type] ?? ICON_PRESETS.info!
          const color = String(d.color || preset.color)
          ctx.el(
            'view',
            {
              style: `display: flex; flex-direction: row; align-items: center; justify-content: center; width: ${size}px; height: ${size}px;`,
            },
            (c) => {
              c.el(
                'text',
                { style: `font-family: weui; font-size: ${size}px; line-height: 1; color: ${color};` },
                (t) => t.text(preset.glyph),
              )
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('type', { type: String, value: 'info' })
      .property('size', { type: Number, value: 23 })
      .property('color', { type: String, value: '' })
      .registerComponent(),
  )

  // --- progress ---
  register(
    'progress',
    space
      .defineWithMethodCaller(skylineBuiltinTag('progress'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const pct = Math.max(0, Math.min(100, Number(d.percent ?? 0)))
          const stroke = Math.max(1, Number(d.strokeWidth ?? 6))
          const radius = Math.max(0, Number(d.borderRadius ?? 0))
          const activeColor = String(d.activeColor || d.color || '#09bb07')
          const bgColor = String(d.backgroundColor || '#ebebeb')
          const fontSize = Math.max(10, Number(d.fontSize ?? 16))
          ctx.el('view', { class: 'sky-progress-wrap' }, (wrap) => {
            wrap.el(
              'view',
              {
                class: 'sky-progress-track',
                style: `height: ${stroke}px; border-radius: ${radius}px; background-color: ${bgColor};`,
              },
              (track) => {
                track.el('view', {
                  style: `width: ${pct}%; height: ${stroke}px; border-radius: ${radius}px; background-color: ${activeColor};`,
                })
              },
            )
            wrap.if(d.showInfo ? 1 : 0, (ic) => {
              if (d.showInfo) {
                ic.el('text', { style: `font-size: ${fontSize}px; color: #353535;` }, (t) => {
                  t.text(`${Math.round(pct)}%`)
                })
              }
            })
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('percent', { type: Number, value: 0 })
      .property('showInfo', { type: Boolean, value: false })
      .property('borderRadius', { type: Number, value: 0 })
      .property('fontSize', { type: Number, value: 16 })
      .property('strokeWidth', { type: Number, value: 6 })
      .property('color', { type: String, value: '#09bb07' })
      .property('activeColor', { type: String, value: '' })
      .property('backgroundColor', { type: String, value: '#ebebeb' })
      .property('active', { type: Boolean, value: false })
      .registerComponent(),
  )

  // --- navigator ---
  register(
    'navigator',
    space
      .defineWithMethodCaller(skylineBuiltinTag('navigator'))
      .template(
        createSkylineTemplate((ctx, d) => {
          ctx.el(
            'view',
            {
              attrs: { 'hover-class': String(d.hoverClass || 'navigator-hover') },
              on: { tap: '_onNavigate' },
            },
            (c) => c.slot(),
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('url', { type: String, value: '' })
      .property('openType', { type: String, value: 'navigate' })
      .property('delta', { type: Number, value: 1 })
      .property('hoverClass', { type: String, value: 'navigator-hover' })
      .methods({
        _onNavigate(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const url = String(d.url ?? '')
          const openType = String(d.openType || 'navigate')
          const delta = Math.max(1, Number(d.delta ?? 1))
          const wxGlobal = (globalThis as Record<string, unknown>).wx as
            | Record<string, (opts: Record<string, unknown>) => void>
            | undefined
          if (!wxGlobal) return
          if (openType === 'navigateBack') {
            wxGlobal.navigateBack?.({ delta })
          } else if (url) {
            if (openType === 'redirect') wxGlobal.redirectTo?.({ url })
            else if (openType === 'switchTab') wxGlobal.switchTab?.({ url })
            else if (openType === 'reLaunch') wxGlobal.reLaunch?.({ url })
            else wxGlobal.navigateTo?.({ url })
          }
        },
      })
      .registerComponent(),
  )

  // --- swiper-item ---
  register(
    'swiper-item',
    space
      .defineWithMethodCaller(skylineBuiltinTag('swiper-item'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const active = Boolean(d._active)
          ctx.el(
            'view',
            {
              style: active
                ? 'width: 100%; height: 100%; flex-shrink: 0;'
                : 'display: none;',
            },
            (c) => c.slot(),
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _active: true }))
      .property('itemId', { type: String, value: '' })
      .registerComponent(),
  )

  // --- swiper ---
  register(
    'swiper',
    space
      .defineWithMethodCaller(skylineBuiltinTag('swiper'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const showDots = Boolean(d.indicatorDots)
          const count = Math.max(0, Number(d._count ?? 0))
          const current = Number(d._current ?? 0)
          const dotColor = String(d.indicatorColor || 'rgba(0, 0, 0, 0.3)')
          const activeColor = String(d.indicatorActiveColor || '#000000')
          const dots = Array.from({ length: count }, (_, idx) => idx)

          ctx.el(
            'pan-gesture-handler',
            {
              class: 'sky-swiper',
              attrs: { tag: 'sky-swiper-pan', 'on-gesture-event': '_onSwipe' },
            },
            (gh) => {
              gh.el('view', { style: 'width: 100%; height: 100%;' }, (inner) => inner.slot())
              gh.if(showDots && count > 1 ? 1 : 0, (dcWrap) => {
                if (showDots && count > 1) {
                  dcWrap.el('view', { class: 'sky-swiper-dots' }, (dotRow) => {
                    dotRow.forEach(dots, (dc, idx) => {
                      dc.el('view', {
                        class: 'sky-swiper-dot',
                        style: `background-color: ${idx === current ? activeColor : dotColor};`,
                      })
                    })
                  })
                }
              })
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _current: 0, _count: 0 }))
      .property('current', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          ;(this.getMethodCaller?.() as unknown as { _syncSlides?: (i: number, src?: string) => void })
            ?._syncSlides?.(Number(nextVal) || 0, '')
        },
      })
      .property('autoplay', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent) {
          ;(this.getMethodCaller?.() as unknown as { _restartAutoplay?: () => void })?._restartAutoplay?.()
        },
      })
      .property('interval', { type: Number, value: 5000 })
      .property('duration', { type: Number, value: 500 })
      .property('circular', { type: Boolean, value: false })
      .property('vertical', { type: Boolean, value: false })
      .property('indicatorDots', { type: Boolean, value: false })
      .property('indicatorColor', { type: String, value: 'rgba(0, 0, 0, 0.3)' })
      .property('indicatorActiveColor', { type: String, value: '#000000' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const caller = this.getMethodCaller?.() as unknown as {
          _syncSlides?: (i: number, src?: string) => void
          _restartAutoplay?: () => void
        }
        caller?._syncSlides?.(Number((this.data as Record<string, unknown>).current ?? 0), '')
        caller?._restartAutoplay?.()
      })
      .lifetime('detached', function (this: glassEasel.GeneralComponent) {
        ;(this.getMethodCaller?.() as unknown as { _stopAutoplay?: () => void })?._stopAutoplay?.()
      })
      .methods({
        _syncSlides(this: glassEasel.GeneralComponent, requestedIndex: number, source = '') {
          const items = collectDescendantBuiltins(this, new Set(['swiper-item']))
          const count = items.length
          if (count === 0) {
            this.setData({ _count: 0, _current: 0 })
            return
          }
          const circular = Boolean((this.data as Record<string, unknown>).circular)
          const next = circular
            ? ((requestedIndex % count) + count) % count
            : Math.max(0, Math.min(count - 1, requestedIndex))
          const prev = Number((this.data as Record<string, unknown>)._current ?? -1)
          items.forEach((item, idx) => item.setData({ _active: idx === next }))
          this.setData({ _count: count, _current: next })
          if (source && next !== prev) {
            const currentItemId = String((items[next]?.data as Record<string, unknown>)?.itemId ?? '')
            this.triggerEvent('change', { current: next, currentItemId, source })
            this.triggerEvent('animationfinish', { current: next, currentItemId, source })
          }
        },
        _stopAutoplay(this: glassEasel.GeneralComponent) {
          const self = this as unknown as { _autoplayTimer?: ReturnType<typeof setTimeout> }
          if (self._autoplayTimer !== undefined) {
            clearTimeout(self._autoplayTimer)
            self._autoplayTimer = undefined
          }
        },
        _restartAutoplay(this: glassEasel.GeneralComponent) {
          const caller = this.getMethodCaller?.() as unknown as {
            _stopAutoplay: () => void
            _syncSlides: (i: number, src?: string) => void
            _restartAutoplay: () => void
          }
          caller._stopAutoplay()
          const d = this.data as Record<string, unknown>
          if (!d.autoplay) return
          const interval = Math.max(200, Number(d.interval ?? 5000))
          const self = this as unknown as { _autoplayTimer?: ReturnType<typeof setTimeout> }
          self._autoplayTimer = setTimeout(() => {
            const cur = Number((this.data as Record<string, unknown>)._current ?? 0)
            const count = Math.max(1, Number((this.data as Record<string, unknown>)._count ?? 1))
            caller._syncSlides((cur + 1) % count, 'autoplay')
            caller._restartAutoplay()
          }, interval)
        },
        _onSwipe(
          this: glassEasel.GeneralComponent,
          detail: { state?: number; translationX?: number; translationY?: number },
        ) {
          if (detail?.state !== 3) return
          const d = this.data as Record<string, unknown>
          const delta = d.vertical ? Number(detail?.translationY ?? 0) : Number(detail?.translationX ?? 0)
          if (Math.abs(delta) < 30) return
          const cur = Number(d._current ?? 0)
          const caller = this.getMethodCaller?.() as unknown as { _syncSlides: (i: number, src?: string) => void }
          caller._syncSlides(delta < 0 ? cur + 1 : cur - 1, 'touch')
        },
      })
      .registerComponent(),
  )

  // --- rich-text ---
  register(
    'rich-text',
    space
      .defineWithMethodCaller(skylineBuiltinTag('rich-text'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const blocks = (d._blocks as RichBlock[] | undefined) ?? []
          ctx.el('view', { style: 'gap: 4px;' }, (wrap) => {
            wrap.forEach(blocks, (itemCtx, block) => {
              const branch = block.kind === 'image' && block.src ? 1 : (block.text ? 2 : 0)
              itemCtx.if(branch, (bc) => {
                if (branch === 1) {
                  bc.el('image', {
                    attrs: { src: block.src, mode: 'widthFix' },
                    style: block.style || 'width: 100%;',
                  })
                } else if (branch === 2) {
                  bc.el('text', { style: block.style || '' }, (t) => t.text(block.text!))
                }
              })
            })
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _blocks: [] as RichBlock[] }))
      .property('nodes', {
        type: null,
        value: '',
        observer(this: glassEasel.GeneralComponent, nextVal: unknown) {
          this.setData({ _blocks: parseRichTextNodes(nextVal) })
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        this.setData({ _blocks: parseRichTextNodes((this.data as Record<string, unknown>).nodes) })
      })
      .registerComponent(),
  )

  // --- movable-area & movable-view ---
  register(
    'movable-area',
    space
      .defineWithMethodCaller(skylineBuiltinTag('movable-area'))
      .template(
        createSkylineTemplate((ctx) => {
          ctx.el('view', { class: 'sky-movable-area', style: 'width: 100%; height: 100%;' }, (c) => c.slot())
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .registerComponent(),
  )

  register(
    'movable-view',
    space
      .defineWithMethodCaller(skylineBuiltinTag('movable-view'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const x = Number(d._x ?? 0)
          const y = Number(d._y ?? 0)
          ctx.el(
            'pan-gesture-handler',
            {
              class: 'sky-movable-view',
              style: `transform: translate(${x}px, ${y}px);`,
              attrs: { tag: 'sky-movable-pan', 'on-gesture-event': '_onPan' },
            },
            (c) => c.slot(),
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _x: 0, _y: 0, _startX: 0, _startY: 0 }))
      .property('direction', { type: String, value: 'none' })
      .property('disabled', { type: Boolean, value: false })
      .property('x', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, v: number) {
          this.setData({ _x: Number(v) || 0 })
        },
      })
      .property('y', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, v: number) {
          this.setData({ _y: Number(v) || 0 })
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        this.setData({ _x: Number(d.x ?? 0), _y: Number(d.y ?? 0) })
      })
      .methods({
        _onPan(
          this: glassEasel.GeneralComponent,
          detail: { state?: number; translationX?: number; translationY?: number },
        ) {
          const d = this.data as Record<string, unknown>
          const dir = String(d.direction || 'none')
          if (d.disabled || dir === 'none') return
          if (detail?.state === 1) {
            this.setData({ _startX: Number(d._x ?? 0), _startY: Number(d._y ?? 0) })
            return
          }
          const allowX = dir === 'all' || dir === 'horizontal'
          const allowY = dir === 'all' || dir === 'vertical'
          const nextX = allowX ? Number(d._startX ?? 0) + Number(detail?.translationX ?? 0) : Number(d._x ?? 0)
          const nextY = allowY ? Number(d._startY ?? 0) + Number(detail?.translationY ?? 0) : Number(d._y ?? 0)
          this.setData({ _x: nextX, _y: nextY })
          this.triggerEvent('change', { x: nextX, y: nextY, source: 'touch' })
        },
      })
      .registerComponent(),
  )

  // --- picker ---
  register(
    'picker',
    space
      .defineWithMethodCaller(skylineBuiltinTag('picker'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const open = Boolean(d._open)
          const items = (d._items as string[] | undefined) ?? []
          ctx.el('view', { on: { tap: '_openSheet' } }, (c) => c.slot())
          ctx.if(open ? 1 : 0, (oc) => {
            if (open) {
              oc.el('view', { class: 'sky-picker-backdrop', on: { tap: '_cancel' } }, (mask) => {
                mask.el('view', { class: 'sky-picker-sheet' }, (sheet) => {
                  sheet.forEach(items, (ic, label, idx) => {
                    ic.el(
                      'view',
                      {
                        class: 'sky-picker-item',
                        dataset: { index: idx },
                        catch: { tap: '_selectOption' },
                      },
                      (t) => t.el('text', { style: 'font-size: 16px; color: #111111;' }, (tx) => tx.text(label)),
                    )
                  })
                })
              })
            }
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _open: false, _value: 0, _items: [] as string[] }))
      .property('mode', { type: String, value: 'selector' })
      .property('range', { type: Array, value: [] })
      .property('rangeKey', { type: String, value: '' })
      .property('value', { type: null, value: 0 })
      .property('disabled', { type: Boolean, value: false })
      .property('name', { type: String, value: '' })
      .methods({
        _openSheet(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          if (d.disabled) return
          const mode = String(d.mode || 'selector')
          const rawRange = Array.isArray(d.range) ? d.range : []
          const rangeKey = String(d.rangeKey || '')
          const items = mode === 'selector'
            ? rawRange.map((entry) => (
                entry && typeof entry === 'object' && rangeKey
                  ? String((entry as Record<string, unknown>)[rangeKey] ?? '')
                  : String(entry ?? '')
              ))
            : [String(d.value ?? '09:00')]
          this.setData({ _open: true, _items: items })
        },
        _cancel(this: glassEasel.GeneralComponent) {
          this.setData({ _open: false })
          this.triggerEvent('cancel', {})
        },
        _selectOption(
          this: glassEasel.GeneralComponent,
          evt: { currentTarget?: { dataset?: { index?: number } } },
        ) {
          const idx = Number(evt?.currentTarget?.dataset?.index ?? 0)
          this.setData({ _open: false, _value: idx })
          this.triggerEvent('change', { value: idx })
        },
        _resetField(this: glassEasel.GeneralComponent) {
          this.setData({ _value: 0, _open: false })
        },
      })
      .registerComponent(),
  )

  // --- picker-view & picker-view-column ---
  register(
    'picker-view',
    space
      .defineWithMethodCaller(skylineBuiltinTag('picker-view'))
      .template(
        createSkylineTemplate((ctx) => {
          ctx.el('view', { style: 'flex-direction: row; width: 100%; height: 220px; overflow: hidden;' }, (c) => c.slot())
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('value', { type: Array, value: [] })
      .property('indicatorStyle', { type: String, value: '' })
      .property('name', { type: String, value: '' })
      .registerComponent(),
  )

  register(
    'picker-view-column',
    space
      .defineWithMethodCaller(skylineBuiltinTag('picker-view-column'))
      .template(
        createSkylineTemplate((ctx) => {
          ctx.el('scroll-view', { attrs: { 'scroll-y': true }, style: 'flex: 1; height: 100%;' }, (c) => c.slot())
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .registerComponent(),
  )

  // --- page-container ---
  register(
    'page-container',
    space
      .defineWithMethodCaller(skylineBuiltinTag('page-container'))
      .template(
        createSkylineTemplate((ctx, d) => {
          ctx.if(d.show ? 1 : 0, (sc) => {
            if (!d.show) return
            const pos = String(d.position || 'bottom')
            const round = Boolean(d.round)
            const overlay = d.overlay !== false
            const justify = pos === 'top' ? 'flex-start' : (pos === 'center' ? 'center' : 'flex-end')
            const radius = round ? (pos === 'bottom' ? '16px 16px 0 0' : '16px') : '0'
            sc.el(
              'view',
              {
                class: 'sky-page-container-mask',
                style: `background-color: ${overlay ? 'rgba(0, 0, 0, 0.5)' : 'transparent'}; justify-content: ${justify};`,
                on: { tap: '_onOverlayTap' },
              },
              (mask) => {
                mask.el(
                  'view',
                  {
                    style: `background-color: #ffffff; border-radius: ${radius}; padding: 16px;`,
                    catch: { tap: '_noop' },
                  },
                  (panel) => panel.slot(),
                )
              },
            )
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('show', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          if (nextVal) {
            this.triggerEvent('beforeenter', {})
            this.triggerEvent('enter', {})
            this.triggerEvent('afterenter', {})
          } else {
            this.triggerEvent('beforeleave', {})
            this.triggerEvent('leave', {})
            this.triggerEvent('afterleave', {})
          }
        },
      })
      .property('position', { type: String, value: 'bottom' })
      .property('round', { type: Boolean, value: false })
      .property('overlay', { type: Boolean, value: true })
      .methods({
        _onOverlayTap(this: glassEasel.GeneralComponent) {
          this.triggerEvent('clickoverlay', {})
        },
        _noop() {},
      })
      .registerComponent(),
  )

  // --- root-portal ---
  register(
    'root-portal',
    space
      .defineWithMethodCaller(skylineBuiltinTag('root-portal'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const enable = d.enable !== false
          ctx.el(
            'view',
            {
              style: enable
                ? 'position: fixed; left: 0; top: 0; right: 0; bottom: 0; z-index: 9999; pointer-events: none;'
                : '',
            },
            (c) => c.slot(),
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('enable', { type: Boolean, value: true })
      .registerComponent(),
  )

  // --- cover-view & cover-image ---
  register(
    'cover-view',
    space
      .defineWithMethodCaller(skylineBuiltinTag('cover-view'))
      .template(createSkylineTemplate((ctx) => ctx.el('view', {}, (c) => c.slot())) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .registerComponent(),
  )

  register(
    'cover-image',
    space
      .defineWithMethodCaller(skylineBuiltinTag('cover-image'))
      .template(
        createSkylineTemplate((ctx, d) => {
          ctx.el('image', {
            attrs: { src: String(d.src ?? ''), mode: 'scaleToFill' },
            style: 'width: 100%; height: 100%;',
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('src', { type: String, value: '' })
      .registerComponent(),
  )

  // --- page-meta & navigation-bar & match-media ---
  register(
    'page-meta',
    space
      .defineWithMethodCaller(skylineBuiltinTag('page-meta'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .registerComponent(),
  )

  register(
    'navigation-bar',
    space
      .defineWithMethodCaller(skylineBuiltinTag('navigation-bar'))
      .template(createSkylineTemplate(() => {}) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('title', {
        type: String,
        value: '',
        observer(title: string) {
          const wxGlobal = (globalThis as Record<string, unknown>).wx as
            | { setNavigationBarTitle?: (o: { title: string }) => void }
            | undefined
          if (title) wxGlobal?.setNavigationBarTitle?.({ title })
        },
      })
      .property('frontColor', { type: String, value: '' })
      .property('backgroundColor', { type: String, value: '' })
      .registerComponent(),
  )

  register(
    'match-media',
    space
      .defineWithMethodCaller(skylineBuiltinTag('match-media'))
      .template(
        createSkylineTemplate((ctx, d) => {
          ctx.if(d._matched !== false ? 1 : 0, (mc) => {
            if (d._matched !== false) mc.slot()
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _matched: true }))
      .property('minWidth', { type: Number, value: 0 })
      .property('maxWidth', { type: Number, value: 0 })
      .property('width', { type: Number, value: 0 })
      .property('minHeight', { type: Number, value: 0 })
      .property('maxHeight', { type: Number, value: 0 })
      .property('height', { type: Number, value: 0 })
      .property('orientation', { type: String, value: '' })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        const wxGlobal = (globalThis as Record<string, unknown>).wx as
          | { getSystemInfoSync?: () => { windowWidth?: number; windowHeight?: number } }
          | undefined
        const info = wxGlobal?.getSystemInfoSync?.()
        const w = Number(info?.windowWidth ?? 375)
        const h = Number(info?.windowHeight ?? 667)
        let ok = true
        if (Number(d.minWidth) > 0 && w < Number(d.minWidth)) ok = false
        if (Number(d.maxWidth) > 0 && w > Number(d.maxWidth)) ok = false
        if (Number(d.width) > 0 && Math.abs(w - Number(d.width)) > 1) ok = false
        if (Number(d.minHeight) > 0 && h < Number(d.minHeight)) ok = false
        if (Number(d.maxHeight) > 0 && h > Number(d.maxHeight)) ok = false
        if (Number(d.height) > 0 && Math.abs(h - Number(d.height)) > 1) ok = false
        const orient = String(d.orientation || '')
        if (orient === 'landscape' && w <= h) ok = false
        if (orient === 'portrait' && w > h) ok = false
        this.setData({ _matched: ok })
      })
      .registerComponent(),
  )
}
