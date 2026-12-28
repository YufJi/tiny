import { ProtocolError, toProtocolErrorPayload } from './errors';
import {
  createMessage,
  createReply,
  PROTOCOL_VERSION,
  type ProtocolDomain,
  type ProtocolKind,
  type ProtocolMessage,
  type ProtocolReplyPayload,
  type ProtocolRole,
  validateEnvelope,
} from './message';
import type { TraceContext } from './trace';
import {
  createTransportFrame,
  getHostBridge,
  HOST_BRIDGE_GLOBAL,
  type Transport,
  type TransportFrame,
  validateTransportFrame,
} from './transport';

export type ProtocolCallHandler = (message: ProtocolMessage) => unknown | Promise<unknown>;

export type ProtocolEventHandler = (message: ProtocolMessage, attachments?: readonly Uint8Array[]) => void;

export type ConnectionOptions = {
  localRole: ProtocolRole;
  peerRole: ProtocolRole;
  transport: Transport;
  defaultTimeoutMs?: number;
  capabilities?: Record<string, unknown>;
  respondToHello?: boolean;
};

type PendingCall = {
  resolve: (value: unknown) => void;
  reject: (error: ProtocolError) => void;
  timer?: ReturnType<typeof setTimeout>;
};

type ReadyWaiter = {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: ProtocolError) => void;
};

/** Connect using the host handle injected under `HOST_BRIDGE_GLOBAL`. */
export function connectHostBridge(options: Omit<ConnectionOptions, 'transport'>): BridgeConnection {
  const transport = getHostBridge();
  if (!transport) {
    throw new ProtocolError('TRANSPORT_CLOSED', `No host bridge handle is installed under ${HOST_BRIDGE_GLOBAL}`);
  }
  return new BridgeConnection({ ...options, transport });
}

export class BridgeConnection {
  readonly localRole: ProtocolRole;
  readonly peerRole: ProtocolRole;
  private readonly transport: Transport;
  private readonly defaultTimeoutMs: number;
  private readonly capabilities: Record<string, unknown>;
  private readonly callHandlers = new Map<string, ProtocolCallHandler>();
  private readonly eventHandlers = new Map<string, ProtocolEventHandler>();
  private readonly pendingCalls = new Map<string, PendingCall>();
  private readonly batchedMessages = new Map<string, Array<{ message: ProtocolMessage; attachments?: Uint8Array[] }>>();
  private readonly removeFrameListener: () => void;
  private closed = false;
  private flushScheduled = false;
  private readyWaiter: ReadyWaiter | null = null;
  private traceProvider: (() => TraceContext | undefined) | null = null;

  constructor(options: ConnectionOptions) {
    this.localRole = options.localRole;
    this.peerRole = options.peerRole;
    this.transport = options.transport;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
    this.capabilities = options.capabilities ?? {};
    this.removeFrameListener = this.transport.onFrame((frame) => this.handleFrame(frame));

    if (options.respondToHello ?? this.localRole !== 'host') {
      this.onCall('runtime', 'hello', async () => {
        const payload = this.handshakePayload();
        await this.control('runtime', 'ready', payload);
        return payload;
      });
    } else {
      this.onControl('runtime', 'ready', async (message) => {
        const payload = message.payload as Record<string, unknown>;
        this.readyWaiter?.resolve(payload);
        this.readyWaiter = null;
        return { accepted: true };
      });
    }
  }

  async handshake(capabilities: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    if (this.localRole !== 'host') {
      throw new ProtocolError('INVALID_ENVELOPE', 'Only the host can initiate a handshake');
    }

    const ready = new Promise<Record<string, unknown>>((resolve, reject) => {
      this.readyWaiter = { resolve, reject };
    });
    try {
      await this.call('runtime', 'hello', {
        protocolVersion: PROTOCOL_VERSION,
        role: this.localRole,
        capabilities: { ...this.capabilities, ...capabilities },
      });
      return await ready;
    } catch (error) {
      this.readyWaiter?.reject(
        error instanceof ProtocolError ? error : new ProtocolError('HANDLER_ERROR', String(error))
      );
      this.readyWaiter = null;
      throw error;
    }
  }

  /**
   * Attach an optional trace context provider used when tracing is enabled.
   * Pass `null` to disable with zero per-message overhead.
   */
  setTraceProvider(provider: (() => TraceContext | undefined) | null): void {
    this.traceProvider = provider;
  }

  call<T>(
    domain: ProtocolDomain,
    method: string,
    payload?: unknown,
    options: { pageId?: string; timeoutMs?: number; trace?: TraceContext } = {}
  ): Promise<T> {
    return this.request('call', domain, method, payload, options);
  }

  control<T>(
    domain: ProtocolDomain,
    method: string,
    payload?: unknown,
    options: { pageId?: string; timeoutMs?: number; trace?: TraceContext } = {}
  ): Promise<T> {
    return this.request('control', domain, method, payload, options);
  }

  /**
   * Call the peer synchronously, for WeChat's `*Sync` APIs.
   *
   * Builds a `callSync` message frame, exchanges it through the host-provided
   * transport's `sendSync`, and validates the normal `reply` envelope. No
   * pending call/timeout is involved.
   */
  callSync<T = unknown>(
    domain: ProtocolDomain,
    method: string,
    payload: Record<string, unknown> = {},
    options: { pageId?: string; timeoutMs?: number } = {}
  ): T {
    const request = createMessage({
      kind: 'callSync',
      domain,
      method,
      payload,
      source: this.localRole,
      target: this.peerRole,
      pageId: options.pageId,
    });
    let replyFrame: TransportFrame;
    try {
      replyFrame = this.transport.sendSync(createTransportFrame([request]));
    } catch (error) {
      throw error instanceof ProtocolError ? error : new ProtocolError('HANDLER_ERROR', String(error));
    }
    const validated = validateTransportFrame(replyFrame);
    const reply = validated.messages.find(
      (message) => message.kind === 'reply' && message.replyTo === request.messageId
    );
    if (!reply) {
      throw new ProtocolError('INVALID_ENVELOPE', `No synchronous reply for ${domain}.${method}`);
    }
    const result = reply.payload as ProtocolReplyPayload<unknown> | undefined;
    if (!result || typeof result !== 'object' || typeof (result as { ok?: unknown }).ok !== 'boolean') {
      throw new ProtocolError('INVALID_PAYLOAD', 'Synchronous reply payload is malformed');
    }
    if (!result.ok) {
      throw new ProtocolError(result.error.code, result.error.message, result.error.details);
    }
    return result.result as T;
  }

  sendEvent(
    domain: ProtocolDomain,
    method: string,
    payload?: unknown,
    options: { pageId?: string; trace?: TraceContext; attachments?: Uint8Array[] } = {}
  ): void {
    const trace = options.trace ?? this.traceProvider?.();
    const message = createMessage({
      kind: 'event',
      domain,
      method,
      source: this.localRole,
      target: this.peerRole,
      payload,
      pageId: options.pageId,
      ...(trace ? { trace } : {}),
    });
    const key = `${message.source}:${message.pageId ?? ''}`;
    const queue = this.batchedMessages.get(key) ?? [];
    queue.push({
      message,
      ...(options.attachments && options.attachments.length > 0 ? { attachments: options.attachments } : {}),
    });
    this.batchedMessages.set(key, queue);
    this.scheduleFlush();
  }

  sendDiagnostic(level: 'log' | 'warn' | 'error' | 'state' | 'traceSpans', payload: unknown, pageId?: string): void {
    this.sendNow(
      createMessage({
        kind: 'event',
        domain: 'diagnostic',
        method: `diagnostic.${level}`,
        source: this.localRole,
        target: this.peerRole,
        payload,
        pageId,
      })
    );
  }

  async flush(): Promise<void> {
    if (this.batchedMessages.size === 0) return;
    const entries = [...this.batchedMessages.values()].flat();
    this.batchedMessages.clear();
    // Preserve strict FIFO ordering while isolating binary-attached messages into
    // dedicated frames so attachment indices always stay 0-based and collision-free.
    let plainChunk: ProtocolMessage[] = [];
    for (const entry of entries) {
      if (entry.attachments && entry.attachments.length > 0) {
        if (plainChunk.length > 0) {
          this.sendFrame(plainChunk);
          plainChunk = [];
        }
        this.sendFrame([entry.message], entry.attachments);
      } else {
        plainChunk.push(entry.message);
      }
    }
    if (plainChunk.length > 0) {
      this.sendFrame(plainChunk);
    }
  }

  close(): void | Promise<void> {
    if (this.closed) return this.transport.close();
    this.closed = true;
    this.removeFrameListener();
    this.batchedMessages.clear();
    const transportError = new ProtocolError('TRANSPORT_CLOSED', 'The bridge transport is closed');
    for (const pending of this.pendingCalls.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(transportError);
    }
    this.pendingCalls.clear();
    this.readyWaiter?.reject(transportError);
    this.readyWaiter = null;
    return this.transport.close();
  }

  private request<T>(
    kind: Extract<ProtocolKind, 'call' | 'control'>,
    domain: ProtocolDomain,
    method: string,
    payload: unknown,
    options: { pageId?: string; timeoutMs?: number; trace?: TraceContext }
  ): Promise<T> {
    const trace = options.trace ?? this.traceProvider?.();
    const message = createMessage({
      kind,
      domain,
      method,
      source: this.localRole,
      target: this.peerRole,
      payload,
      pageId: options.pageId,
      ...(trace ? { trace } : {}),
    });

    return new Promise<T>((resolve, reject) => {
      const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
      const pending: PendingCall = {
        resolve: (value) => resolve(value as T),
        reject,
      };
      if (timeoutMs > 0) {
        pending.timer = setTimeout(() => {
          this.pendingCalls.delete(message.messageId);
          reject(new ProtocolError('TIMEOUT', `${domain}.${method} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }
      this.pendingCalls.set(message.messageId, pending);

      try {
        this.sendNow(message);
      } catch (error) {
        if (pending.timer) clearTimeout(pending.timer);
        this.pendingCalls.delete(message.messageId);
        reject(error instanceof ProtocolError ? error : new ProtocolError('HANDLER_ERROR', String(error)));
      }
    });
  }

  onCall(domain: ProtocolDomain, method: string, handler: ProtocolCallHandler): () => void {
    return this.registerCallHandler('call', domain, method, handler);
  }

  onControl(domain: ProtocolDomain, method: string, handler: ProtocolCallHandler): () => void {
    return this.registerCallHandler('control', domain, method, handler);
  }

  onEvent(domain: ProtocolDomain, method: string, handler: ProtocolEventHandler): () => void {
    const key = this.handlerKey('event', domain, method);
    this.eventHandlers.set(key, handler);
    return () => this.eventHandlers.delete(key);
  }

  private registerCallHandler(
    kind: Extract<ProtocolKind, 'call' | 'control'>,
    domain: ProtocolDomain,
    method: string,
    handler: ProtocolCallHandler
  ): () => void {
    const key = this.handlerKey(kind, domain, method);
    this.callHandlers.set(key, handler);
    return () => this.callHandlers.delete(key);
  }

  private handlerKey(kind: ProtocolKind, domain: ProtocolDomain, method: string): string {
    return `${kind}:${domain}:${method}`;
  }

  private handleFrame(value: unknown): void {
    if (this.closed) return;
    let frame: TransportFrame;
    try {
      frame = this.validateIncomingFrame(value);
    } catch (error) {
      this.handleProtocolError(error);
      return;
    }

    for (const message of frame.messages) {
      try {
        this.handleMessage(message, frame.attachments);
      } catch (error) {
        this.handleProtocolError(error);
      }
    }
  }

  private validateIncomingFrame(value: unknown): TransportFrame {
    if (value && typeof value === 'object' && (value as Record<string, unknown>).protocolVersion !== PROTOCOL_VERSION) {
      throw new ProtocolError('PROTOCOL_VERSION_MISMATCH', `Expected protocol version ${PROTOCOL_VERSION}`);
    }
    return this.transportFrameOf(value);
  }

  private transportFrameOf(value: unknown): TransportFrame {
    return validateTransportFrame(value);
  }

  private handleMessage(message: ProtocolMessage, attachments?: readonly Uint8Array[]): void {
    const validated = validateEnvelope(message);
    if (validated.target !== this.localRole || validated.source !== this.peerRole) {
      throw new ProtocolError('INVALID_ENVELOPE', 'Message source or target does not match the connection');
    }

    if (validated.kind === 'reply') {
      this.handleReply(validated as ProtocolMessage<ProtocolReplyPayload<unknown>>);
      return;
    }

    if (validated.kind === 'callSync') {
      throw new ProtocolError('INVALID_ENVELOPE', 'A callSync message must be answered through Transport.sendSync');
    }

    if (validated.kind === 'event') {
      const handler = this.eventHandlers.get(this.handlerKey('event', validated.domain, validated.method));
      if (!handler) {
        this.emitDiagnostic('warn', {
          code: 'UNSUPPORTED_METHOD',
          message: `No event handler for ${validated.domain}.${validated.method}`,
        });
        return;
      }
      handler(validated, attachments);
      return;
    }

    const handler = this.callHandlers.get(this.handlerKey(validated.kind, validated.domain, validated.method));
    if (!handler) {
      this.reply(validated, {
        ok: false,
        error: { code: 'UNSUPPORTED_METHOD', message: `No handler for ${validated.domain}.${validated.method}` },
      });
      return;
    }

    void Promise.resolve()
      .then(() => handler(validated))
      .then((result) => {
        this.reply(validated, { ok: true, result });
      })
      .catch((error) => {
        this.reply(validated, { ok: false, error: toProtocolErrorPayload(error) });
      });
  }

  private handleReply(message: ProtocolMessage<ProtocolReplyPayload<unknown>>): void {
    const pending = message.replyTo ? this.pendingCalls.get(message.replyTo) : undefined;
    if (!pending) return;
    if (pending.timer) clearTimeout(pending.timer);
    this.pendingCalls.delete(message.replyTo!);

    const payload = message.payload;
    if (!payload || typeof payload !== 'object' || typeof (payload as Record<string, unknown>).ok !== 'boolean') {
      pending.reject(new ProtocolError('INVALID_PAYLOAD', 'Reply payload is malformed'));
      return;
    }
    if (payload.ok) pending.resolve(payload.result);
    else pending.reject(new ProtocolError(payload.error.code, payload.error.message, payload.error.details));
  }

  private reply(message: ProtocolMessage, payload: ProtocolReplyPayload<unknown>): void {
    try {
      this.sendNow(createReply(message, payload));
    } catch (error) {
      if (error instanceof ProtocolError) {
        throw new ProtocolError(
          error.code,
          `${error.message} (reply ${message.domain}.${message.method})`,
          error.details
        );
      }
      throw error;
    }
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      void this.flush();
    });
  }

  private sendNow(message: ProtocolMessage): void {
    this.sendFrame([message]);
  }

  private sendFrame(messages: ProtocolMessage[], attachments?: Uint8Array[]): void {
    if (this.closed) throw new ProtocolError('TRANSPORT_CLOSED', 'The bridge connection is closed');
    try {
      this.transport.send(createTransportFrame(messages, attachments));
    } catch (error) {
      if (error instanceof ProtocolError) {
        const context = messages.map((message) => `${message.kind} ${message.domain}.${message.method}`).join(' | ');
        throw new ProtocolError(error.code, `${error.message} (${context})`, error.details);
      }
      throw error;
    }
  }

  private handleProtocolError(error: unknown): void {
    const payload = toProtocolErrorPayload(error);
    this.emitDiagnostic('error', payload);
    if (payload.code === 'PROTOCOL_VERSION_MISMATCH') void this.close();
  }

  private emitDiagnostic(level: 'log' | 'warn' | 'error' | 'state', payload: unknown): void {
    try {
      this.sendDiagnostic(level, payload);
    } catch {
      // Avoid diagnostics recursion when the transport is unavailable.
    }
  }

  private handshakePayload(): Record<string, unknown> {
    return {
      protocolVersion: PROTOCOL_VERSION,
      role: this.localRole,
      capabilities: this.capabilities,
    };
  }
}
