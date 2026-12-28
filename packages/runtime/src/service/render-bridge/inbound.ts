import type { BridgeConnection, ProtocolMessage } from '@tiny-devkit/bridge'
import { DIAGNOSTIC_CODES } from '@tiny-devkit/manifest'
import type { RuntimeTracer } from '../../shared/trace'
import type { LogicTreeAdapter } from '../logic-tree/adapter'
import type {
  ViewEventPayload,
  ViewIntersectionEntry,
} from '../logic-tree/events'
import {
  QUERY_CONTROL,
  TREE_PROTOCOL,
} from '../../tree-protocol/protocol'

export type RenderWxsEffect = {
  kind: 'callMethod' | 'triggerEvent'
  viewId: string
  method?: string
  args?: unknown[]
  name?: string
  detail?: unknown
  options?: Record<string, unknown>
}

/**
 * Host surface the inbound router needs from the service render bridge.
 *
 * Keeping it callback-based means the router owns protocol parsing and
 * diagnostics while the bridge keeps the logic-tree and WXS state.
 */
export type RenderInboundHost = {
  getLogicTree: () => LogicTreeAdapter | null
  isMounted: (pageId: string) => boolean
  /** Re-send the page flow so definitions that arrived late are applied. */
  sendFlow: (pageId: string) => void
  /** Run component `ready` callbacks once the pageframe mounted the page. */
  flushPageReady: (pageId: string) => void
  reportError: (message: string) => void
  dispatchWxsEffect: (pageId: string, effect: RenderWxsEffect) => void
  /** The render thread reflected a batch; run its `setData` completions. */
  acknowledgeRenders: (tokens: string[]) => void
  /** Optional runtime tracer for flamegraph spans. */
  tracer?: RuntimeTracer
}

/**
 * Route render-thread events back into the service logic tree.
 *
 * This module is deliberately outbound-free: all messages here originate from
 * the render thread (`tree.event`, `tree.wxsEffect`, `tree.ready`,
 * `tree.pageReady`, `tree.ack`, `query.intersection`). The bridge keeps the
 * outbound flow/patch projection; this file keeps the inbound protocol details.
 */
export function attachRenderInbound(
  connection: BridgeConnection,
  host: RenderInboundHost,
): void {
  connection.onEvent(QUERY_CONTROL.domain, QUERY_CONTROL.intersection, (message) => {
    const payload = (message.payload ?? {}) as {
      observerId?: string
      entries?: ViewIntersectionEntry[]
    }
    const tree = host.getLogicTree()
    if (!tree || !payload.observerId || !payload.entries) return
    tree.handleViewIntersection(payload.observerId, payload.entries)
  })

  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.event, (message) => {
    handleViewEvent(connection, host, message)
  })

  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.wxsEffect, (message) => {
    handleWxsEffect(connection, host, message)
  })

  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.ready, (message) => {
    if (!host.getLogicTree() || !message.pageId || !host.isMounted(message.pageId)) return
    // The host core emits this after a page finished. Re-sending the flow is
    // what lets a lazily loaded package swap its placeholder for the real
    // component (the flow carries the now-registered definitions).
    host.sendFlow(message.pageId)
  })
  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.pageReady, (message) => {
    if (!host.getLogicTree() || !message.pageId || !host.isMounted(message.pageId)) return
    const pageId = message.pageId
    if (host.tracer?.isEnabled()) {
      host.tracer.span('service.pageReady', 'page', () => host.flushPageReady(pageId), { pageId })
    } else {
      host.flushPageReady(pageId)
    }
  })

  connection.onEvent(TREE_PROTOCOL.domain, TREE_PROTOCOL.ack, (message) => {
    const payload = (message.payload ?? {}) as { tokens?: unknown }
    const tokens = Array.isArray(payload.tokens)
      ? payload.tokens.filter((token): token is string => typeof token === 'string')
      : []
    if (tokens.length === 0) return
    if (host.tracer?.isEnabled()) {
      host.tracer.span(
        'service.ack',
        'tree',
        () => host.acknowledgeRenders(tokens),
        { ...(message.pageId ? { pageId: message.pageId } : {}), args: { tokenCount: tokens.length } },
      )
    } else {
      host.acknowledgeRenders(tokens)
    }
  })
}

function handleViewEvent(
  connection: BridgeConnection,
  host: RenderInboundHost,
  message: ProtocolMessage,
): void {
  const tree = host.getLogicTree()
  if (!tree) return
  const payload = (message.payload ?? {}) as {
    id?: string
    targetId?: string
    name?: string
    detail?: unknown
    touches?: unknown[]
    changedTouches?: unknown[]
    target?: ViewEventPayload['target']
    currentTarget?: ViewEventPayload['currentTarget']
    wxsHandled?: boolean
    eventToken?: string
  }
  if (!payload.id || !payload.name) return
  const runEvent = (): void => {
    tree.dispatchViewEvent({
      viewId: payload.id!,
      ...(payload.targetId ? { targetId: payload.targetId } : {}),
      name: payload.name!,
      pageId: message.pageId,
      detail: payload.detail,
      touches: payload.touches,
      changedTouches: payload.changedTouches,
      ...(payload.target ? { target: payload.target } : {}),
      ...(payload.currentTarget ? { currentTarget: payload.currentTarget } : {}),
      ...(payload.wxsHandled ? { wxsHandled: true } : {}),
      ...(payload.eventToken ? { eventToken: payload.eventToken } : {}),
    }, (result) => {
      if (
        !payload.eventToken
        || result === undefined
        || result === null
      ) return
      connection.sendEvent(
        TREE_PROTOCOL.domain,
        TREE_PROTOCOL.eventReturn,
        {
          eventToken: payload.eventToken,
          result,
          ...(message.pageId ? { pageId: message.pageId } : {}),
        },
        message.pageId ? { pageId: message.pageId } : {},
      )
    })
  }
  try {
    if (host.tracer?.isEnabled()) {
      host.tracer.span(
        `service.event:${payload.name}`,
        'event',
        runEvent,
        {
          ...(message.pageId ? { pageId: message.pageId } : {}),
          args: { viewId: payload.id, event: payload.name },
        },
      )
    } else {
      runEvent()
    }
  } catch (error) {
    const description = error instanceof Error ? error.message : String(error)
    host.reportError(
      error instanceof Error && error.stack
        ? `${description}\n${error.stack}`
        : description,
    )
    connection.sendDiagnostic('error', {
      code: DIAGNOSTIC_CODES.EVENT_HANDLER_ERROR,
      message: description,
      handler: payload.name,
      stack: error instanceof Error ? error.stack : undefined,
    }, message.pageId)
  }
}

function handleWxsEffect(
  connection: BridgeConnection,
  host: RenderInboundHost,
  message: ProtocolMessage,
): void {
  const effect = (message.payload ?? {}) as {
    kind?: 'callMethod' | 'triggerEvent'
    viewId?: string
    method?: string
    args?: unknown[]
    name?: string
    detail?: unknown
    options?: Record<string, unknown>
  }
  if (!effect.kind || !effect.viewId) return
  try {
    host.dispatchWxsEffect(message.pageId ?? '', {
      kind: effect.kind,
      viewId: effect.viewId,
      ...(effect.method ? { method: effect.method } : {}),
      ...(effect.args ? { args: effect.args } : {}),
      ...(effect.name ? { name: effect.name } : {}),
      ...(effect.detail !== undefined ? { detail: effect.detail } : {}),
      ...(effect.options ? { options: effect.options } : {}),
    })
  } catch (error) {
    connection.sendDiagnostic('warn', {
      code: DIAGNOSTIC_CODES.EVENT_HANDLER_ERROR,
      message: error instanceof Error ? error.message : String(error),
    }, message.pageId)
  }
}
