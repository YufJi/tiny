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

type RichAstNode = {
  type: 'node' | 'text'
  name?: string
  attrs?: Record<string, string>
  children?: RichAstNode[]
  text?: string
}

type RichSpan = {
  text: string
  style: string
}

type RichRenderItem =
  | { kind: 'box'; style: string; children: RichRenderItem[] }
  | { kind: 'paragraph'; style: string; spans: RichSpan[] }
  | { kind: 'image'; src: string; style: string }

const RICH_BLOCK_TAGS = new Set([
  'div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'section', 'article', 'header', 'footer', 'nav', 'main',
  'blockquote', 'ul', 'ol', 'li', 'pre', 'hr', 'table', 'tr', 'thead', 'tbody',
])

const RICH_VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'col'])

const RICH_INHERITABLE_PROPS = new Set([
  'color', 'font-size', 'font-weight', 'font-style', 'font-family',
  'line-height', 'text-align', 'text-decoration', 'letter-spacing', 'white-space',
])

const RICH_TAG_DEFAULT_STYLES: Record<string, string> = {
  h1: 'font-size: 24px; font-weight: 700; margin: 8px 0;',
  h2: 'font-size: 20px; font-weight: 700; margin: 6px 0;',
  h3: 'font-size: 18px; font-weight: 700; margin: 6px 0;',
  h4: 'font-size: 16px; font-weight: 700; margin: 4px 0;',
  h5: 'font-size: 14px; font-weight: 700; margin: 4px 0;',
  h6: 'font-size: 12px; font-weight: 700; margin: 4px 0;',
  p: 'margin: 4px 0;',
  b: 'font-weight: 700;',
  strong: 'font-weight: 700;',
  i: 'font-style: italic;',
  em: 'font-style: italic;',
  u: 'text-decoration: underline;',
  ins: 'text-decoration: underline;',
  s: 'text-decoration: line-through;',
  del: 'text-decoration: line-through;',
  small: 'font-size: 12px;',
  big: 'font-size: 18px;',
  code: 'font-family: monospace;',
  pre: 'font-family: monospace; white-space: pre;',
  blockquote: 'padding-left: 10px; border-left: 3px solid #d0d5dd; margin: 6px 0;',
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number(dec)
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : ''
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : ''
    })
    .replace(/&amp;/gi, '&')
}

function parseTagAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([a-zA-Z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) {
    const key = m[1]!.toLowerCase()
    const val = m[2] ?? m[3] ?? m[4] ?? ''
    attrs[key] = decodeHtmlEntities(val)
  }
  return attrs
}

function parseHtmlToRichAst(html: string): RichAstNode[] {
  const root: RichAstNode[] = []
  const stack: Array<{ name: string; children: RichAstNode[] }> = []
  const currentChildren = (): RichAstNode[] =>
    stack.length > 0 ? stack[stack.length - 1]!.children : root

  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[1]) {
      const closeTag = m[1].toLowerCase()
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i]!.name === closeTag) {
          stack.length = i
          break
        }
      }
    } else if (m[2]) {
      const tag = m[2].toLowerCase()
      const attrs = m[3] ? parseTagAttrs(m[3]) : {}
      const selfClose = Boolean(m[4]) || RICH_VOID_TAGS.has(tag)
      const node: RichAstNode = { type: 'node', name: tag, attrs, children: [] }
      currentChildren().push(node)
      if (!selfClose && stack.length < 12) {
        stack.push({ name: tag, children: node.children! })
      }
    } else if (m[5]) {
      const text = decodeHtmlEntities(m[5])
      if (text) {
        currentChildren().push({ type: 'text', text })
      }
    }
  }
  return root
}

function normalizeRichAst(nodes: unknown, depth = 0): RichAstNode[] {
  if (!nodes || depth > 12) return []
  if (typeof nodes === 'string') return parseHtmlToRichAst(nodes)
  if (!Array.isArray(nodes)) return []
  const out: RichAstNode[] = []
  for (const item of nodes) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    if (raw.type === 'text' || (raw.type !== 'node' && typeof raw.text === 'string' && !raw.name)) {
      const text = decodeHtmlEntities(String(raw.text ?? ''))
      if (text) out.push({ type: 'text', text })
      continue
    }
    const name = String(raw.name ?? '').toLowerCase()
    if (!name) continue
    const rawAttrs = raw.attrs && typeof raw.attrs === 'object' ? (raw.attrs as Record<string, unknown>) : {}
    const attrs: Record<string, string> = {}
    for (const [k, v] of Object.entries(rawAttrs)) {
      if (v !== undefined && v !== null) attrs[k.toLowerCase()] = String(v)
    }
    out.push({
      type: 'node',
      name,
      attrs,
      children: normalizeRichAst(raw.children, depth + 1),
    })
  }
  return out
}

function splitInheritableStyle(css: string): { inheritable: string; box: string } {
  const inheritable: string[] = []
  const box: string[] = []
  for (const decl of css.split(';')) {
    const colon = decl.indexOf(':')
    if (colon <= 0) continue
    const prop = decl.slice(0, colon).trim().toLowerCase()
    const val = decl.slice(colon + 1).trim()
    if (!prop || !val) continue
    const pair = `${prop}: ${val};`
    if (RICH_INHERITABLE_PROPS.has(prop)) {
      inheritable.push(pair)
    } else {
      box.push(pair)
    }
  }
  return { inheritable: inheritable.join(' '), box: box.join(' ') }
}

function mergeStyleStrings(...parts: Array<string | undefined>): string {
  const out: string[] = []
  for (const part of parts) {
    const trimmed = part?.trim()
    if (!trimmed) continue
    out.push(trimmed.endsWith(';') ? trimmed : `${trimmed};`)
  }
  return out.join(' ')
}

function buildRichRenderTree(ast: RichAstNode[], inheritedTextStyle: string): RichRenderItem[] {
  const items: RichRenderItem[] = []
  let pendingSpans: RichSpan[] = []

  const flushSpans = (): void => {
    if (pendingSpans.length === 0) return
    const hasNonWhitespace = pendingSpans.some((s) => s.text.trim().length > 0 || s.text.includes('\n'))
    if (hasNonWhitespace) {
      items.push({
        kind: 'paragraph',
        style: mergeStyleStrings('width: 100%;', inheritedTextStyle),
        spans: pendingSpans,
      })
    }
    pendingSpans = []
  }

  const collectInline = (node: RichAstNode, textStyle: string): void => {
    if (node.type === 'text') {
      if (node.text) pendingSpans.push({ text: node.text, style: textStyle })
      return
    }
    const name = node.name ?? ''
    const ownStyle = node.attrs?.style ?? ''
    const tagDefault = RICH_TAG_DEFAULT_STYLES[name] ?? ''
    const combined = mergeStyleStrings(tagDefault, ownStyle)
    if (name === 'br') {
      pendingSpans.push({ text: '\n', style: textStyle })
      return
    }
    if (name === 'img') {
      flushSpans()
      const src = node.attrs?.src ?? ''
      if (src) {
        items.push({
          kind: 'image',
          src,
          style: mergeStyleStrings('width: 100%;', combined),
        })
      }
      return
    }
    const nextTextStyle = mergeStyleStrings(textStyle, combined)
    for (const child of node.children ?? []) {
      if (child.type === 'node' && child.name && RICH_BLOCK_TAGS.has(child.name)) {
        flushSpans()
        items.push(...buildRichRenderTree([child], nextTextStyle))
      } else {
        collectInline(child, nextTextStyle)
      }
    }
  }

  for (const node of ast) {
    if (node.type === 'node' && node.name && RICH_BLOCK_TAGS.has(node.name)) {
      flushSpans()
      const name = node.name
      if (name === 'hr') {
        items.push({
          kind: 'box',
          style: 'width: 100%; height: 1px; background-color: #e5e6eb; margin: 8px 0;',
          children: [],
        })
        continue
      }
      const combinedOwn = mergeStyleStrings(RICH_TAG_DEFAULT_STYLES[name], node.attrs?.style)
      const split = splitInheritableStyle(combinedOwn)
      const nextInherited = mergeStyleStrings(inheritedTextStyle, split.inheritable)
      const rawChildren = node.children ?? []
      const childrenAst: RichAstNode[] = name === 'li'
        ? [{ type: 'text', text: '• ' }, ...rawChildren]
        : rawChildren
      const renderedChildren = buildRichRenderTree(childrenAst, nextInherited)
      if (split.box) {
        items.push({
          kind: 'box',
          style: mergeStyleStrings(
            'display: flex; flex-direction: column; width: 100%; box-sizing: border-box;',
            split.box,
            split.inheritable,
          ),
          children: renderedChildren,
        })
      } else {
        items.push(...renderedChildren)
      }
    } else {
      collectInline(node, inheritedTextStyle)
    }
  }

  flushSpans()
  return items
}

function parseRichTextNodes(nodes: unknown): RichRenderItem[] {
  return buildRichRenderTree(normalizeRichAst(nodes), '')
}

function renderRichItems(
  ctx: Parameters<Parameters<typeof createSkylineTemplate>[0]>[0],
  items: RichRenderItem[],
): void {
  ctx.forEach(items, (itemCtx, item) => {
    const branch = item.kind === 'box' ? 1 : (item.kind === 'paragraph' ? 2 : (item.kind === 'image' ? 3 : 0))
    itemCtx.if(branch, (bc) => {
      if (branch === 1 && item.kind === 'box') {
        bc.el('view', { style: item.style }, (inner) => {
          renderRichItems(inner, item.children)
        })
      } else if (branch === 2 && item.kind === 'paragraph') {
        bc.el('text', { style: item.style }, (t) => {
          t.forEach(item.spans, (sc, span) => {
            sc.el('text', { style: span.style }, (st) => st.text(span.text))
          })
        })
      } else if (branch === 3 && item.kind === 'image') {
        bc.el('image', {
          attrs: { src: item.src, mode: 'widthFix' },
          style: item.style || 'width: 100%;',
        })
      }
    })
  })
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
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('url', { type: String, value: '' })
      .property('openType', { type: String, value: 'navigate' })
      .property('delta', { type: Number, value: 1 })
      .property('hoverClass', {
        type: String,
        value: 'navigator-hover',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('hover-class', String(nextVal || 'navigator-hover'))
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
          .setAttribute?.('hover-class', String(d.hoverClass || 'navigator-hover'))
        this.addListener('tap', () => {
          ;(this.getMethodCaller?.() as unknown as { _onNavigate?: () => void })?._onNavigate?.()
        })
      })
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
                  dcWrap.el(
                    'view',
                    { class: d.vertical ? 'sky-swiper-dots-vertical' : 'sky-swiper-dots' },
                    (dotRow) => {
                      dotRow.forEach(dots, (dc, idx) => {
                        dc.el('view', {
                          class: 'sky-swiper-dot',
                          style: `background-color: ${idx === current ? activeColor : dotColor};`,
                        })
                      })
                    },
                  )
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
          const blocks = (d._blocks as RichRenderItem[] | undefined) ?? []
          ctx.el('view', { style: 'display: flex; flex-direction: column; width: 100%;' }, (wrap) => {
            renderRichItems(wrap, blocks)
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _blocks: [] as RichRenderItem[] }))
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
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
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
          this.setData({ _scale: clamped })
          ;(this.getMethodCaller?.() as unknown as { _applyTransform?: () => void })?._applyTransform?.()
        },
      })
      .property('x', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, v: number) {
          this.setData({ _x: Number(v) || 0 })
          ;(this.getMethodCaller?.() as unknown as { _applyTransform?: () => void })?._applyTransform?.()
        },
      })
      .property('y', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, v: number) {
          this.setData({ _y: Number(v) || 0 })
          ;(this.getMethodCaller?.() as unknown as { _applyTransform?: () => void })?._applyTransform?.()
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        this.setData({
          _x: Number(d.x ?? 0),
          _y: Number(d.y ?? 0),
          _scale: Number(d.scaleValue ?? 1) || 1,
        })
        ;(this.getMethodCaller?.() as unknown as { _applyTransform?: () => void })?._applyTransform?.()
      })
      .methods({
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
          if (detail?.state === 1) {
            this.setData({ _startX: Number(d._x ?? 0), _startY: Number(d._y ?? 0) })
            return
          }
          const allowX = dir === 'all' || dir === 'horizontal'
          const allowY = dir === 'all' || dir === 'vertical'
          const nextX = allowX ? Number(d._startX ?? 0) + Number(detail?.translationX ?? 0) : Number(d._x ?? 0)
          const nextY = allowY ? Number(d._startY ?? 0) + Number(detail?.translationY ?? 0) : Number(d._y ?? 0)
          this.setData({ _x: nextX, _y: nextY })
          ;(this.getMethodCaller?.() as unknown as { _applyTransform?: () => void })?._applyTransform?.()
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
        createSkylineTemplate((ctx, d) => {
          const indStyle = String(d.indicatorStyle || 'height: 44px;')
          ctx.el(
            'view',
            { style: 'position: relative; display: flex; flex-direction: row; width: 100%; height: 100%; overflow: hidden;' },
            (c) => {
              c.slot()
              c.el('view', {
                style: `position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); border-top: 1px solid #e5e6eb; border-bottom: 1px solid #e5e6eb; pointer-events: none; ${indStyle}`,
              })
            },
          )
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
          ctx.el('scroll-view', { attrs: { 'scroll-y': true }, style: 'width: 100%; height: 100%;' }, (c) => c.slot())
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
            const isRight = pos === 'right'
            const dir = isRight ? 'row' : 'column'
            const justify = pos === 'top' ? 'flex-start' : (pos === 'center' ? 'center' : 'flex-end')
            const radius = round
              ? (pos === 'bottom' ? '16px 16px 0 0' : (isRight ? '16px 0 0 16px' : '16px'))
              : '0'
            const overlayCss = overlay
              ? (String(d.overlayStyle || '').trim() || 'background-color: rgba(0, 0, 0, 0.5);')
              : 'background-color: transparent;'
            const panelSize = isRight ? 'width: 78%; height: 100%;' : 'width: 100%;'
            sc.el(
              'view',
              {
                class: 'sky-page-container-mask',
                style: `display: flex; flex-direction: ${dir}; justify-content: ${justify}; ${overlayCss}`,
                on: { tap: '_onOverlayTap' },
              },
              (mask) => {
                mask.el(
                  'view',
                  {
                    style: `background-color: #ffffff; border-radius: ${radius}; padding: 16px; ${panelSize}`,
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
      .property('overlayStyle', { type: String, value: '' })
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
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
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
            style: 'width: 100%; height: 100%; min-width: 0; min-height: 0;',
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
