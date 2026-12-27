import { normalizeRichAst, type RichAstNode } from './html-parser'

export type RichSpan = {
  text: string
  style: string
}

export type RichRenderItem =
  | { kind: 'box'; style: string; children: RichRenderItem[] }
  | { kind: 'paragraph'; style: string; spans: RichSpan[] }
  | { kind: 'image'; src: string; style: string }

const RICH_BLOCK_TAGS = new Set([
  'div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'section', 'article', 'header', 'footer', 'nav', 'main',
  'blockquote', 'ul', 'ol', 'li', 'pre', 'hr', 'table', 'tr', 'thead', 'tbody',
])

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

export function buildRichRenderTree(ast: RichAstNode[], inheritedTextStyle: string): RichRenderItem[] {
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

export function parseRichTextNodes(nodes: unknown): RichRenderItem[] {
  return buildRichRenderTree(normalizeRichAst(nodes), '')
}
