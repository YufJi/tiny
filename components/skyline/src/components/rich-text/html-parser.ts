export type RichAstNode = {
  type: 'node' | 'text'
  name?: string
  attrs?: Record<string, string>
  children?: RichAstNode[]
  text?: string
}

const RICH_VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'col'])

export function decodeHtmlEntities(raw: string): string {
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

export function parseHtmlToRichAst(html: string): RichAstNode[] {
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

export function normalizeRichAst(nodes: unknown, depth = 0): RichAstNode[] {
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
