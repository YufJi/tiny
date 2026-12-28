import { describe, expect, it } from 'vitest';
import {
  BridgeConnection,
  createInMemoryTransportPair,
  createMessage,
  type ProtocolMessage,
  validateEnvelope,
  validateTraceContext,
} from '../src/index';

describe('bridge trace context (ADR-0037 Phase 1)', () => {
  it('validates optional trace context and omits it when disabled', () => {
    const plain = createMessage({
      kind: 'event',
      domain: 'tree',
      method: 'patch',
      source: 'service',
      target: 'host',
      payload: { ok: true },
    });
    expect(plain.trace).toBeUndefined();
    expect(validateEnvelope(plain)).toBe(plain);

    const traced = createMessage({
      kind: 'event',
      domain: 'tree',
      method: 'patch',
      source: 'service',
      target: 'host',
      payload: { ok: true },
      trace: { traceId: 1, spanId: 7, parentSpanId: 2, tsUs: 1234.5 },
    });
    expect(validateEnvelope(traced).trace).toEqual({
      traceId: 1,
      spanId: 7,
      parentSpanId: 2,
      tsUs: 1234.5,
    });

    expect(() => validateTraceContext({ traceId: -1, spanId: 1, tsUs: 0 })).toThrow();
    expect(() => validateTraceContext({ traceId: 1, spanId: 1, tsUs: Number.NaN })).toThrow();
  });

  it('attaches trace context via setTraceProvider only when enabled', async () => {
    const [hostTransport, serviceTransport] = createInMemoryTransportPair();
    const host = new BridgeConnection({ localRole: 'host', peerRole: 'service', transport: hostTransport });
    const service = new BridgeConnection({ localRole: 'service', peerRole: 'host', transport: serviceTransport });

    const received: ProtocolMessage[] = [];
    host.onEvent('tree', 'patch', (msg) => received.push(msg));

    service.sendEvent('tree', 'patch', { step: 1 });
    await service.flush();
    expect(received[0]?.trace).toBeUndefined();

    let nextSpan = 10;
    service.setTraceProvider(() => ({ traceId: 42, spanId: nextSpan++, tsUs: 5000 }));
    service.sendEvent('tree', 'patch', { step: 2 });
    await service.flush();
    expect(received[1]?.trace).toEqual({ traceId: 42, spanId: 10, tsUs: 5000 });

    service.setTraceProvider(null);
    service.sendEvent('tree', 'patch', { step: 3 });
    await service.flush();
    expect(received[2]?.trace).toBeUndefined();

    await host.close();
    await service.close();
  });
});
