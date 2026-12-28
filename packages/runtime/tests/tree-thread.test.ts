import { describe, expect, test } from 'vitest'
import { BridgeConnection, createInMemoryTransportPair } from '@tiny-devkit/bridge'
import { bootTreeThread } from '../src/render/thread'
import {
  COMPONENT_CONTROL,
  encodeTsno,
  QUERY_CONTROL,
  TREE_PROTOCOL,
  type ComponentDefinitionPayload,
  type NodeOperation,
  type ServicePageMount,
} from '../src/tree-protocol/protocol'
import { createRenderConnection } from './helpers/render-connection'

describe('tree thread', () => {
  test('mounts service-owned page operations, definitions, styles and tabBar', async () => {
    const [hostTransport, renderTransport] = createInMemoryTransportPair()
    const mounts: Array<ServicePageMount & { nodeOps: NodeOperation[] }> = []
    const tabBars: ServicePageMount[] = []
    const definitions: Record<string, ComponentDefinitionPayload>[] = []
    const styles: string[][] = []

    bootTreeThread({
      connection: createRenderConnection(renderTransport),
      renderer: {
        mountServicePage: (request) => mounts.push(request),
        mountTabBarPage: (request) => tabBars.push(request),
        setComponentDefinitions: (next) => definitions.push(next),
        applyStyles: (next) => styles.push(next),
      },
    })

    const host = new BridgeConnection({
      localRole: 'host',
      peerRole: 'render',
      transport: hostTransport,
      respondToHello: false,
    })
    await host.handshake()

    const nodeOps: NodeOperation[] = [
      { op: 'createComponent', id: 'page-1', shadowId: 'shadow-1', tag: 'page' },
      { op: 'setComponentPath', id: 'page-1', path: 'pages/index/index' },
      { op: 'createElement', id: 'view-1', tag: 'view' },
      { op: 'appendChild', parent: 'shadow-1', child: 'view-1' },
    ]
    host.sendEvent('tree', 'flow', {
      pageId: 'page-1',
      pagePath: 'pages/index/index',
      pageScope: 'tiny-pages-index-index',
      pageFrame: { rootViewId: 'page-1' },
      styles: ['.box { color: red; }'],
      messages: [
        { type: 'define', path: 'components/card/card', definition: { path: 'components/card/card', properties: {} } },
        { type: 'ready' },
      ],
      nodeOpsAttachment: 0,
      tabFrame: {
        pageId: 'page-1',
        rootViewId: 'tab-1',
        pagePath: 'custom-tab-bar/index',
      },
    }, { pageId: 'page-1', attachments: [encodeTsno(nodeOps)] })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(definitions).toEqual([{
      'components/card/card': { path: 'components/card/card', properties: {} },
    }])
    expect(mounts).toEqual([{
      pageId: 'page-1',
      rootViewId: 'page-1',
      pagePath: 'pages/index/index',
      scope: 'tiny-pages-index-index',
      nodeOps,
    }])
    expect(tabBars).toEqual([{
      pageId: 'page-1',
      rootViewId: 'tab-1',
      pagePath: 'custom-tab-bar/index',
    }])
    expect(styles).toEqual([['.box { color: red; }']])
  })

  test('installs patch definitions before componentData and nodeOps', async () => {
    const [hostTransport, renderTransport] = createInMemoryTransportPair()
    const order: string[] = []
    const definitions: string[] = []
    const appliedOps: NodeOperation[][] = []
    bootTreeThread({
      connection: createRenderConnection(renderTransport),
      renderer: {
        mountServicePage: () => {},
        setComponentDefinitions: (next) => {
          definitions.push(...Object.keys(next))
          order.push('definitions')
        },
        setComponentData: () => order.push('componentData'),
        applyNodeOperations: (ops) => {
          appliedOps.push(ops)
          order.push('nodeOps')
        },
      },
    })
    const host = new BridgeConnection({
      localRole: 'host',
      peerRole: 'render',
      transport: hostTransport,
      respondToHello: false,
    })
    await host.handshake()

    host.sendEvent('tree', 'patch', {
      pageId: 'page-1',
      definitions: [{ path: 'components/card/card', properties: {} }],
      componentData: { 'card-1': { label: 'new' } },
      nodeOpsAttachment: 0,
    }, { pageId: 'page-1', attachments: [encodeTsno([{ op: 'setText', id: 'text-1', text: 'updated' }])] })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(definitions).toEqual(['components/card/card'])
    expect(appliedOps).toEqual([[{ op: 'setText', id: 'text-1', text: 'updated' }]])
    expect(order).toEqual(['definitions', 'componentData', 'nodeOps'])
  })

  test('forwards render events with pageId to the host', async () => {
    const [hostTransport, renderTransport] = createInMemoryTransportPair()
    const received: unknown[] = []
    let emitEvent: ((event: { id: string; name: string; detail?: unknown }) => void) | undefined

    bootTreeThread({
      connection: createRenderConnection(renderTransport),
      initialPageId: 'page-1',
      renderer: {
        mountServicePage: () => {},
        setEventSink: (sink) => {
          emitEvent = sink
        },
      },
    })

    const host = new BridgeConnection({
      localRole: 'host',
      peerRole: 'render',
      transport: hostTransport,
      respondToHello: false,
    })
    host.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.event, (message) => {
      received.push(message.payload)
    })
    await host.handshake()

    emitEvent?.({ id: 'view-1', name: 'tap', detail: { x: 1, y: 2 } })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(received[0]).toMatchObject({
      id: 'view-1',
      name: 'tap',
      pageId: 'page-1',
      detail: { x: 1, y: 2 },
    })
  })

  test('routes opaque listener returns back to the renderer by token', async () => {
    const [hostTransport, renderTransport] = createInMemoryTransportPair()
    const returns: Array<{ eventToken: string; result: unknown }> = []
    bootTreeThread({
      connection: createRenderConnection(renderTransport),
      initialPageId: 'page-1',
      renderer: {
        mountServicePage: () => {},
        applyEventReturn: (request) => returns.push(request),
      },
    })
    const host = new BridgeConnection({
      localRole: 'host',
      peerRole: 'render',
      transport: hostTransport,
      respondToHello: false,
    })
    await host.handshake()

    host.sendEvent('tree', 'eventReturn', {
      eventToken: 'token-1',
      result: { value: '2' },
    }, { pageId: 'page-1' })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(returns).toEqual([{ eventToken: 'token-1', result: { value: '2' } }])
  })

  test('bridges intersection observers to the renderer', async () => {
    const [hostTransport, renderTransport] = createInMemoryTransportPair()
    const entries: unknown[] = []
    let observed: Record<string, unknown> | undefined
    let cleaned = false
    const rect = () => ({ left: 0, top: 0, right: 120, bottom: 40, width: 120, height: 40 })

    bootTreeThread({
      connection: createRenderConnection(renderTransport),
      initialPageId: 'page-1',
      renderer: {
        mountServicePage: () => {},
        observeIntersection: (request, emit) => {
          observed = request as unknown as Record<string, unknown>
          emit([{
            viewId: 'view',
            boundingClientRect: rect(),
            intersectionRect: rect(),
            relativeRect: rect(),
            intersectionRatio: 1,
            time: 1,
          }])
          return () => { cleaned = true }
        },
      },
    })
    const host = new BridgeConnection({
      localRole: 'host',
      peerRole: 'render',
      transport: hostTransport,
      respondToHello: false,
    })
    host.onEvent(QUERY_CONTROL.domain, QUERY_CONTROL.intersection, (message) => {
      entries.push(message.payload)
    })
    await host.handshake()

    const result = await host.control(QUERY_CONTROL.domain, QUERY_CONTROL.intersection, {
      action: 'observe',
      observerId: 'observer-1',
      viewIds: ['view'],
      thresholds: [0.5],
    }, { pageId: 'page-1' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(result).toMatchObject({ status: 'observing' })
    expect(observed).toMatchObject({ observerId: 'observer-1', viewIds: ['view'], thresholds: [0.5] })
    expect(entries[0]).toMatchObject({
      observerId: 'observer-1',
      entries: [{ viewId: 'view', intersectionRatio: 1 }],
    })

    await host.control(QUERY_CONTROL.domain, QUERY_CONTROL.intersection, {
      action: 'disconnect',
      observerId: 'observer-1',
    }, { pageId: 'page-1' })
    expect(cleaned).toBe(true)
  })

  test('defers ack and pageReady until the renderer rendered the batch', async () => {
    const [hostTransport, renderTransport] = createInMemoryTransportPair()
    const order: string[] = []
    let release: (() => void) | undefined
    bootTreeThread({
      connection: createRenderConnection(renderTransport),
      renderer: {
        mountServicePage: () => order.push('mount'),
        applyNodeOperations: () => order.push('patch'),
        whenRendered: () => new Promise<void>((resolve) => {
          release = () => resolve()
        }),
      },
    })
    const host = new BridgeConnection({
      localRole: 'host',
      peerRole: 'render',
      transport: hostTransport,
      respondToHello: false,
    })
    host.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.ack, () => order.push('ack'))
    host.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.pageReady, () => order.push('pageReady'))
    await host.handshake()

    host.sendEvent('tree', 'patch', {
      pageId: 'page-1',
      nodeOpsAttachment: 0,
      ack: ['batch-1'],
    }, { pageId: 'page-1', attachments: [encodeTsno([{ op: 'setText', id: 'text-1', text: 'updated' }])] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(order).toEqual(['patch'])
    expect(release).toBeTypeOf('function')
    release!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(order).toEqual(['patch', 'ack'])

    release = undefined
    host.sendEvent('tree', 'flow', {
      pageId: 'page-1',
      pagePath: 'pages/index/index',
      pageFrame: { rootViewId: 'page' },
      messages: [{ type: 'ready' }],
      nodeOpsAttachment: 0,
    }, { pageId: 'page-1', attachments: [encodeTsno([{ op: 'createComponent', id: 'page', shadowId: 'shadow', tag: 'page' }])] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(order).toContain('mount')
    expect(order).not.toContain('pageReady')
    release!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(order.at(-1)).toBe('pageReady')
  })

  test('forwards component commands to the renderer', async () => {
    const [hostTransport, renderTransport] = createInMemoryTransportPair()
    const requests: Array<{ method: string; selector?: string }> = []
    bootTreeThread({
      connection: createRenderConnection(renderTransport),
      renderer: {
        mountServicePage: () => {},
        invokeComponent: (request) => {
          requests.push({ method: request.method, selector: request.selector })
          if (request.method === 'getScale') return { status: 'ok', value: { scale: 16 } }
          return { status: 'unsupported-method', method: request.method }
        },
      },
    })
    const host = new BridgeConnection({
      localRole: 'host',
      peerRole: 'render',
      transport: hostTransport,
      respondToHello: false,
    })
    await host.handshake()

    await expect(host.control(
      COMPONENT_CONTROL.domain,
      COMPONENT_CONTROL.invoke,
      { selector: '#map', method: 'getScale' },
      { pageId: 'page-1' },
    )).resolves.toEqual({ status: 'ok', value: { scale: 16 } })

    await expect(host.control(
      COMPONENT_CONTROL.domain,
      COMPONENT_CONTROL.invoke,
      { selector: '#map', method: 'takePhoto' },
      { pageId: 'page-1' },
    )).resolves.toEqual({ status: 'unsupported-method', method: 'takePhoto' })

    expect(requests).toEqual([
      { method: 'getScale', selector: '#map' },
      { method: 'takePhoto', selector: '#map' },
    ])
  })

  test('component commands fail honestly without a renderer hook', async () => {
    const [hostTransport, renderTransport] = createInMemoryTransportPair()
    bootTreeThread({
      connection: createRenderConnection(renderTransport),
      renderer: { mountServicePage: () => {} },
    })
    const host = new BridgeConnection({
      localRole: 'host',
      peerRole: 'render',
      transport: hostTransport,
      respondToHello: false,
    })
    await host.handshake()
    await expect(host.control(
      COMPONENT_CONTROL.domain,
      COMPONENT_CONTROL.invoke,
      { selector: '#map', method: 'getScale' },
      { pageId: 'page-1' },
    )).resolves.toEqual({
      status: 'unsupported-method',
      method: 'getScale',
    })
  })
})
