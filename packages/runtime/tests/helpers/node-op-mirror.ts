import type { NodeOperation, NodeOpId } from '../../src/tree-protocol/protocol'

export type MirrorNodeKind =
  | 'element'
  | 'text'
  | 'component'
  | 'virtual'
  | 'fragment'
  | 'shadow'

export type MirrorComponentOptions = {
  external: boolean
  virtualHost: boolean
  styleScope?: string
  extraStyleScope?: string | null
  externalClasses: string[]
  slotMode?: number
  writeIdToDOM: boolean
}

export type MirrorNode = {
  id: NodeOpId
  kind: MirrorNodeKind
  tag: string
  text: string
  domId: string
  componentPath: string
  scopes: string[]
  scopeChain: string[]
  attributes: Record<string, unknown>
  classes: string[]
  classAliases: Record<string, string[]>
  styleText: string
  dataset: Record<string, unknown>
  slot: string
  slotName: string | null
  slotElement: MirrorNode | null
  inheritSlots: boolean
  listeners: Array<{ event: string; capture: boolean; mutLevel: number }>
  wxsBindings: Array<{
    event: string
    moduleId: string
    exportPath: string[]
    catch: boolean
    capture: boolean
    mutated: boolean
  }>
  modelBindings: string[]
  componentOptions: MirrorComponentOptions | null
  children: MirrorNode[]
  parentNode: MirrorNode | null
  shadowRoot?: MirrorNode
  shadowHost?: MirrorNode
  released: boolean
}

function createNode(id: NodeOpId, kind: MirrorNodeKind, tag = ''): MirrorNode {
  return {
    id,
    kind,
    tag,
    text: '',
    domId: '',
    componentPath: '',
    scopes: [],
    scopeChain: [],
    attributes: {},
    classes: [],
    classAliases: {},
    styleText: '',
    dataset: {},
    slot: '',
    slotName: null,
    slotElement: null,
    inheritSlots: false,
    listeners: [],
    wxsBindings: [],
    modelBindings: [],
    componentOptions: null,
    children: [],
    parentNode: null,
    released: false,
  }
}

function detach(node: MirrorNode): void {
  const parent = node.parentNode
  if (!parent) return
  const index = parent.children.indexOf(node)
  if (index >= 0) parent.children.splice(index, 1)
  node.parentNode = null
}

function attach(parent: MirrorNode, child: MirrorNode, index = parent.children.length): void {
  detach(child)
  child.parentNode = parent
  parent.children.splice(Math.max(0, Math.min(index, parent.children.length)), 0, child)
}

/**
 * In-memory renderer for the prototype node-operation protocol.
 *
 * It deliberately records the same component/shadow-root split the service
 * tree has: light children live on the component node, template children live
 * on its shadow node. Slot distribution is not emulated yet; the structure can
 * still be checked and is the oracle the real render mirror must match.
 */
export class NodeOperationMirror {
  readonly nodes = new Map<NodeOpId, MirrorNode>()
  private readonly pendingClassAliases = new Map<string, Record<string, string[]>>()

  applyAll(operations: readonly NodeOperation[]): void {
    for (const operation of operations) this.apply(operation)
  }

  apply(operation: NodeOperation): void {
    switch (operation.op) {
      case 'createElement': {
        const node = createNode(operation.id, 'element', operation.tag)
        node.scopes = operation.scopes ? [...operation.scopes] : []
        node.scopeChain = operation.scopeChain ? [...operation.scopeChain] : []
        this.applyPendingClassAliases(node)
        this.nodes.set(operation.id, node)
        return
      }
      case 'setClassAlias': {
        const node = this.nodes.get(operation.id)
        const target = node?.classAliases ?? this.pendingClassAliases.get(operation.id) ?? {}
        if (operation.targets.length === 0) delete target[operation.name]
        else target[operation.name] = [...operation.targets]
        this.pendingClassAliases.set(operation.id, target)
        if (node) node.classAliases = target
        return
      }
      case 'createText': {
        const node = createNode(operation.id, 'text')
        node.text = operation.text
        this.nodes.set(operation.id, node)
        return
      }
      case 'createComponent': {
        const node = createNode(operation.id, 'component', operation.tag)
        this.applyPendingClassAliases(node)
        node.scopes = operation.scopes ? [...operation.scopes] : []
        node.scopeChain = operation.scopeChain ? [...operation.scopeChain] : []
        node.componentOptions = {
          external: operation.external === true,
          virtualHost: operation.virtualHost === true,
          ...(operation.styleScope ? { styleScope: operation.styleScope } : {}),
          ...(operation.extraStyleScope !== undefined
            ? { extraStyleScope: operation.extraStyleScope }
            : {}),
          externalClasses: operation.externalClasses ? [...operation.externalClasses] : [],
          ...(operation.slotMode !== undefined ? { slotMode: operation.slotMode } : {}),
          writeIdToDOM: operation.writeIdToDOM === true,
        }
        const shadow = createNode(operation.shadowId, 'shadow')
        shadow.shadowHost = node
        shadow.parentNode = node
        node.shadowRoot = shadow
        this.nodes.set(operation.id, node)
        this.nodes.set(operation.shadowId, shadow)
        return
      }
      case 'createVirtual': {
        const node = createNode(operation.id, 'virtual', operation.name)
        node.scopes = operation.scopes ? [...operation.scopes] : []
        node.scopeChain = operation.scopeChain ? [...operation.scopeChain] : []
        this.nodes.set(operation.id, node)
        return
      }
      case 'createFragment':
        this.nodes.set(operation.id, createNode(operation.id, 'fragment'))
        return
      case 'setComponentPath':
        this.requireNode(operation.id).componentPath = operation.path
        return
      case 'appendChild':
        attach(this.requireNode(operation.parent), this.requireNode(operation.child))
        return
      case 'insertBefore': {
        const parent = this.requireNode(operation.parent)
        const before = operation.before ? this.requireNode(operation.before) : null
        const index = before ? parent.children.indexOf(before) : parent.children.length
        attach(parent, this.requireNode(operation.child), index < 0 ? parent.children.length : index)
        return
      }
      case 'removeChild': {
        const parent = this.requireNode(operation.parent)
        const child = this.requireNode(operation.child)
        const index = parent.children.indexOf(child)
        if (index >= 0) parent.children.splice(index, 1)
        if (child.parentNode === parent) child.parentNode = null
        return
      }
      case 'replaceChild': {
        const parent = this.requireNode(operation.parent)
        const oldChild = this.requireNode(operation.oldChild)
        const child = this.requireNode(operation.child)
        const index = parent.children.indexOf(oldChild)
        if (index < 0) throw new Error(`replaceChild: old child ${operation.oldChild} is not a child of ${operation.parent}`)
        detach(oldChild)
        attach(parent, child, index)
        return
      }
      case 'spliceChildren': {
        const parent = this.requireNode(operation.parent)
        const before = operation.before ? this.requireNode(operation.before) : null
        let index = before ? parent.children.indexOf(before) : parent.children.length
        if (index < 0) index = parent.children.length
        for (const removed of parent.children.splice(index, operation.deleteCount)) {
          removed.parentNode = null
        }
        for (const childId of operation.children) {
          attach(parent, this.requireNode(childId), index)
          index += 1
        }
        return
      }
      case 'release':
        this.requireNode(operation.id).released = true
        return
      case 'setAttribute':
        this.requireNode(operation.id).attributes[operation.name] = operation.value
        return
      case 'removeAttribute':
        delete this.requireNode(operation.id).attributes[operation.name]
        return
      case 'setText':
        this.requireNode(operation.id).text = operation.text
        return
      case 'setId':
        this.requireNode(operation.id).domId = operation.value
        return
      case 'setStyle':
        this.requireNode(operation.id).styleText = operation.value
        return
      case 'addClass': {
        const node = this.requireNode(operation.id)
        if (!node.classes.includes(operation.value)) node.classes.push(operation.value)
        return
      }
      case 'removeClass': {
        const node = this.requireNode(operation.id)
        const index = node.classes.indexOf(operation.value)
        if (index >= 0) node.classes.splice(index, 1)
        return
      }
      case 'setDataset':
        this.requireNode(operation.id).dataset[operation.name] = operation.value
        return
      case 'setSlot':
        this.requireNode(operation.id).slot = operation.value
        return
      case 'setSlotName':
        this.requireNode(operation.id).slotName = operation.value
        return
      case 'setSlotElement':
        this.requireNode(operation.id).slotElement = operation.value
          ? this.requireNode(operation.value)
          : null
        return
      case 'setInheritSlots':
        this.requireNode(operation.id).inheritSlots = true
        return
      case 'setListenerStats':
        this.requireNode(operation.id).listeners.push({
          event: operation.event,
          capture: operation.capture,
          mutLevel: operation.mutLevel,
        })
        return
      case 'addWxsBinding':
        this.requireNode(operation.id).wxsBindings.push({
          event: operation.event,
          moduleId: operation.moduleId,
          exportPath: [...operation.exportPath],
          catch: operation.catch,
          capture: operation.capture,
          mutated: operation.mutated,
        })
        return
      case 'removeWxsBinding': {
        const node = this.requireNode(operation.id)
        node.wxsBindings = node.wxsBindings.filter((binding) => (
          !(binding.event === operation.event && binding.capture === operation.capture)
        ))
        return
      }
      case 'setModelBindingStat': {
        const node = this.requireNode(operation.id)
        if (operation.enabled) {
          if (!node.modelBindings.includes(operation.attribute)) {
            node.modelBindings.push(operation.attribute)
          }
        } else {
          node.modelBindings = node.modelBindings.filter((name) => name !== operation.attribute)
        }
        return
      }
    }
  }

  requireNode(id: NodeOpId): MirrorNode {
    const node = this.nodes.get(id)
    if (!node) throw new Error(`node operation references unknown node: ${id}`)
    return node
  }

  private applyPendingClassAliases(node: MirrorNode): void {
    const pending = this.pendingClassAliases.get(node.id)
    if (!pending) return
    node.classAliases = pending
    this.pendingClassAliases.delete(node.id)
  }

  findComponent(path: string): MirrorNode | undefined {
    for (const node of this.nodes.values()) {
      if (node.kind === 'component' && node.componentPath === path) return node
    }
    return undefined
  }
}

/** Depth-first element/component tags under a mirror node, including shadow roots. */
export function mirrorTagPath(node: MirrorNode): unknown {
  if (node.kind === 'text') return node.text
  if (node.kind === 'component') {
    return {
      tag: node.tag,
      path: node.componentPath,
      shadow: node.shadowRoot?.children.map(mirrorTagPath) ?? [],
      light: node.children.map(mirrorTagPath),
    }
  }
  if (node.kind === 'virtual') {
    return { virtual: node.tag, slotName: node.slotName }
  }
  return {
    tag: node.tag,
    children: node.children.map(mirrorTagPath),
  }
}
