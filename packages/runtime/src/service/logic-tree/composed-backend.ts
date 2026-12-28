import * as glassEasel from 'glass-easel'
import { TINY_ENGINE_NAMING } from '@tiny-devkit/manifest'
import type { NodeOperation, NodeOperationSink } from '../../tree-protocol/protocol'
import type { AssetUrlResolver } from '../../shared/assets'
import {
  registerLogicNodeForElement,
  type LogicBackendElement,
  type LogicWxsBinding,
} from './backend'

type ComposedNodeType = 'element' | 'text' | 'fragment' | 'root'

export type AttributeTransformHook = (
  tagName: string,
  name: string,
  value: unknown,
  context: { sourcePath: string; resolveAssetUrl?: AssetUrlResolver },
) => unknown

type ComposedOperationHost = {
  emit: (operation: NodeOperation) => void
  idFor: (node: ComposedLogicBackendElement) => string
  resolveAssetUrl?: AssetUrlResolver
  resolveSourcePath?: (node: unknown) => string | undefined
  resolvePageId?: (node: unknown) => string | undefined
  transformAttribute?: AttributeTransformHook
}

const SCOPE_MARKER_CLASS = TINY_ENGINE_NAMING.scopeMarkerClass
const TAG_CLASS_PREFIX = TINY_ENGINE_NAMING.tagClassPrefix
const SKYLINE_BUILTIN_PREFIX = TINY_ENGINE_NAMING.skylineBuiltinPrefix

/** Strip WebView-only Flat-DOM scope marker classes so `float-pigment-css` sees clean classes. */
function isWebviewMarkerClass(className: string): boolean {
  return className === SCOPE_MARKER_CLASS || className.startsWith(TAG_CLASS_PREFIX)
}

function normalizeSkylineTag(tagName: string): string {
  if (tagName === TINY_ENGINE_NAMING.pageTag) return 'page'
  if (tagName.startsWith(SKYLINE_BUILTIN_PREFIX)) {
    return tagName.slice(SKYLINE_BUILTIN_PREFIX.length)
  }
  return tagName
}

/**
 * Host-independent `BackendMode.Composed` element for Skyline pages.
 *
 * Mirrors WeChat Skyline's `PageContext` / `ShadowNode` contract: `glass-easel`
 * resolves slots and component boundaries into one composed tree on the service
 * thread, and every mutation streams out as a flat `NodeOperation` consumed by
 * `native/skyline-core` (WASM on Web, UniFFI on iOS/Android).
 */
export class ComposedLogicBackendElement implements glassEasel.composedBackend.Element {
  __wxElement?: glassEasel.Element
  readonly nodeType: ComposedNodeType
  tagName: string
  stylingName: string
  id = ''
  text = ''
  styleText = ''
  animatedStyleText = ''
  styleScope = 0
  extraStyleScope?: number
  hostStyleScope?: number
  readonly attributes = new Map<string, unknown>()
  readonly classes: string[] = []
  readonly scopedClasses: Array<{ name: string; scope?: number }> = []
  readonly dataset = new Map<string, unknown>()
  readonly listeners: Array<{ type: string; capture: boolean; mutLevel: number }> = []
  readonly wxsBindings: LogicWxsBinding[] = []
  /** Raw attribute values awaiting owner path resolution (element was not attached yet). */
  private readonly deferredAttributes = new Map<string, unknown>()
  children: ComposedLogicBackendElement[] = []
  parentNode: ComposedLogicBackendElement | null = null
  /** Kept null for compatibility with `LogicBackendElement` tree walkers. */
  readonly shadowRoot = null
  readonly host = null
  released = false
  viewId: string | null = null

  constructor(
    nodeType: ComposedNodeType,
    tagName: string,
    stylingName: string,
    private readonly opHost?: ComposedOperationHost,
  ) {
    this.nodeType = nodeType
    this.tagName = normalizeSkylineTag(tagName)
    this.stylingName = normalizeSkylineTag(stylingName || tagName)
  }

  private operationId(): string | undefined {
    return this.opHost?.idFor(this)
  }

  /** Owning page id resolved dynamically from the glass-easel ancestor chain. */
  get pageId(): string | undefined {
    return this.opHost?.resolvePageId?.(this.__wxElement)
  }

  private emit(operation: NodeOperation): void {
    this.opHost?.emit(operation)
  }

  associateValue(value: glassEasel.Element): void {
    this.__wxElement = value
    registerLogicNodeForElement(value, this as unknown as LogicBackendElement)
  }

  release(): void {
    if (this.released) return
    this.released = true
    if (this.parentNode) this.parentNode.removeChild(this)
    const id = this.operationId()
    if (id) this.emit({ op: 'release', id })
  }

  appendChild(child: glassEasel.composedBackend.Element): void {
    const node = child as ComposedLogicBackendElement
    this.attachChild(node, this.children.length)
    const parentId = this.operationId()
    const childId = node.operationId()
    if (parentId && childId) {
      this.emit({ op: 'appendChild', parent: parentId, child: childId })
    }
  }

  removeChild(child: glassEasel.composedBackend.Element, index?: number): void {
    const node = child as ComposedLogicBackendElement
    const at = typeof index === 'number' && index >= 0 && this.children[index] === node
      ? index
      : this.children.indexOf(node)
    if (at >= 0) this.children.splice(at, 1)
    if (node.parentNode === this) node.parentNode = null
    const parentId = this.operationId()
    const childId = node.operationId()
    if (parentId && childId) {
      this.emit({ op: 'removeChild', parent: parentId, child: childId })
    }
  }

  insertBefore(
    child: glassEasel.composedBackend.Element,
    before: glassEasel.composedBackend.Element,
    index?: number,
  ): void {
    const node = child as ComposedLogicBackendElement
    const anchor = before as ComposedLogicBackendElement | undefined
    const at = typeof index === 'number' && index >= 0
      ? Math.min(index, this.children.length)
      : (anchor ? this.children.indexOf(anchor) : -1)
    const targetIndex = at < 0 ? this.children.length : at
    this.attachChild(node, targetIndex)
    const parentId = this.operationId()
    const childId = node.operationId()
    const beforeId = anchor ? (anchor.operationId() ?? null) : null
    if (parentId && childId) {
      this.emit({ op: 'insertBefore', parent: parentId, child: childId, before: beforeId })
    }
  }

  replaceChild(
    child: glassEasel.composedBackend.Element,
    oldChild: glassEasel.composedBackend.Element,
    index?: number,
  ): void {
    const node = child as ComposedLogicBackendElement
    const old = oldChild as ComposedLogicBackendElement | undefined
    const at = typeof index === 'number' && index >= 0 && this.children[index] === old
      ? index
      : (old ? this.children.indexOf(old) : -1)
    if (at < 0 || !old) {
      this.appendChild(node)
      return
    }
    this.children.splice(at, 1)
    if (old.parentNode === this) old.parentNode = null
    this.attachChild(node, at)
    const parentId = this.operationId()
    const childId = node.operationId()
    const oldId = old.operationId()
    if (parentId && childId && oldId) {
      this.emit({ op: 'replaceChild', parent: parentId, child: childId, oldChild: oldId })
    }
  }

  spliceBefore(
    before: glassEasel.composedBackend.Element,
    deleteCount: number,
    list: glassEasel.composedBackend.Element,
  ): void {
    const anchor = before as ComposedLogicBackendElement
    const fragment = list as ComposedLogicBackendElement
    const parentId = this.operationId()
    const beforeId = anchor.operationId() ?? null
    const at = Math.max(0, this.children.indexOf(anchor))
    for (const removed of this.children.splice(at, deleteCount)) {
      if (removed.parentNode === this) removed.parentNode = null
    }
    const moving = fragment.children.splice(0)
    const childIds: string[] = []
    let insertAt = at
    for (const item of moving) {
      item.parentNode = this
      this.children.splice(insertAt, 0, item)
      insertAt += 1
      const cid = item.operationId()
      if (cid) childIds.push(cid)
    }
    if (parentId) {
      this.emit({
        op: 'spliceChildren',
        parent: parentId,
        before: beforeId,
        deleteCount,
        children: childIds,
      })
    }
  }

  spliceAppend(list: glassEasel.composedBackend.Element): void {
    const fragment = list as ComposedLogicBackendElement
    const parentId = this.operationId()
    const moving = fragment.children.splice(0)
    const childIds: string[] = []
    for (const item of moving) {
      item.parentNode = this
      this.children.push(item)
      const cid = item.operationId()
      if (cid) childIds.push(cid)
    }
    if (parentId && childIds.length > 0) {
      this.emit({
        op: 'spliceChildren',
        parent: parentId,
        before: null,
        deleteCount: 0,
        children: childIds,
      })
    }
  }

  spliceRemove(before: glassEasel.composedBackend.Element, deleteCount: number): void {
    const anchor = before as ComposedLogicBackendElement
    const parentId = this.operationId()
    const beforeId = anchor.operationId() ?? null
    const at = this.children.indexOf(anchor)
    if (at < 0) return
    for (const removed of this.children.splice(at, deleteCount)) {
      if (removed.parentNode === this) removed.parentNode = null
    }
    if (parentId) {
      this.emit({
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
    if (nodeId) this.emit({ op: 'setId', id: nodeId, value: id })
  }

  setStyleScope(
    styleScope: number,
    extraStyleScope?: number,
    hostStyleScope?: number,
  ): void {
    this.styleScope = styleScope > 0 ? styleScope : 0
    this.extraStyleScope = extraStyleScope && extraStyleScope > 0 ? extraStyleScope : undefined
    this.hostStyleScope = hostStyleScope && hostStyleScope > 0 ? hostStyleScope : undefined
    const nodeId = this.operationId()
    if (nodeId) {
      this.emit({
        op: 'setStyleScope',
        id: nodeId,
        styleScope: this.styleScope,
        ...(this.extraStyleScope !== undefined ? { extraStyleScope: this.extraStyleScope } : {}),
        ...(this.hostStyleScope !== undefined ? { hostStyleScope: this.hostStyleScope } : {}),
      })
    }
  }

  setStyle(styleText: string): void {
    this.styleText = styleText
    const nodeId = this.operationId()
    if (nodeId) this.emit({ op: 'setStyle', id: nodeId, value: styleText })
  }

  /** Apply Worklet `applyAnimatedStyle` inline CSS declarations directly to this node. */
  setAnimatedStyle(styleText: string): void {
    this.animatedStyleText = styleText
    const nodeId = this.operationId()
    if (nodeId) this.emit({ op: 'setAnimatedStyle', id: nodeId, value: styleText })
  }

  /** Clear Worklet animated style declarations on this node. */
  clearAnimatedStyle(properties?: string[]): void {
    if (!properties || properties.length === 0) this.animatedStyleText = ''
    const nodeId = this.operationId()
    if (nodeId) {
      this.emit({
        op: 'clearAnimatedStyle',
        id: nodeId,
        ...(properties && properties.length > 0 ? { properties } : {}),
      })
    }
  }

  addClass(className: string, scope?: number): void {
    if (!className || isWebviewMarkerClass(className)) return
    const normalizedScope = typeof scope === 'number' && scope > 0 ? scope : undefined
    const exists = this.scopedClasses.some(
      (entry) => entry.name === className && entry.scope === normalizedScope,
    )
    if (!exists) {
      this.scopedClasses.push({
        name: className,
        ...(normalizedScope !== undefined ? { scope: normalizedScope } : {}),
      })
    }
    if (!this.classes.includes(className)) this.classes.push(className)
    const nodeId = this.operationId()
    if (nodeId) {
      this.emit({
        op: 'addClass',
        id: nodeId,
        value: className,
        ...(normalizedScope !== undefined ? { scope: normalizedScope } : {}),
      })
    }
  }

  removeClass(className: string, scope?: number): void {
    if (!className || isWebviewMarkerClass(className)) return
    const normalizedScope = typeof scope === 'number' && scope > 0 ? scope : undefined
    const at = this.scopedClasses.findIndex(
      (entry) => entry.name === className && entry.scope === normalizedScope,
    )
    if (at >= 0) this.scopedClasses.splice(at, 1)
    if (!this.scopedClasses.some((entry) => entry.name === className)) {
      const idx = this.classes.indexOf(className)
      if (idx >= 0) this.classes.splice(idx, 1)
    }
    const nodeId = this.operationId()
    if (nodeId) {
      this.emit({
        op: 'removeClass',
        id: nodeId,
        value: className,
        ...(normalizedScope !== undefined ? { scope: normalizedScope } : {}),
      })
    }
  }

  setAttribute(name: string, value: unknown): void {
    let nextValue = value
    if (this.opHost?.transformAttribute) {
      const sourcePath = this.opHost.resolveSourcePath?.(this.__wxElement) ?? ''
      if (sourcePath.length > 0) {
        this.deferredAttributes.delete(name)
        nextValue = this.opHost.transformAttribute(this.tagName, name, value, {
          sourcePath,
          ...(this.opHost.resolveAssetUrl ? { resolveAssetUrl: this.opHost.resolveAssetUrl } : {}),
        })
      } else {
        // Initial attributes are set before the element is attached; the owning
        // page/component path is only discoverable once it joins the tree.
        this.deferredAttributes.set(name, value)
      }
    }
    this.attributes.set(name, nextValue)
    const nodeId = this.operationId()
    if (nodeId) this.emit({ op: 'setAttribute', id: nodeId, name, value: nextValue })
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
    const nodeId = this.operationId()
    if (nodeId) this.emit({ op: 'removeAttribute', id: nodeId, name })
  }

  setDataset(name: string, value: unknown): void {
    this.dataset.set(name, value)
    const nodeId = this.operationId()
    if (nodeId) this.emit({ op: 'setDataset', id: nodeId, name, value })
  }

  setText(content: string): void {
    this.text = content
    const nodeId = this.operationId()
    if (nodeId) this.emit({ op: 'setText', id: nodeId, text: content })
  }

  setModelBindingStat(
    _attributeName: string,
    _listener: ((newValue: unknown) => void) | null,
  ): void {
    // Model bindings are handled inside service glass-easel.
  }

  setListenerStats(type: string, capture: boolean, mutLevel: number): void {
    this.listeners.push({ type, capture, mutLevel })
    const nodeId = this.operationId()
    if (nodeId) {
      this.emit({
        op: 'setListenerStats',
        id: nodeId,
        event: type,
        capture,
        mutLevel,
      })
    }
  }

  recordWxsBinding(
    event: string,
    moduleId: string,
    exportPath: string[],
    flags: { catch: boolean; capture: boolean; mutated: boolean },
  ): void {
    this.clearWxsBinding(event, flags.capture)
    this.wxsBindings.push({
      event,
      moduleId,
      exportPath: [...exportPath],
      catch: flags.catch,
      capture: flags.capture,
      mutated: flags.mutated,
    })
  }

  clearWxsBinding(event: string, capture: boolean): void {
    for (let i = this.wxsBindings.length - 1; i >= 0; i -= 1) {
      const existing = this.wxsBindings[i]!
      if (existing.event === event && existing.capture === capture) {
        this.wxsBindings.splice(i, 1)
      }
    }
  }

  private attachChild(child: ComposedLogicBackendElement, at: number): void {
    if (child.parentNode) {
      const existing = child.parentNode.children.indexOf(child)
      if (existing >= 0) child.parentNode.children.splice(existing, 1)
    }
    child.parentNode = this
    this.children.splice(Math.max(0, Math.min(at, this.children.length)), 0, child)
    child.resolveDeferredAttributes()
  }

  /** Resolve attributes that were set before this node had an owning page/component path. */
  resolveDeferredAttributes(): void {
    // glass-easel stores the composed slot name on the logical Element (`slot`),
    // not as a host attribute. Mirror it so renderer layers (e.g. <scroll-view>
    // custom refresher slots) can tell which slot a child was assigned to.
    const slotName = (this.__wxElement as { slot?: string } | undefined)?.slot
    if (slotName && this.attributes.get('slot') !== slotName) {
      this.attributes.set('slot', slotName)
      const slotNodeId = this.operationId()
      if (slotNodeId) this.emit({ op: 'setAttribute', id: slotNodeId, name: 'slot', value: slotName })
    }
    if (!this.opHost?.transformAttribute) return
    if (this.deferredAttributes.size > 0) {
      const sourcePath = this.opHost.resolveSourcePath?.(this.__wxElement) ?? ''
      if (sourcePath.length > 0) {
        for (const [name, raw] of [...this.deferredAttributes]) {
          this.deferredAttributes.delete(name)
          const nextValue = this.opHost.transformAttribute(this.tagName, name, raw, {
            sourcePath,
            ...(this.opHost.resolveAssetUrl ? { resolveAssetUrl: this.opHost.resolveAssetUrl } : {}),
          })
          if (nextValue === this.attributes.get(name)) continue
          this.attributes.set(name, nextValue)
          const nodeId = this.operationId()
          if (nodeId) this.emit({ op: 'setAttribute', id: nodeId, name, value: nextValue })
        }
      }
    }
    for (const child of this.children) child.resolveDeferredAttributes()
  }
}

export type ComposedLogicBackendOptions = {
  nodeOperations?: NodeOperationSink
  /** Shared view-id allocator so Shadow and Composed nodes never collide. */
  allocateViewId?: () => string
  /** Optional asset URL resolver passed to host-supplied attribute transformers. */
  resolveAssetUrl?: AssetUrlResolver
  /** Optional resolver mapping a glass-easel node to its owning page/component source path. */
  resolveSourcePath?: (node: unknown) => string | undefined
  /** Optional resolver mapping a glass-easel node to its owning page id. */
  resolvePageId?: (node: unknown) => string | undefined
  /** Optional host/renderer attribute transform hook (keeps kernel free of tag-specific logic). */
  transformAttribute?: AttributeTransformHook
}

/**
 * `BackendMode.Composed` context for Skyline pages in Tiny's service thread.
 */
export class ComposedLogicBackendContext implements glassEasel.composedBackend.Context {
  readonly mode = glassEasel.BackendMode.Composed
  private readonly nodesByViewId = new Map<string, ComposedLogicBackendElement>()
  private readonly opHost?: ComposedOperationHost
  private readonly root: ComposedLogicBackendElement
  private readonly nextViewId: () => string
  private counter = 0

  constructor(options: ComposedLogicBackendOptions = {}) {
    this.nextViewId = options.allocateViewId ?? (() => {
      this.counter += 1
      return `${TINY_ENGINE_NAMING.viewIdPrefix}s${this.counter}`
    })
    const ensureId = (node: ComposedLogicBackendElement): string => this.ensureViewId(node)
    this.opHost = options.nodeOperations
      ? {
          emit: options.nodeOperations,
          idFor: ensureId,
          ...(options.resolveAssetUrl ? { resolveAssetUrl: options.resolveAssetUrl } : {}),
          ...(options.resolveSourcePath ? { resolveSourcePath: options.resolveSourcePath } : {}),
          ...(options.resolvePageId ? { resolvePageId: options.resolvePageId } : {}),
          ...(options.transformAttribute ? { transformAttribute: options.transformAttribute } : {}),
        }
      : undefined
    this.root = new ComposedLogicBackendElement('root', 'root', 'root', this.opHost)
  }

  /** Re-attempt deferred attribute transforms once glass has wired the composed tree. */
  refreshDeferredAttributes(): void {
    for (const node of this.nodesByViewId.values()) node.resolveDeferredAttributes()
  }

  destroy(): void {}

  getWindowWidth(): number {
    return 375
  }

  getWindowHeight(): number {
    return 667
  }

  getDevicePixelRatio(): number {
    return 2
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

  getRootNode(): ComposedLogicBackendElement {
    return this.root
  }

  createElement(logicalName: string, stylingName: string): ComposedLogicBackendElement {
    const normalizedStyling = normalizeSkylineTag(stylingName || logicalName)
    const normalizedTag = logicalName === 'tiny-*' || logicalName === ''
      ? normalizedStyling
      : normalizeSkylineTag(logicalName)
    const node = new ComposedLogicBackendElement('element', normalizedTag, normalizedStyling, this.opHost)
    const id = this.ensureViewId(node)
    this.opHost?.emit({
      op: 'createElement',
      id,
      tag: normalizedTag,
      stylingName: normalizedStyling,
    })
    return node
  }

  createTextNode(content: string): ComposedLogicBackendElement {
    const node = new ComposedLogicBackendElement('text', '#text', '#text', this.opHost)
    node.text = content
    const id = this.ensureViewId(node)
    this.opHost?.emit({ op: 'createText', id, text: content })
    return node
  }

  createFragment(): ComposedLogicBackendElement {
    const node = new ComposedLogicBackendElement('fragment', '#fragment', '#fragment', this.opHost)
    const id = this.ensureViewId(node)
    this.opHost?.emit({ op: 'createFragment', id })
    return node
  }

  onEvent(): void {}

  findByViewId(viewId: string): ComposedLogicBackendElement | undefined {
    return this.nodesByViewId.get(viewId)
  }

  ensureViewId(node: ComposedLogicBackendElement): string {
    if (!node.viewId) {
      node.viewId = this.nextViewId()
      this.nodesByViewId.set(node.viewId, node)
    }
    return node.viewId
  }
}
