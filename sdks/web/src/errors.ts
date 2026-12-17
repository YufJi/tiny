export type TinyWebSdkErrorCode =
  | 'INVALID_OPTIONS'
  | 'MANIFEST_LOAD_FAILED'
  | 'MANIFEST_INVALID'
  | 'ARTIFACT_LOAD_FAILED'
  | 'THREAD_BOOT_FAILED'
  | 'HOST_CORE_UNAVAILABLE'

/**
 * One error type for the public SDK surface.
 *
 * `code` is stable and machine-readable; `hint` tells a developer what to do
 * next (usually "run `tiny build`" or "check the container"). Hosts that show
 * diagnostics can render both without parsing the message.
 */
export class TinyWebSdkError extends Error {
  readonly code: TinyWebSdkErrorCode
  readonly hint: string | undefined

  constructor(
    code: TinyWebSdkErrorCode,
    message: string,
    options: { hint?: string; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'TinyWebSdkError'
    this.code = code
    this.hint = options.hint
  }
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
