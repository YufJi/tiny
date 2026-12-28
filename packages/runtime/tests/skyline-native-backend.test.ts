import { describe, expect, test, vi } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import { WECHAT_RUNTIME_COMPATIBILITY, type Manifest } from '@tiny-devkit/manifest'
import { BridgeConnection, createInMemoryTransportPair } from '@tiny-devkit/bridge'
import { createApiHost } from '@tiny-devkit/api'
import {
  bootServiceThread,
  decodeTsno,
  TREE_PROTOCOL,
  type NodeOperation,
  type SkylineNativeBackend,
} from '../src/index'

function compileSkylineTemplates(entries: Record<string, string>) {
  const group = TmplGroup.newDev({
    directivePrefix: 'wx',
    templateExtension: '.wxml',
    templateScriptExtension: '.wxs',
  })
  for (const [pagePath, source] of Object.entries(entries)) {
    group.addTmpl(pagePath, source)
  }
  const groupList = new Function(`return ${group.getTmplGenObjectGroups()}`)() as Record<string, unknown>
  return {
    groupList,
    content(pagePath: string, name = '') {
      const entry = groupList[pagePath]
      if (!entry) throw new Error(`template not found: ${pagePath}`)
      return (entry as (n?: string) => unknown)(name)
    },
  }
}

describe('Zero-JSON SkylineNativeBackend (ADR-0036 P1-4)', () => {
  test('routes Skyline nodeOps straight to SkylineNativeBackend with zero nodeOps JSON patches over bridge', async () => {
    const [serviceTransport, hostTransport] = createInMemoryTransportPair()
    const sentFrames: Array<{ domain: string; method: string; payload: Record<string, unknown> }> = []
    hostTransport.onFrame((frame) => {
      for (const msg of frame.messages) {
        if (msg.kind === 'event') {
          sentFrames.push({
            domain: msg.domain,
            method: msg.method,
            payload: (msg.payload ?? {}) as Record<string, unknown>,
          })
        }
      }
    })
    const hostConn = new BridgeConnection({ transport: hostTransport, localRole: 'host', peerRole: 'service' })
    const serviceConn = new BridgeConnection({ transport: serviceTransport, localRole: 'service', peerRole: 'host' })

    const nativeOps: Array<{ pageId: string; ops: readonly NodeOperation[]; bytes: number }> = []
    const flushed: string[] = []
    const destroyed: string[] = []
    const skylineBackend: SkylineNativeBackend = {
      ensurePage: vi.fn(),
      destroyPage: (pageId) => destroyed.push(pageId),
      clearStyleSheets: vi.fn(),
      appendSourceStylesheet: vi.fn(),
      applyOperationsBinary: (pageId, tsnoBytes) => nativeOps.push({
        pageId,
        ops: decodeTsno(tsnoBytes),
        bytes: tsnoBytes.byteLength,
      }),
      flush: (pageId) => flushed.push(pageId),
    }

    const templates = compileSkylineTemplates({
      'pages/home/index': '<view class="box"><text>{{label}}</text></view>',
    })

    const manifest: Manifest = {
      schemaVersion: 2,
      runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
      entries: { service: 'service.js', templates: 'templates.js' },
      app: {
        path: 'app',
        configuration: {
          path: 'app.json',
          sourcePath: 'app.json',
          effective: { renderer: 'skyline', componentFramework: 'glass-easel' },
        },
      },
      pages: [
        {
          path: 'pages/home/index',
          configuration: {
            path: 'pages/home/index.json',
            sourcePath: 'pages/home/index.json',
            effective: { renderer: 'skyline' },
          },
        },
      ],
      components: [],
      scripts: [],
      templates: [],
      styles: [],
      assets: [],
      subPackages: [],
    }

    const apiHost = createApiHost({
      connection: serviceConn,
      apiName: 'wx',
      apiNamespaces: ['wx'],
    })

    const runtime = bootServiceThread({
      connection: serviceConn,
      apiHost,
      manifest,
      initialPath: 'pages/home/index',
      skylineBackend,
      loadTemplates: () => templates,
      loadArtifacts: async () => {
        const g = globalThis as unknown as {
          App: (opts: Record<string, unknown>) => void
          Page: (opts: Record<string, unknown>) => void
        }
        g.App({})
        g.Page({ data: { label: 'Hello Skyline' } })
      },
    })

    await hostConn.handshake()
    await hostConn.control('runtime', 'bootstrap', { initialPath: 'pages/home/index' })
    const activePage = runtime.activePage
    expect(activePage).not.toBeNull()
    expect(nativeOps.length).toBeGreaterThan(0)
    expect(flushed).toContain(activePage!.pageId)

    // Initial flow frame carries zero `nodeOpsAttachment` because TSNO bytes went directly to `skylineBackend`.
    const flowFrame = sentFrames.find(
      (f) => f.domain === TREE_PROTOCOL.domain && f.method === TREE_PROTOCOL.flow,
    )
    expect(flowFrame).toBeDefined()
    expect(flowFrame?.payload.nodeOpsAttachment).toBeUndefined()
    expect(flowFrame?.payload.nodeOps).toBeUndefined()

    // Trigger setData -> ops go directly to skylineBackend; ZERO `tree.patch` JSON frames cross bridge!
    sentFrames.length = 0
    nativeOps.length = 0
    let callbackFired = false
    activePage!.setData({ label: 'Updated Zero-JSON' }, () => {
      callbackFired = true
    })
    await new Promise((resolve) => setTimeout(resolve, 25))

    expect(callbackFired).toBe(true)
    expect(nativeOps.some((batch) => batch.ops.some((op) => op.op === 'setText'))).toBe(true)
    const patchFrames = sentFrames.filter(
      (f) => f.domain === TREE_PROTOCOL.domain && f.method === TREE_PROTOCOL.patch,
    )
    expect(patchFrames).toHaveLength(0)
  })
})
