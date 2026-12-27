import * as glassEasel from 'glass-easel'
import { TINY_ENGINE_NAMING } from '@tiny-devkit/manifest'
import {
  RENDER_FRAGMENT_TAG,
  RENDER_PAGE_TAG,
} from '../../tree-protocol/protocol'
import type {
  NodeOperation,
  NodeOperationSink,
  RenderElement,
  RenderNode,
} from '../../tree-protocol/protocol'

type LogicNodeType = 'element' | 'text' | 'component' | 'virtual' | 'fragment' | 'root'

const logicNodesByElement = new WeakMap<object, LogicBackendElement>()

export function findLogicNodeByElement(element: unknown): LogicBackendElement | undefined {
  if (!element || typeof element !== 'object') return undefined
  return logicNodesByElement.get(element)
}

export function registerLogicNodeForElement(
  element: unknown,
  node: LogicBackendElement,
): void {
  if (!element || typeof element !== 'object') return
  logicNodesByElement.set(element, node)
}

/**
 * Resolve the definition path of a recorded component node.
 *
 * glass-easel registers each mini-program component under its artifact path
 * (`defineWithMethodCaller(schema.path)`), so the instance `is` is the path the
 * render tree resolves against `define` flow messages.
 */
function componentPathOf(node: LogicBackendElement): string {
  const element = node.__wxElement as unknown as { is?: unknown } | undefined
  return typeof element?.is === 'string' && element.is.length > 0 ? element.is : ''
}

type LogicNodeOperationHost = {
  emit: (operation: NodeOperation) => void
  idFor: (node: LogicBackendElement) => string
}

export type LogicWxsBinding = {
  event: string
  moduleId: string
  exportPath: string[]
  catch: boolean
  capture: boolean
  mutated: boolean
}

/**
 * A host-independent backend that records the tree glass-easel produces.
 *
 * It is the service-side counterpart of `CurrentWindowBackendContext`: it has
 * no DOM, canvas or event loop of its own, and exposes the recorded tree for
 * the `view` protocol.
 */
export class LogicBackendElement {
  __wxElement?: glassEasel.Element
  readonly nodeType: LogicNodeType
  tagName = ''
  id = ''
  slot = ''
  slotName: string | null = null
  slotElement: LogicBackendElement | null = null
  inheritSlots = false
  readonly attributes = new Map<string, unknown>()
  readonly classes: string[] = []
  readonly classAliases = new Map<string, string[]>()
  styleText = ''
  readonly dataset = new Map<string, unknown>()
  virtualName = ''
  scopeNames: string[] = []
  childScopeNames: string[] = []
  scopeChain: string[] = []
  hostScopeName = ''
  scopeNameResolver?: (scopeId: number) => string | undefined
  text = ''
  children: LogicBackendElement[] = []
  parentNode: LogicBackendElement | null = null
  shadowRoot: LogicBackendElement | null = null
  /** Set on shadow-root nodes: the component/page element they belong to. */
  host: LogicBackendElement | null = null
  readonly listeners: Array<{ type: string; capture: boolean; mutLevel: unknown }> = []
  readonly wxsBindings: LogicWxsBinding[] = []
  released = false
  viewId: string | null = null
  private componentPath = ''

  constructor(nodeType: LogicNodeType, protected readonly nodeOperationHost?: LogicNodeOperationHost) {
    this.nodeType = nodeType
    if (nodeType === 'component') {
      const shadowRoot = new LogicBackendShadowRoot(this.nodeOperationHost)
      // Template nodes live in the page/component shadow tree, so an
      // element-to-element walk needs a way back from the shadow root to the
      // component that owns it (descriptor roots, selector scopes).
      shadowRoot.host = this
      this.shadowRoot = shadowRoot
    }
  }

  protected operationId(): string | undefined {
    if (!this.nodeOperationHost) return undefined
    return this.nodeOperationHost.idFor(this)
  }

  protected emitOperation(operation: NodeOperation): void {
    this.nodeOperationHost?.emit(operation)
  }

  release(): void {
    this.released = true
    const id = this.operationId()
    if (id) this.emitOperation({ op: 'release', id })
  }

  associateValue(value: glassEasel.Element): void {
    this.__wxElement = value
    // Shadow-mode backends are associated element-to-value (composed backends
    // get the reversed `context.associateValue(node, value)` call). Register
    // the reverse lookup so `findLogicNodeByElement` can resolve a glass
    // element to the node it was recorded as; component-scoped selector
    // queries, intersection observers, `this.animate` and the WXS `ins`
    // descriptor all depend on it.
    logicNodesByElement.set(value as unknown as object, this)
    if (this.nodeType === 'component') {
      const path = (value as unknown as { is?: unknown }).is
      if (typeof path === 'string' && path.length > 0 && path !== this.componentPath) {
        this.componentPath = path
        const id = this.operationId()
        if (id) this.emitOperation({ op: 'setComponentPath', id, path })
      }
    }
  }

  getShadowRoot(): LogicBackendElement | undefined {
    return this.shadowRoot ?? undefined
  }

  appendChild(child: LogicBackendElement): void {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    this.children.push(child)
    const parentId = this.operationId()
    const childId = child.operationId()
    if (parentId && childId) {
      this.emitOperation({ op: 'appendChild', parent: parentId, child: childId })
    }
  }

  removeChild(child: LogicBackendElement, index?: number): void {
    const parentId = this.operationId()
    const childId = child.operationId()
    const at = index ?? this.children.indexOf(child)
    if (at < 0 || this.children[at] !== child) {
      const fallback = this.children.indexOf(child)
      if (fallback < 0) return
      this.children.splice(fallback, 1)
      child.parentNode = null
      if (parentId && childId) {
        this.emitOperation({ op: 'removeChild', parent: parentId, child: childId })
      }
      return
    }
    this.children.splice(at, 1)
    child.parentNode = null
    if (parentId && childId) {
      this.emitOperation({ op: 'removeChild', parent: parentId, child: childId })
    }
  }

  insertBefore(child: LogicBackendElement, before: LogicBackendElement | null, index?: number): void {
    if (child.parentNode) child.parentNode.removeChild(child)
    let at = index ?? (before ? this.children.indexOf(before) : this.children.length)
    if (!Number.isInteger(at) || at < 0) at = this.children.length
    child.parentNode = this
    this.children.splice(at, 0, child)
    const parentId = this.operationId()
    const childId = child.operationId()
    if (parentId && childId) {
      this.emitOperation({
        op: 'insertBefore',
        parent: parentId,
        child: childId,
        before: before ? before.operationId() ?? null : null,
      })
    }
  }

  replaceChild(child: LogicBackendElement, oldChild: LogicBackendElement | null, index?: number): void {
    if (child.parentNode) child.parentNode.removeChild(child)
    let at = index ?? (oldChild ? this.children.indexOf(oldChild) : this.children.length)
    if (!Number.isInteger(at) || at < 0 || at >= this.children.length) {
      this.appendChild(child)
      return
    }
    const replaced = this.children[at]!
    replaced.parentNode = null
    child.parentNode = this
    this.children.splice(at, 1, child)
    const parentId = this.operationId()
    const childId = child.operationId()
    const oldChildId = replaced.operationId()
    if (parentId && childId && oldChildId) {
      this.emitOperation({
        op: 'replaceChild',
        parent: parentId,
        child: childId,
        oldChild: oldChildId,
      })
    }
  }

  spliceBefore(before: LogicBackendElement, deleteCount: number, list: LogicBackendElement): void {
    const at = Math.max(0, this.children.indexOf(before))
    const parentId = this.operationId()
    const beforeId = before.operationId() ?? null
    const moving = list.children.slice()
    const childIds = moving.map((child) => child.operationId() ?? '')
    this.children.splice(at, deleteCount)
    list.children.length = 0
    for (const child of moving) {
      child.parentNode = this
      this.children.splice(at, 0, child)
    }
    if (parentId && (childIds.length > 0 || deleteCount > 0)) {
      this.emitOperation({
        op: 'spliceChildren',
        parent: parentId,
        before: beforeId,
        deleteCount,
        children: childIds,
      })
    }
  }

  spliceAppend(list: LogicBackendElement): void {
    const parentId = this.operationId()
    const moving = list.children.slice()
    const childIds = moving.map((child) => child.operationId() ?? '')
    list.children.length = 0
    for (const child of moving) {
      child.parentNode = this
      this.children.push(child)
    }
    if (parentId && childIds.length > 0) {
      this.emitOperation({
        op: 'spliceChildren',
        parent: parentId,
        before: null,
        deleteCount: 0,
        children: childIds,
      })
    }
  }

  spliceRemove(before: LogicBackendElement, deleteCount: number): void {
    const parentId = this.operationId()
    const beforeId = before.operationId() ?? null
    const at = Math.max(0, this.children.indexOf(before))
    for (const child of this.children.splice(at, deleteCount)) child.parentNode = null
    if (parentId) {
      this.emitOperation({
        op: 'spliceChildren',
        parent: parentId,
        before: beforeId,
        deleteCount,
        children: [],
      })
    }
  }

  setId(id: string): void {
    this.id = id
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'setId', id: nodeId, value: id })
  }

  setSlot(name: string): void {
    this.slot = name
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'setSlot', id: nodeId, value: name })
  }

  setSlotName(name: string): void {
    this.slotName = name
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'setSlotName', id: nodeId, value: name })
  }

  setSlotElement(slot: LogicBackendElement | null): void {
    this.slotElement = slot
    const nodeId = this.operationId()
    if (nodeId) {
      this.emitOperation({
        op: 'setSlotElement',
        id: nodeId,
        value: slot?.operationId() ?? null,
      })
    }
  }

  setInheritSlots(): void {
    this.inheritSlots = true
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'setInheritSlots', id: nodeId })
  }

  setStyle(styleText: string): void {
    this.styleText = styleText
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'setStyle', id: nodeId, value: styleText })
  }

  addClass(className: string): void {
    if (this.classes.includes(className)) return
    this.classes.push(className)
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'addClass', id: nodeId, value: className })
  }

  removeClass(className: string): void {
    const at = this.classes.indexOf(className)
    if (at < 0) return
    this.classes.splice(at, 1)
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'removeClass', id: nodeId, value: className })
  }

  setClassAlias(className: string, target: string[]): void {
    const previous = this.classAliases.get(className)
    if (
      previous
      && previous.length === target.length
      && previous.every((value, index) => value === target[index])
    ) return
    if (target.length === 0) this.classAliases.delete(className)
    else this.classAliases.set(className, [...target])
    const nodeId = this.operationId()
    if (nodeId) {
      this.emitOperation({
        op: 'setClassAlias',
        id: nodeId,
        name: className,
        targets: [...target],
      })
    }
  }

  setAttribute(name: string, value: unknown): void {
    this.attributes.set(name, value)
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({
      op: 'setAttribute',
      id: nodeId,
      name,
      value,
    })
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'removeAttribute', id: nodeId, name })
  }

  setDataset(name: string, value: unknown): void {
    this.dataset.set(name, value)
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'setDataset', id: nodeId, name, value })
  }

  setText(content: string): void {
    this.text = content
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'setText', id: nodeId, text: content })
  }

  setListenerStats(type: string, capture: boolean, mutLevel: unknown): void {
    this.listeners.push({ type, capture, mutLevel })
    const nodeId = this.operationId()
    if (nodeId) {
      this.emitOperation({
        op: 'setListenerStats',
        id: nodeId,
        event: type,
        capture,
        mutLevel: Number(mutLevel) || 0,
      })
    }
  }

  /**
   * Record a static WXS event binding found by the compiled template.
   *
   * The service does not run the WXS handler; the render mirror uses the
   * origin to attach the corresponding function from its WXS module table.
   */
  recordWxsBinding(
    event: string,
    moduleId: string,
    exportPath: string[],
    flags: { catch: boolean; capture: boolean; mutated: boolean },
  ): void {
    const binding: LogicWxsBinding = {
      event,
      moduleId,
      exportPath: [...exportPath],
      catch: flags.catch,
      capture: flags.capture,
      mutated: flags.mutated,
    }
    const sameBinding = (existing: LogicWxsBinding): boolean => (
      existing.event === binding.event
      && existing.moduleId === binding.moduleId
      && existing.catch === binding.catch
      && existing.capture === binding.capture
      && existing.mutated === binding.mutated
      && existing.exportPath.length === binding.exportPath.length
      && existing.exportPath.every((part, index) => part === binding.exportPath[index])
    )
    // glass-easel may re-register the same template event binding on a
    // template update. The render mirror has already attached this handler;
    // emitting another addWxsBinding would attach it twice.
    const matching = this.wxsBindings.filter((existing) => (
      existing.event === binding.event && existing.capture === binding.capture
    ))
    if (matching.length === 1 && sameBinding(matching[0]!)) return
    // A dynamic handler expression may switch from one WXS function to
    // another (or to a JS method). The element has one binding per
    // event/capture slot, so replace the previous binding rather than stacking
    // a second listener on the render mirror.
    if (matching.length > 0) this.clearWxsBinding(event, flags.capture)
    this.wxsBindings.push(binding)
    const nodeId = this.operationId()
    if (nodeId) {
      this.emitOperation({
        op: 'addWxsBinding',
        id: nodeId,
        ...binding,
      })
    }
  }

  clearWxsBinding(event: string, capture: boolean): void {
    let changed = false
    for (let index = this.wxsBindings.length - 1; index >= 0; index -= 1) {
      const existing = this.wxsBindings[index]!
      if (existing.event === event && existing.capture === capture) {
        this.wxsBindings.splice(index, 1)
        changed = true
      }
    }
    if (!changed) return
    const nodeId = this.operationId()
    if (nodeId) this.emitOperation({ op: 'removeWxsBinding', id: nodeId, event, capture })
  }

  setModelBindingStat(
    attributeName: string,
    listener: ((newValue: unknown) => void) | null,
  ): void {
    // Model bindings are resolved by glass-easel; the view only needs events.
    const nodeId = this.operationId()
    if (nodeId) {
      this.emitOperation({
        op: 'setModelBindingStat',
        id: nodeId,
        attribute: attributeName,
        enabled: typeof listener === 'function',
      })
    }
  }
}

export class LogicBackendShadowRoot extends LogicBackendElement {
  constructor(nodeOperationHost?: LogicNodeOperationHost) {
    super('root', nodeOperationHost)
  }

  createElement(logicalName: string, stylingName: string): LogicBackendElement {
    const element = new LogicBackendElement('element', this.nodeOperationHost)
    element.tagName = logicalName
    element.scopeNames = this.scopeNames
    element.scopeChain = this.scopeChain
    element.scopeNameResolver = this.scopeNameResolver
    const id = this.nodeOperationHost?.idFor(element)
    if (id) {
      this.nodeOperationHost!.emit({
        op: 'createElement',
        id,
        tag: logicalName,
        ...(stylingName ? { stylingName } : {}),
        scopes: [...element.scopeNames],
        ...(element.scopeChain.length > 0 ? { scopeChain: [...element.scopeChain] } : {}),
      })
    }
    return element
  }

  createTextNode(content: string): LogicBackendElement {
    const node = new LogicBackendElement('text', this.nodeOperationHost)
    node.text = content
    const id = this.nodeOperationHost?.idFor(node)
    if (id) {
      this.nodeOperationHost!.emit({ op: 'createText', id, text: content })
    }
    return node
  }

  createComponent(
    tagName: string,
    external: boolean,
    virtualHost: boolean,
    styleScope: number,
    extraStyleScope: number | null,
    externalClasses: string[] | undefined,
    slotMode: unknown,
    writeIdToDOM: boolean,
  ): LogicBackendElement {
    const node = new LogicBackendElement('component', this.nodeOperationHost)
    node.tagName = tagName
    // An isolated component must not inherit the page/owner class scopes.
    const childScopes = extraStyleScope ? [...this.scopeNames] : []
    for (const scopeId of [extraStyleScope, styleScope]) {
      if (!scopeId) continue
      const name = this.scopeNameResolver?.(scopeId)
      if (name && !childScopes.includes(name)) childScopes.push(name)
    }
    node.scopeNames = tagName === RENDER_PAGE_TAG ? childScopes : this.scopeNames
    node.hostScopeName = styleScope
      ? this.scopeNameResolver?.(styleScope) ?? ''
      : ''
    node.scopeChain = this.scopeChain
    node.childScopeNames = childScopes
    if (node.shadowRoot) {
      node.shadowRoot.scopeNames = childScopes
      node.shadowRoot.scopeChain = [...childScopes, ...this.scopeChain]
      node.shadowRoot.scopeNameResolver = this.scopeNameResolver
    }
    const id = this.nodeOperationHost?.idFor(node)
    const shadowId = node.shadowRoot
      ? this.nodeOperationHost?.idFor(node.shadowRoot)
      : undefined
    if (id && shadowId) {
      const resolvedExtraStyleScope = extraStyleScope
        ? this.scopeNameResolver?.(extraStyleScope) ?? null
        : null
      this.nodeOperationHost!.emit({
        op: 'createComponent',
        id,
        shadowId,
        tag: tagName,
        ...(external ? { external: true } : {}),
        ...(virtualHost ? { virtualHost: true } : {}),
        ...(node.hostScopeName ? { styleScope: node.hostScopeName } : {}),
        ...(resolvedExtraStyleScope !== null
          ? { extraStyleScope: resolvedExtraStyleScope }
          : {}),
        ...(externalClasses && externalClasses.length > 0
          ? { externalClasses: [...externalClasses] }
          : {}),
        ...(typeof slotMode === 'number' ? { slotMode } : {}),
        writeIdToDOM,
        scopes: [...node.scopeNames],
        ...(node.scopeChain.length > 0 ? { scopeChain: [...node.scopeChain] } : {}),
      })
    }
    return node
  }

  createVirtualNode(virtualName: string): LogicBackendElement {
    const node = new LogicBackendElement('virtual', this.nodeOperationHost)
    node.tagName = virtualName
    node.virtualName = virtualName
    node.scopeNames = this.scopeNames
    node.scopeNameResolver = this.scopeNameResolver
    const id = this.nodeOperationHost?.idFor(node)
    if (id) {
      this.nodeOperationHost!.emit({
        op: 'createVirtual',
        id,
        name: virtualName,
        scopes: [...node.scopeNames],
      })
    }
    return node
  }
}

/** Role of a stylesheet in the mini-program cascade. */
export type LogicStyleSheetRole =
  | 'builtin'
  | 'low-priority'
  | 'app'
  | 'page'
  | 'component'
  | 'page-scope'
  | 'shared'
  | 'other'

export type LogicStyleSheetEntry = {
  path: string
  content: string
  role: LogicStyleSheetRole
  /** Page/component source path that owns this sheet, when known. */
  ownerPath?: string
}

type AppendedStyleSheet = {
  path: string
  scope?: number
  role: LogicStyleSheetRole
  ownerPath?: string
}

export class LogicBackendContext {
  mode = glassEasel.BackendMode.Shadow
  private readonly root: LogicBackendShadowRoot
  private readonly nodesByViewId = new Map<string, LogicBackendElement>()
  private viewIdCounter = 0
  private styleSheetCounter = 0
  private readonly styleContents = new Map<string, string>()
  private readonly appendedStyles: AppendedStyleSheet[] = []
  private readonly nodeOperationHost?: LogicNodeOperationHost

  constructor(options: { nodeOperations?: NodeOperationSink } = {}) {
    const sink = options.nodeOperations
    const host: LogicNodeOperationHost | undefined = sink
      ? {
        emit: (operation) => sink(operation),
        idFor: (node) => this.ensureViewId(node),
      }
      : undefined
    this.nodeOperationHost = host
    this.root = new LogicBackendShadowRoot(host)
  }

  destroy(): void {
    // No host resources.
  }

  getWindowWidth(): number {
    return 0
  }

  getWindowHeight(): number {
    return 0
  }

  getDevicePixelRatio(): number {
    return 1
  }

  getTheme(): string {
    return 'light'
  }

  registerStyleSheetContent(path: string, content: unknown): void {
    if (typeof content === 'string') this.styleContents.set(path, content)
  }

  appendStyleSheetPath(
    path: string,
    styleScope?: number,
    meta: { role?: LogicStyleSheetRole; ownerPath?: string } = {},
  ): number {
    this.styleSheetCounter += 1
    this.appendedStyles.push({
      path,
      scope: styleScope,
      role: meta.role ?? 'other',
      ...(meta.ownerPath ? { ownerPath: meta.ownerPath } : {}),
    })
    return this.styleSheetCounter
  }

  styleEntryCount(): number {
    return this.appendedStyles.length
  }

  styleEntriesSince(index: number): LogicStyleSheetEntry[] {
    return this.appendedStyles.slice(index).flatMap((entry) => {
      const content = this.styleContents.get(entry.path)
      return typeof content === 'string'
        ? [{
            path: entry.path,
            content,
            role: entry.role,
            ...(entry.ownerPath ? { ownerPath: entry.ownerPath } : {}),
          }]
        : []
    })
  }

  hasAppPageScope(): boolean {
    return this.appendedStyles.some((entry) => entry.role === 'page-scope')
  }

  getAppendedStyleTexts(): string[] {
    const seen = new Set<string>()
    const result: string[] = []
    for (const entry of this.appendedStyles) {
      if (seen.has(entry.path)) continue
      // The raw app sheet is global to the app; only its page-scoped copies
      // travel to a page render tree. Built-in styles are host-owned.
      if (entry.role === 'app' || entry.role === 'builtin') continue
      seen.add(entry.path)
      const css = this.styleContents.get(entry.path)
      if (typeof css === 'string' && css.trim().length > 0) result.push(css)
    }
    return result
  }

  disableStyleSheet(_index: number): void {
    // Styles are a view concern.
  }

  render(callback: (error: Error | null) => void): void {
    setTimeout(() => callback(null), 0)
  }

  getRootNode(): LogicBackendShadowRoot {
    return this.root
  }

  setScopeNameResolver(resolver: (scopeId: number) => string | undefined): void {
    this.root.scopeNameResolver = resolver
  }

  createFragment(): LogicBackendElement {
    const node = new LogicBackendElement('fragment', this.nodeOperationHost)
    const id = this.nodeOperationHost?.idFor(node)
    if (id) this.nodeOperationHost!.emit({ op: 'createFragment', id })
    return node
  }

  onEvent(
    _createEvent: unknown,
    _listener: unknown,
  ): void {
    // The logic tree dispatches mini-program events after projection; the
    // backend event bridge is a view-layer concern.
  }

  findByViewId(viewId: string): LogicBackendElement | undefined {
    return this.nodesByViewId.get(viewId)
  }

  ensureViewId(node: LogicBackendElement): string {
    if (!node.viewId) {
      this.viewIdCounter += 1
      node.viewId = `${TINY_ENGINE_NAMING.viewIdPrefix}${this.viewIdCounter}`
      this.nodesByViewId.set(node.viewId, node)
    }
    return node.viewId
  }


  /**
   * Serialize the recorded tree into the host-neutral render-tree protocol.
   * Built-in tags stay semantic; custom components keep their host tag and
   * children. Props and dataset are typed (Date/function values intact).
   */
  snapshotRenderTree(
    pageId: string,
    rootElement?: LogicBackendElement,
    options: { rootKey?: string; rootMode?: 'page' | 'component' } = {},
  ): RenderNode | null {
    const eventBindingsFor = (
      listeners: Array<{ type: string; capture: boolean; mutLevel: unknown }>,
    ): Array<{ name: string; capture?: boolean; catch?: boolean; mutated?: boolean }> => {
      // glass reports `catch` as the `Final` mutation level and `mutated` as
      // `Mut`. Both are compile-time WXML semantics the render host needs to
      // stop propagation / mutate handlers, so carry them across the bridge.
      const bindings = new Map<
        string,
        { name: string; capture?: boolean; catch?: boolean; mutated?: boolean }
      >()
      for (const listener of listeners) {
        const key = `${listener.type}\0${listener.capture ? 'capture' : 'bubble'}`
        const binding = bindings.get(key) ?? {
          name: listener.type,
          ...(listener.capture ? { capture: true } : {}),
        }
        const level = Number(listener.mutLevel)
        if (level === 2) binding.catch = true
        else if (level === 1) binding.mutated = true
        bindings.set(key, binding)
      }
      return [...bindings.values()]
    }
    const nextId = (node: LogicBackendElement): string => this.ensureViewId(node)
    const propsFor = (node: LogicBackendElement): Record<string, unknown> => {
      const props = Object.fromEntries(node.attributes)
      if (node.id) props.id = node.id
      if (node.classes.length > 0) props.class = node.classes.join(' ')
      if (node.hostScopeName) props[TINY_ENGINE_NAMING.hostAttribute] = node.hostScopeName
      if (node.styleText) props.style = node.styleText
      return props
    }
    const datasetFor = (node: LogicBackendElement): Record<string, unknown> | undefined => {
      if (node.dataset.size === 0) return undefined
      return Object.fromEntries(node.dataset)
    }
    const convertChildren = (
      nodes: LogicBackendElement[],
      slotContent?: LogicBackendElement[],
    ): RenderNode[] => {
      const result: RenderNode[] = []
      for (const node of nodes) {
        const converted = convert(node, slotContent)
        if (!converted) continue
        if (converted.type === 'element' && converted.tag === RENDER_FRAGMENT_TAG) {
          result.push(...(converted.children ?? []))
        } else {
          result.push(converted)
        }
      }
      return result
    }
    /**
     * Every component instance inside a component's shadow tree, in document
     * order. The render thread evaluates the same template and matches these by
     * path, so both sides agree on a view id without shipping the tree.
     */
    const componentInstancesOf = (
      node: LogicBackendElement,
    ): Array<{ id: string; path: string; wxsProps?: string }> => {
      const instances: Array<{ id: string; path: string; wxsProps?: string }> = []
      const seenComponents = new Set<LogicBackendElement>()
      const walk = (
        children: LogicBackendElement[],
        slotContent?: LogicBackendElement[],
      ): void => {
        for (const child of children) {
          if (child.nodeType === 'component') {
            if (!seenComponents.has(child)) {
              seenComponents.add(child)
              const path = componentPathOf(child)
              if (path) {
                const wxsProps = child.attributes.get(TINY_ENGINE_NAMING.wxsPropsAttribute)
                instances.push({
                  id: nextId(child),
                  path,
                  ...(typeof wxsProps === 'string' && wxsProps.length > 0 ? { wxsProps } : {}),
                })
              }
            }
            if (child.shadowRoot) walk(child.shadowRoot.children, child.children)
            else walk(child.children)
            continue
          }
          if (child.nodeType === 'virtual'
            && (child.virtualName === 'slot' || child.tagName === 'slot')) {
            const slotName = child.slotName ?? ''
            const matched = slotContent?.filter(
              (candidate) => (candidate.slot || '') === slotName,
            ) ?? []
            walk(matched.length > 0 ? matched : child.children)
            continue
          }
          if (child.shadowRoot) {
            walk(child.shadowRoot.children, child.children)
            continue
          }
          walk(child.children, slotContent)
        }
      }
      if (node.shadowRoot) walk(node.shadowRoot.children, node.children)
      else walk(node.children)
      return instances
    }
    const nodeToViewId = new WeakMap<object, string>()
    const nodeToLogic = new WeakMap<object, LogicBackendElement>()
    const convert = (
      node: LogicBackendElement,
      slotContent?: LogicBackendElement[],
    ): RenderNode | null => {
      if (node.nodeType === 'text') {
        const viewId = nextId(node)
        const text = { type: 'text' as const, text: node.text }
        nodeToViewId.set(text, viewId)
        nodeToLogic.set(text, node)
        return text
      }
      if (node.nodeType === 'fragment') {
        const fragment: RenderElement = {
          type: 'element',
          id: nextId(node),
          tag: RENDER_FRAGMENT_TAG,
          children: convertChildren(node.children),
        }
        nodeToViewId.set(fragment, nextId(node))
        nodeToLogic.set(fragment, node)
        return fragment
      }
      if (node.nodeType === 'virtual') {
        if (node.virtualName === 'slot' || node.tagName === 'slot') {
          const slotName = node.slotName ?? ''
          const matched = slotContent?.filter((child) => (child.slot || '') === slotName) ?? []
          const content = matched.length > 0 ? matched : node.children
          const slotFragment: RenderElement = {
            type: 'element',
            id: nextId(node),
            tag: RENDER_FRAGMENT_TAG,
            children: convertChildren(content),
          }
          nodeToViewId.set(slotFragment, nextId(node))
          nodeToLogic.set(slotFragment, node)
          return slotFragment
        }
        const virtualFragment: RenderElement = {
          type: 'element',
          id: nextId(node),
          tag: RENDER_FRAGMENT_TAG,
          children: convertChildren(node.children, slotContent),
        }
        nodeToViewId.set(virtualFragment, nextId(node))
        nodeToLogic.set(virtualFragment, node)
        return virtualFragment
      }
      const rootAsComponent = node === rootElement && options.rootMode === 'component'
      // Custom components keep only their light children: the render thread
      // evaluates the component template and owns the shadow tree. The page
      // root's shadow tree *is* the page template, so it is flattened here.
      const customComponent = node.nodeType === 'component'
        && (node !== rootElement || rootAsComponent)
      const children = customComponent
        ? convertChildren(node.children, slotContent)
        : node.shadowRoot
          ? convertChildren(node.shadowRoot.children, node.children)
          : convertChildren(node.children, slotContent)
      const externalClasses = (node.__wxElement as unknown as {
        getExternalClasses?: () => Record<string, string[] | undefined>
      } | undefined)?.getExternalClasses?.()
      const external = externalClasses
        ? Object.fromEntries(
            Object.entries(externalClasses)
              .filter((entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0),
          )
        : undefined
      // Custom components are the only nodes that carry a component boundary in
      // the render protocol. The page root is emitted as the page tag and never
      // marked, because it is not addressable via `usingComponents`.
      const componentPath = customComponent
        ? componentPathOf(node)
        : ''
      // Component instances the render side will create while evaluating this
      // template: share their view ids so per-instance data can be routed.
      const componentInstances = componentPath ? componentInstancesOf(node) : []
      const viewId = nextId(node)
      const element: RenderElement = {
        type: 'element',
        ...(node === rootElement || componentPath ? { id: viewId } : {}),
        tag: node === rootElement && !rootAsComponent ? RENDER_PAGE_TAG : node.tagName,
        ...(componentPath ? { component: true as const, componentPath } : {}),
        ...(componentInstances.length > 0 ? { componentInstances } : {}),
        ...(node.slot ? { slot: node.slot } : {}),
        props: propsFor(node),
        ...(external && Object.keys(external).length > 0 ? { externalClasses: external } : {}),
        ...(datasetFor(node) ? { dataset: datasetFor(node) } : {}),
        ...(node.scopeNames.length > 0 ? { scopes: [...new Set(node.scopeNames)] } : {}),
        ...(node.scopeChain.length > 0 ? { scopeChain: [...new Set(node.scopeChain)] } : {}),
        ...(node.listeners.length > 0
          ? { events: eventBindingsFor(node.listeners) }
          : {}),
        ...(children.length > 0 ? { children } : {}),
      }
      nodeToViewId.set(element, viewId)
      nodeToLogic.set(element, node)
      return element
    }
    if (!rootElement) return null
    const root = convert(rootElement)
    if (!root) return null
    return root
  }



}
