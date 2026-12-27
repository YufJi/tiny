import type * as glassEasel from '@tiny/runtime/glass-easel'
import {
  collectDescendantBuiltins,
  countDirectElements,
  createSkylineTemplate,
  findAncestorBuiltin,
  skylineBuiltinTag,
} from './template'

type RegisterFn = (tag: string, definition: glassEasel.GeneralComponentDefinition) => void

export type SkylineHostRequestFn = (
  method: string,
  payload: Record<string, unknown>,
) => Promise<unknown>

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
  options: { getHostRequest?: () => SkylineHostRequestFn | undefined } = {},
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
  // Direct pass-through slot; Rust `skyline-core` lays out every slide to the
  // swiper's slide dimensions and Flutter `RenderNodeKind.swiper` paints & pages
  // them natively at 60/120fps.
  register(
    'swiper-item',
    space
      .defineWithMethodCaller(skylineBuiltinTag('swiper-item'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('itemId', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('item-id', String(nextVal ?? ''))
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const itemId = String((this.data as Record<string, unknown>).itemId ?? '')
        if (itemId) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('item-id', itemId)
        }
      })
      .registerComponent(),
  )

  // --- swiper ---
  // Single native Rust+Flutter paging engine: mirror declared properties to host
  // attributes so `skyline-core` emits `SetSwiperPropsOp` directly to Flutter.
  register(
    'swiper',
    space
      .defineWithMethodCaller(skylineBuiltinTag('swiper'))
      .template(createSkylineTemplate((ctx) => ctx.slot()) as never)
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('current', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('current', String(Math.max(0, Math.round(Number(nextVal) || 0))))
        },
      })
      .property('autoplay', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('autoplay', nextVal ? 'true' : 'false')
        },
      })
      .property('interval', {
        type: Number,
        value: 5000,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('interval', String(Math.max(200, Number(nextVal) || 5000)))
        },
      })
      .property('duration', {
        type: Number,
        value: 500,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('duration', String(Math.max(0, Number(nextVal) || 500)))
        },
      })
      .property('circular', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('circular', nextVal ? 'true' : 'false')
        },
      })
      .property('vertical', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('vertical', nextVal ? 'true' : 'false')
        },
      })
      .property('indicatorDots', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('indicator-dots', nextVal ? 'true' : 'false')
        },
      })
      .property('indicatorColor', {
        type: String,
        value: 'rgba(0, 0, 0, 0.3)',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('indicator-color', String(nextVal || 'rgba(0, 0, 0, 0.3)'))
        },
      })
      .property('indicatorActiveColor', {
        type: String,
        value: '#000000',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('indicator-active-color', String(nextVal || '#000000'))
        },
      })
      .property('previousMargin', {
        type: String,
        value: '0px',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('previous-margin', String(nextVal || '0px'))
        },
      })
      .property('nextMargin', {
        type: String,
        value: '0px',
        observer(this: glassEasel.GeneralComponent, nextVal: string) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('next-margin', String(nextVal || '0px'))
        },
      })
      .property('displayMultipleItems', {
        type: Number,
        value: 1,
        observer(this: glassEasel.GeneralComponent, nextVal: number) {
          ;(this as unknown as { setAttribute?: (k: string, v: string) => void })
            .setAttribute?.('display-multiple-items', String(Math.max(1, Math.round(Number(nextVal) || 1))))
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const d = this.data as Record<string, unknown>
        const el = this as unknown as { setAttribute?: (k: string, v: string) => void }
        el.setAttribute?.('current', String(Math.max(0, Math.round(Number(d.current ?? 0) || 0))))
        el.setAttribute?.('autoplay', d.autoplay ? 'true' : 'false')
        el.setAttribute?.('interval', String(Math.max(200, Number(d.interval ?? 5000) || 5000)))
        el.setAttribute?.('duration', String(Math.max(0, Number(d.duration ?? 500) || 500)))
        el.setAttribute?.('circular', d.circular ? 'true' : 'false')
        el.setAttribute?.('vertical', d.vertical ? 'true' : 'false')
        el.setAttribute?.('indicator-dots', d.indicatorDots ? 'true' : 'false')
        el.setAttribute?.('indicator-color', String(d.indicatorColor || 'rgba(0, 0, 0, 0.3)'))
        el.setAttribute?.('indicator-active-color', String(d.indicatorActiveColor || '#000000'))
        el.setAttribute?.('previous-margin', String(d.previousMargin || '0px'))
        el.setAttribute?.('next-margin', String(d.nextMargin || '0px'))
        el.setAttribute?.('display-multiple-items', String(Math.max(1, Math.round(Number(d.displayMultipleItems ?? 1) || 1))))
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
      .template(
        createSkylineTemplate((ctx) => {
          ctx.el('view', { id: 'sky-movable-area-box', style: 'position: relative; width: 100%; height: 100%;' }, (c) => c.slot())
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
          if (typeof self.createSelectorQuery !== 'function') {
            cb(self._areaW ?? 0, self._areaH ?? 0)
            return
          }
          self.createSelectorQuery().select('#sky-movable-area-box').boundingClientRect().exec((res) => {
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
          if (typeof self.createSelectorQuery !== 'function' || !areaCaller?._measureArea) return
          self.createSelectorQuery().select('#sky-movable-pan').boundingClientRect().exec((res) => {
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

  // --- picker ---
  // Shares the exact same host `showPicker` / `updatePicker` / `pollPicker`
  // contract as WebView `components/web/src/components/picker` (on iOS: native
  // UIKit `NativePickerController` with `UIPickerView` / `UIDatePicker`).
  // Never draws a duplicate Skyline overlay sheet.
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
          options.getHostRequest?.()?.('updatePicker', {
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
          options.getHostRequest?.()?.('updatePicker', {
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
          const hostRequest = options.getHostRequest?.()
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

  // --- picker-view & picker-view-column ---
  const parseInlineHeightPx = (rawStyle: string): number | null => {
    const m = /(?:^|;)\s*height\s*:\s*(\d+(?:\.\d+)?)\s*(rpx|px)/i.exec(rawStyle)
    if (!m) return null
    const val = Number(m[1])
    if (!Number.isFinite(val) || val <= 0) return null
    return m[2]!.toLowerCase() === 'rpx' ? val * 0.5 : val
  }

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
        const containerH = parseInlineHeightPx(hostStyle) ?? 220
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
          return m[2]?.toLowerCase() === 'rpx' ? n * 0.5 : n
        },
        _measureContainer(this: glassEasel.GeneralComponent) {
          const self = this as unknown as {
            createSelectorQuery?: () => {
              select: (s: string) => {
                boundingClientRect: () => {
                  exec: (done?: (res: Array<{ height?: number } | null>) => void) => void
                }
              }
            }
          }
          if (typeof self.createSelectorQuery !== 'function') return
          self.createSelectorQuery().select('#sky-pv-root').boundingClientRect().exec((res) => {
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
          if (self._isScrolling) {
            if (layoutChanged) this.setData({ _itemHeight: h, _padHeight: pad })
            return
          }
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
            const isCenter = pos === 'center'
            const isTop = pos === 'top'
            const dir = isRight ? 'row' : 'column'
            const justify = isTop ? 'flex-start' : (isCenter ? 'center' : 'flex-end')
            const align = isCenter ? 'center' : 'stretch'
            const radius = round
              ? (pos === 'bottom'
                ? '16px 16px 0 0'
                : (isTop ? '0 0 16px 16px' : (isRight ? '16px 0 0 16px' : '16px')))
              : '0'
            const overlayCss = overlay
              ? (String(d.overlayStyle || '').trim() || 'background-color: rgba(0, 0, 0, 0.5);')
              : 'background-color: transparent;'
            const panelStyle = isRight
              ? 'width: 80%; height: 100%; padding: 48px 16px 34px 16px;'
              : isCenter
                ? 'width: 82%; max-width: 320px; padding: 20px 16px;'
                : isTop
                  ? 'width: 100%; padding: 48px 16px 16px 16px;'
                  : 'width: 100%; padding: 16px 16px 34px 16px;'
            const customStyle = String(d.customStyle || '').trim()
            sc.el(
              'view',
              {
                class: 'sky-page-container-mask',
                style: `display: flex; flex-direction: ${dir}; justify-content: ${justify}; align-items: ${align}; ${overlayCss}`,
                on: { tap: '_onOverlayTap' },
              },
              (mask) => {
                mask.el(
                  'view',
                  {
                    style: `background-color: #ffffff; border-radius: ${radius}; box-sizing: border-box; ${panelStyle} ${customStyle}`,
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
      .property('customStyle', { type: String, value: '' })
      .methods({
        _onOverlayTap(this: glassEasel.GeneralComponent) {
          this.triggerEvent('clickoverlay', {})
        },
        _noop() {},
      })
      .registerComponent(),
  )

  // --- root-portal ---
  // Matches WeChat 3.17.5 Skyline `root-portal`:
  // - `enable=true`: host collapses (`wx-root-portal-enabled` absolute 0x0) and
  //   `data-portal-content="1"` hoists to the full viewport (`pointer-events: none`
  //   applied non-inheriting in `skyline-core`, so children stay interactive).
  // - `enable=false`: host stays in normal flow with `enable="false"` (suppressing
  //   fixed hoisting in `skyline-core`) and renders `<slot />` directly in place so
  //   parent `overflow: hidden` clips it cleanly.
  const syncRootPortalHost = (comp: glassEasel.GeneralComponent, enabled: boolean): void => {
    const el = comp as unknown as {
      setAttribute?: (k: string, v: string) => void
      toggleNodeClass?: (cls: string, force?: boolean, segment?: number) => void
    }
    el.setAttribute?.('enable', enabled ? 'true' : 'false')
    el.toggleNodeClass?.('wx-root-portal-enabled', enabled, 3)
  }

  register(
    'root-portal',
    space
      .defineWithMethodCaller(skylineBuiltinTag('root-portal'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const enable = d.enable !== false
          ctx.if(enable ? 1 : 0, (bc) => {
            if (enable) {
              bc.el(
                'view',
                {
                  attrs: { 'data-portal-content': '1' },
                  style: 'position: fixed; left: 0; top: 0; right: 0; bottom: 0; z-index: 9999;',
                },
                (c) => c.slot(),
              )
            } else {
              bc.slot()
            }
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('enable', {
        type: Boolean,
        value: true,
        observer(this: glassEasel.GeneralComponent, nextVal: boolean) {
          syncRootPortalHost(this, nextVal !== false)
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const enable = (this.data as Record<string, unknown>).enable !== false
        syncRootPortalHost(this, enable)
      })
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
      .property('loading', {
        type: Boolean,
        value: false,
        observer(loading: boolean) {
          const wxGlobal = (globalThis as Record<string, unknown>).wx as
            | { showNavigationBarLoading?: () => void; hideNavigationBarLoading?: () => void }
            | undefined
          if (loading) wxGlobal?.showNavigationBarLoading?.()
          else wxGlobal?.hideNavigationBarLoading?.()
        },
      })
      .property('frontColor', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const wxGlobal = (globalThis as Record<string, unknown>).wx as
            | { setNavigationBarColor?: (o: { frontColor: string; backgroundColor: string }) => void }
            | undefined
          if (d.frontColor && d.backgroundColor) {
            wxGlobal?.setNavigationBarColor?.({
              frontColor: String(d.frontColor),
              backgroundColor: String(d.backgroundColor),
            })
          }
        },
      })
      .property('backgroundColor', {
        type: String,
        value: '',
        observer(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const wxGlobal = (globalThis as Record<string, unknown>).wx as
            | { setNavigationBarColor?: (o: { frontColor: string; backgroundColor: string }) => void }
            | undefined
          if (d.frontColor && d.backgroundColor) {
            wxGlobal?.setNavigationBarColor?.({
              frontColor: String(d.frontColor),
              backgroundColor: String(d.backgroundColor),
            })
          }
        },
      })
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

  // --- audio ---
  register(
    'audio',
    space
      .defineWithMethodCaller(skylineBuiltinTag('audio'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const playing = Boolean(d._playing)
          const controls = d.controls !== false
          const poster = String(d.poster ?? '')
          const name = String(d.name || '未知音频')
          const author = String(d.author || '未知作者')
          ctx.el(
            'view',
            {
              style:
                'display: flex; flex-direction: row; align-items: center; width: 100%; height: 66px; ' +
                'background-color: #ffffff; border: 1px solid #e5e6eb; border-radius: 6px; overflow: hidden; box-sizing: border-box;',
              on: { tap: '_onTogglePlay' },
            },
            (row) => {
              row.el(
                'view',
                {
                  style:
                    'position: relative; width: 64px; height: 64px; flex-shrink: 0; ' +
                    'background-color: #1f2329; display: flex; flex-direction: row; align-items: center; justify-content: center;',
                },
                (thumb) => {
                  thumb.if(poster ? 1 : 0, (pc) => {
                    if (poster) {
                      pc.el('image', {
                        attrs: { src: poster, mode: 'aspectFill' },
                        style: 'position: absolute; left: 0; top: 0; width: 64px; height: 64px;',
                      })
                    }
                  })
                  thumb.if(controls ? 1 : 0, (cc) => {
                    if (controls) {
                      cc.el(
                        'view',
                        {
                          style:
                            'width: 28px; height: 28px; border-radius: 14px; background-color: rgba(0, 0, 0, 0.55); ' +
                            'display: flex; flex-direction: row; align-items: center; justify-content: center;',
                        },
                        (btn) =>
                          btn.el(
                            'text',
                            { style: 'font-size: 12px; color: #ffffff; line-height: 16px;' },
                            (t) => t.text(playing ? '❚❚' : '▶'),
                          ),
                      )
                    }
                  })
                },
              )
              row.el(
                'view',
                {
                  style:
                    'flex: 1; min-width: 0; padding: 0 12px; display: flex; flex-direction: column; justify-content: center;',
                },
                (meta) => {
                  meta.el(
                    'text',
                    { style: 'font-size: 14px; font-weight: 600; color: #1f2329; line-height: 20px;' },
                    (t) => t.text(name),
                  )
                  meta.el(
                    'text',
                    { style: 'font-size: 12px; color: #8f959e; line-height: 18px; margin-top: 2px;' },
                    (t) => t.text(author),
                  )
                },
              )
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _playing: false }))
      .property('src', { type: String, value: '' })
      .property('poster', { type: String, value: '' })
      .property('name', { type: String, value: '' })
      .property('author', { type: String, value: '' })
      .property('controls', { type: Boolean, value: true })
      .property('loop', { type: Boolean, value: false })
      .methods({
        _onTogglePlay(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const next = !Boolean(d._playing)
          this.setData({ _playing: next })
          this.triggerEvent(next ? 'play' : 'pause', {})
        },
      })
      .registerComponent(),
  )

  // --- video ---
  register(
    'video',
    space
      .defineWithMethodCaller(skylineBuiltinTag('video'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const poster = String(d.poster ?? '')
          const controls = d.controls !== false
          const muted = Boolean(d.muted)
          const playing = Boolean(d._playing)
          const fit = String(d.objectFit || 'contain')
          const imgMode = fit === 'fill' ? 'scaleToFill' : fit === 'cover' ? 'aspectFill' : 'aspectFit'
          ctx.el(
            'view',
            {
              style:
                'position: relative; width: 100%; height: 100%; min-height: 180px; ' +
                'background-color: #000000; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end;',
              on: { tap: '_onTogglePlay' },
            },
            (box) => {
              box.if(poster ? 1 : 0, (pc) => {
                if (poster) {
                  pc.el('image', {
                    attrs: { src: poster, mode: imgMode },
                    style: 'position: absolute; left: 0; top: 0; width: 100%; height: 100%;',
                  })
                }
              })
              box.el(
                'view',
                {
                  style:
                    'position: absolute; left: 0; top: 0; right: 0; bottom: 0; ' +
                    'display: flex; flex-direction: row; align-items: center; justify-content: center; pointer-events: none;',
                },
                (center) => {
                  center.if(!playing ? 1 : 0, (ic) => {
                    if (!playing) {
                      ic.el(
                        'view',
                        {
                          style:
                            'width: 44px; height: 44px; border-radius: 22px; background-color: rgba(0, 0, 0, 0.55); ' +
                            'display: flex; flex-direction: row; align-items: center; justify-content: center;',
                        },
                        (btn) =>
                          btn.el(
                            'text',
                            { style: 'font-size: 18px; color: #ffffff; line-height: 22px;' },
                            (t) => t.text('▶'),
                          ),
                      )
                    }
                  })
                },
              )
              box.if(controls ? 1 : 0, (cc) => {
                if (controls) {
                  cc.el(
                    'view',
                    {
                      style:
                        'width: 100%; height: 32px; padding: 0 10px; box-sizing: border-box; ' +
                        'background-color: rgba(0, 0, 0, 0.55); display: flex; flex-direction: row; ' +
                        'align-items: center; justify-content: space-between;',
                    },
                    (bar) => {
                      bar.el(
                        'text',
                        { style: 'font-size: 12px; color: #ffffff; line-height: 18px;' },
                        (t) => t.text(playing ? '❚❚ Playing' : '▶ 00:00 / 00:00'),
                      )
                      bar.el(
                        'text',
                        { style: 'font-size: 11px; color: #e5e6eb; line-height: 16px;' },
                        (t) => t.text(`${muted ? 'Muted' : 'Audio'} · ${fit}`),
                      )
                    },
                  )
                }
              })
              box.slot()
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _playing: false }))
      .property('src', { type: String, value: '' })
      .property('poster', { type: String, value: '' })
      .property('controls', { type: Boolean, value: true })
      .property('muted', { type: Boolean, value: false })
      .property('showMuteBtn', { type: Boolean, value: false })
      .property('enableDanmu', { type: Boolean, value: false })
      .property('danmuBtn', { type: Boolean, value: false })
      .property('objectFit', { type: String, value: 'contain' })
      .property('autoplay', { type: Boolean, value: false })
      .property('loop', { type: Boolean, value: false })
      .methods({
        _onTogglePlay(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const next = !Boolean(d._playing)
          this.setData({ _playing: next })
          this.triggerEvent(next ? 'play' : 'pause', {})
        },
      })
      .registerComponent(),
  )

  // --- map ---
  register(
    'map',
    space
      .defineWithMethodCaller(skylineBuiltinTag('map'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const lat = Number(d.latitude ?? 39.9042).toFixed(4)
          const lng = Number(d.longitude ?? 116.4074).toFixed(4)
          const scale = Math.round(Number(d.scale ?? 16))
          const showCompass = Boolean(d.showCompass)
          const satellite = Boolean(d.enableSatellite)
          const markers = Array.isArray(d.markers)
            ? (d.markers as Array<{ id?: unknown; title?: unknown }>)
            : []
          const bg = satellite ? '#1d354d' : '#e6f2e6'
          const fg = satellite ? '#e5f0ff' : '#1f2329'
          ctx.el(
            'view',
            {
              style:
                `position: relative; width: 100%; height: 100%; min-height: 160px; background-color: ${bg}; ` +
                'overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; padding: 10px; box-sizing: border-box;',
            },
            (box) => {
              box.el(
                'view',
                { style: 'display: flex; flex-direction: row; align-items: center; justify-content: space-between;' },
                (top) => {
                  top.el(
                    'text',
                    { style: `font-size: 11px; color: ${fg}; line-height: 16px;` },
                    (t) => t.text(`Map · z${scale}${satellite ? ' · Satellite' : ''}`),
                  )
                  top.if(showCompass ? 1 : 0, (cc) => {
                    if (showCompass) {
                      cc.el(
                        'view',
                        {
                          style:
                            'width: 24px; height: 24px; border-radius: 12px; background-color: rgba(255,255,255,0.9); ' +
                            'display: flex; flex-direction: row; align-items: center; justify-content: center;',
                        },
                        (c) => c.el('text', { style: 'font-size: 11px; font-weight: 700; color: #fa5151;' }, (t) => t.text('N')),
                      )
                    }
                  })
                },
              )
              box.el(
                'view',
                { style: 'display: flex; flex-direction: row; align-items: center; justify-content: center; gap: 6px;' },
                (mid) => {
                  mid.forEach(markers.slice(0, 4), (mc, item) => {
                    const label = String(item?.title || 'Pin')
                    mc.el(
                      'view',
                      {
                        style:
                          'padding: 3px 8px; border-radius: 999px; background-color: #ffffff; ' +
                          'border: 1px solid #07c160; display: flex; flex-direction: row; align-items: center;',
                      },
                      (pin) =>
                        pin.el(
                          'text',
                          { style: 'font-size: 11px; font-weight: 600; color: #07c160; line-height: 16px;' },
                          (t) => t.text(`📍 ${label}`),
                        ),
                    )
                  })
                },
              )
              box.el(
                'text',
                { style: `font-size: 11px; color: ${fg}; line-height: 16px;` },
                (t) => t.text(`${lat}, ${lng}`),
              )
              box.slot()
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('latitude', { type: Number, value: 39.9042 })
      .property('longitude', { type: Number, value: 116.4074 })
      .property('scale', { type: Number, value: 16 })
      .property('markers', { type: Array, value: [] })
      .property('showCompass', { type: Boolean, value: false })
      .property('enableZoom', { type: Boolean, value: true })
      .property('enableSatellite', { type: Boolean, value: false })
      .property('enableTraffic', { type: Boolean, value: false })
      .registerComponent(),
  )

  // --- web-view ---
  register(
    'web-view',
    space
      .defineWithMethodCaller(skylineBuiltinTag('web-view'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const src = String(d.src ?? '')
          ctx.el(
            'view',
            {
              style:
                'width: 100%; min-height: 48px; padding: 10px 12px; box-sizing: border-box; ' +
                'background-color: #f0f5ff; border: 1px solid #adc6ff; border-radius: 6px; ' +
                'display: flex; flex-direction: column;',
            },
            (box) => {
              box.el(
                'text',
                { style: 'font-size: 12px; font-weight: 600; color: #1677ff; line-height: 18px;' },
                (t) => t.text('web-view'),
              )
              box.el(
                'text',
                { style: 'font-size: 11px; color: #4e5969; line-height: 16px; margin-top: 2px;' },
                (t) => t.text(src || '(empty src)'),
              )
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('src', { type: String, value: '' })
      .registerComponent(),
  )
}
