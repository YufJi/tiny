import { TINY_ENGINE_NAMING } from '@tiny-devkit/manifest'
import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'

type ProcGenR = {
  c: (elem: glassEasel.Element, classes: string | string[]) => void
  y: (elem: glassEasel.Element, style: string) => void
  i: (elem: glassEasel.Element, id: string) => void
  a: (elem: glassEasel.Element, name: string, value: unknown) => void
  d: (elem: glassEasel.Element, name: string, value: unknown, fallback: boolean) => void
  v: (
    elem: glassEasel.Element,
    eventName: string,
    handlerName: string,
    isCatch: boolean,
    isMutated: boolean,
    isCapture: boolean,
  ) => void
  wl: (elem: glassEasel.Element, name: string, handlerName: string) => void
}

type DefineTextNode = (text: string | undefined) => void
type DefineElement = (
  tag: string,
  generics: Record<string, string>,
  init: (elem: glassEasel.Element, isCreation: boolean) => void,
  children: DefineChildrenFn,
) => void
type DefineIfGroup = (branchKey: number | string, branchFunc: DefineChildrenFn) => void
type DefineForLoop = (
  list: unknown[],
  key: string | null,
  updatePath: unknown,
  lvaluePath: unknown,
  itemCb: (
    isCreation: boolean,
    item: unknown,
    index: number | string,
    _u1: unknown,
    _u2: unknown,
    _lv: unknown,
    T: DefineTextNode,
    E: DefineElement,
    B: DefineIfGroup,
    F: DefineForLoop,
    S: DefineSlot,
  ) => void,
) => void
type DefineSlot = (name: string) => void

type DefineChildrenFn = (
  isCreation: boolean,
  T: DefineTextNode,
  E: DefineElement,
  B: DefineIfGroup,
  F: DefineForLoop,
  S: DefineSlot,
) => void

export type SkylineElementSpec = {
  id?: string
  class?: string
  style?: string
  attrs?: Record<string, unknown>
  dataset?: Record<string, unknown>
  on?: Record<string, string>
  catch?: Record<string, string>
  worklet?: Record<string, string>
}

export type SkylineRenderCtx = {
  el: (tag: string, spec?: SkylineElementSpec, children?: (ctx: SkylineRenderCtx) => void) => void
  text: (value: string) => void
  slot: (name?: string) => void
  if: (branchKey: number | string, children: (ctx: SkylineRenderCtx) => void) => void
  forEach: <T>(
    list: readonly T[],
    renderItem: (ctx: SkylineRenderCtx, item: T, index: number) => void,
  ) => void
}

function makeCtx(
  R: ProcGenR,
  T: DefineTextNode,
  E: DefineElement,
  B: DefineIfGroup,
  F: DefineForLoop,
  S: DefineSlot,
): SkylineRenderCtx {
  const ctx: SkylineRenderCtx = {
    el(tag, spec, children) {
      E(
        tag,
        {},
        (N, C) => {
          if (!spec) return
          if (spec.id !== undefined) R.i(N, spec.id)
          if (spec.class !== undefined) R.c(N, spec.class)
          if (spec.style !== undefined) R.y(N, spec.style)
          if (spec.attrs) {
            for (const [k, v] of Object.entries(spec.attrs)) {
              R.a(N, k, v)
            }
          }
          if (spec.dataset) {
            for (const [k, v] of Object.entries(spec.dataset)) {
              R.d(N, k, v, false)
            }
          }
          if (C && spec.on) {
            for (const [ev, handler] of Object.entries(spec.on)) {
              R.v(N, ev, handler, false, false, false)
            }
          }
          if (C && spec.catch) {
            for (const [ev, handler] of Object.entries(spec.catch)) {
              R.v(N, ev, handler, true, false, false)
            }
          }
          if (C && spec.worklet) {
            for (const [wName, handler] of Object.entries(spec.worklet)) {
              R.wl(N, wName, handler)
            }
          }
        },
        (_c, cT, cE, cB, cF, cS) => {
          if (children) children(makeCtx(R, cT, cE, cB, cF, cS))
        },
      )
    },
    text(value) {
      T(value)
    },
    slot(name = '') {
      S(name)
    },
    if(branchKey, children) {
      B(branchKey, (_c, cT, cE, cB, cF, cS) => {
        children(makeCtx(R, cT, cE, cB, cF, cS))
      })
    },
    forEach(list, renderItem) {
      F(list as unknown[], null, true, null, (_c, item, idx, _u1, _u2, _lv, cT, cE, cB, cF, cS) => {
        renderItem(makeCtx(R, cT, cE, cB, cF, cS), item as never, Number(idx))
      })
    },
  }
  return ctx
}

/**
 * Create a pure TypeScript `glass-easel` ProcGen template for a Skyline built-in component.
 */
export function createSkylineTemplate<TData extends Record<string, unknown> = Record<string, unknown>>(
  render: (ctx: SkylineRenderCtx, data: TData) => void,
) {
  const factory = (
    R: ProcGenR,
    _C: unknown,
    D: TData,
    _U: unknown,
    A: Record<string, unknown> | undefined,
  ) => {
    const defineChildren: DefineChildrenFn = (_isCreation, T, E, B, F, S) => {
      render(makeCtx(R, T, E, B, F, S), D)
    }
    return { C: defineChildren, B: A ?? {} }
  }
  const groupFn = Object.assign(() => factory, { _: { '': factory } })
  return {
    groupList: { __skyline_builtin__: groupFn },
    content: () => factory,
  }
}

export function skylineBuiltinTag(tag: string): string {
  return `${TINY_ENGINE_NAMING.skylineBuiltinPrefix}${tag}`
}

/** Walk light/composed ancestors inside `glass-easel` to find the nearest enclosing Skyline built-in component. */
export function findAncestorBuiltin(
  component: glassEasel.GeneralComponent,
  tag: string,
): glassEasel.GeneralComponent | null {
  const targetIs = skylineBuiltinTag(tag)
  let current: unknown = (component as unknown as { parentNode?: unknown }).parentNode
  while (current) {
    const asComp = (current as { asGeneralComponent?: () => glassEasel.GeneralComponent | null })
      .asGeneralComponent?.()
    if (asComp && asComp.is === targetIs) return asComp
    const parent = (current as { parentNode?: unknown }).parentNode
    if (parent) {
      current = parent
    } else {
      current = (current as { ownerShadowRoot?: { getHostNode?: () => unknown } })
        .ownerShadowRoot?.getHostNode?.()
    }
  }
  return null
}

/** Walk all light-tree descendants of `root` matching built-in component tags (stopping at nested forms). */
export function collectDescendantBuiltins(
  root: glassEasel.Node,
  tags: ReadonlySet<string>,
  stopAtTag?: string,
): glassEasel.GeneralComponent[] {
  const out: glassEasel.GeneralComponent[] = []
  const targetSet = new Set([...tags].map((t) => skylineBuiltinTag(t)))
  const stopIs = stopAtTag ? skylineBuiltinTag(stopAtTag) : null

  const visit = (node: unknown, isRoot: boolean): void => {
    if (!node || typeof node !== 'object') return
    const asComp = (node as { asGeneralComponent?: () => glassEasel.GeneralComponent | null })
      .asGeneralComponent?.()
    if (!isRoot && asComp) {
      if (stopIs && asComp.is === stopIs) return
      if (targetSet.has(asComp.is)) out.push(asComp)
    }
    const children = (node as { childNodes?: unknown[] }).childNodes
    if (Array.isArray(children)) {
      for (const child of children) visit(child, false)
    }
  }
  visit(root, true)
  return out
}

/** Collect all descendant native nodes matching `tags` inside `root` (e.g. `<input>` / `<textarea>` inside `<form>`). */
export function collectDescendantNativeElements(
  root: glassEasel.Node,
  tags: ReadonlySet<string>,
  stopAtTag?: string,
): glassEasel.Element[] {
  const out: glassEasel.Element[] = []
  const stopIs = stopAtTag ? skylineBuiltinTag(stopAtTag) : null
  const visit = (node: unknown, isRoot: boolean): void => {
    if (!node || typeof node !== 'object') return
    const asComp = (node as { asGeneralComponent?: () => glassEasel.GeneralComponent | null })
      .asGeneralComponent?.()
    if (!isRoot && asComp && stopIs && asComp.is === stopIs) return
    const nativeTag = (node as { is?: string; tagName?: string }).is
      ?? (node as { tagName?: string }).tagName
    if (!asComp && typeof nativeTag === 'string' && tags.has(nativeTag)) {
      out.push(node as glassEasel.Element)
    }
    const children = (node as { childNodes?: unknown[] }).childNodes
    if (Array.isArray(children)) {
      for (const child of children) visit(child, false)
    }
  }
  visit(root, true)
  return out
}

/** Count direct rendered element children inside `root`, unwrapping glass-easel `VirtualNode`s (`wx:for`, `wx:if`, `<block>`). */
export function countDirectElements(root: glassEasel.Node): number {
  let count = 0
  const visit = (node: unknown, isRoot: boolean): void => {
    if (!node || typeof node !== 'object') return
    if (!isRoot) {
      const n = node as {
        asVirtualNode?: () => unknown
        asNativeNode?: () => unknown
        asGeneralComponent?: () => unknown
      }
      if (!n.asVirtualNode?.() && (n.asNativeNode?.() || n.asGeneralComponent?.())) {
        count += 1
        return
      }
    }
    const children = (node as { childNodes?: unknown[] }).childNodes
    if (Array.isArray(children)) {
      for (const child of children) visit(child, false)
    }
  }
  visit(root, true)
  return count
}
