import type { NodeOperation } from './node-ops'
import type { RendererKind } from '@tiny-devkit/manifest'

/** One service-owned root: the page itself or its independent custom tabBar. */
export type ServicePageMount = {
  pageId: string
  /** Service logic-tree view id of the root (event/WXS identity). */
  rootViewId?: string
  pagePath: string
  scope?: string
  /** Effective renderer for this page (`webview` or `skyline`). */
  renderer?: RendererKind
  /** Initial service-owned node operations for this page mount. */
  nodeOps?: NodeOperation[]
}

/** Compatibility alias kept for host/SDK consumers of the mount request shape. */
export type PageFrameMount = ServicePageMount

/**
 * Serialized component definition shipped to the render tree.
 *
 * Carries shell metadata only (properties, behavior ids, style scope,
 * externalClasses, component options). User structural templates stay on the
 * service side and are never evaluated in the render thread (ADR-0035).
 */
export type ComponentDefinitionPayload = {
  path: string
  properties?: Record<string, unknown>
  /** Property defaults used for shell data initialization. */
  data?: Record<string, unknown>
  /** Behavior ids declared by the component, in declaration order. */
  behaviors?: string[]
  methods?: string[]
  externalClasses?: string[]
  using?: Record<string, string>
  styleScope?: string
  generics?: Record<string, { default?: string } | true>
  options?: Record<string, unknown>
}

/**
 * Payload of a `tree.patch` message.
 *
 * Carries incremental service-owned node operations, newly visible component
 * shell definitions (e.g. from lazy subpackages), component value updates for
 * WXS `change:prop`/diagnostics, and `setData` completion ack tokens.
 */
export type TreePatchPayload = {
  pageId: string
  /** Index into `TransportFrame.attachments` holding the binary TSNO v1 batch. */
  nodeOpsAttachment?: number
  /** Newly registered component shell definitions referenced by the TSNO batch. */
  definitions?: ComponentDefinitionPayload[]
  /** Per-component value updates (WXS `change:prop`, diagnostics). */
  componentData?: Record<string, Record<string, unknown>>
  ack?: string[]
}
