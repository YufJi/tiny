import type { ApiContext } from './context'

/**
 * Shared plumbing for context objects that drive a render component (ADR-0023).
 *
 * The domain strings mirror `COMPONENT_CONTROL` in the runtime's tree-protocol;
 * `@tiny-devkit/api` must not import `@tiny-devkit/runtime`.
 */
export const COMPONENT_COMMAND = Object.freeze({ domain: 'component', invoke: 'invoke' } as const)

export type ComponentCallbacks = {
  success?: (result: Record<string, unknown>) => void
  fail?: (error: { errMsg: string }) => void
  complete?: (result: unknown) => void
}

type CommandResult =
  | { status: 'ok'; value?: unknown }
  | { status: 'not-found' }
  | { status: 'unsupported-method'; method: string }
  | { status: 'invalid-args'; detail: string }
  | { status: 'error'; message: string }

function reasonOf(result: CommandResult): string {
  switch (result.status) {
    case 'error': return result.message
    case 'invalid-args': return result.detail
    case 'unsupported-method': return `unsupported method ${result.method}`
    case 'not-found': return 'component not found'
    default: return 'unknown error'
  }
}

export function invokeComponent(
  context: ApiContext,
  selector: string,
  method: string,
  args: Record<string, unknown> | undefined,
): Promise<CommandResult> {
  const pageId = context.pageId
  // Without a page the host core has nowhere to route the command and the
  // caller would wait for the bridge timeout; fail immediately instead.
  if (!pageId) {
    return Promise.resolve({ status: 'error', message: 'no active page' })
  }
  return context.connection.call(
    COMPONENT_COMMAND.domain,
    COMPONENT_COMMAND.invoke,
    { selector, method, ...(args ? { args } : {}) },
    { pageId },
  ) as Promise<CommandResult>
}

export function runComponentCommand(
  context: ApiContext,
  selector: string,
  apiName: string,
  method: string,
  args: Record<string, unknown> | undefined,
  options: ComponentCallbacks = {},
): Promise<Record<string, unknown> | undefined> {
  return invokeComponent(context, selector, method, args).then((result) => {
    if (result.status === 'ok') {
      const value = (result.value ?? {}) as Record<string, unknown>
      options.success?.(value)
      options.complete?.(value)
      return value
    }
    const error = { errMsg: `${apiName}.${method}:fail ${reasonOf(result)}` }
    options.fail?.(error)
    options.complete?.(error)
    // Callback callers handle the failure themselves; promise-only callers get
    // a rejection, which is what WeChat's promise form does.
    if (typeof options.success !== 'function' && typeof options.fail !== 'function') {
      throw error
    }
    return undefined
  })
}
