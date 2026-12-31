import { afterAll, describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import { WECHAT_RUNTIME_COMPATIBILITY, type Manifest, type PageArtifact } from '@tiny-devkit/manifest'
import { createInMemoryTransportPair } from '@tiny-devkit/bridge'
import { createTestHost } from './support/host'
import { TREE_PROTOCOL, type RenderEventGeometry } from '../src/tree-protocol/protocol'
import { createHarnessRenderConnector } from './helpers/render-connector'
import { bootServiceThread, lastLogicTree } from './helpers/split-service'

const PAGE_PATH = 'pages/index/index'
const globalKeys = ['App', 'Page', 'Component', 'Behavior', 'getApp', 'wx'] as const
const originals = new Map<string, unknown>()
for (const key of globalKeys) originals.set(key, (globalThis as unknown as Record<string, unknown>)[key])
afterAll(() => {
  for (const [key, value] of originals) (globalThis as unknown as Record<string, unknown>)[key] = value
})

function createTemplates(body: string) {
  const group = TmplGroup.newDev({
    directivePrefix: 'wx',
    templateExtension: '.wxml',
    templateScriptExtension: '.wxs',
  })
  group.addTmpl(PAGE_PATH, body)
  const groupList = new Function(`return ${group.getTmplGenObjectGroups()}`)() as Record<string, unknown>
  return {
    groupList,
    content(path: string, name = '') {
      return (groupList[path] as (inner: string) => unknown)(name)
    },
  }
}

function createManifest(): Manifest {
  const page: PageArtifact = {
    path: PAGE_PATH,
    template: { path: PAGE_PATH, outputPath: 'templates.js', sourcePath: `${PAGE_PATH}.wxml` },
    configuration: { path: PAGE_PATH, sourcePath: `${PAGE_PATH}.json`, effective: {} },
  }
  return {
    schemaVersion: 2,
    runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
    entries: { service: 'service.js', templates: 'templates.js' },
    pages: [page],
    components: [],
    styles: [],
    assets: [],
  }
}

type EventShape = {
  currentTarget?: Record<string, unknown>
  target?: Record<string, unknown>
  stopPropagation?: () => void
}

async function boot(body: string, pageOptions: Record<string, unknown>) {
  const manifest = createManifest()
  const [hostService, serviceTransport] = createInMemoryTransportPair()
  const service = bootServiceThread({ transport: serviceTransport, manifest, initialPath: PAGE_PATH })
  const renderConnector = createHarnessRenderConnector({
    manifest,
    artifacts: { templates: createTemplates(body) },
    initialPath: PAGE_PATH,
  })
  const host = createTestHost({
    serviceTransport: hostService,
    renderConnector,
    manifest,
    initialPath: PAGE_PATH,
  })
  const globalObject = globalThis as unknown as Record<string, unknown>
  ;(globalObject.App as (options: Record<string, unknown>) => unknown)({})
  ;(globalObject.Page as (options: Record<string, unknown>) => unknown)(pageOptions)
  await host.bootstrap()
  const pageId = service.activePage!.pageId
  const logic = lastLogicTree() as unknown as {
    query: (pageId: string, selector: string, all: boolean) => Array<{
      viewId: string
      locator?: string
    }>
  }
  const dispatch = async (
    selector: string,
    payload: Partial<{
      name: string
      targetSelector: string
      target: RenderEventGeometry
      currentTarget: RenderEventGeometry
    }> = {},
  ) => {
    const node = logic.query(pageId, selector, false)[0]
    expect(node, `node ${selector}`).toBeDefined()
    const targetNode = payload.targetSelector
      ? logic.query(pageId, payload.targetSelector, false)[0]
      : undefined
    if (payload.targetSelector) expect(targetNode, `target ${payload.targetSelector}`).toBeDefined()
    host.service.sendEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.event, {
      id: node!.viewId,
      ...(targetNode ? { targetId: targetNode.viewId } : {}),
      name: payload.name ?? 'tap',
      ...(payload.target ? { target: payload.target } : {}),
      ...(payload.currentTarget ? { currentTarget: payload.currentTarget } : {}),
    }, { pageId })
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return { host, service, dispatch }
}

const NESTED = '<view id="outer" bindtap="outer"><view id="inner" bindtap="inner">x</view></view>'

describe('event dispatch', () => {
  test('keeps the innermost target distinct from the binding currentTarget', async () => {
    const seen: Array<{
      targetId: unknown
      currentTargetId: unknown
      targetTop: unknown
      currentTop: unknown
    }> = []
    const { host, dispatch } = await boot(
      '<view id="outer" bindtap="outer"><view id="inner">x</view></view>',
      {
        data: {},
        outer(event: EventShape) {
          seen.push({
            targetId: event.target?.id,
            currentTargetId: event.currentTarget?.id,
            targetTop: event.target?.offsetTop,
            currentTop: event.currentTarget?.offsetTop,
          })
        },
      },
    )
    await dispatch('#outer', {
      targetSelector: '#inner',
      target: {
        viewId: 'render-inner',
        offsetLeft: 0,
        offsetTop: 5,
        offsetWidth: 1,
        offsetHeight: 1,
      },
      currentTarget: {
        viewId: 'render-outer',
        offsetLeft: 0,
        offsetTop: 10,
        offsetWidth: 1,
        offsetHeight: 1,
      },
    })
    expect(seen).toEqual([{
      targetId: 'inner',
      currentTargetId: 'outer',
      targetTop: 5,
      currentTop: 10,
    }])
    await host.close()
  })

  test('a nested tap bubbles from the target binding to its ancestors once each', async () => {
    const calls: string[] = []
    const { host, dispatch } = await boot(NESTED, {
      data: {},
      outer() { calls.push('outer') },
      inner() { calls.push('inner') },
    })
    await dispatch('#inner')
    expect(calls).toEqual(['inner', 'outer'])
    calls.length = 0
    await dispatch('#outer')
    expect(calls).toEqual(['outer'])
    await host.close()
  })

  test('stopPropagation ends the bubble at the current binding', async () => {
    const calls: string[] = []
    const { host, dispatch } = await boot(NESTED, {
      data: {},
      outer() { calls.push('outer') },
      inner(event: EventShape) {
        calls.push('inner')
        event.stopPropagation?.()
      },
    })
    await dispatch('#inner')
    expect(calls).toEqual(['inner'])
    await host.close()
  })

  test('a listener return value does not stop bubbling', async () => {
    const calls: string[] = []
    const { host, dispatch } = await boot(NESTED, {
      data: {},
      outer() { calls.push('outer') },
      inner() {
        calls.push('inner')
        return false
      },
    })
    await dispatch('#inner')
    expect(calls).toEqual(['inner', 'outer'])
    await host.close()
  })

  test('exposes target/currentTarget geometry on the dispatched event', async () => {
    const seen: Array<{
      currentLeft: unknown
      currentTop: unknown
      targetTop: unknown
      width: unknown
    }> = []
    const { host, dispatch } = await boot(NESTED, {
      data: {},
      outer() {},
      inner(event: EventShape) {
        seen.push({
          currentLeft: event.currentTarget?.offsetLeft,
          currentTop: event.currentTarget?.offsetTop,
          targetTop: event.target?.offsetTop,
          width: event.currentTarget?.offsetWidth,
        })
      },
    })
    await dispatch('#inner', {
      currentTarget: {
        viewId: 'view-inner',
        offsetLeft: 12,
        offsetTop: 34,
        offsetWidth: 56,
        offsetHeight: 78,
      },
    })
    expect(seen).toEqual([{ currentLeft: 12, currentTop: 34, targetTop: 34, width: 56 }])
    await host.close()
  })

  test('a second dispatch refreshes the geometry it carries', async () => {
    const seen: number[] = []
    const { host, dispatch } = await boot(NESTED, {
      data: {},
      outer() {},
      inner(event: EventShape) {
        seen.push(Number(event.currentTarget?.offsetTop))
      },
    })
    await dispatch('#inner', {
      currentTarget: { viewId: 'view-inner', offsetLeft: 0, offsetTop: 10, offsetWidth: 1, offsetHeight: 1 },
    })
    await dispatch('#inner', {
      currentTarget: { viewId: 'view-inner', offsetLeft: 0, offsetTop: 20, offsetWidth: 1, offsetHeight: 1 },
    })
    expect(seen).toEqual([10, 20])
    await host.close()
  })

  test('WXML event bindings can invoke Page lifecycle-named handlers like onPullDownRefresh', async () => {
    let calls = 0
    const { host, dispatch } = await boot(
      '<scroll-view id="sv" bindrefresherrefresh="onPullDownRefresh"></scroll-view>',
      {
        data: {},
        onPullDownRefresh() {
          calls += 1
        },
      },
    )
    await dispatch('#sv', { name: 'refresherrefresh' })
    expect(calls).toBe(1)
    await host.close()
  })
})
