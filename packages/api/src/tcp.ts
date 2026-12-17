import type { ApiContext, ApiHost } from './context'
import { callHost, runApi } from './run-api'

/**
 * Raw TCP/UDP sockets (`wx.createTCPSocket` / `wx.createUDPSocket`).
 *
 * The host owns the network connections. Events arrive through the global hub
 * as `tcpSocketEvent` / `udpSocketEvent` with a per-socket id, and message
 * payloads cross the bridge as base64.
 */
type Listener = (payload: unknown) => void

const TCP_EVENT = 'tcpSocketEvent'
const UDP_EVENT = 'udpSocketEvent'

function bytesOf(value: unknown): Uint8Array | undefined {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  return undefined
}

function toBase64(value: unknown): string {
  const bytes = bytesOf(value)
  if (!bytes) return ''
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(base64: string): ArrayBuffer {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

function messageOf(payload: Record<string, unknown>): Record<string, unknown> {
  const message: Record<string, unknown> = {}
  if (typeof payload.data === 'string') {
    message.message = payload.isBuffer === true ? fromBase64(payload.data) : payload.data
  }
  if (payload.remoteAddress !== undefined) message.remoteInfo = {
    address: payload.remoteAddress,
    port: payload.remotePort,
  }
  return message
}

export function createTcpApi(context: ApiContext): ApiHost {
  const tcpHandlers = new Map<string, Map<string, Listener[]>>()
  const udpHandlers = new Map<string, Map<string, Listener[]>>()
  let nextId = 0
  const allocId = (prefix: string): string => {
    nextId += 1
    return `${prefix}-${Date.now().toString(36)}-${nextId}`
  }

  const listen = (event: string, handlers: Map<string, Map<string, Listener[]>>) => {
    context.events?.on(event, (payload) => {
      const entry = payload as { socketId?: unknown; type?: unknown } | undefined
      const socketId = typeof entry?.socketId === 'string' ? entry.socketId : ''
      const type = typeof entry?.type === 'string' ? entry.type : ''
      const listeners = handlers.get(socketId)?.get(type) ?? []
      for (const listener of listeners) {
        if (type === 'message') listener(messageOf(entry as Record<string, unknown>))
        else if (type === 'error') listener({ errMsg: (entry as { message?: unknown })?.message ?? 'socket error' })
        else listener({})
      }
    })
  }
  listen(TCP_EVENT, tcpHandlers)
  listen(UDP_EVENT, udpHandlers)

  const addListener = (
    handlers: Map<string, Map<string, Listener[]>>,
    socketId: string,
    type: string,
    listener: unknown,
  ): void => {
    if (typeof listener !== 'function') return
    const table = handlers.get(socketId) ?? new Map<string, Listener[]>()
    const list = table.get(type) ?? []
    list.push(listener as Listener)
    table.set(type, list)
    handlers.set(socketId, table)
  }

  return {
    createTCPSocket: () => {
      const socketId = allocId('wx-tcp')
      tcpHandlers.set(socketId, new Map())
      return {
        connect: (options: unknown = {}) => {
          const params = (options ?? {}) as { address?: unknown; port?: unknown; timeout?: unknown }
          return callHost(context, 'tcp.connect', {
            socketId,
            address: String(params.address ?? ''),
            port: Number(params.port ?? 0),
            timeout: Number(params.timeout ?? 10),
          })
        },
        write: (data: unknown) => {
          const isBuffer = typeof data !== 'string'
          return callHost(context, 'tcp.write', {
            socketId,
            data: isBuffer ? toBase64(data) : String(data ?? ''),
            isBuffer,
          })
        },
        close: () => callHost(context, 'tcp.close', { socketId }),
        onConnect: (listener: unknown) => addListener(tcpHandlers, socketId, 'connect', listener),
        onClose: (listener: unknown) => addListener(tcpHandlers, socketId, 'close', listener),
        onError: (listener: unknown) => addListener(tcpHandlers, socketId, 'error', listener),
        onMessage: (listener: unknown) => addListener(tcpHandlers, socketId, 'message', listener),
      }
    },
    createUDPSocket: () => {
      const socketId = allocId('wx-udp')
      udpHandlers.set(socketId, new Map())
      return {
        bind: (options: unknown = {}) => {
          const params = (options ?? {}) as { address?: unknown; port?: unknown }
          return callHost(context, 'udp.bind', {
            socketId,
            address: String(params.address ?? ''),
            port: Number(params.port ?? 0),
          })
        },
        send: (options: unknown = {}) => {
          const params = (options ?? {}) as { address?: unknown; port?: unknown; message?: unknown }
          const message = params.message
          const isBuffer = typeof message !== 'string'
          return callHost(context, 'udp.send', {
            socketId,
            address: String(params.address ?? ''),
            port: Number(params.port ?? 0),
            data: isBuffer ? toBase64(message) : String(message ?? ''),
            isBuffer,
          })
        },
        close: () => callHost(context, 'udp.close', { socketId }),
        onClose: (listener: unknown) => addListener(udpHandlers, socketId, 'close', listener),
        onError: (listener: unknown) => addListener(udpHandlers, socketId, 'error', listener),
        onMessage: (listener: unknown) => addListener(udpHandlers, socketId, 'message', listener),
      }
    },
    getLocalIPAddress: (params: unknown = {}) => runApi(params, 'getLocalIPAddress', async () => {
      const result = await callHost(context, 'device.localIP') as { localip?: unknown }
      return { localip: String(result?.localip ?? '') }
    }),
  }
}
