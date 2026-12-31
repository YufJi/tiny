import * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { convertRpx } from '@tiny-devkit/css-units'
import { invokeComponentCommand, type CommandElement } from './component-commands'
import {
  animationToStyle,
  DEFAULT_BEHAVIOR_SCHEME,
  TINY_ENGINE_NAMING,
  type AnimationAction,
} from '@tiny-devkit/manifest'
import {
  createDefaultWxsCompiler,
  createWxsRuntime,
  formatLocator,
  isLocator,
  parseLocator,
} from '@tiny-devkit/runtime'
import type {
  ComponentCommandRequest,
  ComponentCommandResult,
  ComponentDefinitionPayload,
  CustomEventMessage,
  NodeOperation,
  RenderAnimationRequest,
  RenderClearAnimationRequest,
  RenderElement,
  RenderEventGeometry,
  RenderHostAction,
  RenderIntersectionEntry,
  RenderIntersectionRequest,
  RenderNode,
  RenderPatch,
  RenderRect,
  RenderText,
  ServicePageMount,
  WxsModuleTable,
  WxsRenderEffect,
} from '@tiny-devkit/runtime'
import { NodeOperationMirror, type MirrorNode } from './node-op-tree'
import type { RenderHostEventSource } from './host-events'
import type { WebViewBuiltinComponentProvider } from './provider'
import { attachEventCompositor } from './event-compositor'

const ANIMATION_ATTRIBUTE = TINY_ENGINE_NAMING.animationAttribute
const animationValues = new WeakMap<Element, string>()
const animationStops = new WeakMap<Element, () => void>()

const cssName = (name: string): string => (
  name.startsWith('--') ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
)

const stopAnimation = (element: Element): void => {
  const stop = animationStops.get(element)
  if (!stop) return
  stop()
  animationStops.delete(element)
}

/**
 * Run WeChat's `animation="{{{actions}}}"` protocol on a plain element.
 * Each action is applied as a CSS transition; `transitionend` (with a timer
 * fallback for no-op transitions) advances to the next action.
 */
const runAnimationActions = (element: HTMLElement, actions: AnimationAction[]): void => {
  stopAnimation(element)
  const applied = new Map<string, string>()
  let index = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let listener: ((event: Event) => void) | undefined
  let cancelled = false
  const clearWait = (): void => {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined }
    if (listener) { element.removeEventListener('transitionend', listener); listener = undefined }
  }
  const stop = (): void => {
    cancelled = true
    clearWait()
  }
  animationStops.set(element, stop)
  const apply = (): void => {
    if (cancelled) return
    const action = actions[index]
    if (!action) {
      clearWait()
      animationStops.delete(element)
      return
    }
    const styled = animationToStyle(action)
    for (const [name, value] of Object.entries(styled.style)) {
      applied.set(cssName(name), String(value))
    }
    for (const [name, value] of applied) element.style.setProperty(name, value)
    element.style.setProperty('transition', styled.transition)
    element.style.setProperty('transition-property', styled.transitionProperty)
    element.style.setProperty('transform', styled.transform || 'none')
    if (styled.transformOrigin) element.style.setProperty('transform-origin', styled.transformOrigin)
    const transition = action.option?.transition
    const total = transition
      ? Number(transition.duration ?? 0) + Number(transition.delay ?? 0)
      : 0
    const next = (): void => {
      if (cancelled) return
      clearWait()
      index += 1
      apply()
    }
    if (total <= 0) {
      queueMicrotask(next)
      return
    }
    listener = (event: Event) => {
      if (event.target === element) next()
    }
    element.addEventListener('transitionend', listener)
    // `transitionend` does not fire when the computed value did not change.
    timer = setTimeout(next, total + 80)
  }
  apply()
}

const applyAnimationAttribute = (element: Element, raw: string): void => {
  const host = element as HTMLElement
  if (typeof host.style === 'undefined') return
  if (raw && raw[0] !== '{' && raw[0] !== '[') {
    // Legacy/Taro values are already CSS declarations.
    host.style.cssText = `${host.style.cssText};${raw}`
    return
  }
  let parsed: unknown
  try {
    parsed = raw ? JSON.parse(raw) : undefined
  } catch {
    return
  }
  const actions = (parsed as { actions?: unknown } | undefined)?.actions
  if (!Array.isArray(actions) || actions.length === 0) return
  runAnimationActions(host, actions as AnimationAction[])
}

const applyAnimationIfChanged = (element: Element, raw: string): void => {
  if (animationValues.get(element) === raw) return
  animationValues.set(element, raw)
  applyAnimationAttribute(element, raw)
}

const scanAnimationElements = (container: ParentNode): void => {
  if (typeof (container as { querySelectorAll?: unknown }).querySelectorAll !== 'function') return
  for (const element of container.querySelectorAll(`[${ANIMATION_ATTRIBUTE}]`)) {
    applyAnimationIfChanged(element, element.getAttribute(ANIMATION_ATTRIBUTE) ?? '')
  }
}

type AnyComponent = glassEasel.GeneralComponent

export type GlassRenderEvent = {
  id: string
  /** Render identity of the innermost event target when it differs from `id`. */
  targetId?: string
  name: string
  detail?: unknown
  /** Opaque render-side token used to correlate a listener return. */
  eventToken?: string
  touches?: unknown[]
  changedTouches?: unknown[]
  target?: RenderEventGeometry
  currentTarget?: RenderEventGeometry
  /** Set when a local WXS handler already ran for this render event. */
  wxsHandled?: boolean
}

type WxsHandlerBinding = {
  name: string
  moduleId: string
  exportPath: string[]
  catch?: boolean
  capture?: boolean
  mutated?: boolean
}

type WxsPropBinding = {
  prop: string
  moduleId: string
  exportPath: string[]
}

type WxsDynamicEventBinding = {
  name: string
  catch?: boolean
  capture?: boolean
  mutated?: boolean
}

const parseWxsDynamicEvents = (
  props: Record<string, unknown> | undefined,
): WxsDynamicEventBinding[] => {
  const raw = props?.[WXS_DYNAMIC_PROP]
  if (typeof raw !== 'string' || raw.length === 0) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is WxsDynamicEventBinding => (
      Boolean(entry)
      && typeof entry === 'object'
      && typeof (entry as WxsDynamicEventBinding).name === 'string'
    ))
  } catch {
    return []
  }
}

const parseWxsProps = (props: Record<string, unknown> | undefined): WxsPropBinding[] => {
  const raw = props?.[WXS_PROPS_PROP]
  if (typeof raw !== 'string' || raw.length === 0) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is WxsPropBinding => (
      Boolean(entry)
      && typeof entry === 'object'
      && typeof (entry as WxsPropBinding).prop === 'string'
      && typeof (entry as WxsPropBinding).moduleId === 'string'
      && Array.isArray((entry as WxsPropBinding).exportPath)
    ))
  } catch {
    return []
  }
}

export type GlassRenderTreeOptions = {
  resolveAssetUrl?: (src: string, sourcePath?: string) => string | undefined
  /** DOM container for the root host. Omit for a detached/empty backend tree. */
  container?: HTMLElement
  /** Defaults to the current window; tests can pass EmptyBackendContext. */
  backend?: glassEasel.GeneralBackendContext
  /** Trigger attached/ready after the tree is assembled. Defaults to true. */
  attach?: boolean
  /** Host-owned capability events delivered to built-in components. */
  hostEvents?: RenderHostEventSource
  /** Host-composed built-in component provider (e.g. from `@tiny-devkit/components-web`). */
  builtinComponents?: WebViewBuiltinComponentProvider
  /** DOM or native same-layer text input implementation. */
  textInputHost?: 'dom' | 'native'
  /** Forward host events from render nodes back to the logic layer. */
  onEvent?: (event: GlassRenderEvent) => void
  /** Local override for host request/response capabilities. */
  hostRequest?: (method: string, payload: unknown) => Promise<unknown>
  /**
   * Component definitions keyed by component path. Normally delivered by the
   * thread through `setComponentDefinitions` before the first mount.
   */
  componentDefinitions?: Record<string, ComponentDefinitionPayload>
}

export type GlassRenderTree = {
  root: AnyComponent
  rootElement: HTMLElement | null
  /**
   * Template-less mount used by the service-owned tree path (ADR-0035).
   * The node operations describe the page tree directly; no compiled page or
   * component template is evaluated on the render side.
   */
  mountServicePage: (request: ServicePageMount & { nodeOps: NodeOperation[] }) => void
  /** Apply incremental service-owned node operations. */
  applyNodeOperations?: (operations: NodeOperation[]) => void
  mountTabBarPage?: (request: ServicePageMount) => void
  /** Resolve after glass rendered the page's pending updates (and DOM patch). */
  whenRendered?: (pageId?: string) => Promise<void>
  applyStyles?: (styles: string[]) => void
  applyHmrStyle?: (update: {
    ownerPath?: string
    outputPath: string
    css: string
    lowPriorityCss?: string
  }) => void
  inspectTree?: () => unknown
  measure?: (ids: string[]) => Record<string, unknown>
  query?: (selector: string, all: boolean, scopeId?: string) => unknown[]
  measureCanvas?: (selector: string, canvasId: string) => {
    width: number
    height: number
    canvasId: string
    hasCanvas: boolean
  }
  observeIntersection?: (
    request: RenderIntersectionRequest,
    emit: (entries: RenderIntersectionEntry[]) => void,
  ) => (() => void) | undefined
  /** Execute a whitelisted command on a component instance (ADR-0023). */
  invokeComponent?: (request: ComponentCommandRequest) => ComponentCommandResult
  /** `this.animate`: play normalized keyframes with the Web Animations API. */
  playAnimation?: (request: RenderAnimationRequest) => void
  /** `this.clearAnimate`: cancel the animations this tree started. */
  clearAnimation?: (request: RenderClearAnimationRequest) => void
  setEventSink?: (sink: (event: GlassRenderEvent) => void) => void
  /** Built-in components ask the host to act (`<navigator>` routing). */
  setHostActionSink?: (sink: (action: RenderHostAction) => void) => void
  setHostRequestSink?: (sink: (method: string, payload: unknown) => Promise<unknown>) => void
  setPagePath?: (pagePath: string) => void
  setWxsModules?: (table: WxsModuleTable) => void
  setWxsEffectSink?: (sink: (effect: WxsRenderEffect) => void) => void
  /** Dispatch a service-triggered custom event so WXS handlers can run. */
  dispatchCustomEvent?: (request: CustomEventMessage) => void
  /** Apply an opaque listener return correlated by the render-side token. */
  applyEventReturn?: (request: {
    eventToken: string
    result: unknown
  }) => void
  setComponentData?: (data: Record<string, Record<string, unknown>>) => void
  setDiagnosticSink?: (sink: (diagnostic: {
    severity: 'warning' | 'error'
    code: string
    message: string
    details?: unknown
  }) => void) => void
  mount: (node: RenderNode) => void
  clearTabBar?: () => void
  applyPatches: (patches: RenderPatch[]) => void
  /** Definitions collected from `define` flow messages, keyed by component path. */
  setComponentDefinitions?: (definitions: Record<string, ComponentDefinitionPayload>) => void
  /** Install the page style scope before the first mount (`~class` support). */
  setPageScope?: (scopeName: string) => void
  /** Public built-in behavior scheme (`wx://` by default), from the service. */
  setBehaviorScheme?: (scheme: string) => void
  getNode: (id: string) => AnyComponent | glassEasel.TextNode | undefined
  destroy: () => void
}

const WXS_PROPS_PROP = TINY_ENGINE_NAMING.wxsPropsAttribute
const WXS_DYNAMIC_PROP = TINY_ENGINE_NAMING.wxsDynamicEventAttribute

const HANDLED_NATIVE_EVENT = Symbol.for(TINY_ENGINE_NAMING.handledNativeEventSymbol)
const isHandledNativeEvent = (event: unknown): boolean => Boolean(
  event
  && typeof event === 'object'
  && (event as Record<PropertyKey, unknown>)[HANDLED_NATIVE_EVENT],
)

/** Guard against pathological host objects; event details are shallow in practice. */
const EVENT_DETAIL_MAX_DEPTH = 8

const eventDetailValue = (
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
): unknown => {
  if (value === null) return null
  const valueType = typeof value
  if (valueType === 'string' || valueType === 'boolean') return value
  if (valueType === 'number') return Number.isFinite(value) ? value : 0
  if (valueType !== 'object' || depth >= EVENT_DETAIL_MAX_DEPTH) return undefined
  const objectValue = value as object
  if (seen.has(objectValue)) return undefined
  if (Array.isArray(value)) {
    seen.add(objectValue)
    const list = value.map((item) => eventDetailValue(item, depth + 1, seen))
    seen.delete(objectValue)
    // Arrays may not hold `undefined`; keep the index with `null` instead.
    return list.map((item) => (item === undefined ? null : item))
  }
  const prototype = Object.getPrototypeOf(value)
  // Touch/TouchList, DOM nodes, Dates, Maps, class instances: not bridge data.
  if (prototype !== Object.prototype && prototype !== null) return undefined
  seen.add(objectValue)
  const record: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const plain = eventDetailValue(item, depth + 1, seen)
    if (plain !== undefined) record[key] = plain
  }
  seen.delete(objectValue)
  return record
}

/**
 * Copy an event detail into the JSON-safe shape the bridge accepts.
 *
 * Native events carry live platform objects (`Touch`/`TouchList`, DOM nodes)
 * in their detail; the bridge rejects those, which would suppress the whole
 * event. Keep the values a mini program can read and drop the rest.
 */
const plainEventDetail = (detail: unknown): unknown => (
  detail === undefined ? undefined : eventDetailValue(detail, 0, new WeakSet())
)

export const plainDataset = (
  dataset: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined => {
  if (!dataset) return undefined
  const result: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(dataset)) {
    const plain = eventDetailValue(value, 0, new WeakSet())
    if (plain !== undefined) result[name] = plain
  }
  return Object.keys(result).length > 0 ? result : undefined
}

const propertyName = (name: string): string => (
  name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())
)

function expandScopedClasses(
  raw: string[],
  scopes: string[] | undefined,
  scopeChain: string[] | undefined,
  externalClasses: Record<string, string[]> | undefined,
  pageScopes: string[],
): string[] {
  const classes: string[] = []
  const scoped: string[] = []
  for (const name of raw) {
    if (name.startsWith('^')) {
      const carets = /^\^+/.exec(name)?.[0].length ?? 1
      const className = name.slice(carets)
      const scope = scopeChain?.[carets] ?? scopeChain?.[scopeChain.length - 1]
      classes.push(className)
      if (scope) scoped.push(`${scope}--${className}`)
      continue
    }
    const escaped = name.startsWith('~')
    const className = escaped ? name.slice(1) : name
    classes.push(className)
    for (const scope of escaped ? pageScopes : (scopes ?? [])) {
      scoped.push(`${scope}--${className}`)
    }
    for (const target of externalClasses?.[name] ?? []) {
      classes.push(target)
      // External classes are authored by the parent component, so they need
      // the parent's style scope as well as the page scope. Using only the
      // page scope dropped rules like .demo-home-nav__icon from the Vant
      // parent component's WXSS.
      const targetScopes = new Set([...(scopes ?? []), ...(scopeChain ?? []), ...pageScopes])
      for (const scope of targetScopes) scoped.push(`${scope}--${target}`)
    }
  }
  return [...new Set([...classes, ...scoped])]
}

export function applyClassProps(
  element: HTMLElement | null,
  props: Record<string, unknown> | undefined,
  scopes: string[] | undefined,
  scopeChain: string[] | undefined,
  externalClasses: Record<string, string[]> | undefined,
  pageScopes: string[],
): void {
  if (!element?.setAttribute) return
  const raw = String(props?.class ?? '').split(/\s+/).filter(Boolean)
  const resolved = expandScopedClasses(raw, scopes, scopeChain, externalClasses, pageScopes)
  if (resolved.length > 0) {
    element.setAttribute('class', resolved.join(' '))
  }
}

function glassProps(props: Record<string, unknown> | undefined): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(props ?? {})) {
    if (name === 'class' || name === 'style' || name === 'id') continue
    result[propertyName(name)] = value
  }
  return result
}

export function applyHostProps(component: AnyComponent, props: Record<string, unknown> | undefined): void {
  const element = component.getBackendElement() as unknown as {
    setAttribute?: (name: string, value: string) => void
    removeAttribute?: (name: string) => void
  } | null
  if (!element?.setAttribute) return
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined || name === WXS_PROPS_PROP || name === WXS_DYNAMIC_PROP) continue
    if (name === 'id') {
      ;(component as unknown as { id?: string }).id = String(value)
    }
    // Boolean props are presence-only host attributes (`disabled`, `hidden`,
    // `plain`, ...). Writing `"false"` would still match `[disabled]`-style
    // selectors and make the host look/behave disabled, so clear the attribute.
    if (typeof value === 'boolean') {
      if (value) element.setAttribute(name, 'true')
      else element.removeAttribute?.(name)
      continue
    }
    element.setAttribute(name, String(value))
  }
}

/**
 * R1 render-tree foundation: one glass-easel root owns a real built-in
 * component tree. It is intentionally independent of the service tree; the
 * component-flow layer will drive it later.
 */
export function createGlassRenderTree(options: GlassRenderTreeOptions = {}): GlassRenderTree {
  const backend = options.backend ?? new glassEasel.CurrentWindowBackendContext()
  ;(backend as unknown as { onEvent: (listener: unknown) => void })
    .onEvent((
      element: glassEasel.Element,
      name: string,
      detail: unknown,
      eventOptions: Record<string, unknown> | undefined,
      target?: unknown,
    ) => {
      // The event compositor owns tap/canceltap. Ignore glass's own DOM
      // synthesis (which carries the raw event) so one finger produces exactly
      // one tap in the tree.
      if (
        (name === 'tap' || name === 'canceltap')
        && eventOptions?.originalEvent !== undefined
      ) return
      return glassEasel.Event.triggerBackendEvent(element, name, detail, eventOptions as never, target as never)
    })
  const wxsRuntime = createWxsRuntime({ compile: createDefaultWxsCompiler() })
  // The compiled template bundle registers its WXS modules through
  // `globalThis.__tinyWxsRuntime` when the module is evaluated, so the render
  // side must install it before `loadTemplates()` imports the bundle.
  ;(globalThis as unknown as Record<string, unknown>)[TINY_ENGINE_NAMING.wxsRuntimeGlobal] =
    wxsRuntime
  // A dedicated scope manager keeps the compiler-assigned scope names stable:
  // the service registered the same names, so evaluated templates produce the
  // classes the generated CSS expects.
  const styleScopeManager = new glassEasel.StyleScopeManager()
  // A generic with no resolvable target (or default) falls back to this empty
  // virtual component instead of throwing; the tree reports a diagnostic.
  const genericPlaceholder = `${TINY_ENGINE_NAMING.renderContainerDefinitionPrefix}generic-placeholder`
  const space = new glassEasel.ComponentSpace(genericPlaceholder, undefined, styleScopeManager, true)
  space.defineComponent({
    is: genericPlaceholder,
    options: { virtualHost: true },
  }).general()
  space.updateComponentOptions({
    hostNodeTagName: TINY_ENGINE_NAMING.hostNodeTagName,
    reflectToAttributes: true,
  })
  let currentPagePath = ''
  let pageScopes: string[] = []
  let diagnosticSink: ((diagnostic: {
    severity: 'warning' | 'error'
    code: string
    message: string
    details?: unknown
  }) => void) | undefined
  /** Render instance → component path, for asset and generic resolution. */
  const componentPathByComponent = new WeakMap<object, string>()

  /**
   * Nearest component artifact path for an instance. Built-in components
   * (`image`, `video`, …) have no path of their own, so walk to the owning
   * custom component or page root; the page root uses the active page path.
   */
  const componentSourcePath = (component: unknown): string => {
    let current = component as {
      ownerShadowRoot?: { getHostNode?: () => unknown } | null
      parentNode?: unknown
    } | null
    for (let depth = 0; current && depth < 32; depth += 1) {
      const mapped = componentPathByComponent.get(current as object)
      if (mapped) return mapped
      const owner = current.ownerShadowRoot?.getHostNode?.()
      if (owner && owner !== current) {
        current = owner as typeof current
        continue
      }
      const parent = current.parentNode
      if (parent) {
        current = parent as typeof current
        continue
      }
      break
    }
    return currentPagePath
  }

  const definitions = options.builtinComponents?.createComponents(space, {
    resolveAssetUrl: (src: string, component: unknown) => (
      options.resolveAssetUrl?.(src, componentSourcePath(component)) ?? src
    ),
    onDiagnostic: (diagnostic) => diagnosticSink?.(diagnostic),
    lookupNodeProps: (component) => {
      const instance = component as object
      const captured = rawPropsByComponent.get(instance)
      const id = idByComponent.get(instance)
      const node = id ? currentTree.get(id) : undefined
      const snapshotProps = node?.type === 'element' ? node.props : undefined
      if (!captured && !snapshotProps) return undefined
      return { ...(snapshotProps ?? {}), ...(captured ?? {}) }
    },
    hostAction: (action) => hostActionSink?.(action),
    ...(options.hostEvents ? { hostEvents: options.hostEvents } : {}),
    ...(options.textInputHost ? { textInputHost: options.textInputHost } : {}),
    hostRequest: (method, payload) => {
      if (options.hostRequest) return options.hostRequest(method, payload)
      if (hostRequestSink) return hostRequestSink(method, payload)
      return Promise.reject(new Error(`host request is unavailable: ${method}`))
    },
  }) ?? {}
  const builtinTags = new Set<string>(Object.keys(definitions))
  for (const [tag, definition] of Object.entries(definitions)) {
    space.registerComponent(tag, definition)
  }
  const containers = new Map<string, glassEasel.GeneralComponentDefinition>()
  /**
   * Raw props a template passed to a component that does not declare them.
   * Glass drops undeclared props after a warning, but WeChat's view node keeps
   * them and `<form>` reads node props for `name` / `value`.
   */
  const rawPropsByComponent = new WeakMap<object, Record<string, unknown>>()
  const componentDefinitions = new Map<string, ComponentDefinitionPayload>(
    Object.entries(options.componentDefinitions ?? {}),
  )

  const touchListOf = (value: unknown): unknown[] | undefined => (
    Array.isArray(value) ? value.map((touch) => (
      touch && typeof touch === 'object' ? { ...(touch as Record<string, unknown>) } : touch
    )) : normalizeTouchList(value)
  )
  const nodes = new Map<string, AnyComponent | glassEasel.TextNode>()
  const eventCleanups = new Map<string, Array<() => void>>()
  let eventSink: ((event: GlassRenderEvent) => void) | undefined
  /**
   * Depth of a service-triggered custom event being dispatched in the render
   * tree. JS listeners already ran in the logic tree; only WXS handlers run
   * here and nothing may be forwarded back to the service.
   */
  let serviceEventDepth = 0
  let wxsEffectSink: ((effect: WxsRenderEffect) => void) | undefined
  let hostActionSink: ((action: RenderHostAction) => void) | undefined
  let hostRequestSink: ((method: string, payload: unknown) => Promise<unknown>) | undefined
  const emitServiceEvent = (event: GlassRenderEvent): void => {
    if (eventSink) eventSink(event)
    else options.onEvent?.(event)
  }
  let styleElement: HTMLStyleElement | undefined
  const hmrStyleElements = new Map<string, HTMLStyleElement>()
  const currentTree = new Map<string, RenderNode>()
  const externalByNode = new Map<string, Record<string, string[]> | undefined>()
  const idByComponent = new WeakMap<object, string>()
  const pendingClasses = new Map<string, () => boolean>()
  const pendingWxsEvents = new Map<string, () => void>()
  const wxsStates = new WeakMap<Element, Record<string, unknown>>()
  const wxsStatesById = new Map<string, Record<string, unknown>>()
  const wxsTimers = new Set<ReturnType<typeof setTimeout>>()
  const wxsPropSnapshots = new Map<string, Record<string, unknown>>()
  let componentData: Record<string, Record<string, unknown>> = {}
  let animationObserver: MutationObserver | undefined
  /** Push service-side component data into the render shells (for WXS `change:prop`). */
  const applyComponentDataToNodes = (data: Record<string, Record<string, unknown>>): void => {
    for (const [id, patch] of Object.entries(data)) {
      const component = nodes.get(id) as unknown as {
        setData?: (next: Record<string, unknown>) => void
        data?: Record<string, unknown>
      } | undefined
      component?.setData?.(patch)
      // A custom component's WXS prop observers read the component's data, not
      // the node attributes: drive them from the same patch the template sees.
      const snapshotNode = currentTree.get(id)
      const wxsProps = snapshotNode?.type === 'element'
        ? snapshotNode.props?.[WXS_PROPS_PROP]
        : undefined
      if (typeof wxsProps === 'string' && wxsProps.length > 0 && component) {
        applyWxsProps(snapshotNode as RenderElement, component as never, wxsPropSnapshots.get(id), {
          ...(snapshotNode!.type === 'element' ? snapshotNode!.props ?? {} : {}),
          ...(component.data ?? {}),
        })
      }
    }
  }
  const wxsOverrides = new WeakMap<HTMLElement, {
    style: Map<string, string>
    classes: Set<string>
  }>()

  const wxsOverridesFor = (element: HTMLElement) => {
    let overrides = wxsOverrides.get(element)
    if (!overrides) {
      overrides = { style: new Map(), classes: new Set() }
      wxsOverrides.set(element, overrides)
    }
    return overrides
  }

  const applyWxsOverrides = (element: HTMLElement): void => {
    const overrides = wxsOverrides.get(element)
    if (!overrides) return
    for (const [name, value] of overrides.style) element.style.setProperty(name, value)
    for (const name of overrides.classes) element.classList.add(name)
  }

  const applyElementClass = (
    node: RenderElement,
    component: AnyComponent,
    external: Record<string, string[]> | undefined,
  ): boolean => {
    const element = component.getBackendElement() as unknown as HTMLElement | null
    if (!element?.setAttribute) return false
    applyClassProps(element, node.props, node.scopes, node.scopeChain, external, pageScopes)
    applyWxsOverrides(element)
    const activeHover = (component as unknown as { _hoverRawClasses?: string[] })._hoverRawClasses
    if (activeHover) {
      for (const name of activeHover) element.classList?.add?.(name)
    }
    return true
  }

  const queueElementClass = (
    node: RenderElement,
    component: AnyComponent,
    external: Record<string, string[]> | undefined,
  ): void => {
    if (applyElementClass(node, component, external)) {
      pendingClasses.delete(node.id!)
      return
    }
    // Built-in components do not own their backend element until they are
    // attached. Keep the latest external-class map so a later flush does not
    // lose `custom-class` values while the element is still being created.
    pendingClasses.set(node.id!, () => {
      const latest = currentTree.get(node.id!)
      return applyElementClass(latest?.type === 'element' ? latest : node, component, external)
    })
  }

  const flushPendingClasses = (): void => {
    for (const [id, apply] of pendingClasses) {
      if (apply()) pendingClasses.delete(id)
    }
  }

  /**
   * Definition for a custom-component node.
   *
   * A node that carries a `componentPath` becomes a real component registered
   * under its artifact path (the same `is` the service uses), with the public
   * property table from the `define` payload. Nodes without a definition stay
   * generic containers keyed by tag, so unknown tags keep rendering.
   */
  const resolvingComponents = new Set<string>()
  /**
   * Resolve a `usingComponents` entry to a render definition. Built-in tags are
   * always available, so an evaluated template (`<canvas>` inside a component)
   * binds to the real built-in component instead of a native node.
   */
  const usingDefinitions = (
    componentPath: string | undefined,
  ): Record<string, glassEasel.GeneralComponentDefinition> => {
    const using: Record<string, glassEasel.GeneralComponentDefinition> = {}
    for (const [tag, definition] of Object.entries(definitions)) {
      using[tag] = definition
    }
    const payload = componentPath ? componentDefinitions.get(componentPath) : undefined
    for (const [tag, path] of Object.entries(payload?.using ?? {})) {
      if (using[tag] || resolvingComponents.has(path)) continue
      const definition = componentDefinition(tag, path)
      if (definition) using[tag] = definition
    }
    return using
  }

  /** Resolve `./x`, `../x` or `/x` against the component path (compiler rules). */
  const resolveComponentPath = (sourcePath: string, reference: string): string => {
    if (reference.startsWith('/')) return reference.slice(1)
    const posix = (value: string) => value.split('\\').join('/')
    const segments = [...posix(sourcePath).split('/').slice(0, -1), ...posix(reference).split('/')]
    const output: string[] = []
    for (const segment of segments) {
      if (!segment || segment === '.') continue
      if (segment === '..') output.pop()
      else output.push(segment)
    }
    return output.join('/')
  }

  const componentDefinition = (
    tag: string,
    componentPath?: string,
    serviceOwned = false,
  ): glassEasel.GeneralComponentDefinition => {
    const key = componentPath
      ? `${serviceOwned ? 'service-path' : 'path'}:${componentPath}`
      : `${serviceOwned ? 'service-tag' : 'tag'}:${tag}`
    const existing = containers.get(key)
    if (existing) return existing
    const payload = componentPath ? componentDefinitions.get(componentPath) : undefined
    if (componentPath) resolvingComponents.add(componentPath)
    const using = usingDefinitions(componentPath)
    // `apply-shared` / `shared` components also answer to the page scope, so
    // their elements get the page-scoped classes as well.
    const componentOptions = payload?.options as {
      styleIsolation?: string
      multipleSlots?: boolean
      virtualHost?: boolean
    } | undefined
    const isolation = componentOptions?.styleIsolation
    const extraStyleScope = (isolation === 'apply-shared' || isolation === 'shared') && pageScopeName
      ? styleScopeManager.register(pageScopeName)
      : undefined
    // glass-easel resolves behavior strings by URL, which cannot match a `wx://`
    // id from a component whose `is` is an artifact path; resolve to objects.
    const publicBehaviors = options.builtinComponents?.getPublicBehaviors?.(space, behaviorScheme)
    const behaviors = (payload?.behaviors ?? [])
      .map((id) => publicBehaviors?.[id])
      .filter((behavior): behavior is glassEasel.GeneralBehavior => Boolean(behavior))
    // `componentGenerics` defaults: resolve the declared default component to a
    // render definition so the component's `<alias>` tags resolve on this side.
    const generics: Record<string, { default: glassEasel.GeneralComponentDefinition } | true> = {}
    for (const [alias, value] of Object.entries(payload?.generics ?? {})) {
      if (value === true || !value.default) {
        generics[alias] = true
        continue
      }
      const defaultPath = resolveComponentPath(componentPath ?? '', value.default)
      if (!defaultPath || resolvingComponents.has(defaultPath)) continue
      generics[alias] = { default: componentDefinition(alias, defaultPath) }
    }
    const definition = space.defineComponent({
      is: componentPath ?? `${TINY_ENGINE_NAMING.renderContainerDefinitionPrefix}${tag}`,
      options: {
        // The trailing `*` is glass's "prefix the template tag" form: in
        // domlike mode the backend element is `tagNamePrefix + tagName`, so
        // template-created components also get the `tiny-` host prefix.
        hostNodeTagName: `${TINY_ENGINE_NAMING.hostTagPrefix}*`,
        reflectToAttributes: true,
        // Templates inside an evaluated component address nodes by `#id`
        // (`createSelectorQuery`, WXS `selectComponent`), so ids must reach
        // the backend element like the service-side adapter does.
        writeIdToDOM: true,
        unknownPropertyHandler(name: string, value: unknown) {
          if (name !== 'name' && name !== 'value') return false
          const instance = this as unknown as object
          const current = rawPropsByComponent.get(instance) ?? {}
          current[name] = value
          rawPropsByComponent.set(instance, current)
          return true
        },
        ...(payload?.styleScope
          ? { styleScope: styleScopeManager.register(payload.styleScope) }
          : {}),
        ...(extraStyleScope !== undefined ? { extraStyleScope } : {}),
        // WeChat's component options: multi-slot distribution and virtual
        // hosts (`virtualHost: true` removes the component's own host element).
        ...(componentOptions?.multipleSlots ? { multipleSlots: true } : {}),
        ...(componentOptions?.virtualHost ? { virtualHost: true } : {}),
      },
      ...(payload?.properties ? { properties: payload.properties as never } : {}),
      // Declaration-time data (including behavior data) seeds the render
      // instance so its template renders the same initial tree as the service.
      ...(payload?.data && Object.keys(payload.data).length > 0
        ? { data: payload.data }
        : {}),
      ...(payload?.externalClasses && payload.externalClasses.length > 0
        ? { externalClasses: payload.externalClasses }
        : {}),
      ...(behaviors.length > 0 ? { behaviors } : {}),
      ...(generics && Object.keys(generics).length > 0 ? { generics } : {}),
      ...(using && Object.keys(using).length > 0 ? { using } : {}),
    }).general()
    if (componentPath) resolvingComponents.delete(componentPath)
    containers.set(key, definition)
    space.registerComponent(componentPath ?? tag, definition)
    return definition
  }

  // The render root carries the page style scope: glass resolves `~name`
  // classes against the root scope, which is how a component opts into the
  // page scope under render-side evaluation.
  let rootSequence = 0
  const createRoot = (scopeName?: string, using?: Record<string, glassEasel.GeneralComponentDefinition>) => {
    rootSequence += 1
    const definition = space.defineComponent({
      is: `${TINY_ENGINE_NAMING.renderRootDefinition}-${rootSequence}`,
      ...(using && Object.keys(using).length > 0 ? { using } : {}),
      options: {
        hostNodeTagName: TINY_ENGINE_NAMING.renderRootTag,
        reflectToAttributes: true,
        ...(scopeName ? { styleScope: styleScopeManager.register(scopeName) } : {}),
      },
    }).general()
    return glassEasel.Component.createWithContext(
      TINY_ENGINE_NAMING.renderRootTag,
      definition,
      backend,
    )
  }
  let root = createRoot()
  let rootElement = root.getBackendElement() as unknown as HTMLElement | null
  if (rootElement && options.container) options.container.replaceChildren(rootElement)
  let tabBarRoot: AnyComponent | undefined
  let tabBarRootElement: HTMLElement | null = null
  let tabBarContainer: HTMLElement | null = null
  let tabBarRootId = ''
  const tabBarNodeIds = new Set<string>()
  let tabFrameRootId = ''
  let tabFramePageId = ''
  let tabFramePagePath = ''
  let mounted = false
  let pageScopeName = ''
  let behaviorScheme = DEFAULT_BEHAVIOR_SCHEME
  let rootDirty = false

  /**
   * Rebuild the root with the page style scope (`~class`) known before mount.
   */
  const rebuildRoot = (): void => {
    if (mounted || !rootDirty) return
    rootDirty = false
    const previous = root
    root = createRoot(pageScopeName || undefined, usingDefinitions(undefined))
    rootElement = root.getBackendElement() as unknown as HTMLElement | null
    if (rootElement && options.container) options.container.replaceChildren(rootElement)
    ;(previous as unknown as { destroy?: () => void }).destroy?.()
  }

  /** Later calls are ignored: rebuilding a root that owns a tree orphans nodes. */
  const setPageScope = (name: string): void => {
    if (!name || mounted || name === pageScopeName) return
    pageScopeName = name
    rootDirty = true
  }

  /** Public behavior scheme from the service's compatibility config. */
  const setBehaviorScheme = (scheme: string): void => {
    if (scheme) behaviorScheme = scheme
  }

  // One compositor per render tree: raw touch (or mouse in the devtool) is
  // recognized as a gesture here and injected into glass, so page bindings and
  // built-in components share a single tap/longpress source.
  //
  // Listen at the document element: root-portal content is appended to
  // `document.documentElement` (matching WeChat 2.33.0), so a container-scoped
  // listener would never see it. Ownership is checked against the glass tree,
  // which keeps two trees in one document from injecting each other's events.
  const compositorRoot = options.container
    ? options.container.ownerDocument?.documentElement ?? options.container
    : rootElement
  const composedParentOf = (element: glassEasel.Element): glassEasel.Element | null => {
    const candidate = element as unknown as {
      getComposedParent?: () => glassEasel.Element | null
      parentNode?: glassEasel.Element | null
    }
    return candidate.getComposedParent?.() ?? candidate.parentNode ?? null
  }
  const isOwnedTarget = (element: glassEasel.Element): boolean => {
    let current: glassEasel.Element | null = element
    while (current) {
      if (current === root || current === tabBarRoot) return true
      current = composedParentOf(current)
    }
    return false
  }
  /**
   * `~name` in WXML asks for the *page* scope instead of the owning component's
   * scope. The service resolves it while flattening; with render-side
   * evaluation the DOM is produced by glass, so rewrite the class tokens after
   * they appear (and keep watching, because a re-render can re-add them).
   */
  const detachCompositor = compositorRoot
    ? attachEventCompositor({
        root: compositorRoot,
        isOwnedTarget,
        onTouch: (touch, target) => {
          // Mouse input is projected into the same touch sequence a phone
          // produces, so hover/touchtrack/template `bindtouch*` stay single-path.
          glassEasel.Event.triggerEvent(target, touch.name, {}, {
            bubbles: true,
            composed: true,
            capturePhase: true,
            originalEvent: touch.originalEvent,
            extraFields: {
              touches: touch.touches,
              changedTouches: touch.changedTouches,
            },
          })
        },
        onGesture: (gesture, target) => {
          glassEasel.Event.triggerEvent(target, gesture.name, gesture.detail, {
            bubbles: true,
            composed: true,
            // Match glass's own synthesis: a tap runs the capture phase
            // before the bubble phase so `capture-bind:tap` sees it.
            capturePhase: true,
            originalEvent: gesture.originalEvent,
          })
        },
      })
    : () => {}

  const appendChild = (parent: AnyComponent, child: AnyComponent | glassEasel.TextNode): void => {
    parent.appendChild(child as never)
  }

  type ShadowLike = {
    createTextNode: (text: string) => glassEasel.TextNode
    createComponentByDef: (
      tagName: string,
      definition: glassEasel.GeneralComponentDefinition,
    ) => AnyComponent
  }

  const lightShadow = (owner: AnyComponent): ShadowLike => {
    const element = owner as unknown as {
      ownerShadowRoot?: ShadowLike
      shadowRoot?: ShadowLike
    }
    return element.ownerShadowRoot ?? element.shadowRoot
      ?? (root.shadowRoot as unknown as ShadowLike)
  }

  let localIdCounter = 0
  /** Fallback id for synthetic nodes in direct `mount()` unit tests. */
  const ensureNodeId = (node: RenderNode): string => {
    if (!node.id) {
      localIdCounter += 1
      node.id = `host:${localIdCounter}`
    }
    return node.id ?? null
  }

  const createText = (
    node: RenderText,
    owner: AnyComponent,
    creationShadow?: ShadowLike,
  ): glassEasel.TextNode => {
    ensureNodeId(node)
    const text = (creationShadow ?? lightShadow(owner)).createTextNode(node.text)
    nodes.set(node.id!, text)
    currentTree.set(node.id!, node)
    return text
  }

  const nativeFields = (event: Event): Record<string, unknown> => {
    const source = event as unknown as Record<string, unknown>
    const native: Record<string, unknown> = {}
    for (const key of [
      'clientX', 'clientY', 'pageX', 'pageY', 'x', 'y', 'key', 'code', 'value',
      'checked', 'selectedIndex', 'scrollTop', 'scrollLeft', 'deltaX', 'deltaY',
    ]) {
      if (source[key] !== undefined) native[key] = source[key]
    }
    const target = event.target as HTMLInputElement | null
    if (target && typeof target.value === 'string') native.value = target.value
    if (target && typeof target.checked === 'boolean') native.checked = target.checked
    return native
  }

  const geometryOf = (
    element: HTMLElement | null,
    viewId: string,
  ): RenderEventGeometry | undefined => (
    element
      ? {
          viewId,
          offsetLeft: element.offsetLeft,
          offsetTop: element.offsetTop,
          offsetWidth: element.offsetWidth,
          offsetHeight: element.offsetHeight,
        }
      : undefined
  )

  /** Nearest render node above a DOM event target (the tapped child, not the binding). */
  const geometryOfTarget = (target: EventTarget | null): RenderEventGeometry | undefined => {
    let current = target instanceof Element ? target : null
    while (current) {
      const viewId = current.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute)
      if (viewId) return geometryOf(current as HTMLElement, viewId)
      current = current.parentElement
    }
    return undefined
  }

  // Touch coordinates are prototype getters, so `{ ...touch }` drops them.
  // Materialise the fields mini programs read into plain objects.
  const normalizeTouchList = (list: unknown): Array<Record<string, unknown>> | undefined => {
    if (!list || typeof list !== 'object') return undefined
    const entries = Array.from(list as ArrayLike<Record<string, unknown>>)
    if (entries.length === 0) return undefined
    return entries.map((touch) => ({
      identifier: touch.identifier,
      pageX: touch.pageX,
      pageY: touch.pageY,
      clientX: touch.clientX,
      clientY: touch.clientY,
      screenX: touch.screenX,
      screenY: touch.screenY,
      force: touch.force,
      radiusX: touch.radiusX,
      radiusY: touch.radiusY,
    }))
  }

  // A touch object is often shared by `touches`, `changedTouches` and the
  // detail copy; clone each occurrence so the bridge serializer sees a tree,
  // not a repeated reference it reports as circular.
  const cloneTouch = (value: unknown): unknown => (
    value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : value
  )
  const cloneTouchList = (value: unknown): unknown[] | undefined => (
    Array.isArray(value) ? value.map(cloneTouch) : undefined
  )

  const backendElementOf = (target: unknown): HTMLElement | null => {
    const element = (target as { getBackendElement?: () => unknown })?.getBackendElement?.()
    // Duck-typed so detached test backends (no DOM/HTMLElement global) work too.
    if (!element || typeof (element as HTMLElement).getAttribute !== 'function') return null
    return element as HTMLElement
  }

  type GlassEventNode = {
    ownerShadowRoot?: { getHostNode?: () => unknown } | null
    parentNode?: unknown
    forEachNonVirtualComposedChild?: (callback: (node: unknown) => boolean | void) => boolean
    getBackendElement?: () => unknown
  }

  /**
   * Resolve the WXML node behind a glass event target.
   *
   * Built-in components open their own shadow tree for internal DOM, so the
   * raw target may be an implementation node. Walk back to the host whose owner
   * is a page or custom component: that host is the node the mini program wrote.
   */
  const semanticGlassTarget = (target: unknown): {
    node: GlassEventNode
    ownerShadow: NonNullable<GlassEventNode['ownerShadowRoot']>
    ownerId: string
  } | undefined => {
    let current = target as GlassEventNode | undefined
    while (current) {
      const ownerShadow = current.ownerShadowRoot
      if (!ownerShadow) return undefined
      const owner = ownerShadow?.getHostNode?.() as GlassEventNode | undefined
      if (!owner) return undefined
      const backend = backendElementOf(owner)
      const hostScope = backend?.getAttribute(TINY_ENGINE_NAMING.hostAttribute) ?? ''
      const ownerId = backend?.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute) ?? ''
      if (ownerId && hostScope && !hostScope.startsWith(TINY_ENGINE_NAMING.builtinStyleScopePrefix)) {
        return { node: current, ownerShadow, ownerId }
      }
      current = owner
    }
    return undefined
  }

  const directGlassChildren = (parent: unknown): unknown[] => {
    const children: unknown[] = []
    const target = parent as GlassEventNode | undefined
    if (typeof target?.forEachNonVirtualComposedChild === 'function') {
      target.forEachNonVirtualComposedChild((child) => {
        children.push(child)
        return true
      })
      return children
    }
    const childNodes = (parent as { childNodes?: ArrayLike<unknown> } | undefined)?.childNodes
    if (childNodes) {
      for (let index = 0; index < childNodes.length; index += 1) {
        children.push(childNodes[index])
      }
    }
    return children
  }

  /**
   * The service indexes pageframe WXML nodes as `owner#index.path`. Reconstruct
   * that path over the non-virtual glass child list; no per-element DOM
   * attribute is needed.
   */
  const glassTargetLocator = (
    target: ReturnType<typeof semanticGlassTarget>,
  ): string | undefined => {
    if (!target) return undefined
    const path: number[] = []
    let current: unknown = target.node
    while (current && current !== target.ownerShadow) {
      const parent = (current as GlassEventNode).parentNode
      if (!parent) return undefined
      const index = directGlassChildren(parent).indexOf(current)
      if (index < 0) return undefined
      path.unshift(index)
      current = parent
    }
    return current === target.ownerShadow && path.length > 0
      ? `${target.ownerId}${'#'}${path.join('.')}`
      : undefined
  }

  const renderTargetOf = (
    target: unknown,
    resolvedSemantic?: ReturnType<typeof semanticGlassTarget>,
  ): { identity?: string; geometry?: RenderEventGeometry } => {
    if (target && typeof target === 'object') {
      const directId = idByComponent.get(target)
      if (directId) {
        const backend = backendElementOf(target)
        return {
          identity: directId,
          ...(backend ? { geometry: geometryOf(backend, directId) } : {}),
        }
      }
    }
    const semantic = resolvedSemantic ?? semanticGlassTarget(target)
    if (semantic) {
      const backend = backendElementOf(semantic.node)
      const componentId = idByComponent.get(semantic.node as object)
        ?? backend?.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute)
        ?? ''
      const identity = componentId || glassTargetLocator(semantic)
      return {
        ...(identity ? { identity } : {}),
        ...(backend && identity ? { geometry: geometryOf(backend, identity) } : {}),
      }
    }
    const backend = backendElementOf(target)
    const targetGeometry = backend ? geometryOfTarget(backend) : undefined
    return {
      ...(targetGeometry?.viewId
        ? { identity: renderIdentityOfViewId(targetGeometry.viewId) }
        : {}),
      ...(targetGeometry ? { geometry: targetGeometry } : {}),
    }
  }

  /**
   * Gestures are injected by the compositor; a raw DOM event on any other name
   * is glass's native projection and is already covered by a built-in
   * component's `triggerEvent`. Forward only the projections whose payload the
   * render host owns (click/touch*), so e.g. `input`/`change` do not fire twice.
   */
  const isGestureEvent = (name: string): boolean => (
    name === 'tap' || name === 'longpress' || name === 'canceltap'
  )
  const isNativeProjection = (name: string): boolean => name.startsWith('touch')
  // DOM events no built-in component re-emits with a normalized detail. Pages
  // can bind them directly; forwarding the raw projection is the only source.
  const RAW_PASSTHROUGH_EVENTS = new Set([
    'transitionend',
    'animationstart',
    'animationend',
    'animationiteration',
    'wheel',
    'touchforcechange',
  ])
  const shouldForwardGlassEvent = (name: string, original: unknown): boolean => {
    // WeChat has no native `click` mini-program event. `click` is only a
    // component event created by `triggerEvent`, so the browser click that
    // bubbles through a component template must not replace its payload.
    if (name === 'click') return original === undefined
    if (original === undefined) return true
    if (name.startsWith('touch') && isHandledNativeEvent(original)) return false
    return isGestureEvent(name)
      || isNativeProjection(name)
      || RAW_PASSTHROUGH_EVENTS.has(name)
  }

  /**
   * Build the service-facing payload from one glass event.
   *
   * A touched node is the source of truth for `touches`; synthesized events
   * (tap/longpress from the compositor) carry their own detail and native
   * coordinates instead.
   */
  /**
   * Service-facing identity of a snapshot node: components keep their shared
   * id; elements are addressed by a component-scoped locator.
   */
  const locatorOfNodeId = (id: string | undefined): string | undefined => {
    if (!id) return undefined
    const search = (node: RenderNode, owner: string, path: number[]): string | null => {
      if (node.id === id) return path.length > 0 ? formatLocator(owner, path) : owner
      if (node.type !== 'element') return null
      const boundary = node.component === true && node.id ? node.id : owner
      const base = boundary === owner ? path : []
      for (const [index, child] of (node.children ?? []).entries()) {
        const found = search(child, boundary, [...base, index])
        if (found) return found
      }
      return null
    }
    const roots = [currentTree.get(rootId.value), tabBarRootId ? currentTree.get(tabBarRootId) : undefined]
    for (const rootNode of roots) {
      if (!rootNode) continue
      const found = search(rootNode, rootNode.id ?? '', [])
      if (found) return found
    }
    return undefined
  }

  const renderIdentityOfViewId = (id: string | undefined): string | undefined => {
    if (!id) return undefined
    const node = currentTree.get(id)
    if (
      node?.type === 'element'
      && (node.component === true || (node as ServiceOwnedRenderNode).serviceOwned === true)
    ) {
      return id
    }
    return locatorOfNodeId(id)
  }

  const buildRenderEventPayload = (
    node: RenderElement,
    element: HTMLElement | null,
    name: string,
    event: glassEasel.Event<unknown> & {
      target?: unknown
      touches?: unknown
      changedTouches?: unknown
    },
    original: unknown,
  ): GlassRenderEvent => {
    const isTouch = name.startsWith('touch')
    const currentTarget = geometryOf(element, node.id!)
    const renderTarget = renderTargetOf(event.target)
    const targetGeometry = renderTarget.geometry
    const targetId = renderTarget.identity
    const eventToken = options.builtinComponents?.extractEventReturnToken?.(event)
    const serviceOwned = (node as ServiceOwnedRenderNode).serviceOwned === true
    const payload: GlassRenderEvent = {
      id: node.component === true || serviceOwned
        ? node.id!
        : locatorOfNodeId(node.id!) ?? node.id!,
      name,
      ...(currentTarget ? { currentTarget } : {}),
      ...(targetId ? { targetId } : {}),
      ...(typeof eventToken === 'string' && eventToken
        ? { eventToken }
        : {}),
    }
    if (isTouch) {
      const touchEvent = original as TouchEvent | null
      const touches = touchEvent?.touches
        ? normalizeTouchList(touchEvent.touches)
        : cloneTouchList(event.touches)
      const changedTouches = touchEvent?.changedTouches
        ? normalizeTouchList(touchEvent.changedTouches)
        : cloneTouchList(event.changedTouches)
      if (touches) payload.touches = touches
      if (changedTouches) payload.changedTouches = changedTouches
    } else if (event.detail !== undefined) {
      const detail = plainEventDetail(event.detail)
      if (detail !== undefined) payload.detail = detail
    } else if (name === 'tap' || name === 'longpress') {
      const native = nativeFields((original ?? event) as Event)
      payload.detail = {
        x: native.clientX ?? 0,
        y: native.clientY ?? 0,
      }
    } else if (name === 'scroll') {
      const native = nativeFields((original ?? event) as Event)
      payload.detail = {
        scrollTop: native.scrollTop ?? 0,
        scrollLeft: native.scrollLeft ?? 0,
        scrollHeight: native.scrollHeight ?? 0,
        scrollWidth: native.scrollWidth ?? 0,
        deltaX: native.deltaX ?? 0,
        deltaY: native.deltaY ?? 0,
      }
    }
    if (targetGeometry) payload.target = targetGeometry
    return payload
  }

  /**
   * `catchtouchmove` must stop the page from scrolling underneath a mask.
   *
   * The delegated touchmove listener is passive (scroll performance), so it
   * cannot preventDefault. Only nodes that actually carry `catchtouchmove`
   * get a non-passive native listener here; it lets an inner scroll container
   * keep scrolling until it reaches its edge, then blocks the page.
   */
  const attachTouchMoveGuard = (
    element: HTMLElement | null,
    cleanups: Array<() => void>,
  ): void => {
    if (!element || typeof element.addEventListener !== 'function') return
    let startX = 0
    let startY = 0
    let scrollables: Array<{ element: HTMLElement; vertical: boolean; horizontal: boolean }> = []
    const collect = (event: TouchEvent): void => {
      const touch = event.touches[0]
      startX = touch?.clientX ?? 0
      startY = touch?.clientY ?? 0
      scrollables = []
      const view = element.ownerDocument?.defaultView
      if (!view || typeof view.getComputedStyle !== 'function') return
      let node = event.target as Node | null
      while (node && node !== element) {
        const candidate = node as HTMLElement
        if (candidate.nodeType === 1 && typeof candidate.scrollHeight === 'number') {
          const style = view.getComputedStyle(candidate)
          const vertical = /(auto|scroll|overlay)/.test(style.overflowY)
            && candidate.scrollHeight > candidate.clientHeight + 1
          const horizontal = /(auto|scroll|overlay)/.test(style.overflowX)
            && candidate.scrollWidth > candidate.clientWidth + 1
          if (vertical || horizontal) {
            scrollables.push({ element: candidate, vertical, horizontal })
          }
        }
        node = node.parentNode
      }
    }
    const guard = (event: TouchEvent): void => {
      event.stopPropagation()
      if (event.cancelable === false) return
      const touch = event.touches[0]
      if (!touch) return
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
      for (const entry of scrollables) {
        if (entry.vertical && Math.abs(dy) >= Math.abs(dx)) {
          const max = entry.element.scrollHeight - entry.element.clientHeight
          if (dy < 0 ? entry.element.scrollTop < max : entry.element.scrollTop > 0) return
        }
        if (entry.horizontal && Math.abs(dx) > Math.abs(dy)) {
          const max = entry.element.scrollWidth - entry.element.clientWidth
          if (dx < 0 ? entry.element.scrollLeft < max : entry.element.scrollLeft > 0) return
        }
      }
      event.preventDefault()
    }
    element.addEventListener('touchstart', collect, { capture: true, passive: true })
    element.addEventListener('touchmove', guard, { capture: false, passive: false })
    cleanups.push(() => {
      element.removeEventListener('touchstart', collect, { capture: true })
      element.removeEventListener('touchmove', guard, { capture: false })
    })
  }

  const attachEvents = (
    node: RenderElement,
    component: AnyComponent,
    skipDynamic?: Set<string>,
  ): void => {
    const events = node.events ?? []
    if (events.length === 0) return
    const element = component.getBackendElement() as unknown as HTMLElement | null
    const cleanups: Array<() => void> = []
    for (const binding of events) {
      if (skipDynamic?.has(binding.name)) continue
      const capture = binding.capture === true
      const listener = (event: glassEasel.Event<unknown> & {
        touches?: unknown
        changedTouches?: unknown
        native?: Record<string, unknown>
      }): void => {
        // A service-triggered custom event already ran its JS listeners; the
        // render tree only dispatches WXS handlers for it.
        if (serviceEventDepth > 0) return
        const original = (event as unknown as { getOriginalEvent?: () => unknown })
          .getOriginalEvent?.()
        // A built-in component (e.g. disabled `<button>`) suppresses template
        // delivery on the host itself via `event.preventDefault()`.
        if ((event as unknown as { defaultPrevented?: () => boolean }).defaultPrevented?.() === true) {
          return
        }
        // A built-in component (canvas) re-dispatches a normalized event and
        // marks the raw one; only forward the normalized copy.
        if (!shouldForwardGlassEvent(binding.name, original)) return
        // `catch` is a compile-time binding; glass owns the bubble path, so
        // stopping here is what makes `catchtap` block parent handlers.
        if (binding.catch === true) event.stopPropagation()
        emitServiceEvent(buildRenderEventPayload(node, element, binding.name, event, original))
      }
      component.addListener(binding.name, listener as never, { capture })
      cleanups.push(() => component.removeListener(binding.name, listener as never, { capture }))
      if (binding.catch === true && binding.name === 'touchmove') {
        attachTouchMoveGuard(element, cleanups)
      }
    }
    if (cleanups.length > 0) eventCleanups.set(node.id!, cleanups)
  }

  const wxsOwnerElement = (element: HTMLElement): HTMLElement => {
    let current: HTMLElement | null = element
    while (current) {
      const host = typeof current.getAttribute === 'function'
        ? current.getAttribute(TINY_ENGINE_NAMING.hostAttribute) ?? ''
        : ''
      if (host && !host.startsWith(TINY_ENGINE_NAMING.builtinStyleScopePrefix)) return current
      if (typeof current.tagName === 'string'
        && current.tagName.toLowerCase() === TINY_ENGINE_NAMING.pageTag) return current
      current = current.parentElement
    }
    return rootElement ?? element
  }

  const wxsNodeForElement = (element: HTMLElement | null): RenderElement | undefined => {
    if (!element || typeof element.getAttribute !== 'function') return undefined
    const id = element.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute) ?? ''
    const node = currentTree.get(id)
    return node?.type === 'element' ? node : undefined
  }

  const wxsDescriptorFor = (
    element: HTMLElement | null,
    owner: HTMLElement | null,
    fallbackViewId?: string,
    explicitNode?: RenderElement,
  ) => {
    const node = explicitNode ?? wxsNodeForElement(element)
    // The element's DOM identity is the render-side fallback when the mount
    // snapshot is gone: component hosts and the page root carry their shared
    // id as an attribute, plain elements fall through to their owner.
    const domViewId = (target: HTMLElement | null | undefined): string | undefined => {
      const id = target?.getAttribute?.(TINY_ENGINE_NAMING.nodeIdAttribute)
      return id || undefined
    }
    // The bound element's own DOM id wins over the owner fallback: a component
    // host is addressed by its instance id, not by the page that owns it.
    const viewId = node?.id ?? domViewId(element) ?? fallbackViewId
    const ownerViewId = wxsNodeForElement(owner)?.id
      ?? domViewId(owner)
      ?? fallbackViewId
    const descriptor = {
      selectComponent(selector: string) {
        if (!owner) return null
        const [match] = queryScopedElements(owner, selector, false)
        return match
          ? wxsDescriptorFor(match as HTMLElement, wxsOwnerElement(match as HTMLElement))
          : null
      },
      selectAllComponents(selector: string) {
        if (!owner) return []
        return queryScopedElements(owner, selector, true)
          .map((match) => wxsDescriptorFor(match as HTMLElement, wxsOwnerElement(match as HTMLElement)))
      },
      getDataset() {
        return node?.dataset ?? (element ? { ...element.dataset } : {})
      },
      getState() {
        // WeChat stores `__wxsState` on the descriptor element itself.
        if (element) {
          let state = wxsStates.get(element)
          if (!state) {
            state = {}
            wxsStates.set(element, state)
          }
          return state
        }
        const key = ownerViewId ?? viewId
        if (key) {
          let state = wxsStatesById.get(key)
          if (!state) {
            state = {}
            wxsStatesById.set(key, state)
          }
          return state
        }
        return {}
      },
      setStyle(style: unknown) {
        if (!style || !element) return descriptor
        const overrides = wxsOverridesFor(element)
        if (typeof style === 'string') {
          for (const part of style.split(';')) {
            const separator = part.indexOf(':')
            if (separator <= 0) continue
            const name = part.slice(0, separator).trim()
            const value = part.slice(separator + 1).trim()
            if (name && value) overrides.style.set(name, convertRpx(value))
          }
        } else if (typeof style === 'object') {
          for (const [name, value] of Object.entries(style as Record<string, unknown>)) {
            if (value === undefined || value === null) continue
            const property = name.startsWith('--')
              ? name
              : name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
            overrides.style.set(property, convertRpx(String(value)))
          }
        }
        applyWxsOverrides(element)
        return descriptor
      },
      addClass(name: string) {
        if (!element) return descriptor
        wxsOverridesFor(element).classes.add(name)
        applyWxsOverrides(element)
        return descriptor
      },
      removeClass(name: string) {
        if (!element) return descriptor
        wxsOverridesFor(element).classes.delete(name)
        element.classList.remove(name)
        return descriptor
      },
      hasClass(name: string) {
        return element ? element.classList.contains(name) : false
      },
      callMethod(name: string, ...args: unknown[]) {
        // WeChat resolves `callMethod` to the descriptor element's component
        // (or the element's ownerShadowRoot host), not to the bound element id.
        const effectViewId = node?.component === true
          ? viewId
          : (ownerViewId ?? viewId)
        if (effectViewId) {
          const safeArgs = args.map((arg) => plainEventDetail(arg) ?? null)
          wxsEffectSink?.({
            kind: 'callMethod',
            viewId: effectViewId,
            method: name,
            args: safeArgs,
          })
        }
        return undefined
      },
      requestAnimationFrame(callback: () => void) {
        return requestAnimationFrame(callback)
      },
      setTimeout(callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) {
        const timer = setTimeout(() => {
          wxsTimers.delete(timer)
          callback(...args)
        }, Number(delay) || 0)
        wxsTimers.add(timer)
        return timer
      },
      clearTimeout(timer: ReturnType<typeof setTimeout>) {
        clearTimeout(timer)
        wxsTimers.delete(timer)
      },
      getBoundingClientRect() {
        return element?.getBoundingClientRect() ?? {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON() { return this },
        }
      },
      getComputedStyle(names?: string[]) {
        if (!element) return {}
        const computed = getComputedStyle(element)
        if (Array.isArray(names)) {
          return Object.fromEntries(names.map((name) => [name, computed.getPropertyValue(name)]))
        }
        return computed
      },
      triggerEvent(name: string, detail?: unknown, options?: Record<string, unknown>) {
        if (viewId) wxsEffectSink?.({ kind: 'triggerEvent', viewId, name, detail, options })
        return undefined
      },
    }
    return descriptor
  }

  /**
   * The compiled template bundle asks this global for the `ins` descriptor of
   * a WXS event handler. Render-evaluated component trees need it too: the
   * template's WXS listener runs here, and every descriptor method either
   * touches the local DOM or forwards to the service through `wxsEffect`.
   */
  const installWxsEventHost = (): (() => void) => {
    const globalObject = globalThis as unknown as Record<string, unknown>
    const key = TINY_ENGINE_NAMING.wxsEventHostGlobal
    const previous = globalObject[key]
    // The owner is captured at binding time: the template evaluates the node
    // while it is still detached from the mounted tree, so resolving later from
    // the event's element can walk the wrong ancestor chain.
    /**
     * Resolve the owning page/component through the *glass* element chain.
     *
     * A template listener is created while its node is still detached from the
     * mounted DOM, so `parentElement` cannot reach the component host. Glass
     * already knows the owner shadow root, and that chain is valid from the
     * moment the node is created.
     */
    const ownerFromGlass = (element: HTMLElement): { node: HTMLElement; viewId?: string } => {
      let current = (element as unknown as { __wxElement?: unknown }).__wxElement as {
        ownerShadowRoot?: { getHostNode?: () => unknown } | null
        parentNode?: unknown
      } | undefined
      for (let depth = 0; current && depth < 64; depth += 1) {
        const host = current.ownerShadowRoot?.getHostNode?.() as {
          getBackendElement?: () => unknown
          ownerShadowRoot?: { getHostNode?: () => unknown } | null
          parentNode?: unknown
        } | undefined
        if (host) {
          const backend = host.getBackendElement?.() as HTMLElement | null
          const hostScope = backend?.getAttribute?.(TINY_ENGINE_NAMING.hostAttribute) ?? ''
          const viewId = backend?.getAttribute?.(TINY_ENGINE_NAMING.nodeIdAttribute) ?? undefined
          if (
            backend
            && viewId
            && hostScope
            && !hostScope.startsWith(TINY_ENGINE_NAMING.builtinStyleScopePrefix)
          ) {
            return { node: backend, viewId }
          }
          current = host
          continue
        }
        current = current.parentNode as typeof current
      }
      return { node: wxsOwnerElement(element) }
    }

    const host = {
      descriptorFor(element: unknown) {
        // The template wrapper passes the glass node, not its backend element.
        const raw = element as { getBackendElement?: () => unknown } | null
        const target = (raw && typeof raw.getBackendElement === 'function'
          ? raw.getBackendElement()
          : raw) as HTMLElement | null
        if (!target) return null
        const resolved = ownerFromGlass(target)
        const targetNode = wxsNodeForElement(target)
        // Without the mount snapshot the descriptor still has to know whether
        // the bound node *is* a component (a custom event on the component
        // resolves `callMethod` to that component), or is a plain element
        // owned by the page/component around it.
        const glass = (target as unknown as { __wxElement?: object }).__wxElement
        const isComponentInstance = Boolean(glass && componentPathByComponent.get(glass))
        const owner = targetNode?.component === true || isComponentInstance
          ? target
          : resolved.node
        return wxsDescriptorFor(target, owner, resolved.viewId)
      },
    }
    globalObject[key] = host
    return () => {
      if (previous === undefined) delete globalObject[key]
      else globalObject[key] = previous
    }
  }

  const detachWxsEventHost = installWxsEventHost()

  const hasServiceListenerInPath = (start: HTMLElement | null, name: string): boolean => {
    let current = start
    while (current) {
      const id = current.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute) ?? ''
      const candidate = id ? currentTree.get(id) : undefined
      if (candidate?.type === 'element' && candidate.events?.some((event) => event.name === name)) {
        return true
      }
      current = current.parentElement
    }
    return false
  }

  const applyWxsProps = (
    node: RenderElement,
    component: AnyComponent,
    previous: Record<string, unknown> | undefined,
    values?: Record<string, unknown>,
  ): void => {
    const bindings = parseWxsProps(node.props)
    if (bindings.length === 0) return
    const element = component.getBackendElement() as unknown as HTMLElement | null
    const owner = element ? wxsOwnerElement(element) : rootElement
    const descriptor = wxsDescriptorFor(element, owner, node.id, node)
    const nextValues = values ?? node.props ?? {}
    for (const binding of bindings) {
      const nextValue = nextValues[binding.prop]
      const oldValue = previous?.[binding.prop]
      if (previous && Object.is(nextValue, oldValue)) continue
      try {
        wxsRuntime.invoke(
          binding.moduleId,
          binding.exportPath,
          [nextValue, oldValue, descriptor],
        )
      } catch {
        // A failed prop observer must not break the render tree.
      }
    }
    wxsPropSnapshots.set(node.id!, { ...nextValues })
  }

  const dispatchWxs = (
    binding: WxsHandlerBinding,
    node: RenderElement,
    element: HTMLElement,
    payload: Record<string, unknown>,
    stop: () => void,
  ): void => {
    const owner = wxsOwnerElement(element)
    const descriptor = wxsDescriptorFor(element, owner)
    payload.instance = descriptor
    let result: unknown
    try {
      result = wxsRuntime.invoke(binding.moduleId, binding.exportPath, [payload, descriptor])
    } catch {
      return
    }
    if (result === false || binding.catch) {
      stop()
      return
    }
    if (serviceEventDepth === 0 && hasServiceListenerInPath(element.parentElement, binding.name)) {
      const { instance: _instance, ...servicePayload } = payload
      emitServiceEvent({
        ...servicePayload,
        wxsHandled: true,
      } as unknown as GlassRenderEvent)
    }
  }

  const attachDynamicWxsEvents = (
    node: RenderElement,
    component: AnyComponent,
    bindings: WxsDynamicEventBinding[],
  ): void => {
    if (bindings.length === 0) return
    const element = component.getBackendElement() as unknown as HTMLElement | null
    if (!element) {
      pendingWxsEvents.set(node.id!, () => attachDynamicWxsEvents(node, component, bindings))
      return
    }
    const cleanups = eventCleanups.get(node.id!) ?? []
    const invoke = (
      binding: WxsDynamicEventBinding,
      payload: Record<string, unknown>,
      stop: () => void,
    ): void => {
      if (serviceEventDepth > 0) return
      const servicePayload = { ...payload }
      if (servicePayload.target && typeof servicePayload.target === 'object') {
        const { dataset: _targetDataset, ...target } = servicePayload.target as Record<string, unknown>
        servicePayload.target = target
      }
      if (servicePayload.currentTarget && typeof servicePayload.currentTarget === 'object') {
        const { dataset: _currentDataset, ...currentTarget } = servicePayload.currentTarget as Record<string, unknown>
        servicePayload.currentTarget = currentTarget
      }
      emitServiceEvent(servicePayload as GlassRenderEvent)
    }

    for (const binding of bindings) {
      const listener = (event: glassEasel.Event<unknown> & {
        touches?: unknown
        changedTouches?: unknown
        native?: Record<string, unknown>
      }): void => {
        const original = (event as unknown as { getOriginalEvent?: () => unknown })
          .getOriginalEvent?.()
        // A service-triggered custom event already ran its JS listeners; only
        // the WXS handler may run here.
        if (serviceEventDepth === 0) {
          // Only raw touch projections are de-duplicated by built-ins (canvas).
          // Synthesized tap/longpress legitimately carry the same native event.
          if (original && binding.name.startsWith('touch') && isHandledNativeEvent(original)) return
          if (!shouldForwardGlassEvent(binding.name, original)) return
        }
        const payload = buildRenderEventPayload(
          node,
          element,
          binding.name,
          event,
          original,
        ) as unknown as Record<string, unknown>
        if (payload.currentTarget && node.dataset) {
          const dataset = plainDataset(node.dataset)
          payload.currentTarget = {
            ...(payload.currentTarget as Record<string, unknown>),
            ...(dataset ? { dataset } : {}),
          }
        }
        const targetNode = payload.target && (payload.target as { viewId?: string }).viewId
          ? currentTree.get((payload.target as { viewId: string }).viewId)
          : undefined
        if (payload.target && targetNode?.type === 'element' && targetNode.dataset) {
          const dataset = plainDataset(targetNode.dataset)
          payload.target = {
            ...(payload.target as Record<string, unknown>),
            ...(dataset ? { dataset } : {}),
          }
        }
        invoke(binding, payload, () => {
          event.preventDefault()
          event.stopPropagation()
          // `catchtouchmove` scroll locking is handled by the node-level
          // non-passive guard; the delegated listener is passive.
          if (binding.name !== 'touchmove') {
            ;(original as { preventDefault?: () => void } | undefined)?.preventDefault?.()
          }
        })
      }
      component.addListener(binding.name, listener as never, {
        capture: binding.capture === true,
        final: binding.catch === true,
        mutated: binding.mutated === true,
      })
      cleanups.push(() => component.removeListener(binding.name, listener as never, {
        capture: binding.capture === true,
      }))
      if (binding.catch === true && binding.name === 'touchmove') {
        attachTouchMoveGuard(element, cleanups)
      }
    }
    if (cleanups.length > 0) eventCleanups.set(node.id!, cleanups)
  }

  const attachServiceWxsEvents = (
    node: RenderElement,
    component: AnyComponent,
    bindings: WxsHandlerBinding[],
  ): void => {
    if (bindings.length === 0) return
    const element = component.getBackendElement() as unknown as HTMLElement | null
    if (!element) {
      const previous = pendingWxsEvents.get(node.id!)
      pendingWxsEvents.set(node.id!, () => {
        previous?.()
        attachServiceWxsEvents(node, component, bindings)
      })
      return
    }
    const cleanups = eventCleanups.get(node.id!) ?? []
    for (const binding of bindings) {
      const listener = (event: glassEasel.Event<unknown> & {
        touches?: unknown
        changedTouches?: unknown
        native?: Record<string, unknown>
      }): void => {
        const original = (event as unknown as { getOriginalEvent?: () => unknown })
          .getOriginalEvent?.()
        if (serviceEventDepth === 0) {
          if (original && binding.name.startsWith('touch') && isHandledNativeEvent(original)) return
          if (!shouldForwardGlassEvent(binding.name, original)) return
        }
        const payload = buildRenderEventPayload(
          node,
          element,
          binding.name,
          event,
          original,
        ) as unknown as Record<string, unknown>
        if (payload.currentTarget && node.dataset) {
          const dataset = plainDataset(node.dataset)
          payload.currentTarget = {
            ...(payload.currentTarget as Record<string, unknown>),
            ...(dataset ? { dataset } : {}),
          }
        }
        const targetNode = payload.target && (payload.target as { viewId?: string }).viewId
          ? currentTree.get((payload.target as { viewId: string }).viewId)
          : undefined
        if (payload.target && targetNode?.type === 'element' && targetNode.dataset) {
          const dataset = plainDataset(targetNode.dataset)
          payload.target = {
            ...(payload.target as Record<string, unknown>),
            ...(dataset ? { dataset } : {}),
          }
        }
        dispatchWxs(binding, node, element, payload, () => {
          event.preventDefault()
          event.stopPropagation()
          if (binding.name !== 'touchmove') {
            ;(original as { preventDefault?: () => void } | undefined)?.preventDefault?.()
          }
        })
      }
      component.addListener(binding.name, listener as never, {
        capture: binding.capture === true,
        final: binding.catch === true,
        mutated: binding.mutated === true,
      })
      cleanups.push(() => component.removeListener(binding.name, listener as never, {
        capture: binding.capture === true,
      }))
      if (binding.catch === true && binding.name === 'touchmove') {
        attachTouchMoveGuard(element, cleanups)
      }
    }
    if (cleanups.length > 0) eventCleanups.set(node.id!, cleanups)
  }

  const flushPendingWxsEvents = (): void => {
    for (const [id, attach] of pendingWxsEvents) {
      const component = nodes.get(id)
      if (!component || glassEasel.TextNode.isTextNode(component)) continue
      if (!component.getBackendElement()) continue
      pendingWxsEvents.delete(id)
      attach()
    }
  }

  const flushAllWxsProps = (): void => {
    for (const [id, node] of currentTree) {
      if (node.type !== 'element' || parseWxsProps(node.props).length === 0) continue
      const serviceOwned = (node as ServiceOwnedRenderNode).serviceOwned === true
      if (node.component === true && !serviceOwned) continue
      const component = nodes.get(id)
      if (!component || glassEasel.TextNode.isTextNode(component)) continue
      const values = node.component === true
        ? {
            ...(node.props ?? {}),
            ...((component as unknown as { data?: Record<string, unknown> }).data ?? {}),
          }
        : undefined
      applyWxsProps(node, component, wxsPropSnapshots.get(id), values)
    }
  }

  type ServiceOwnedRenderNode = RenderElement & {
    serviceOwned?: boolean
    serviceShadowChildren?: RenderNode[]
    serviceWxsBindings?: WxsHandlerBinding[]
  }

  const attachNodeEvents = (
    node: RenderElement,
    component: AnyComponent,
  ): void => {
    const serviceWxsBindings = (node as ServiceOwnedRenderNode).serviceWxsBindings
    const serviceWxsNames = new Set(serviceWxsBindings?.map((binding) => binding.name) ?? [])
    const dynamicBindings = parseWxsDynamicEvents(node.props)
      .filter((binding) => !serviceWxsNames.has(binding.name))
    const dynamicWxsNames = new Set([
      ...dynamicBindings.map((binding) => binding.name),
      ...(serviceWxsBindings?.map((binding) => binding.name) ?? []),
    ])
    attachEvents(node, component, dynamicWxsNames)
    attachDynamicWxsEvents(node, component, dynamicBindings)
    if (serviceWxsBindings && serviceWxsBindings.length > 0) {
      attachServiceWxsEvents(node, component, serviceWxsBindings)
    }
    if (node.props?.[TINY_ENGINE_NAMING.catchTouchMoveAttribute]) {
      const attachGuard = (): void => {
        const element = component.getBackendElement() as unknown as HTMLElement | null
        if (!element) {
          const previous = pendingWxsEvents.get(node.id!)
          pendingWxsEvents.set(node.id!, () => {
            previous?.()
            attachGuard()
          })
          return
        }
        const cleanups = eventCleanups.get(node.id!) ?? []
        attachTouchMoveGuard(element, cleanups)
        if (cleanups.length > 0) eventCleanups.set(node.id!, cleanups)
      }
      attachGuard()
    }
  }

  const rebindNodeEvents = (
    node: RenderElement,
    component: AnyComponent,
  ): void => {
    const id = node.id!
    for (const cleanup of eventCleanups.get(id) ?? []) cleanup()
    eventCleanups.delete(id)
    pendingWxsEvents.delete(id)
    attachNodeEvents(node, component)
  }

  const createElement = (
    node: RenderElement,
    owner: AnyComponent,
    inheritedExternal?: Record<string, string[]>,
    creationShadow?: ShadowLike,
  ): AnyComponent => {
    ensureNodeId(node)
    const builtin = builtinTags.has(node.tag)
    const serviceOwned = (node as ServiceOwnedRenderNode).serviceOwned === true
    const definition = builtin
      ? definitions[node.tag]
      : componentDefinition(node.tag, node.componentPath, serviceOwned)
    if (!definition) throw new Error(`no render definition for tag: ${node.tag}`)
    // The definition carries the `tiny-` host prefix (`hostNodeTagName` ends
    // with `*`), so both built-in and user components are created from their
    // WXML tag and glass derives the backend element name.
    const shadowRoot = (creationShadow ?? lightShadow(owner)) as unknown as {
      createComponentByDef: (
        tagName: string,
        componentDef: glassEasel.GeneralComponentDefinition,
      ) => AnyComponent
    }
    const component = shadowRoot.createComponentByDef(
      node.tag,
      definition,
    )
    if (node.componentPath) componentPathByComponent.set(component, node.componentPath)
    if (node.slot) {
      ;(component as unknown as { slot: string }).slot = node.slot
    }
    if (!builtin && node.componentPath) {
      // Project only the declared properties: a custom component's props are
      // attributes on the wire, but form/label consumers read `this.data`.
      const declared = componentDefinitions.get(node.componentPath)?.properties
      if (declared) {
        const projected: Record<string, unknown> = {}
        for (const [name, value] of Object.entries(glassProps(node.props))) {
          if (Object.hasOwn(declared, name)) projected[name] = value
        }
        if (Object.keys(projected).length > 0) component.setData(projected as never)
      }
    }
    // External class values come from the parent; glass resolves them inside
    // the component's own template, so hand them to the instance.
    if (node.externalClasses) {
      const target = component as unknown as {
        setExternalClass?: (name: string, value: string) => void
      }
      for (const [name, values] of Object.entries(node.externalClasses)) {
        if (values && values.length > 0) target.setExternalClass?.(name, values.join(' '))
      }
    }
    ;(component as unknown as { __tinyNodeId?: string }).__tinyNodeId = node.id!
    nodes.set(node.id!, component)
    idByComponent.set(component, node.id!)
    currentTree.set(node.id!, node)
    // A structural patch can recreate a component after the initial flow; the
    // stored patch is the only source of its service-side data.
    const storedData = componentData[node.id!]
    if (storedData) {
      ;(component as unknown as { setData?: (next: Record<string, unknown>) => void })
        .setData?.(storedData)
    }
    attachNodeEvents(node, component)
    const external = node.externalClasses ?? inheritedExternal
    externalByNode.set(node.id!, external)
    if (builtin) {
      const props = node.props ?? {}
      ;(component as unknown as { _resolveHoverClasses?: (names: string[]) => string[] })
        ._resolveHoverClasses = (names) => (
          expandScopedClasses(names, node.scopes, node.scopeChain, external, pageScopes)
        )
      for (const name of ['placeholder-class', 'hover-class']) {
        const value = props[name]
        if (value !== undefined && typeof (component as unknown as { setExternalClass?: unknown }).setExternalClass === 'function') {
          const classes = String(value).split(/\s+/).filter(Boolean)
          const scoped = expandScopedClasses(classes, node.scopes, node.scopeChain, external, pageScopes)
          ;(component as unknown as { setExternalClass: (name: string, value: string) => void })
            .setExternalClass(name, scoped.join(' '))
        }
      }
      component.setData(glassProps(props) as never)
    }
    applyHostProps(component, node.props)
    component.getBackendElement()?.setAttribute?.(TINY_ENGINE_NAMING.nodeIdAttribute, node.id)
    queueElementClass(node, component, external)
    const childOwner = component
    for (const child of node.children ?? []) {
      appendChild(component, child.type === 'text'
        ? createText(child, childOwner)
        : createElement(child, childOwner, external))
    }
    const shadowChildren = (node as ServiceOwnedRenderNode).serviceShadowChildren
    if (shadowChildren && shadowChildren.length > 0) {
      const shadow = component.shadowRoot as unknown as ShadowLike & {
        appendChild: (child: unknown) => void
      }
      for (const child of shadowChildren) {
        const childNode = child.type === 'text'
          ? createText(child, component, shadow)
          : createElement(child, component, external, shadow)
        shadow.appendChild(childNode)
      }
    }
    return component
  }

  const rootId = { value: '' }

  const ownerFor = (parentId: string): { owner: AnyComponent; shadow: any } | null => {
    if (parentId === rootId.value) {
      return {
        owner: root,
        shadow: root.shadowRoot as unknown as { insertBefore: (child: unknown, ref: unknown) => void },
      }
    }
    const parent = nodes.get(parentId)
    if (!parent || glassEasel.TextNode.isTextNode(parent)) return null
    return { owner: parent, shadow: null }
  }

  const collectIds = (node: RenderNode): string[] => {
    const id = node.id ?? ''
    if (node.type === 'text') return [id]
    return [id, ...(node.children ?? []).flatMap(collectIds)]
  }

  const dropNode = (node: RenderNode): void => {
    for (const id of collectIds(node)) {
      for (const cleanup of eventCleanups.get(id) ?? []) cleanup()
      eventCleanups.delete(id)
      nodes.delete(id)
      currentTree.delete(id)
      externalByNode.delete(id)
      pendingClasses.delete(id)
      pendingWxsEvents.delete(id)
      wxsPropSnapshots.delete(id)
    }
  }

  const destroyComponent = (node: unknown): void => {
    if (!node) return
    ;(node as { destroy?: () => void }).destroy?.()
  }

  const insertNode = (parentId: string, index: number, node: RenderNode): void => {
    const target = ownerFor(parentId)
    if (!target) return
    const parentSnapshot = currentTree.get(parentId)
    if (parentSnapshot?.type === 'element') {
      parentSnapshot.children ??= []
      parentSnapshot.children.splice(index, 0, node)
    }
    const inheritedExternal = externalByNode.get(parentId)
    const child = node.type === 'text'
      ? createText(node, target.owner)
      : createElement(node, target.owner, inheritedExternal)
    if (target.shadow) {
      const ref = (root.shadowRoot as unknown as { childNodes: ArrayLike<unknown> }).childNodes[index] ?? null
      target.shadow.insertBefore(child, ref)
    } else {
      const parent = target.owner
      parent.insertBefore(child as never, parent.childNodes[index] ?? null)
    }
  }

  // Root children live in the page component's shadow root; component nodes
  // keep their children on the light tree.
  const parentChildren = (parentId: string): {
    childNodes: ArrayLike<unknown>
    removeChild: (child: unknown) => void
    insertBefore: (child: unknown, ref: unknown) => void
  } | null => {
    if (parentId === rootId.value) {
      return root.shadowRoot as unknown as {
        childNodes: ArrayLike<unknown>
        removeChild: (child: unknown) => void
        insertBefore: (child: unknown, ref: unknown) => void
      }
    }
    const parent = nodes.get(parentId)
    if (!parent || glassEasel.TextNode.isTextNode(parent)) return null
    return parent as unknown as {
      childNodes: ArrayLike<unknown>
      removeChild: (child: unknown) => void
      insertBefore: (child: unknown, ref: unknown) => void
    }
  }

  const removeNode = (parentId: string, index: number, count: number): void => {
    const parent = parentChildren(parentId)
    if (!parent) return
    const parentSnapshot = currentTree.get(parentId)
    if (parentSnapshot?.type === 'element') parentSnapshot.children?.splice(index, count)
    for (let offset = 0; offset < count; offset += 1) {
      const child = parent.childNodes[index]
      if (!child) break
      parent.removeChild(child)
      for (const [id, value] of nodes) {
        if (value === child) {
          const snapshot = currentTree.get(id)
          if (snapshot) dropNode(snapshot)
          destroyComponent(child)
        }
      }
    }
  }

  const reorderNode = (parentId: string, moves: Array<{ from: number; to: number }>): void => {
    const parent = parentChildren(parentId)
    if (!parent) return
    const parentSnapshot = currentTree.get(parentId)
    for (const move of moves) {
      const children = parentSnapshot?.type === 'element' ? parentSnapshot.children : undefined
      if (!children || move.from < 0 || move.from >= children.length) continue
      const [child] = children.splice(move.from, 1)
      if (child) children.splice(move.to, 0, child)
    }
    for (const move of moves) {
      const child = parent.childNodes[move.from]
      if (!child) continue
      parent.removeChild(child)
      parent.insertBefore(child, parent.childNodes[move.to] ?? null)
    }
  }

  const replaceNode = (id: string, node: RenderNode): void => {
    const previous = nodes.get(id)
    const snapshot = currentTree.get(id)
    if (!previous || !snapshot) return
    for (const [parentId, parentNode] of currentTree) {
      if (parentNode.type !== 'element') continue
      const index = parentNode.children?.indexOf(snapshot) ?? -1
      if (index >= 0) {
        parentNode.children![index] = node
        void parentId
        break
      }
    }
    if (snapshot.type === 'element' && node.type === 'element' && id === rootId.value) {
      nodes.set(id, root)
      currentTree.set(id, node)
      return
    }
    const parent = (previous as unknown as { parentNode?: AnyComponent }).parentNode
    if (!parent) return
    const owner = parent
    const parentId = idByComponent.get(parent as unknown as object)
    const child = node.type === 'text'
      ? createText(node, owner)
      : createElement(node, owner, parentId ? externalByNode.get(parentId) : undefined)
    parent.replaceChild(child as never, previous as never)
    dropNode(snapshot)
    nodes.set(id, node.type === 'text' ? child as never : child)
    currentTree.set(id, node)
    if (snapshot.type === 'element' && node.type !== 'element') destroyComponent(previous)
  }

  const updateProps = (
    node: RenderElement,
    changedProps?: Record<string, unknown>,
    removedProps?: string[],
  ): void => {
    const component = nodes.get(node.id ?? '')
    if (!component) return
    if (glassEasel.TextNode.isTextNode(component)) return
    const effectiveProps = changedProps ?? node.props ?? {}
    const hostProps = { ...effectiveProps }
    delete hostProps.class
    delete hostProps.style
    delete hostProps.id
    if (builtinTags.has(node.tag)) {
      const patch = glassProps(effectiveProps)
      if (Object.keys(patch).length > 0) component.setData(patch as never)
    } else {
      // Custom component properties are instance data, not only host
      // attributes. WeChat runs property observers before the template update;
      // without this write, `value="{{ parent.result }}"` reaches the DOM but
      // never the component's data/observers.
      const path = node.componentPath ?? componentPathByComponent.get(component)
      const declared = path ? componentDefinitions.get(path)?.properties : undefined
      if (declared) {
        const projected: Record<string, unknown> = {}
        for (const [name, value] of Object.entries(glassProps(effectiveProps))) {
          if (Object.hasOwn(declared, name)) projected[name] = value
        }
        if (Object.keys(projected).length > 0) component.setData(projected as never)
      }
      const element = component.getBackendElement() as unknown as {
        setAttribute?: (name: string, value: string) => void
      } | null
      for (const [name, value] of Object.entries(hostProps)) {
        element?.setAttribute?.(name, String(value ?? ''))
      }
    }
    if (Object.keys(effectiveProps).length > 0) applyHostProps(component, effectiveProps)
    if (removedProps?.includes('id')) {
      ;(component as unknown as { id?: string }).id = ''
      ;(component.getBackendElement() as unknown as { removeAttribute?: (name: string) => void } | null)
        ?.removeAttribute?.('id')
    }
    const external = node.externalClasses ?? externalByNode.get(node.id!)
    externalByNode.set(node.id!, external)
    if (builtinTags.has(node.tag)) {
      ;(component as unknown as { _resolveHoverClasses?: (names: string[]) => string[] })
        ._resolveHoverClasses = (names) => (
          expandScopedClasses(names, node.scopes, node.scopeChain, external, pageScopes)
        )
      for (const name of ['placeholder-class', 'hover-class']) {
        if (!changedProps || Object.hasOwn(changedProps, name)) {
          const value = effectiveProps[name]
          if (value !== undefined && typeof (component as unknown as { setExternalClass?: unknown }).setExternalClass === 'function') {
            const classes = String(value).split(/\s+/).filter(Boolean)
            const scoped = expandScopedClasses(classes, node.scopes, node.scopeChain, external, pageScopes)
            ;(component as unknown as { setExternalClass: (name: string, value: string) => void })
              .setExternalClass(name, scoped.join(' '))
          }
        }
      }
    }
    if (!changedProps || Object.hasOwn(changedProps, 'class') || removedProps?.includes('class')) {
      queueElementClass(node, component, external)
    }
    const wxsValues = node.component === true
      ? {
          ...(node.props ?? {}),
          ...((component as unknown as { data?: Record<string, unknown> }).data ?? {}),
        }
      : undefined
    applyWxsProps(node, component, wxsPropSnapshots.get(node.id!), wxsValues)
  }

  const emitPageReRender = (): void => {
    // WeChat dispatches `pageReRender` after a page re-render; root-portal and
    // built-in views listen to it to re-evaluate relocated content.
    if (typeof document === 'undefined' || typeof CustomEvent === 'undefined') return
    document.dispatchEvent(new CustomEvent('pageReRender'))
  }

  const applyPatches = (patches: RenderPatch[]): void => {
    for (const patch of patches) {
      if (patch.type === 'text') {
        const id = resolveTargetId(patch.target)
        const node = id ? nodes.get(id) : undefined
        if (id && node && glassEasel.TextNode.isTextNode(node)) node.textContent = patch.text
      } else if (patch.type === 'props') {
        const id = resolveTargetId(patch.target)
        const node = id ? nodes.get(id) : undefined
        if (id && node && node instanceof glassEasel.Element) {
          const current = currentTree.get(id)
          if (current?.type === 'element') {
            const next: RenderElement = {
              ...current,
              props: { ...(current.props ?? {}), ...patch.props },
            }
            for (const name of patch.removed ?? []) delete next.props?.[name]
            currentTree.set(id, next)
            updateProps(next, patch.props, patch.removed)
          }
        }
      } else if (patch.type === 'insert') {
        const parentId = resolveTargetId(patch.parent)
        if (parentId) insertNode(parentId, patch.index, patch.node)
      } else if (patch.type === 'remove') {
        const parentId = resolveTargetId(patch.parent)
        if (parentId) removeNode(parentId, patch.index, patch.count)
      } else if (patch.type === 'reorder') {
        const parentId = resolveTargetId(patch.parent)
        if (parentId) reorderNode(parentId, patch.moves)
      } else if (patch.type === 'replace') {
        const id = resolveTargetId(patch.target)
        if (id) replaceNode(id, patch.node)
      } else if (patch.type === 'component-instances') {
        const id = resolveTargetId(patch.target)
        const current = id ? currentTree.get(id) : undefined
        if (id && current?.type === 'element') {
          currentTree.set(id, {
            ...current,
            componentInstances: [...patch.instances],
          })
        }
      }
    }
    flushPendingAnimations()
    replayReplacedAnimations()
    flushPendingClasses()
    flushPendingWxsEvents()
    flushAllWxsProps()
    // The flow carries the initial component data before any node exists, so
    // push it into the freshly created instances now, and again after glass has
    // finished the first render pass (a component initializes its data during
    // attach, which would otherwise overwrite an earlier patch).
    applyComponentDataToNodes(componentData)
    queueMicrotask(() => {
      applyComponentDataToNodes(componentData)
    })
    emitPageReRender()
  }

  // `this.animate` runs on the render side: the service resolved the selector
  // and normalized the keyframes, the DOM owns playback. A page may animate in
  // `onLoad`, before its first snapshot is mounted, so unresolved nodes are
  // parked and retried after the next mount/patch.
  const animationsByElement = new WeakMap<Element, Animation[]>()
  const scrollAnimationCleanups = new Map<Element, () => void>()
  const pendingAnimations = new Map<string, RenderAnimationRequest>()
  const activeAnimationRequests = new Map<string, RenderAnimationRequest>()
  const animatedElementById = new Map<string, Element>()
  const PENDING_ANIMATION_LIMIT = 64
  const PENDING_ANIMATION_RETRY_LIMIT = 120
  let pendingAnimationRetryTimer: ReturnType<typeof setTimeout> | null = null
  let pendingAnimationRetryCount = 0

  const matchesQueryToken = (element: Element, token: string): boolean => {
    const match = /^([A-Za-z_][\w-]*)?(#[\w-]+)?((?:\.[\w-]+)*)$/.exec(token)
    if (!match) return false
    const [, tag, id, classes] = match
    const elementTag = element.tagName.toLowerCase()
    if (tag && elementTag !== tag && elementTag !== `${TINY_ENGINE_NAMING.hostTagPrefix}${tag}`) return false
    if (id && element.id !== id.slice(1)) return false
    if (classes) {
      const own = new Set((element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean))
      for (const className of classes.split('.').filter(Boolean)) {
        const hit = [...own].some((name) => name === className || name.endsWith(`--${className}`))
        if (!hit) return false
      }
    }
    return Boolean(tag || id || classes)
  }

  const matchesQuerySelector = (element: Element, selector: string): boolean => {
    const parts = selector.trim().split(/\s+/).filter(Boolean)
    if (parts.length === 0) return false
    if (!matchesQueryToken(element, parts[parts.length - 1]!)) return false
    let ancestor = element.parentElement
    for (let index = parts.length - 2; index >= 0; index -= 1) {
      while (ancestor && !matchesQueryToken(ancestor, parts[index]!)) ancestor = ancestor.parentElement
      if (!ancestor) return false
      ancestor = ancestor.parentElement
    }
    return true
  }

  /** Depth-first, pre-order traversal (the same order the logic tree uses). */
  const queryScopedElements = (scope: Element, selector: string, all: boolean): Element[] => {
    const results: Element[] = []
    const walk = (element: Element): boolean => {
      const children = element.children
      for (let index = 0; index < children.length; index += 1) {
        const child = children[index]!
        if (matchesQuerySelector(child, selector)) {
          results.push(child)
          if (!all) return true
        }
        if (walk(child)) return true
      }
      return false
    }
    walk(scope)
    return results
  }

  const elementForViewId = (viewId: string): Element | null => {
    if (typeof rootElement?.querySelector !== 'function') return null
    return rootElement.querySelector(`[${TINY_ENGINE_NAMING.nodeIdAttribute}="${viewId}"]`)
  }

  /** Resolve a component-scoped locator to its snapshot node. */
  const findLocatorNode = (target: string): RenderNode | undefined => {
    const locator = parseLocator(target)
    if (!locator) return undefined
    let node: RenderNode | undefined = currentTree.get(locator.owner)
    for (const index of locator.path) {
      if (!node || node.type !== 'element') return undefined
      node = (node.children ?? [])[index]
      if (!node) return undefined
    }
    return node
  }

  /**
   * Resolve a patch target: a shared id (components / page root) or a
   * component-scoped locator (`owner#index.path`) for elements and text.
   */
  const resolveTargetId = (target: string): string | null => {
    if (!isLocator(target)) return nodes.has(target) ? target : null
    return findLocatorNode(target)?.id ?? null
  }

  /** Resolve a component-scoped locator to its backend element. */
  const elementForLocator = (locator: string): Element | null => {
    const node = findLocatorNode(locator)
    const component = node?.id ? nodes.get(node.id) : undefined
    return (component?.getBackendElement?.() as Element | null) ?? null
  }

  /** Resolve an id-or-locator to the element the render tree owns. */
  const elementForTarget = (target: string): Element | null => (
    isLocator(target) ? elementForLocator(target) : elementForViewId(target)
  )

  const findScrollContainer = (host: Element): HTMLElement | null => {
    const isScrollable = (candidate: Element): boolean => {
      const view = candidate.ownerDocument.defaultView
      if (!view) return false
      const style = view.getComputedStyle(candidate)
      return /(auto|scroll)/.test(`${style.overflowX} ${style.overflowY}`)
    }
    if (isScrollable(host)) return host as HTMLElement
    for (const candidate of Array.from(host.querySelectorAll('*'))) {
      if (isScrollable(candidate)) return candidate as HTMLElement
    }
    return host as HTMLElement
  }

  const stopScrollAnimation = (element: Element): void => {
    scrollAnimationCleanups.get(element)?.()
    scrollAnimationCleanups.delete(element)
  }

  const playOn = (element: Element, request: RenderAnimationRequest): void => {
    const animate = (element as Element & {
      animate?: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => Animation
    }).animate
    if (typeof animate !== 'function') return
    for (const running of animationsByElement.get(element) ?? []) running.cancel()
    stopScrollAnimation(element)
    if (request.scroll) {
      const sourceHost = (
        request.scroll.sourceViewId
          ? elementForTarget(request.scroll.sourceViewId)
          : null
      )
        ?? scopedElement(request.scroll.sourceScopeId, request.scroll.sourceSelector)
      const source = sourceHost ? findScrollContainer(sourceHost) : null
      if (source) {
        const timeRange = request.scroll.timeRange ?? request.duration
        const animation = animate.call(element, request.keyframes as Keyframe[], {
          duration: timeRange,
          ...(request.easing !== undefined ? { easing: request.easing } : {}),
          iterations: 1,
          fill: request.fill ?? 'both',
        })
        animation.pause()
        const update = () => {
          const horizontal = source.scrollWidth > source.clientWidth + 1
          const offset = horizontal ? source.scrollLeft : source.scrollTop
          const span = request.scroll!.endOffset - request.scroll!.startOffset
          const progress = span > 0
            ? Math.min(1, Math.max(0, (offset - request.scroll!.startOffset) / span))
            : 1
          animation.currentTime = progress * timeRange
        }
        update()
        source.addEventListener('scroll', update, { passive: true })
        scrollAnimationCleanups.set(element, () => {
          source.removeEventListener('scroll', update)
          animation.cancel()
        })
        animationsByElement.set(element, [animation])
        return
      }
    }
    const animation = animate.call(element, request.keyframes as Keyframe[], {
      duration: request.duration,
      ...(request.delay !== undefined ? { delay: request.delay } : {}),
      ...(request.easing !== undefined ? { easing: request.easing } : {}),
      ...(request.iterations !== undefined ? { iterations: request.iterations } : {}),
      fill: request.fill ?? 'both',
    })
    animationsByElement.set(element, [animation])
  }

  const flushPendingAnimations = (): void => {
    if (pendingAnimations.size === 0) return
    for (const [viewId, request] of [...pendingAnimations]) {
      const element = elementForTarget(viewId)
        ?? scopedElement(request.scopeId, request.selector)
      if (!element) continue
      pendingAnimations.delete(viewId)
      animatedElementById.set(viewId, element)
      playOn(element, request)
    }
    if (pendingAnimations.size > 0) schedulePendingAnimationRetry()
  }

  const stopPendingAnimationRetry = (): void => {
    if (pendingAnimationRetryTimer !== null) clearTimeout(pendingAnimationRetryTimer)
    pendingAnimationRetryTimer = null
    pendingAnimationRetryCount = 0
  }

  const schedulePendingAnimationRetry = (): void => {
    if (
      pendingAnimations.size === 0
      || pendingAnimationRetryTimer !== null
      || pendingAnimationRetryCount >= PENDING_ANIMATION_RETRY_LIMIT
    ) return
    pendingAnimationRetryCount += 1
    pendingAnimationRetryTimer = setTimeout(() => {
      pendingAnimationRetryTimer = null
      flushPendingAnimations()
    }, 16)
  }

  const replayReplacedAnimations = (): void => {
    for (const [viewId, request] of activeAnimationRequests) {
      const element = elementForTarget(viewId)
        ?? scopedElement(request.scopeId, request.selector)
      if (!element) continue
      const previous = animatedElementById.get(viewId)
      if (previous === element) continue
      if (previous) {
        stopScrollAnimation(previous)
        for (const animation of animationsByElement.get(previous) ?? []) animation.cancel()
      }
      animatedElementById.set(viewId, element)
      playOn(element, request)
    }
  }

  const scopedElement = (scopeId: string | undefined, selector: string | undefined): Element | null => {
    if (!selector || !rootElement) return null
    const scope = scopeId ? elementForTarget(scopeId) ?? rootElement : rootElement
    return scope.querySelector(selector)
  }

  const playAnimation = (request: RenderAnimationRequest): void => {
    for (const viewId of request.viewIds) {
      activeAnimationRequests.set(viewId, request)
      const element = elementForTarget(viewId)
        ?? scopedElement(request.scopeId, request.selector)
      if (element) {
        animatedElementById.set(viewId, element)
        playOn(element, request)
        continue
      }
      animatedElementById.delete(viewId)
      if (!pendingAnimations.has(viewId) && pendingAnimations.size >= PENDING_ANIMATION_LIMIT) {
        const oldest = pendingAnimations.keys().next().value
        if (oldest !== undefined) pendingAnimations.delete(oldest)
      }
      pendingAnimations.set(viewId, request)
      pendingAnimationRetryCount = 0
      schedulePendingAnimationRetry()
    }
  }

  const clearAnimation = (request: RenderClearAnimationRequest): void => {
    for (const viewId of request.viewIds) {
      pendingAnimations.delete(viewId)
      activeAnimationRequests.delete(viewId)
      animatedElementById.delete(viewId)
      const element = elementForTarget(viewId)
        ?? scopedElement(request.scopeId, request.selector)
      if (!element) continue
      for (const animation of animationsByElement.get(element) ?? []) animation.cancel()
      animationsByElement.delete(element)
      stopScrollAnimation(element)
    }
    if (pendingAnimations.size === 0) stopPendingAnimationRetry()
  }

  const clearTabBar = (): void => {
    for (const id of tabBarNodeIds) {
      for (const cleanup of eventCleanups.get(id) ?? []) cleanup()
      eventCleanups.delete(id)
      nodes.delete(id)
      currentTree.delete(id)
    }
    tabBarNodeIds.clear()
    ;(tabBarRoot as unknown as { destroy?: () => void } | undefined)?.destroy?.()
    tabBarRoot = undefined
    tabBarRootElement = null
    tabBarRootId = ''
    tabFrameRootId = ''
    tabFramePageId = ''
    tabFramePagePath = ''
    serviceTabBarRequest = undefined
    tabBarContainer?.remove()
    tabBarContainer = null
  }

  let serviceNodeTree: NodeOperationMirror | undefined
  let servicePageRootId = ''
  let servicePageId = ''
  let servicePagePath = ''
  let serviceTabBarRequest: ServicePageMount | undefined

  const nodeOperationProps = (node: MirrorNode): Record<string, unknown> => {
    const props: Record<string, unknown> = { ...node.attributes }
    if (node.domId) props.id = node.domId
    if (node.classes.length > 0) props.class = node.classes.join(' ')
    if (node.styleText) props.style = node.styleText
    return props
  }

  const nodeOperationExternalClasses = (
    node: MirrorNode,
  ): Record<string, string[]> | undefined => {
    const result: Record<string, string[]> = {}
    for (const [name, targets] of Object.entries(node.classAliases)) {
      if (targets.length > 0) result[name] = [...targets]
    }
    return Object.keys(result).length > 0 ? result : undefined
  }

  const nodeOperationEvents = (node: MirrorNode): NonNullable<RenderElement['events']> => {
    const bindings = new Map<
      string,
      { name: string; capture?: boolean; catch?: boolean; mutated?: boolean }
    >()
    for (const listener of node.listeners) {
      const key = `${listener.event}\0${listener.capture ? 'capture' : 'bubble'}`
      const binding = bindings.get(key) ?? {
        name: listener.event,
        ...(listener.capture ? { capture: true } : {}),
      }
      if (listener.mutLevel === 2) binding.catch = true
      else if (listener.mutLevel === 1) binding.mutated = true
      bindings.set(key, binding)
    }
    return [...bindings.values()]
  }

  const nodeOperationWxsBindings = (node: MirrorNode): WxsHandlerBinding[] => {
    const seen = new Set<string>()
    const result: WxsHandlerBinding[] = []
    for (const binding of node.wxsBindings) {
      const key = [
        binding.event,
        binding.moduleId,
        binding.exportPath.join('.'),
        binding.catch,
        binding.capture,
        binding.mutated,
      ].join('\0')
      if (seen.has(key)) continue
      seen.add(key)
      result.push({
        name: binding.event,
        moduleId: binding.moduleId,
        exportPath: [...binding.exportPath],
        ...(binding.catch ? { catch: true } : {}),
        ...(binding.capture ? { capture: true } : {}),
        ...(binding.mutated ? { mutated: true } : {}),
      })
    }
    return result
  }

  /**
   * First service-tree slice: project elements/text that the service already
   * evaluated into the existing host renderer. Built-in components still use
   * their own host templates; user components become template-less shells
   * whose shadow children are supplied by the service tree.
   */
  const nodeOperationRenderChildren = (
    nodes: MirrorNode[],
    slotContent?: MirrorNode[],
  ): RenderNode[] => {
    const result: RenderNode[] = []
    for (const child of nodes) {
      if (child.kind === 'virtual') {
        if (child.tag === 'slot') {
          const slotName = child.slotName ?? ''
          const matched = slotContent?.filter(
            (candidate) => (candidate.slot || '') === slotName,
          ) ?? []
          result.push(...nodeOperationRenderChildren(
            matched.length > 0 ? matched : child.children,
          ))
        } else {
          result.push(...nodeOperationRenderChildren(child.children, slotContent))
        }
        continue
      }
      if (child.kind === 'fragment') {
        result.push(...nodeOperationRenderChildren(child.children, slotContent))
        continue
      }
      const converted = nodeOperationRenderNode(child, slotContent)
      if (converted) result.push(converted)
    }
    return result
  }

  const nodeOperationRenderNode = (
    node: MirrorNode,
    slotContent?: MirrorNode[],
  ): RenderNode | null => {
    if (node.kind === 'text') {
      return { type: 'text', id: node.id, text: node.text }
    }
    if (node.kind === 'component') {
      const shadowChildren = nodeOperationRenderChildren(
        node.shadowRoot?.children ?? [],
        node.children,
      )
      const events = nodeOperationEvents(node)
      const wxsBindings = nodeOperationWxsBindings(node)
      const externalClasses = nodeOperationExternalClasses(node)
      const result: ServiceOwnedRenderNode = {
        type: 'element',
        id: node.id,
        tag: node.tag,
        component: true,
        componentPath: node.componentPath,
        props: nodeOperationProps(node),
        ...(events.length > 0 ? { events } : {}),
        ...(wxsBindings.length > 0 ? { serviceWxsBindings: wxsBindings } : {}),
        ...(externalClasses ? { externalClasses } : {}),
        serviceOwned: true,
        ...(node.dataset && Object.keys(node.dataset).length > 0
          ? { dataset: { ...node.dataset } }
          : {}),
        ...(node.scopes.length > 0 ? { scopes: [...node.scopes] } : {}),
        ...(node.scopeChain.length > 0 ? { scopeChain: [...node.scopeChain] } : {}),
        ...(node.slot ? { slot: node.slot } : {}),
        ...(shadowChildren.length > 0 ? { serviceShadowChildren: shadowChildren } : {}),
      }
      return result
    }
    if (node.kind !== 'element') {
      throw new Error(`service node tree does not support ${node.kind} nodes yet`)
    }
    const children = nodeOperationRenderChildren(node.children, slotContent)
    const events = nodeOperationEvents(node)
    const wxsBindings = nodeOperationWxsBindings(node)
    const externalClasses = nodeOperationExternalClasses(node)
    const result: ServiceOwnedRenderNode = {
      type: 'element',
      id: node.id,
      tag: node.tag,
      props: nodeOperationProps(node),
      serviceOwned: true,
      ...(events.length > 0 ? { events } : {}),
      ...(wxsBindings.length > 0 ? { serviceWxsBindings: wxsBindings } : {}),
      ...(externalClasses ? { externalClasses } : {}),
      ...(node.dataset && Object.keys(node.dataset).length > 0
        ? { dataset: { ...node.dataset } }
        : {}),
      ...(node.scopes.length > 0 ? { scopes: [...node.scopes] } : {}),
      ...(node.scopeChain.length > 0 ? { scopeChain: [...node.scopeChain] } : {}),
      ...(node.slot ? { slot: node.slot } : {}),
      ...(children.length > 0 ? { children } : {}),
    }
    return result
  }

  const servicePageRenderNode = (): RenderNode | null => {
    if (!serviceNodeTree || !servicePageRootId) return null
    const pageRoot = serviceNodeTree.nodes.get(servicePageRootId)
    if (!pageRoot || pageRoot.kind !== 'component') return null
    const children = nodeOperationRenderChildren(
      pageRoot.shadowRoot?.children ?? [],
      pageRoot.children,
    )
    const rootNode: ServiceOwnedRenderNode = {
      type: 'element',
      id: pageRoot.id,
      tag: TINY_ENGINE_NAMING.pageTag,
      props: nodeOperationProps(pageRoot),
      serviceOwned: true,
      ...(pageRoot.dataset && Object.keys(pageRoot.dataset).length > 0
        ? { dataset: { ...pageRoot.dataset } }
        : {}),
      ...(pageRoot.scopes.length > 0 ? { scopes: [...pageRoot.scopes] } : {}),
      ...(pageRoot.scopeChain.length > 0 ? { scopeChain: [...pageRoot.scopeChain] } : {}),
      ...(children.length > 0 ? { children } : {}),
    }
    return rootNode
  }

  const INCREMENTAL_NODE_OPERATIONS = new Set([
    'setText',
    'setAttribute',
    'removeAttribute',
    'setStyle',
    'addClass',
    'removeClass',
    'setClassAlias',
    'setDataset',
    'setId',
    'setListenerStats',
    'addWxsBinding',
    'removeWxsBinding',
  ])

  /**
   * Common data updates (text, props, classes, style, dataset) change the
   * existing glass nodes in place. Structural operations still take the
   * whole-tree projection path until the incremental structural linker lands.
   */
  const applyIncrementalNodeOperations = (operations: NodeOperation[]): boolean => {
    if (!serviceNodeTree) return false
    if (!operations.every((operation) => INCREMENTAL_NODE_OPERATIONS.has(operation.op))) {
      return false
    }
    const ids = new Set<string>()
    const listenerIds = new Set<string>()
    const aliasIds = new Set<string>()
    const touchedPropsById = new Map<string, Set<string>>()
    const touchProp = (id: string, name: string): void => {
      let touched = touchedPropsById.get(id)
      if (!touched) {
        touched = new Set()
        touchedPropsById.set(id, touched)
      }
      touched.add(name)
    }
    for (const operation of operations) {
      if (!('id' in operation)) return false
      ids.add(operation.id)
      if (operation.op === 'setClassAlias') aliasIds.add(operation.id)
      if (operation.op === 'setAttribute') touchProp(operation.id, operation.name)
      else if (operation.op === 'setStyle') touchProp(operation.id, 'style')
      else if (operation.op === 'addClass' || operation.op === 'removeClass') {
        touchProp(operation.id, 'class')
      } else if (operation.op === 'setId') touchProp(operation.id, 'id')
      if (
        operation.op === 'setListenerStats'
        || operation.op === 'addWxsBinding'
        || operation.op === 'removeWxsBinding'
        || ((operation.op === 'setAttribute' || operation.op === 'removeAttribute')
          && (operation.name === WXS_DYNAMIC_PROP
            || operation.name === TINY_ENGINE_NAMING.catchTouchMoveAttribute))
      ) {
        listenerIds.add(operation.id)
      }
    }
    const patches: RenderPatch[] = []
    const removedById = new Map<string, string[]>()
    for (const id of ids) {
      const mirrorNode = serviceNodeTree.nodes.get(id)
      if (!mirrorNode) return false
      if (mirrorNode.kind === 'text') {
        patches.push({ type: 'text', target: id, text: mirrorNode.text })
        continue
      }
      if (mirrorNode.kind !== 'element' && mirrorNode.kind !== 'component') return false
      const current = currentTree.get(id)
      if (current?.type !== 'element' || !nodes.get(id)) return false
      const nextExternal = nodeOperationExternalClasses(mirrorNode)
      if (nextExternal) current.externalClasses = nextExternal
      else delete current.externalClasses
      const nextProps = nodeOperationProps(mirrorNode)
      const removed = Object.keys(current.props ?? {})
        .filter((name) => !(name in nextProps))
      const changedProps: Record<string, unknown> = {}
      for (const name of touchedPropsById.get(id) ?? []) {
        if (Object.hasOwn(nextProps, name)) changedProps[name] = nextProps[name]
      }
      if (Object.keys(changedProps).length > 0 || removed.length > 0) {
        patches.push({
          type: 'props',
          target: id,
          props: changedProps,
          ...(removed.length > 0 ? { removed } : {}),
        })
      }
      if (removed.length > 0) removedById.set(id, removed)
    }
    applyPatches(patches)
    for (const id of ids) {
      const mirrorNode = serviceNodeTree.nodes.get(id)
      if (!mirrorNode) continue
      if (mirrorNode.kind === 'text') {
        const current = currentTree.get(id)
        if (current?.type === 'text') current.text = mirrorNode.text
        continue
      }
      const current = currentTree.get(id)
      if (current?.type !== 'element') continue
      if (mirrorNode.dataset && Object.keys(mirrorNode.dataset).length > 0) {
        current.dataset = { ...mirrorNode.dataset }
      } else {
        delete current.dataset
      }
      const removed = removedById.get(id)
      if (!removed) continue
      const component = nodes.get(id)
      const element = component?.getBackendElement?.() as unknown as {
        removeAttribute?: (name: string) => void
      } | null
      for (const name of removed) element?.removeAttribute?.(name)
    }
    if (aliasIds.size > 0) {
      const refreshShadowExternal = (
        children: RenderNode[] | undefined,
        external: Record<string, string[]> | undefined,
      ): void => {
        for (const child of children ?? []) {
          if (child.type !== 'element' || !child.id) continue
          if (child.component === true) continue
          const host = nodes.get(child.id)
          externalByNode.set(child.id, external)
          if (host && !glassEasel.TextNode.isTextNode(host)) {
            queueElementClass(child, host, external)
          }
          refreshShadowExternal(child.children, external)
        }
      }
      for (const id of aliasIds) {
        const current = currentTree.get(id)
        if (current?.type !== 'element') continue
        const nextExternal = current.externalClasses
        externalByNode.set(id, nextExternal)
        refreshShadowExternal(
          (current as ServiceOwnedRenderNode).serviceShadowChildren,
          nextExternal,
        )
      }
      flushPendingClasses()
    }
    if (listenerIds.size > 0) {
      for (const id of listenerIds) {
        const mirrorNode = serviceNodeTree.nodes.get(id)
        const current = currentTree.get(id)
        const component = nodes.get(id)
        if (
          !mirrorNode
          || (mirrorNode.kind !== 'element' && mirrorNode.kind !== 'component')
          || current?.type !== 'element'
          || !component
          || glassEasel.TextNode.isTextNode(component)
        ) continue
        const events = nodeOperationEvents(mirrorNode)
        if (events.length > 0) current.events = events
        else delete current.events
        const wxsBindings = nodeOperationWxsBindings(mirrorNode)
        if (wxsBindings.length > 0) {
          ;(current as ServiceOwnedRenderNode).serviceWxsBindings = wxsBindings
        } else {
          delete (current as ServiceOwnedRenderNode).serviceWxsBindings
        }
        rebindNodeEvents(current, component)
      }
      flushPendingWxsEvents()
    }
    return true
  }

  type ServiceHostChildContainer = {
    childNodes: ArrayLike<unknown>
    insertBefore: (child: unknown, reference: unknown) => void
    removeChild: (child: unknown) => void
  }

  const serviceStructuralParent = (parentId: string): MirrorNode | undefined => {
    let parent = serviceNodeTree?.nodes.get(parentId)
    while (parent && (parent.kind === 'virtual' || parent.kind === 'fragment')) {
      parent = parent.parentNode ?? undefined
    }
    return parent
  }

  const serviceSlotContentFor = (node: MirrorNode): MirrorNode[] | undefined => {
    let current: MirrorNode | null = node
    while (current) {
      if (current.kind === 'shadow') return current.shadowHost?.children
      current = current.parentNode
    }
    return undefined
  }

  const collectServiceSubtreeIds = (
    node: RenderNode | undefined,
    ids: Set<string>,
  ): void => {
    if (!node) return
    if (node.id) ids.add(node.id)
    if (node.type !== 'element') return
    for (const child of node.children ?? []) collectServiceSubtreeIds(child, ids)
    for (const child of (node as ServiceOwnedRenderNode).serviceShadowChildren ?? []) {
      collectServiceSubtreeIds(child, ids)
    }
  }

  const releaseServiceNode = (id: string): void => {
    const snapshot = currentTree.get(id)
    const host = nodes.get(id)
    if (!snapshot && !host) return
    const ids = new Set<string>()
    collectServiceSubtreeIds(snapshot, ids)
    for (const nodeId of ids) {
      for (const cleanup of eventCleanups.get(nodeId) ?? []) cleanup()
      eventCleanups.delete(nodeId)
      pendingClasses.delete(nodeId)
      pendingWxsEvents.delete(nodeId)
      wxsPropSnapshots.delete(nodeId)
      externalByNode.delete(nodeId)
      nodes.delete(nodeId)
      currentTree.delete(nodeId)
    }
    if (!host) return
    const parent = (host as unknown as {
      parentNode?: { removeChild?: (child: unknown) => void }
    }).parentNode
    parent?.removeChild?.(host)
    destroyComponent(host)
  }

  const reconcileServiceParent = (parent: MirrorNode): boolean => {
    if (!serviceNodeTree) return false
    let hostContainer: ServiceHostChildContainer
    let hostOwner: AnyComponent
    let creationShadow: ShadowLike | undefined
    let inheritedExternal: Record<string, string[]> | undefined
    if (parent.kind === 'shadow') {
      const shadowHost = parent.shadowHost
      if (!shadowHost) return false
      const hostComponent = nodes.get(shadowHost.id)
      if (!hostComponent || glassEasel.TextNode.isTextNode(hostComponent)) return false
      hostOwner = hostComponent
      inheritedExternal = externalByNode.get(shadowHost.id)
      const shadow = hostComponent.shadowRoot as unknown as ShadowLike | undefined
      if (!shadow) return false
      creationShadow = shadow
      hostContainer = shadow as unknown as ServiceHostChildContainer
    } else if (parent.kind === 'element') {
      const hostComponent = nodes.get(parent.id)
      if (!hostComponent || glassEasel.TextNode.isTextNode(hostComponent)) return false
      hostOwner = hostComponent
      inheritedExternal = externalByNode.get(parent.id)
      const container = parentChildren(parent.id)
      if (!container) return false
      hostContainer = container as unknown as ServiceHostChildContainer
    } else {
      return false
    }

    const desired = nodeOperationRenderChildren(
      parent.children,
      serviceSlotContentFor(parent),
    )
    for (const child of desired) {
      const id = child.id
      if (!id) return false
      if (nodes.has(id)) continue
      if (child.type === 'text') {
        createText(child, hostOwner, creationShadow)
      } else {
        createElement(child, hostOwner, inheritedExternal, creationShadow)
      }
    }
    for (let index = 0; index < desired.length; index += 1) {
      const id = desired[index]!.id
      if (!id) return false
      const hostChild = nodes.get(id)
      if (!hostChild) return false
      if (hostContainer.childNodes[index] !== hostChild) {
        hostContainer.insertBefore(hostChild, hostContainer.childNodes[index] ?? null)
      }
    }
    while (hostContainer.childNodes.length > desired.length) {
      hostContainer.removeChild(hostContainer.childNodes[desired.length])
    }

    if (parent.kind === 'shadow') {
      const shadowHost = parent.shadowHost!
      const snapshot = currentTree.get(shadowHost.id)
      if (!snapshot || snapshot.type !== 'element') return false
      if (shadowHost.id === servicePageRootId) {
        snapshot.children = desired
      } else {
        ;(snapshot as ServiceOwnedRenderNode).serviceShadowChildren = desired
      }
    } else {
      const snapshot = currentTree.get(parent.id)
      if (!snapshot || snapshot.type !== 'element') return false
      snapshot.children = desired
    }
    for (const child of desired) {
      if (child.id) currentTree.set(child.id, child)
    }
    return true
  }

  const collectSlotContainerParents = (
    node: MirrorNode,
    targets: Set<MirrorNode>,
  ): boolean => {
    for (const child of node.children) {
      if (child.kind === 'virtual' && child.tag === 'slot') {
        const hostParent = serviceStructuralParent(node.id)
        if (!hostParent || (hostParent.kind !== 'element' && hostParent.kind !== 'shadow')) {
          return false
        }
        targets.add(hostParent)
        continue
      }
      if (child.kind === 'element' || child.kind === 'virtual' || child.kind === 'fragment') {
        if (!collectSlotContainerParents(child, targets)) return false
        continue
      }
      if (child.kind === 'component') {
        // Forwarded slots inside a nested component's light children still fall
        // back to a remount so both shadow trees redistribute consistently.
        const hasForwardedSlot = (candidate: MirrorNode): boolean => (
          candidate.children.some((entry) => (
            (entry.kind === 'virtual' && entry.tag === 'slot')
            || hasForwardedSlot(entry)
          ))
        )
        if (hasForwardedSlot(child)) return false
      }
    }
    return true
  }

  const STRUCTURAL_PARENT_OPERATIONS = new Set([
    'appendChild',
    'insertBefore',
    'removeChild',
    'replaceChild',
    'spliceChildren',
  ])

  const STRUCTURAL_NODE_OPERATIONS = new Set([
    'createElement',
    'createText',
    'createComponent',
    'createVirtual',
    'createFragment',
    ...STRUCTURAL_PARENT_OPERATIONS,
    'release',
  ])

  /**
   * Reconcile every directly affected host parent from the service mirror.
   * This covers create/append/insert/remove/replace/splice in one pass without
   * interpreting the backend's intermediate mutation sequence. Operations
   * that change a component's light children still fall back to a remount for
   * now, because they require slot redistribution across its shadow tree.
   */
  const applyStructuralNodeOperations = (operations: NodeOperation[]): boolean => {
    if (!serviceNodeTree) return false
    if (!operations.some((operation) => STRUCTURAL_NODE_OPERATIONS.has(operation.op))) {
      return false
    }
    const existing = new Set(nodes.keys())
    const parentIds = new Set<string>()
    const releases = new Set<string>()
    const dataOperations: NodeOperation[] = []
    for (const operation of operations) {
      if (STRUCTURAL_PARENT_OPERATIONS.has(operation.op)) {
        if (!('parent' in operation)) return false
        parentIds.add(operation.parent)
        continue
      }
      switch (operation.op) {
        case 'createElement':
        case 'createText':
        case 'createComponent':
        case 'createVirtual':
        case 'createFragment':
          continue
        case 'release':
          releases.add(operation.id)
          continue
        case 'setComponentPath':
        case 'setInheritSlots':
        case 'setSlot':
        case 'setSlotName':
        case 'setSlotElement':
          if (existing.has(operation.id)) return false
          continue
        case 'setListenerStats':
        case 'addWxsBinding':
        case 'removeWxsBinding':
          if (existing.has(operation.id)) dataOperations.push(operation)
          continue
        case 'setModelBindingStat':
          return false
        default:
          if (INCREMENTAL_NODE_OPERATIONS.has(operation.op)) {
            dataOperations.push(operation)
            continue
          }
          return false
      }
    }
    if (releases.has(servicePageRootId) || (tabFrameRootId && releases.has(tabFrameRootId))) {
      return false
    }
    const parents = new Set<MirrorNode>()
    for (const parentId of parentIds) {
      const parent = serviceStructuralParent(parentId)
      if (!parent) return false
      if (parent.kind === 'component') {
        if (!parent.shadowRoot) return false
        if (!collectSlotContainerParents(parent.shadowRoot, parents)) return false
        continue
      }
      if (parent.kind !== 'element' && parent.kind !== 'shadow') return false
      parents.add(parent)
    }
    for (const parent of parents) {
      if (parent.kind === 'shadow') {
        const shadowHost = parent.shadowHost
        if (!shadowHost) return false
        if (!nodes.has(shadowHost.id)) continue
      } else if (!nodes.has(parent.id)) {
        continue
      }
      if (!reconcileServiceParent(parent)) return false
    }
    const existingDataOperations = dataOperations.filter((operation) => (
      'id' in operation
      && existing.has(operation.id)
      && !releases.has(operation.id)
      && nodes.has(operation.id)
    ))
    if (existingDataOperations.length > 0
      && !applyIncrementalNodeOperations(existingDataOperations)) {
      return false
    }
    for (const id of releases) releaseServiceNode(id)
    applyPatches([])
    return true
  }

  const mountServiceTabBar = (request: ServicePageMount): boolean => {
    if (!serviceNodeTree) return false
    const rootViewId = request.rootViewId ?? request.pageId
    const serviceTabNode = serviceNodeTree.nodes.get(rootViewId)
    if (!serviceTabNode || serviceTabNode.kind !== 'component') return false
    if (
      tabBarRoot
      && tabFramePageId === request.pageId
      && tabFramePagePath === request.pagePath
      && tabFrameRootId === rootViewId
    ) {
      serviceTabBarRequest = request
      emitPageReRender()
      return true
    }
    clearTabBar()
    const converted = nodeOperationRenderNode(serviceTabNode)
    if (!converted || converted.type !== 'element') return false
    const ownerDocument = options.container?.ownerDocument
      ?? (typeof document === 'undefined' ? undefined : document)
    if (ownerDocument?.body) {
      tabBarContainer = ownerDocument.createElement('div')
      tabBarContainer.setAttribute('data-tiny-tabbar-root', '')
      tabBarContainer.style.cssText = [
        'position:fixed',
        'left:0',
        'right:0',
        'bottom:0',
        'z-index:1000',
        'pointer-events:none',
      ].join(';')
      ;(options.container ?? ownerDocument.body).appendChild(tabBarContainer)
    }
    tabBarRoot = createRoot(request.scope || pageScopeName || undefined)
    tabBarRootElement = tabBarRoot.getBackendElement() as unknown as HTMLElement | null
    if (tabBarRootElement) {
      const style = (tabBarRootElement as unknown as {
        style?: { pointerEvents?: string }
      }).style
      if (style) style.pointerEvents = 'auto'
      tabBarContainer?.replaceChildren(tabBarRootElement)
    }
    const shadow = tabBarRoot.shadowRoot as unknown as {
      appendChild: (child: unknown) => void
      childNodes: ArrayLike<unknown>
      removeChild: (child: unknown) => void
    }
    while (shadow.childNodes.length > 0) shadow.removeChild(shadow.childNodes[0])
    const component = createElement(converted, tabBarRoot)
    shadow.appendChild(component)
    tabBarRootId = `tab-bar-root:${rootViewId}`
    tabFrameRootId = rootViewId
    tabFramePageId = request.pageId
    tabFramePagePath = request.pagePath
    serviceTabBarRequest = request
    nodes.set(tabBarRootId, tabBarRoot)
    collectServiceSubtreeIds(converted, tabBarNodeIds)
    tabBarNodeIds.add(tabBarRootId)
    if (tabBarRootElement && typeof tabBarRootElement.setAttribute === 'function') {
      tabBarRootElement.setAttribute(TINY_ENGINE_NAMING.nodeIdAttribute, tabBarRootId)
    }
    if (options.attach !== false) glassEasel.Element.pretendAttached(tabBarRoot)
    flushPendingClasses()
    flushPendingWxsEvents()
    flushAllWxsProps()
    emitPageReRender()
    return true
  }

  const mountRenderTree = (
    node: RenderNode,
    mountOptions: { preserveStyles?: boolean; preserveTabBar?: boolean } = {},
  ): void => {
    if (!mountOptions.preserveTabBar) clearTabBar()
    rebuildRoot()
    for (const cleanups of eventCleanups.values()) {
      for (const cleanup of cleanups) cleanup()
    }
    eventCleanups.clear()
    nodes.clear()
    currentTree.clear()
    if (!mountOptions.preserveStyles) {
      styleElement?.remove()
      styleElement = undefined
      for (const el of hmrStyleElements.values()) el.remove()
      hmrStyleElements.clear()
    }
    const shadow = root.shadowRoot as unknown as {
      appendChild: (child: unknown) => void
      childNodes: ArrayLike<unknown>
      removeChild: (child: unknown) => void
    }
    while (shadow.childNodes.length > 0) {
      shadow.removeChild(shadow.childNodes[0])
    }
    const children = node.type === 'element' ? node.children ?? [] : []
    for (const child of children) {
      shadow.appendChild(child.type === 'text'
        ? createText(child, root)
        : createElement(child, root))
    }
    if (node.type === 'element') {
      const rootNodeId = node.id!
      rootId.value = rootNodeId
      nodes.set(rootNodeId, root)
      currentTree.set(rootNodeId, node)
      pageScopes = node.scopes ?? []
      rootElement?.setAttribute(TINY_ENGINE_NAMING.nodeIdAttribute, node.id!)
      applyHostProps(root, node.props)
      applyClassProps(rootElement, node.props, node.scopes, node.scopeChain, undefined, pageScopes)
    }
    if (options.attach !== false) glassEasel.Element.pretendAttached(root)
    flushPendingAnimations()
    replayReplacedAnimations()
    flushPendingClasses()
    flushPendingWxsEvents()
    flushAllWxsProps()
    // The flow carries the initial component data before any node exists, so
    // push it into the freshly created shells now.
    applyComponentDataToNodes(componentData)
    queueMicrotask(() => {
      applyComponentDataToNodes(componentData)
    })
    mounted = true
    // `animation="{{...}}"` values arrive as serialized attributes from the
    // template runtime; observe them on the page frame subtree and run the
    // WeChat action sequence. The initial scan covers nodes created before
    // the observer was attached.
    animationObserver?.disconnect()
    if (rootElement && typeof MutationObserver !== 'undefined') {
      animationObserver = new MutationObserver((records) => {
        for (const record of records) {
          if (record.attributeName !== ANIMATION_ATTRIBUTE) continue
          const target = record.target as Element
          if (typeof target.getAttribute !== 'function') continue
          applyAnimationIfChanged(target, target.getAttribute(ANIMATION_ATTRIBUTE) ?? '')
        }
      })
      animationObserver.observe(rootElement, {
        subtree: true,
        attributes: true,
        attributeFilter: [ANIMATION_ATTRIBUTE],
      })
      queueMicrotask(() => {
        if (rootElement) scanAnimationElements(rootElement)
      })
    }
    emitPageReRender()
  }

  return {
    get root() {
      return root
    },
    get rootElement() {
      return rootElement
    },
    mountServicePage(request) {
      const existing = Boolean(serviceNodeTree && servicePageId === request.pageId)
      if (!existing) {
        serviceNodeTree = new NodeOperationMirror()
        servicePageRootId = ''
      }
      if (!existing && !mounted) {
        if (request.scope) setPageScope(request.scope)
        rebuildRoot()
      }
      if (request.nodeOps.length > 0) serviceNodeTree!.applyAll(request.nodeOps)
      if (!servicePageRootId) {
        servicePageRootId = request.rootViewId
          ?? serviceNodeTree!.findComponent(request.pagePath)?.id
          ?? ''
      }
      if (existing && request.nodeOps.length === 0) {
        return
      }
      const node = servicePageRenderNode()
      if (!node) {
        throw new Error(`service page tree has no page root: ${request.pagePath}`)
      }
      // Legacy `mount` assigns pageScopes only after it has already created
      // the page children, which is too late for `~` page-escape classes in
      // the service-owned tree. Seed it before the mount.
      pageScopes = (node as ServiceOwnedRenderNode).scopes ?? []
      mountRenderTree(node, { preserveStyles: existing, preserveTabBar: existing })
      servicePageId = request.pageId
      servicePagePath = request.pagePath
    },
    applyNodeOperations(operations) {
      if (!serviceNodeTree) return
      serviceNodeTree.applyAll(operations)
      if (applyIncrementalNodeOperations(operations)) return
      if (applyStructuralNodeOperations(operations)) return
      const node = servicePageRenderNode()
      if (!node) return
      const savedTabBar = serviceTabBarRequest
      pageScopes = (node as ServiceOwnedRenderNode).scopes ?? []
      mountRenderTree(node, { preserveStyles: true })
      if (savedTabBar) mountServiceTabBar(savedTabBar)
    },
    whenRendered: (pageId) => new Promise<void>((resolve) => {
      const target = (pageId ? nodes.get(pageId) : undefined)
        ?? (serviceNodeTree ? root : undefined)
        ?? root
      if (!target) {
        resolve()
        return
      }
      try {
        glassEasel.triggerRender(target as never, () => resolve())
      } catch {
        resolve()
      }
    }),
    setPageScope,
    setBehaviorScheme,
    setEventSink: (sink) => {
      eventSink = sink
    },
    setHostActionSink: (sink) => {
      hostActionSink = sink
    },
    setHostRequestSink: (sink) => {
      hostRequestSink = sink
    },
    playAnimation,
    clearAnimation,
    setPagePath: (pagePath) => {
      currentPagePath = pagePath
    },
    setWxsModules: (table) => {
      wxsRuntime.load(table)
    },
    setWxsEffectSink: (sink) => {
      wxsEffectSink = sink
    },
    dispatchCustomEvent: (request) => {
      const component = nodes.get(request.componentId)
      if (!component || glassEasel.TextNode.isTextNode(component)) return
      serviceEventDepth += 1
      try {
        glassEasel.Event.triggerEvent(component as never, request.name, request.detail ?? {}, {
          bubbles: request.options?.bubbles === true,
          composed: request.options?.composed === true,
        })
      } finally {
        serviceEventDepth -= 1
      }
    },
    applyEventReturn: (request) => {
      options.builtinComponents?.applyEventReturn?.(request.eventToken, request.result)
    },
    setComponentData: (data) => {
      componentData = { ...componentData }
      for (const [id, patch] of Object.entries(data)) {
        componentData[id] = { ...(componentData[id] ?? {}), ...patch }
      }
      applyComponentDataToNodes(data)
    },
    invokeComponent: (request) => {
      if (typeof document === 'undefined' || !rootElement) return { status: 'not-found' }
      const componentId = request.componentId
      const escaped = componentId
        ? (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(componentId) : componentId)
        : ''
      const selector = request.selector ?? (escaped ? `#${escaped}` : '')
      if (!selector) return { status: 'invalid-args', detail: 'componentId or selector is required' }
      let element: Element | null = null
      try {
        element = rootElement.querySelector(selector)
      } catch {
        return { status: 'invalid-args', detail: 'invalid selector' }
      }
      return invokeComponentCommand(element as unknown as CommandElement | null, request)
    },
    observeIntersection: (request, emit) => {
      const rootNode = rootElement
      if (typeof IntersectionObserver === 'undefined' || !rootNode) return undefined
      const elementFor = (id: string): Element | null => (
        elementForTarget(id) ?? rootNode.querySelector(`[${TINY_ENGINE_NAMING.nodeIdAttribute}="${id}"]`)
      )
      const targets = request.viewIds
        .map((id) => elementFor(id))
        .filter((element): element is Element => element !== null)
      if (targets.length === 0) return undefined
      const root = request.rootViewId ? elementFor(request.rootViewId) : null
      const margin = request.rootMargin
      const rootMargin = margin
        ? [margin.top ?? 0, margin.right ?? 0, margin.bottom ?? 0, margin.left ?? 0]
          .map((value) => `${value}px`)
          .join(' ')
        : undefined
      const toRect = (rect: {
        left: number
        top: number
        right: number
        bottom: number
        width: number
        height: number
      } | null): RenderRect => ({
        left: rect?.left ?? 0,
        top: rect?.top ?? 0,
        right: rect?.right ?? 0,
        bottom: rect?.bottom ?? 0,
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
      })
      const observer = new IntersectionObserver((entries) => {
        const payload: RenderIntersectionEntry[] = []
        for (const entry of entries) {
          const element = entry.target as Element
          const viewId = element.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute) ?? ''
          if (!viewId) continue
          const viewport = entry.rootBounds ?? {
            left: 0,
            top: 0,
            right: typeof window === 'undefined' ? 0 : window.innerWidth,
            bottom: typeof window === 'undefined' ? 0 : window.innerHeight,
            width: typeof window === 'undefined' ? 0 : window.innerWidth,
            height: typeof window === 'undefined' ? 0 : window.innerHeight,
          }
          payload.push({
            viewId,
            boundingClientRect: toRect(entry.boundingClientRect),
            intersectionRect: toRect(entry.intersectionRect),
            relativeRect: toRect(viewport),
            intersectionRatio: entry.intersectionRatio,
            time: entry.time,
          })
        }
        if (payload.length > 0) emit(payload)
      }, {
        root,
        ...(rootMargin ? { rootMargin } : {}),
        threshold: request.thresholds?.length ? request.thresholds : [0],
      })
      for (const target of targets) observer.observe(target)
      return () => observer.disconnect()
    },
    setDiagnosticSink: (sink) => {
      diagnosticSink = sink
    },
    inspectTree: () => {
      // Read the live DOM: render-evaluated component shadow trees have no
      // service node record, so walking `currentTree` would show components as
      // empty shells in the debugger's Elements panel.
      const childNodesOf = (element: Element): ArrayLike<Node> => {
        const slot = element as unknown as {
          assignedNodes?: (options?: { flatten?: boolean }) => ArrayLike<Node>
        }
        const assigned = slot.assignedNodes?.({ flatten: true })
        if (assigned && assigned.length > 0) return assigned
        const shadow = (element as unknown as {
          shadowRoot?: { childNodes?: ArrayLike<Node> } | null
        }).shadowRoot
        if (shadow?.childNodes?.length) return shadow.childNodes
        return element.childNodes
      }
      const toInspectElement = (element: Element, path = '0'): Record<string, unknown> => {
        const attributes: Record<string, string> = {}
        const names = element.attributes
        for (let index = 0; index < names.length; index += 1) {
          const attribute = names[index]!
          attributes[attribute.name] = attribute.value
        }
        // Render-evaluated nodes have no service id; give them a stable
        // synthesized one so the debugger's list keys stay unique.
        const id = element.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute)
          || `render:${path}`
        const tag = element.tagName.toLowerCase()
        const children: Record<string, unknown>[] = []
        const nodeList = childNodesOf(element)
        for (let index = 0; index < nodeList.length; index += 1) {
          const child = nodeList[index]!
          if (child.nodeType === 3) {
            const text = child.textContent ?? ''
            if (text.trim().length === 0) continue
            children.push({
              id: '',
              type: 'text',
              tag: TINY_ENGINE_NAMING.textNodeTag,
              text,
              children: [],
            })
            continue
          }
          if (child.nodeType === 1) {
            children.push(toInspectElement(child as Element, `${path}/${children.length}`))
          }
        }
        return {
          id,
          type: tag.startsWith('tiny-') ? 'element' : 'component',
          tag,
          attributes,
          className: element.getAttribute('class') ?? '',
          style: element.getAttribute('style') ?? '',
          children,
        }
      }
      return rootElement ? toInspectElement(rootElement) : null
    },
    measure: (ids) => {
      const result: Record<string, unknown> = {}
      for (const id of ids) {
        const element = rootElement?.querySelector(`[${TINY_ENGINE_NAMING.nodeIdAttribute}="${id}"]`)
        if (!element) continue
        const rect = element.getBoundingClientRect()
        result[id] = {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        }
      }
      return result
    },
    query: (selector, all, scopeId) => {
      if (!rootElement) return []
      // Scoped queries address render-local elements (the ones inside an
      // evaluated component shadow tree) through their owning component id.
      const scope = scopeId
        ? (rootElement.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute) === scopeId
            ? rootElement
            : rootElement.querySelector(`[${TINY_ENGINE_NAMING.nodeIdAttribute}="${scopeId}"]`))
        : rootElement
      if (!scope) return []
      // Mini-program selectors are not DOM selectors: a tag matches the
      // `tiny-` host element and a class matches its scoped variant too. Mirror
      // the logic tree's matcher so both sides pick the same elements.
      const elements = queryScopedElements(scope, selector, all)
      if (!all) elements.splice(1)
      return elements.map((element) => {
        const rect = element.getBoundingClientRect()
        const dataset = plainDataset({ ...(element as HTMLElement).dataset })
        return {
          viewId: element.getAttribute(TINY_ENGINE_NAMING.nodeIdAttribute) ?? '',
          id: element.id,
          ...(dataset ? { dataset } : {}),
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
          scrollLeft: element.scrollLeft,
          scrollTop: element.scrollTop,
        }
      })
    },
    measureCanvas: (selector, canvasId) => {
      if (typeof document === 'undefined') {
        return { width: 0, height: 0, canvasId, hasCanvas: false }
      }
      const host = (canvasId
        ? rootElement?.querySelector(
            `${TINY_ENGINE_NAMING.hostTagPrefix}canvas[canvas-id="${canvasId}"]`,
          )
        : null)
        ?? (selector ? rootElement?.querySelector(selector) : null)
        ?? (selector
          ? rootElement?.querySelector(`${TINY_ENGINE_NAMING.hostTagPrefix}canvas ${selector}`)
          : null)
      const canvas = host?.tagName === 'CANVAS'
        ? host
        : host?.querySelector('canvas')
      if (!canvas) return { width: 0, height: 0, canvasId, hasCanvas: false }
      const rect = canvas.getBoundingClientRect()
      return {
        width: rect.width,
        height: rect.height,
        canvasId,
        hasCanvas: true,
      }
    },
    applyStyles: (styles) => {
      if (typeof document === 'undefined') return
      if (!styleElement) {
        styleElement = document.createElement('style')
        styleElement.setAttribute(TINY_ENGINE_NAMING.runtimeStylesAttribute, '')
        styleElement.setAttribute(TINY_ENGINE_NAMING.styleScopeAttribute, '')
        document.head.appendChild(styleElement)
      }
      styleElement.textContent = styles.join('\n')
    },
    applyHmrStyle: (update) => {
      if (typeof document === 'undefined') return
      const key = update.outputPath
      let el = hmrStyleElements.get(key)
      if (!el) {
        el = document.createElement('style')
        el.setAttribute('data-tiny-hmr-style', key)
        document.head.appendChild(el)
        hmrStyleElements.set(key, el)
      }
      el.textContent = [update.lowPriorityCss ?? '', update.css].filter(Boolean).join('\n')
    },
    clearTabBar,
    mountTabBarPage(request) {
      mountServiceTabBar(request)
    },
    mount(node) {
      serviceNodeTree = undefined
      servicePageRootId = ''
      servicePageId = ''
      servicePagePath = ''
      mountRenderTree(node)
    },
    applyPatches,
    setComponentDefinitions(next) {
      for (const [path, payload] of Object.entries(next)) {
        componentDefinitions.set(path, payload)
      }
    },
    getNode(id) {
      return nodes.get(id)
    },
    destroy() {
      clearTabBar()
      serviceNodeTree = undefined
      servicePageRootId = ''
      servicePageId = ''
      servicePagePath = ''
      styleElement?.remove()
      styleElement = undefined
      for (const el of hmrStyleElements.values()) el.remove()
      hmrStyleElements.clear()
      detachWxsEventHost()
      detachCompositor()
      for (const cleanups of eventCleanups.values()) {
        for (const cleanup of cleanups) cleanup()
      }
      eventCleanups.clear()
      nodes.clear()
      currentTree.clear()
      externalByNode.clear()
      pendingClasses.clear()
      pendingWxsEvents.clear()
      wxsPropSnapshots.clear()
      for (const timer of wxsTimers) clearTimeout(timer)
      wxsTimers.clear()
      wxsRuntime.dispose()
      ;(root as unknown as { destroy?: () => void }).destroy?.()
    },
  }
}
