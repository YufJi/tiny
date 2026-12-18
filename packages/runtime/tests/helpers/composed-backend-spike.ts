import * as glassEasel from 'glass-easel'

type ComposedContext = glassEasel.composedBackend.Context
type ComposedElement = glassEasel.composedBackend.Element
type ComposedListener = Parameters<ComposedContext['onEvent']>[0]

/**
 * Test-only Composed backend for the future Skyline seam.
 *
 * It implements the normal-node protocol instead of the Shadow protocol, so a
 * service page can be mounted with `BackendMode.Composed` and the resulting
 * service template tree can be inspected. It is intentionally not wired into
 * the runtime; its job is to answer whether the same service templates render
 * through the Composed contract before a native backend exists.
 */
export class SpyComposedElement implements ComposedElement {
  __wxElement?: glassEasel.Element
  readonly children: SpyComposedElement[] = []
  parentNode: SpyComposedElement | null = null
  tagName: string
  stylingName = ''
  text = ''
  domId = ''
  styleScope?: number
  extraStyleScope?: number
  hostStyleScope?: number
  styleText = ''
  readonly attributes: Record<string, unknown> = {}
  readonly classes: Array<{ name: string; scope?: number }> = []
  readonly listenerStats: Array<{ type: string; capture: boolean; mutLevel: number }> = []
  readonly modelBindings: Array<{ name: string; enabled: boolean }> = []
  released = false

  constructor(tagName: string) {
    this.tagName = tagName
  }

  appendChild(child: ComposedElement): void {
    this.attach(child as SpyComposedElement)
  }

  removeChild(child: ComposedElement, index?: number): void {
    const node = child as SpyComposedElement
    const at = index ?? this.children.indexOf(node)
    if (at >= 0 && this.children[at] === node) this.children.splice(at, 1)
    if (node.parentNode === this) node.parentNode = null
  }

  insertBefore(child: ComposedElement, before: ComposedElement, index?: number): void {
    const node = child as SpyComposedElement
    const anchor = before as SpyComposedElement
    const at = index ?? this.children.indexOf(anchor)
    this.attach(node, at < 0 ? this.children.length : at)
  }

  replaceChild(child: ComposedElement, oldChild: ComposedElement, index?: number): void {
    const node = child as SpyComposedElement
    const old = oldChild as SpyComposedElement
    const at = index ?? this.children.indexOf(old)
    if (at < 0 || this.children[at] !== old) {
      this.attach(node)
      return
    }
    this.children.splice(at, 1)
    old.parentNode = null
    this.attach(node, at)
  }

  spliceBefore(before: ComposedElement, deleteCount: number, list: ComposedElement): void {
    const anchor = before as SpyComposedElement
    const fragment = list as SpyComposedElement
    const at = Math.max(0, this.children.indexOf(anchor))
    for (const removed of this.children.splice(at, deleteCount)) removed.parentNode = null
    const moving = fragment.children.splice(0)
    let insertAt = at
    for (const child of moving) {
      this.attach(child, insertAt)
      insertAt += 1
    }
  }

  spliceAppend(list: ComposedElement): void {
    const fragment = list as SpyComposedElement
    for (const child of fragment.children.splice(0)) this.attach(child)
  }

  spliceRemove(before: ComposedElement, deleteCount: number): void {
    const anchor = before as SpyComposedElement
    const at = this.children.indexOf(anchor)
    if (at < 0) return
    for (const removed of this.children.splice(at, deleteCount)) removed.parentNode = null
  }

  setId(id: string): void {
    this.domId = id
  }

  setStyleScope(styleScope: number, extraStyleScope?: number, hostStyleScope?: number): void {
    this.styleScope = styleScope
    this.extraStyleScope = extraStyleScope
    this.hostStyleScope = hostStyleScope
  }

  setStyle(styleText: string): void {
    this.styleText = styleText
  }

  addClass(className: string, scope?: number): void {
    this.classes.push({ name: className, ...(scope !== undefined ? { scope } : {}) })
  }

  removeClass(className: string, scope?: number): void {
    const at = this.classes.findIndex((entry) => entry.name === className && entry.scope === scope)
    if (at >= 0) this.classes.splice(at, 1)
  }

  setAttribute(name: string, value: unknown): void {
    this.attributes[name] = value
  }

  removeAttribute(name: string): void {
    delete this.attributes[name]
  }

  setText(content: string): void {
    this.text = content
  }

  setModelBindingStat(attributeName: string, listener: ((newValue: unknown) => void) | null): void {
    this.modelBindings.push({ name: attributeName, enabled: listener !== null })
  }

  setListenerStats(type: string, capture: boolean, mutLevel: number): void {
    this.listenerStats.push({ type, capture, mutLevel })
  }

  associateValue(_value: glassEasel.Element): void {
    // The id map is owned by the test; glass-easel assigns __wxElement itself.
  }

  release(): void {
    this.released = true
    if (this.parentNode) this.parentNode.removeChild(this)
  }

  private attach(child: SpyComposedElement, at = this.children.length): void {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    this.children.splice(Math.max(0, Math.min(at, this.children.length)), 0, child)
  }
}

export class SpyComposedBackend implements ComposedContext {
  readonly mode = glassEasel.BackendMode.Composed
  readonly root = new SpyComposedElement('root')
  readonly created: SpyComposedElement[] = []
  private listener: ComposedListener | undefined

  destroy(): void {}

  getWindowWidth(): number {
    return 1
  }

  getWindowHeight(): number {
    return 1
  }

  getDevicePixelRatio(): number {
    return 1
  }

  getTheme(): string {
    return 'light'
  }

  registerStyleSheetContent(): void {}

  appendStyleSheetPath(): number {
    return 1
  }

  disableStyleSheet(): void {}

  render(callback: (error: Error | null) => void): void {
    setTimeout(() => callback(null), 0)
  }

  getRootNode(): SpyComposedElement {
    return this.root
  }

  createElement(logicalName: string, stylingName: string): SpyComposedElement {
    const element = new SpyComposedElement(logicalName)
    element.stylingName = stylingName
    this.created.push(element)
    return element
  }

  createTextNode(content: string): SpyComposedElement {
    const element = new SpyComposedElement('#text')
    element.text = content
    this.created.push(element)
    return element
  }

  createFragment(): SpyComposedElement {
    const element = new SpyComposedElement('#fragment')
    this.created.push(element)
    return element
  }

  onEvent(listener: ComposedListener): void {
    this.listener = listener
  }

  dispatchEvent(
    element: glassEasel.Element,
    type: string,
    detail: unknown,
    options: glassEasel.EventOptions,
    target?: ComposedElement,
  ): void {
    this.listener?.(element, type, detail, options, target as never)
  }
}
