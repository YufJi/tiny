/**
 * Flutter `flutter/textinput` JSON platform-message encoder for the desktop
 * transparent 1x1 `<textarea>` IME shim (ADR-0036 Phase 4).
 *
 * Mirrors WeChat DevTools' IME shim so CJK composition, backspace, selection,
 * and Enter submit drive Dart's `SkylineInputOverlay` (`EditableText`) seamlessly.
 */

export type TextEditingSnapshot = {
  text: string
  selectionBase: number
  selectionExtent: number
  composingBase?: number
  composingExtent?: number
}

export function encodeUpdateEditingState(
  clientId: number,
  state: TextEditingSnapshot,
): string {
  return JSON.stringify({
    method: 'TextInputClient.updateEditingState',
    args: [
      clientId,
      {
        text: state.text,
        selectionBase: state.selectionBase,
        selectionExtent: state.selectionExtent,
        selectionAffinity: 'TextAffinity.downstream',
        selectionIsDirectional: false,
        composingBase: state.composingBase ?? -1,
        composingExtent: state.composingExtent ?? -1,
      },
    ],
  })
}

export function encodePerformTextInputAction(
  clientId: number,
  action: 'TextInputAction.done' | 'TextInputAction.newline' | 'TextInputAction.search' | 'TextInputAction.send' = 'TextInputAction.done',
): string {
  return JSON.stringify({
    method: 'TextInputClient.performAction',
    args: [clientId, action],
  })
}

export type ImeShimState = {
  clientId: number
  composing: boolean
  composingStart: number
  composingEnd: number
}

/**
 * Pure controller bridging DOM `<textarea>` composition/input/keydown events
 * into `flutter/textinput` platform messages.
 */
export class DesktopImeController {
  private readonly state: ImeShimState = {
    clientId: 1,
    composing: false,
    composingStart: -1,
    composingEnd: -1,
  }

  constructor(private readonly send: (jsonPayload: string) => void) {}

  setClientId(clientId: number): void {
    this.state.clientId = Math.max(1, clientId)
  }

  onCompositionStart(cursorOffset: number): void {
    this.state.composing = true
    this.state.composingStart = cursorOffset
    this.state.composingEnd = cursorOffset
  }

  onCompositionUpdate(text: string, composingData: string, cursorOffset: number): void {
    this.state.composing = true
    const end = Math.max(0, Math.min(text.length, cursorOffset))
    const start = Math.max(0, end - composingData.length)
    this.state.composingStart = start
    this.state.composingEnd = end
    this.send(
      encodeUpdateEditingState(this.state.clientId, {
        text,
        selectionBase: end,
        selectionExtent: end,
        composingBase: start,
        composingExtent: end,
      }),
    )
  }

  onCompositionEnd(text: string, cursorOffset: number): void {
    this.state.composing = false
    this.state.composingStart = -1
    this.state.composingEnd = -1
    const pos = Math.max(0, Math.min(text.length, cursorOffset))
    this.send(
      encodeUpdateEditingState(this.state.clientId, {
        text,
        selectionBase: pos,
        selectionExtent: pos,
      }),
    )
  }

  onInput(text: string, selectionStart: number, selectionEnd: number): void {
    if (this.state.composing) return
    this.send(
      encodeUpdateEditingState(this.state.clientId, {
        text,
        selectionBase: selectionStart,
        selectionExtent: selectionEnd,
      }),
    )
  }

  onEnterKey(multiline: boolean): void {
    if (this.state.composing) return
    this.send(
      encodePerformTextInputAction(
        this.state.clientId,
        multiline ? 'TextInputAction.newline' : 'TextInputAction.done',
      ),
    )
  }
}
