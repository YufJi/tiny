import { afterAll, describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import {
  WECHAT_RUNTIME_COMPATIBILITY,
  type Manifest,
  type PageArtifact,
} from '@tiny-devkit/manifest'
import { createInMemoryTransportPair } from '@tiny-devkit/bridge'
import { createTestHost } from './support/host'
import { createHarnessRenderConnector } from './helpers/render-connector'
import { bootServiceThread } from './helpers/split-service'
import type { NodeOperation } from '../src/tree-protocol/protocol'
import type { TreePayloadInfo } from '../src/service/render-bridge/bridge'

const PAGE = 'pages/index/index'
const globalKeys = ['App', 'Page', 'Component', 'Behavior', 'getApp', 'wx'] as const
const originalGlobals = new Map<string, unknown>()
for (const key of globalKeys) {
  originalGlobals.set(key, (globalThis as unknown as Record<string, unknown>)[key])
}
afterAll(() => {
  for (const [key, value] of originalGlobals) {
    (globalThis as unknown as Record<string, unknown>)[key] = value
  }
})

function createManifest(): Manifest {
  const page: PageArtifact = {
    path: PAGE,
    template: { path: PAGE, outputPath: 'templates.js', sourcePath: `${PAGE}.wxml` },
    configuration: { path: PAGE, sourcePath: `${PAGE}.json`, effective: {} },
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

function createTemplates() {
  const group = TmplGroup.newDev({
    directivePrefix: 'wx',
    templateExtension: '.wxml',
    templateScriptExtension: '.wxs',
  })
  group.addTmpl(PAGE, '<view class="state">{{label}}</view>')
  const groupList = new Function(`return ${group.getTmplGenObjectGroups()}`)() as Record<string, unknown>
  return {
    groupList,
    content(path: string, name = '') {
      const entry = groupList[path]
      if (!entry) throw new Error(`template not found: ${path}`)
      return (entry as (name?: string) => unknown)(name)
    },
  }
}

describe('service-owned node operations through the bridge', () => {
  test('puts initial ops on flow and update ops on patch', async () => {
    const manifest = createManifest()
    const operations: NodeOperation[] = []
    const [hostService, serviceTransport] = createInMemoryTransportPair()
    const service = bootServiceThread({
      transport: serviceTransport,
      manifest,
      initialPath: PAGE,
    })
    const connector = createHarnessRenderConnector({
      manifest,
      artifacts: { templates: createTemplates() },
      initialPath: PAGE,
      renderer: {
        mountServicePage: (request) => operations.push(...request.nodeOps),
        applyNodeOperations: (ops) => operations.push(...ops),
      },
    })
    const host = createTestHost({
      serviceTransport: hostService,
      renderConnector: connector,
      manifest,
      initialPath: PAGE,
    })
    const globalObject = globalThis as unknown as Record<string, unknown>
    ;(globalObject.App as (options: Record<string, unknown>) => unknown)({})
    ;(globalObject.Page as (options: Record<string, unknown>) => unknown)({
      data: { label: 'before' },
    })
    await host.bootstrap()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(operations).toContainEqual(expect.objectContaining({
      op: 'createComponent',
      tag: 'page',
    }))
    expect(operations).toContainEqual(expect.objectContaining({
      op: 'createElement',
      tag: 'view',
    }))
    const initialCount = operations.length

    service.activePage?.setData({ label: 'after' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const updateOperations = operations.slice(initialCount)
    expect(updateOperations).toContainEqual(expect.objectContaining({
      op: 'setText',
      text: 'after',
    }))
    await host.close()
  })

  test('uses mountServicePage for the flow when the renderer supports it', async () => {
    const manifest = createManifest()
    const serviceMounts: Array<{ pageId: string; nodeOps: NodeOperation[] }> = []
    const [hostService, serviceTransport] = createInMemoryTransportPair()
    const service = bootServiceThread({
      transport: serviceTransport,
      manifest,
      initialPath: PAGE,
    })
    const connector = createHarnessRenderConnector({
      manifest,
      artifacts: { templates: createTemplates() },
      initialPath: PAGE,
      renderer: {
        mountServicePage: (request) => {
          serviceMounts.push({
            pageId: request.pageId,
            nodeOps: request.nodeOps,
          })
        },
      },
    })
    const host = createTestHost({
      serviceTransport: hostService,
      renderConnector: connector,
      manifest,
      initialPath: PAGE,
    })
    const globalObject = globalThis as unknown as Record<string, unknown>
    ;(globalObject.App as (options: Record<string, unknown>) => unknown)({})
    ;(globalObject.Page as (options: Record<string, unknown>) => unknown)({
      data: { label: 'before' },
    })
    await host.bootstrap()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(serviceMounts.some((entry) => entry.nodeOps.length > 0)).toBe(true)
    await host.close()
  })

  test('reports nodeOps payload sizes with zero legacy snapshot overhead', async () => {
    const manifest = createManifest()
    const payloads: TreePayloadInfo[] = []
    const [hostService, serviceTransport] = createInMemoryTransportPair()
    const service = bootServiceThread({
      transport: serviceTransport,
      manifest,
      initialPath: PAGE,
      treeProtocol: {
        onPayload: (info) => payloads.push(info),
      },
    })
    const connector = createHarnessRenderConnector({
      manifest,
      artifacts: { templates: createTemplates() },
      initialPath: PAGE,
      renderer: {
        mountServicePage: () => {},
        applyNodeOperations: () => {},
      },
    })
    const host = createTestHost({
      serviceTransport: hostService,
      renderConnector: connector,
      manifest,
      initialPath: PAGE,
    })
    const globalObject = globalThis as unknown as Record<string, unknown>
    ;(globalObject.App as (options: Record<string, unknown>) => unknown)({})
    ;(globalObject.Page as (options: Record<string, unknown>) => unknown)({
      data: { label: 'before' },
    })
    await host.bootstrap()
    await new Promise((resolve) => setTimeout(resolve, 20))

    service.activePage?.setData({ label: 'after' })
    await new Promise((resolve) => setTimeout(resolve, 20))

    const flow = payloads.find((entry) => entry.kind === 'flow')
    const patch = payloads.find((entry) => entry.kind === 'patch')
    expect(flow).toBeDefined()
    expect(flow?.nodeOpsBytes).toBeGreaterThan(0)
    expect(flow?.definitionsBytes).toBe(0)

    expect(patch).toBeDefined()
    expect(patch?.nodeOpsBytes).toBeGreaterThan(0)
    expect(patch?.definitionsBytes).toBe(0)
    await host.close()
  })
})
