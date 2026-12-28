import { describe, expect, it } from 'vitest'
import {
  BridgeConnection,
  createInMemoryTransportPair,
  type ProtocolMessage,
  type TraceSpansBatchPayload,
} from '@tiny-devkit/bridge'
import { RuntimeTracer } from '../src/shared/trace'

describe('RuntimeTracer (ADR-0037 Phase 1)', () => {
  it('stays zero-overhead when disabled and flushes spans on traceControl toggle', async () => {
    const [hostTransport, serviceTransport] = createInMemoryTransportPair()
    const host = new BridgeConnection({ localRole: 'host', peerRole: 'service', transport: hostTransport })
    const service = new BridgeConnection({ localRole: 'service', peerRole: 'host', transport: serviceTransport })

    const batches: Array<TraceSpansBatchPayload & { finalFlush?: boolean }> = []
    const receivedEvents: ProtocolMessage[] = []
    host.onEvent('diagnostic', 'diagnostic.traceSpans', (msg) => {
      batches.push(msg.payload as TraceSpansBatchPayload & { finalFlush?: boolean })
    })
    host.onEvent('tree', 'patch', (msg) => {
      receivedEvents.push(msg)
    })

    let clockUs = 10_000
    const tracer = new RuntimeTracer({
      lane: 'service',
      connection: service,
      nowUs: () => clockUs,
      flushThreshold: 10,
    })

    // Disabled by default: nothing recorded, no trace header attached
    expect(tracer.isEnabled()).toBe(false)
    tracer.span('service.setData', 'service', () => {
      clockUs += 250
    })
    service.sendEvent('tree', 'patch', { step: 0 })
    await service.flush()
    expect(receivedEvents[0]?.trace).toBeUndefined()
    expect(batches).toHaveLength(0)

    // Host sends runtime.traceControl { enabled: true }
    host.sendEvent('runtime', 'traceControl', { enabled: true })
    await host.flush()
    expect(tracer.isEnabled()).toBe(true)

    tracer.span('service.setData', 'service', () => {
      clockUs += 300
    }, { pageId: 'page-1', args: { keyCount: 2 } })
    tracer.recordFlow('tree.patch', 'tree', 's', 'ack:t1', { pageId: 'page-1' })

    service.sendEvent('tree', 'patch', { step: 1, ack: ['t1'] })
    await service.flush()
    expect(receivedEvents[1]?.trace).toBeDefined()
    expect(receivedEvents[1]?.trace?.spanId).toBe(1)

    // Host sends runtime.traceControl { enabled: false } -> triggers finalFlush
    host.sendEvent('runtime', 'traceControl', { enabled: false })
    await host.flush()
    expect(tracer.isEnabled()).toBe(false)

    expect(batches).toHaveLength(1)
    expect(batches[0]?.lane).toBe('service')
    expect(batches[0]?.finalFlush).toBe(true)
    expect(batches[0]?.spans.map((s) => s.name)).toEqual(['service.setData', 'tree.patch'])
    expect(batches[0]?.spans[0]?.durUs).toBe(300)
    expect(batches[0]?.spans[1]).toMatchObject({ ph: 's', flowId: 'ack:t1' })

    // Trace header detached again after disable
    service.sendEvent('tree', 'patch', { step: 2 })
    await service.flush()
    expect(receivedEvents[2]?.trace).toBeUndefined()

    tracer.dispose()
    await host.close()
    await service.close()
  })
})
