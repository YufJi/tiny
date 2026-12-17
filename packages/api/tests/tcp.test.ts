import { describe, expect, test } from 'vitest'
import type { ApiContext } from '../src'
import { createApiHost, createGlobalEventHub } from '../src'

function createHost(handlers: Record<string, (params: Record<string, unknown>) => unknown> = {}) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = []
  const events = createGlobalEventHub()
  const connection = {
    sendDiagnostic: () => undefined,
    call: (domain: string, method: string, params: Record<string, unknown> = {}) => {
      calls.push({ method, params })
      return Promise.resolve(handlers[method]?.(params) ?? { errMsg: `${method}:ok` })
    },
    callSync: () => undefined,
  }
  const context = {
    connection,
    events,
    apiName: 'wx',
    apiNamespaces: ['wx'],
    launchOptions: {},
    getCurrentPagePath: () => 'pages/index/index',
    pageId: 'page-1',
  } as unknown as ApiContext
  return {
    host: createApiHost(context) as unknown as Record<string, (...args: unknown[]) => any>,
    calls,
    events,
  }
}

describe('TCP and UDP sockets', () => {
  test('TCP connect/write/close reach the host with a socket id', async () => {
    const { host, calls } = createHost()
    const socket = host.createTCPSocket()
    await socket.connect({ address: '127.0.0.1', port: 8080 })
    await socket.write('hello')
    await socket.write(new Uint8Array([1, 2, 3]).buffer)
    await socket.close()

    expect(calls[0]).toMatchObject({
      method: 'tcp.connect',
      params: { address: '127.0.0.1', port: 8080 },
    })
    expect(calls[0].params.socketId).toBeTruthy()
    expect(calls[1].params).toMatchObject({ data: 'hello', isBuffer: false })
    expect(calls[2].params).toMatchObject({ data: 'AQID', isBuffer: true })
    expect(calls[3].method).toBe('tcp.close')
  })

  test('TCP messages are delivered through the hub', async () => {
    const { host, events, calls } = createHost()
    const socket = host.createTCPSocket()
    const messages: Array<Record<string, unknown>> = []
    const connected: unknown[] = []
    socket.onMessage((payload: unknown) => messages.push(payload as Record<string, unknown>))
    socket.onConnect((payload: unknown) => connected.push(payload))
    await socket.connect({ address: '127.0.0.1', port: 8080 })
    const socketId = calls[0].params.socketId as string
    events.emit('tcpSocketEvent', { socketId, type: 'connect' })
    events.emit('tcpSocketEvent', { socketId, type: 'message', data: 'AQI=', isBuffer: true })
    expect(connected).toEqual([{}])
    expect([...new Uint8Array(messages[0].message as ArrayBuffer)]).toEqual([1, 2])
  })

  test('UDP messages carry the remote address', async () => {
    const { host, events, calls } = createHost()
    const socket = host.createUDPSocket()
    const messages: Array<Record<string, unknown>> = []
    socket.onMessage((payload: unknown) => messages.push(payload as Record<string, unknown>))
    await socket.bind({ address: '0.0.0.0', port: 9000 })
    const socketId = calls[0].params.socketId as string
    events.emit('udpSocketEvent', {
      socketId,
      type: 'message',
      data: 'cGluZw==',
      isBuffer: true,
      remoteAddress: '10.0.0.2',
      remotePort: 53,
    })
    expect(messages[0].remoteInfo).toEqual({ address: '10.0.0.2', port: 53 })
  })

  test('UDP bind/send forward addresses and payloads', async () => {
    const { host, calls } = createHost()
    const socket = host.createUDPSocket()
    await socket.bind({ address: '0.0.0.0', port: 9000 })
    await socket.send({ address: '127.0.0.1', port: 9001, message: 'ping' })
    await socket.send({ address: '127.0.0.1', port: 9001, message: new Uint8Array([4, 5]).buffer })
    expect(calls[0]).toMatchObject({ method: 'udp.bind', params: { address: '0.0.0.0', port: 9000 } })
    expect(calls[1].params).toMatchObject({ address: '127.0.0.1', port: 9001, data: 'ping', isBuffer: false })
    expect(calls[2].params).toMatchObject({ data: 'BAU=', isBuffer: true })
  })

  test('getLocalIPAddress returns the host address', async () => {
    const { host } = createHost({
      'device.localIP': () => ({ localip: '192.168.1.10' }),
    })
    await expect(host.getLocalIPAddress({})).resolves.toEqual({ localip: '192.168.1.10' })
  })
})
