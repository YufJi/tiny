import type { Manifest } from '@tiny-devkit/manifest'
import type { WxsModuleTable } from '@tiny-devkit/wxs-runtime'
import type { NormalizedComponentDefinition } from '../../component/definition/types'
import type { MiniProgramComponentSchema } from '../../component/schema'
import {
  mapCssAssetUrls,
  type AssetUrlResolver,
  type ProtocolRelativeUrlResolver,
} from '../../shared/assets'
import { cloneJsonSafe } from '../../shared/data'
import type { StyleLoader } from '../../shared/template'
import {
  type ComponentDefinitionPayload,
  type NodeOperation,
  type ServicePageMount,
  type TreePatchPayload,
} from '../../tree-protocol/protocol'
import type { LogicTreeAdapter } from '../logic-tree/adapter'
import { buildComponentSchemas } from './component-schema'
import { buildComponentDefinitions } from './definition-payload'

export type ServicePageComponent = {
  path: string
  options: NonNullable<MiniProgramComponentSchema['options']>
}

export type RenderProjectionOptions = {
  manifest: Manifest
  componentDefinitions: ReadonlyMap<string, NormalizedComponentDefinition>
  pageOptions: ReadonlyMap<string, {
    methods?: Record<string, (...args: unknown[]) => unknown>
  }>
  isComponentPage?: (path: string) => boolean
  behaviorScheme: string
  loadStyle?: StyleLoader
  resolveAssetUrl?: AssetUrlResolver
  resolveProtocolRelativeUrl?: ProtocolRelativeUrlResolver
}

export class RenderProjection {
  private componentSchemas: MiniProgramComponentSchema[] = []
  private definitionPayloads: Map<string, ComponentDefinitionPayload> | null = null
  private readonly pageDefinitionPayloads = new Map<
    string,
    Map<string, ComponentDefinitionPayload>
  >()
  /**
   * Definition paths already installed in each page's render thread. The
   * render side merges definitions by path, so an update only needs the paths
   * it has never seen (lazy package registration, first use of a component).
   */
  private readonly sentDefinitions = new Map<string, Set<string>>()

  constructor(
    private readonly options: RenderProjectionOptions,
    private readonly getLogicTree: () => LogicTreeAdapter | null,
  ) {
  }

  initialize(): MiniProgramComponentSchema[] {
    this.definitionPayloads = null
    this.componentSchemas = buildComponentSchemas(
      this.options.manifest.components,
      this.options.componentDefinitions,
    ).filter((schema) => this.options.componentDefinitions.has(schema.path))
    return this.componentSchemas
  }

  refresh(): MiniProgramComponentSchema[] {
    const logicTree = this.getLogicTree()
    if (!logicTree) return []
    const schemas = buildComponentSchemas(
      this.options.manifest.components,
      this.options.componentDefinitions,
    )
    const known = new Set(this.componentSchemas.map((schema) => schema.path))
    const added = schemas.filter((schema) => (
      !known.has(schema.path) && this.options.componentDefinitions.has(schema.path)
    ))
    if (added.length === 0) return []
    this.componentSchemas.push(...added)
    logicTree.registerComponentSchemas(added)
    this.definitionPayloads = null
    this.pageDefinitionPayloads.clear()
    for (const schema of added) {
      for (const sent of this.sentDefinitions.values()) sent.delete(schema.path)
    }
    return added
  }

  pageComponents(): ServicePageComponent[] {
    const result: ServicePageComponent[] = []
    for (const page of this.options.manifest.pages) {
      if (!this.options.isComponentPage?.(page.path)) continue
      if (!this.options.componentDefinitions.has(page.path)) continue
      const [schema] = buildComponentSchemas([page], this.options.componentDefinitions)
      if (schema) result.push({ path: page.path, options: schema.options ?? {} })
    }
    return result
  }

  /**
   * Build a service-owned initial mount flow without snapshotting the tree or
   * shipping render-side template evaluation inputs (`pageData`, `pageUsing`,
   * `componentFlow`, `componentOwners`).
   */
  buildServiceFlow(
    pageId: string,
    ack: string[] | undefined,
    wxsModules: WxsModuleTable | undefined,
    nodeOpsAttachment?: number,
  ): Record<string, unknown> | null {
    const logicTree = this.getLogicTree()
    if (!logicTree) return null
    const rootViewId = logicTree.pageRootId(pageId)
    if (!rootViewId) return null
    const pagePath = logicTree.pagePathFor(pageId)
    const renderer = logicTree.pageRenderer(pageId)
    const isSkyline = renderer === 'skyline'
    const definitions = this.renderDefinitions(pageId)
    const messages: Array<
      | { type: 'define'; path: string; definition: ComponentDefinitionPayload }
      | { type: 'ready' }
    > = []
    for (const [path, definition] of definitions) {
      messages.push({ type: 'define', path, definition })
    }
    messages.push({ type: 'ready' })
    this.markDefinitionsSent(pageId)
    const tabBarRootId = logicTree.tabBarRootId(pageId)
    const tabBarPath = tabBarRootId ? logicTree.tabBarPagePath(pageId) : undefined
    const tabScope = tabBarPath
      ? definitions.get(tabBarPath)?.styleScope ?? logicTree.pageScopeName(pageId)
      : undefined
    const tabFrame: ServicePageMount | undefined = tabBarRootId && tabBarPath
      ? {
          pageId,
          rootViewId: tabBarRootId,
          pagePath: tabBarPath,
          ...(tabScope ? { scope: tabScope } : {}),
        }
      : undefined
    return {
      pageId,
      pagePath,
      renderer,
      pageFrame: { rootViewId },
      ...(logicTree.pageScopeName(pageId)
        ? { pageScope: logicTree.pageScopeName(pageId) }
        : {}),
      behaviorScheme: this.options.behaviorScheme,
      messages: cloneJsonSafe(messages),
      ...(nodeOpsAttachment !== undefined ? { nodeOpsAttachment } : {}),
      ...(tabFrame ? { tabFrame: cloneJsonSafe(tabFrame) } : {}),
      ...(wxsModules ? { wxsModules: cloneJsonSafe(wxsModules) } : {}),
      componentData: cloneJsonSafe(logicTree.snapshotComponentData(pageId)),
      ...this.styles(pageId),
      ...(isSkyline
        ? {
            skylineOptions: cloneJsonSafe(logicTree.skylineOptions(pageId)),
            skylineStyles: cloneJsonSafe(logicTree.skylineStyles(pageId)),
          }
        : {}),
      ...(ack ? { ack } : {}),
    }
  }

  /**
   * Collect newly visible component shell definitions referenced by an
   * incremental batch of service node operations (e.g. after lazy package load).
   */
  newDefinitionsForNodeOps(
    pageId: string,
    operations: readonly NodeOperation[],
  ): ComponentDefinitionPayload[] {
    const paths = new Set<string>()
    for (const operation of operations) {
      if (operation.op === 'setComponentPath') paths.add(operation.path)
    }
    if (paths.size === 0) return []
    const definitions = this.renderDefinitions(pageId)
    let sent = this.sentDefinitions.get(pageId)
    if (!sent) {
      sent = new Set()
      this.sentDefinitions.set(pageId, sent)
    }
    const define: ComponentDefinitionPayload[] = []
    for (const path of paths) {
      const definition = definitions.get(path)
      if (!definition || sent.has(path)) continue
      sent.add(path)
      define.push(definition)
    }
    return define
  }

  /**
   * Build one service-owned incremental update batch.
   */
  buildPatch(
    pageId: string,
    options: {
      definitions?: ComponentDefinitionPayload[]
      nodeOpsAttachment?: number
      componentData?: Record<string, Record<string, unknown>>
      ack?: string[]
    },
  ): TreePatchPayload {
    const componentData = options.componentData ?? {}
    return {
      pageId,
      ...(options.nodeOpsAttachment !== undefined
        ? { nodeOpsAttachment: options.nodeOpsAttachment }
        : {}),
      ...(options.definitions && options.definitions.length > 0
        ? { definitions: cloneJsonSafe(options.definitions) }
        : {}),
      ...(Object.keys(componentData).length > 0
        ? { componentData: cloneJsonSafe(componentData) }
        : {}),
      ...(options.ack ? { ack: options.ack } : {}),
    }
  }

  styles(pageId: string): { styles: string[]; fallbackAppStyles?: string[] } {
    const logicTree = this.getLogicTree()
    const styles = logicTree?.styleTexts(pageId) ?? []
    // Independent packages do not inherit the main package `app.wxss`.
    if (this.isIndependentPage(pageId)) return { styles }
    if (logicTree?.hasAppPageScope(pageId)) return { styles }
    const appStyle = this.options.manifest.app?.style
    const appStylePath = appStyle?.outputPath
    const appCssRaw = appStylePath ? this.options.loadStyle?.(appStylePath) : undefined
    const appCss = appCssRaw
      && (this.options.resolveAssetUrl || this.options.resolveProtocolRelativeUrl)
      ? mapCssAssetUrls(
          appCssRaw,
          this.options.resolveAssetUrl ?? (() => undefined),
          this.options.resolveProtocolRelativeUrl,
        )
      : appCssRaw
    return {
      styles,
      ...(appCss && appCss.trim().length > 0 ? { fallbackAppStyles: [appCss] } : {}),
    }
  }

  private renderDefinitions(pageId?: string): Map<string, ComponentDefinitionPayload> {
    this.definitionPayloads ??= buildComponentDefinitions(
      this.componentSchemas,
      this.options.componentDefinitions,
      this.options.manifest.styles,
    )
    if (!pageId) return this.definitionPayloads
    let pageDefinitions = this.pageDefinitionPayloads.get(pageId)
    if (!pageDefinitions) {
      const visible = new Set(
        this.getLogicTree()?.componentPathsForPage(pageId) ?? [],
      )
      pageDefinitions = new Map(
        [...this.definitionPayloads].filter(([path]) => visible.has(path)),
      )
      this.pageDefinitionPayloads.set(pageId, pageDefinitions)
    }
    return pageDefinitions
  }

  /** The mount flow carries every page-visible definition. */
  private markDefinitionsSent(pageId: string): void {
    this.sentDefinitions.set(pageId, new Set(this.renderDefinitions(pageId).keys()))
  }

  private isIndependentPage(pageId: string): boolean {
    const path = this.getLogicTree()?.pagePathFor(pageId)
    if (!path) return false
    const page = this.options.manifest.pages.find((item) => item.path === path)
    if (!page?.subpackage) return false
    return (this.options.manifest.subPackages ?? []).some(
      (pkg) => pkg.root === page.subpackage && pkg.independent === true,
    )
  }
}
