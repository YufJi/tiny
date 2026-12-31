import { ProtocolError, toProtocolErrorPayload } from './errors';
import { createReply, type ProtocolMessage, type ProtocolReplyPayload } from './message';
import { createTransportFrame, type TransportFrame, validateTransportFrame } from './transport';

/**
 * Answer one synchronous `callSync` request frame.
 *
 * Host adapters (browser, iOS, Android) use this helper to implement
 * `transport.sendSync`: validate the single-message `callSync` envelope, run
 * the synchronous handler, and wrap the result or error in a reply frame.
 */
export function answerSyncFrame(frame: TransportFrame, handler: (message: ProtocolMessage) => unknown): TransportFrame {
  const validated = validateTransportFrame(frame);
  if (validated.messages.length !== 1) {
    throw new ProtocolError('INVALID_ENVELOPE', 'A synchronous request must contain exactly one message');
  }
  const request = validated.messages[0];
  if (request.kind !== 'callSync') {
    throw new ProtocolError('INVALID_ENVELOPE', 'A synchronous request must use the callSync kind');
  }
  try {
    const result = handler(request);
    if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
      throw new ProtocolError('HANDLER_ERROR', 'A synchronous handler returned a promise');
    }
    const cloned = result === undefined ? undefined : (JSON.parse(JSON.stringify(result)) as unknown);
    const payload = (
      cloned === undefined ? { ok: true } : { ok: true, result: cloned }
    ) as ProtocolReplyPayload<unknown>;
    return createTransportFrame([createReply(request, payload)]);
  } catch (error) {
    return createTransportFrame([createReply(request, { ok: false, error: toProtocolErrorPayload(error) })]);
  }
}
