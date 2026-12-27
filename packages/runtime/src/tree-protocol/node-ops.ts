/**
 * Service-owned tree operations.
 *
 * The service glass-easel tree is authoritative for user Page/Component
 * structure. These operations are the cross-thread language the renderer
 * applies to its own DOM/native mirror. IDs are allocated by the service for
 * every node the service can address; the renderer may keep separate private
 * IDs for host-internal nodes.
 *
 * The shape is deliberately close to the glass-easel backend boundary instead
 * of to a render-side template diff. A full-tree snapshot may be used in tests
 * as an oracle, but it is not the production wire contract.
 */

export type NodeOpId = string

/** Raw stylesheet delivered to a Skyline native/WASM `float-pigment-css` engine. */
export type SkylineStyleSheetPayload = {
  path: string
  content: string
  /** `0` means global scope (`app.wxss`); positive integers match `glass-easel` scopes. */
  scopeId: number
}

export type NodeOperation =
  | {
    op: 'createElement'
    id: NodeOpId
    tag: string
    stylingName?: string
    scopes?: string[]
    scopeChain?: string[]
  }
  | {
    op: 'createText'
    id: NodeOpId
    text: string
  }
  | {
    op: 'createComponent'
    id: NodeOpId
    shadowId: NodeOpId
    tag: string
    external?: boolean
    virtualHost?: boolean
    styleScope?: string
    extraStyleScope?: string | null
    externalClasses?: string[]
    slotMode?: number
    writeIdToDOM?: boolean
    scopes?: string[]
    scopeChain?: string[]
  }
  | {
    op: 'createVirtual'
    id: NodeOpId
    name: string
    scopes?: string[]
    scopeChain?: string[]
  }
  | {
    op: 'createFragment'
    id: NodeOpId
  }
  | {
    op: 'setRoot'
    id: NodeOpId
  }
  | {
    op: 'setComponentPath'
    id: NodeOpId
    path: string
  }
  | {
    op: 'appendChild'
    parent: NodeOpId
    child: NodeOpId
  }
  | {
    op: 'insertBefore'
    parent: NodeOpId
    child: NodeOpId
    before: NodeOpId | null
  }
  | {
    op: 'removeChild'
    parent: NodeOpId
    child: NodeOpId
  }
  | {
    op: 'replaceChild'
    parent: NodeOpId
    child: NodeOpId
    oldChild: NodeOpId
  }
  | {
    op: 'spliceChildren'
    parent: NodeOpId
    before: NodeOpId | null
    deleteCount: number
    children: NodeOpId[]
  }
  | {
    op: 'release'
    id: NodeOpId
  }
  | {
    op: 'setAttribute'
    id: NodeOpId
    name: string
    value: unknown
  }
  | {
    op: 'removeAttribute'
    id: NodeOpId
    name: string
  }
  | {
    op: 'setText'
    id: NodeOpId
    text: string
  }
  | {
    op: 'setId'
    id: NodeOpId
    value: string
  }
  | {
    op: 'setStyle'
    id: NodeOpId
    value: string
  }
  | {
    op: 'setAnimatedStyle'
    id: NodeOpId
    value: string
  }
  | {
    op: 'clearAnimatedStyle'
    id: NodeOpId
    properties?: string[]
  }
  | {
    op: 'setStyleScope'
    id: NodeOpId
    styleScope: number
    extraStyleScope?: number
    hostStyleScope?: number
  }
  | {
    op: 'addClass'
    id: NodeOpId
    value: string
    scope?: number
  }
  | {
    op: 'removeClass'
    id: NodeOpId
    value: string
    scope?: number
  }
  | {
    op: 'setClassAlias'
    id: NodeOpId
    name: string
    targets: string[]
  }
  | {
    op: 'setDataset'
    id: NodeOpId
    name: string
    value: unknown
  }
  | {
    op: 'setSlot'
    id: NodeOpId
    value: string
  }
  | {
    op: 'setSlotName'
    id: NodeOpId
    value: string
  }
  | {
    op: 'setSlotElement'
    id: NodeOpId
    value: NodeOpId | null
  }
  | {
    op: 'setInheritSlots'
    id: NodeOpId
  }
  | {
    op: 'setListenerStats'
    id: NodeOpId
    event: string
    capture: boolean
    mutLevel: number
  }
  | {
    op: 'addWxsBinding'
    id: NodeOpId
    event: string
    moduleId: string
    exportPath: string[]
    catch: boolean
    capture: boolean
    mutated: boolean
  }
  | {
    op: 'removeWxsBinding'
    id: NodeOpId
    event: string
    capture: boolean
  }
  | {
    op: 'setModelBindingStat'
    id: NodeOpId
    attribute: string
    enabled: boolean
  }

export type NodeOperationSink = (operation: NodeOperation) => void

/**
 * Optional batch envelope for callers that need page/root identity alongside
 * the operation stream. The service bridge will decide how this rides on
 * `tree.flow` / `tree.patch`; the pure operation stream is independent.
 */
export type NodeOperationBatch = {
  pageId?: string
  rootId?: NodeOpId
  operations: NodeOperation[]
}
