import {
  FLUTTER_POINTER_PHASE,
  FLUTTER_POINTER_SIGNAL,
  type DesktopSkylineFrameNotice,
  type DesktopSkylinePointerPayload,
  type TinyDesktopBridge,
} from '../shared/protocol.js'
import { DesktopImeController } from '../shared/ime-bridge.js'

const VERTEX_SHADER = `
attribute vec2 a_position;
attribute vec2 a_texCoord;
varying vec2 v_texCoord;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  v_texCoord = a_texCoord;
}
`

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_texture;
varying vec2 v_texCoord;
void main() {
  gl_FragColor = texture2D(u_texture, v_texCoord);
}
`

export type SurfaceClientRect = {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Convert DOM client coordinates inside a CSS-scaled simulator frame into
 * Skyline logical viewport coordinates.
 */
export function mapClientPointToLogical(
  clientX: number,
  clientY: number,
  rect: SurfaceClientRect,
  scale: number,
): { x: number; y: number } {
  const safeScale = scale > 0 ? scale : 1
  return {
    x: (clientX - rect.left) / safeScale,
    y: (clientY - rect.top) / safeScale,
  }
}

/**
 * WebGL `<canvas>` compositor + pointer/wheel/IME event forwarder for desktop
 * Skyline pages (ADR-0036 Phase 4).
 *
 * Pulls double-buffered RGBA8888 frames from the `"TSFM"` shared memory file
 * into a reused staging `Uint8Array` (V8-sandbox safe) and uploads via
 * `gl.texImage2D` without touching native OS child windows.
 */
export class SkylineWebGLSurface {
  private readonly bridge: TinyDesktopBridge['skyline']
  private readonly canvas: HTMLCanvasElement
  private readonly gl: WebGLRenderingContext | null
  private readonly texture: WebGLTexture | null = null
  private readonly imeController: DesktopImeController
  private readonly imeTextarea: HTMLTextAreaElement
  private readonly cleanups: Array<() => void> = []

  private activePageId = ''
  private shmPath = ''
  private slotCapacityBytes = 0
  private lastFrameId = 0
  private stagingBuffer = new Uint8Array(0)
  private scale = 1
  private visible = false
  private pointerDown = false

  constructor(container: HTMLElement, bridge: TinyDesktopBridge['skyline']) {
    this.bridge = bridge
    this.canvas = container.ownerDocument.createElement('canvas')
    this.canvas.dataset.tinySkylineSurface = 'webgl'
    this.canvas.style.position = 'absolute'
    this.canvas.style.inset = '0'
    this.canvas.style.width = '100%'
    this.canvas.style.height = '100%'
    this.canvas.style.display = 'none'
    this.canvas.style.touchAction = 'none'
    container.appendChild(this.canvas)

    this.imeTextarea = container.ownerDocument.createElement('textarea')
    this.imeTextarea.style.position = 'absolute'
    this.imeTextarea.style.width = '1px'
    this.imeTextarea.style.height = '1px'
    this.imeTextarea.style.opacity = '0'
    this.imeTextarea.style.pointerEvents = 'none'
    this.imeTextarea.setAttribute('aria-hidden', 'true')
    container.appendChild(this.imeTextarea)

    this.imeController = new DesktopImeController((json) => {
      this.bridge.sendTextInput(json)
    })

    this.gl = this.canvas.getContext('webgl', { alpha: false, premultipliedAlpha: false })
    if (this.gl) {
      this.texture = this.initWebGL(this.gl)
    }

    this.bindInputEvents()
    this.cleanups.push(
      this.bridge.onFrameReady((notice: DesktopSkylineFrameNotice) => {
        this.shmPath = notice.shmPath
        this.slotCapacityBytes = notice.slotCapacityBytes
        this.pullAndDrawLatestFrame()
      }),
    )
  }

  setSharedMemoryTarget(shmPath: string, slotCapacityBytes: number): void {
    this.shmPath = shmPath
    this.slotCapacityBytes = slotCapacityBytes
    this.lastFrameId = 0
  }

  setActivePage(pageId: string): void {
    this.activePageId = pageId
  }

  setScale(scale: number): void {
    this.scale = scale > 0 ? scale : 1
  }

  setVisible(visible: boolean): void {
    this.visible = visible
    this.canvas.style.display = visible ? 'block' : 'none'
    if (visible) this.pullAndDrawLatestFrame()
  }

  focusIme(): void {
    this.imeTextarea.focus()
  }

  pullAndDrawLatestFrame(): boolean {
    if (!this.visible || !this.shmPath || this.slotCapacityBytes <= 0) return false
    if (this.stagingBuffer.byteLength < this.slotCapacityBytes) {
      this.stagingBuffer = new Uint8Array(this.slotCapacityBytes)
    }
    const res = this.bridge.copyLatestFrame(
      this.shmPath,
      this.slotCapacityBytes,
      this.lastFrameId,
      this.stagingBuffer,
    )
    if (!res.updated || res.width <= 0 || res.height <= 0) return false

    this.lastFrameId = res.frameId
    if (this.canvas.width !== res.width || this.canvas.height !== res.height) {
      this.canvas.width = res.width
      this.canvas.height = res.height
    }
    if (this.gl && this.texture) {
      const gl = this.gl
      const frameBytes = res.pixels ?? this.stagingBuffer.subarray(0, res.width * res.height * 4)
      gl.viewport(0, 0, res.width, res.height)
      gl.bindTexture(gl.TEXTURE_2D, this.texture)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        res.width,
        res.height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        frameBytes.subarray(0, res.width * res.height * 4),
      )
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    return true
  }

  dispose(): void {
    for (const off of this.cleanups.splice(0)) off()
    this.canvas.remove()
    this.imeTextarea.remove()
  }

  private initWebGL(gl: WebGLRenderingContext): WebGLTexture | null {
    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type)
      if (!shader) return null
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      return shader
    }
    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER)
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
    const program = gl.createProgram()
    if (!vs || !fs || !program) return null
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    gl.useProgram(program)

    const quad = new Float32Array([
      -1, -1, 0, 1,
       1, -1, 1, 1,
      -1,  1, 0, 0,
       1,  1, 1, 0,
    ])
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW)

    const posLoc = gl.getAttribLocation(program, 'a_position')
    const texLoc = gl.getAttribLocation(program, 'a_texCoord')
    gl.enableVertexAttribArray(posLoc)
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0)
    gl.enableVertexAttribArray(texLoc)
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 16, 8)

    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    return tex
  }

  private bindInputEvents(): void {
    const emitPointer = (
      phase: number,
      clientX: number,
      clientY: number,
      scrollDx = 0,
      scrollDy = 0,
      signalKind: number = FLUTTER_POINTER_SIGNAL.none,
    ): void => {
      if (!this.visible || !this.activePageId) return
      const rect = this.canvas.getBoundingClientRect()
      const pt = mapClientPointToLogical(clientX, clientY, rect, this.scale)
      const payload: DesktopSkylinePointerPayload = {
        pageId: this.activePageId,
        phase,
        x: pt.x,
        y: pt.y,
        scrollDx,
        scrollDy,
        signalKind,
        timestampUs: Math.round(performance.now() * 1000),
      }
      this.bridge.sendPointer(payload)
    }

    const onDown = (e: PointerEvent): void => {
      this.pointerDown = true
      emitPointer(FLUTTER_POINTER_PHASE.down, e.clientX, e.clientY)
    }
    const onMove = (e: PointerEvent): void => {
      emitPointer(
        this.pointerDown ? FLUTTER_POINTER_PHASE.move : FLUTTER_POINTER_PHASE.hover,
        e.clientX,
        e.clientY,
      )
    }
    const onUp = (e: PointerEvent): void => {
      if (!this.pointerDown) return
      this.pointerDown = false
      emitPointer(FLUTTER_POINTER_PHASE.up, e.clientX, e.clientY)
    }
    const onCancel = (e: PointerEvent): void => {
      if (!this.pointerDown) return
      this.pointerDown = false
      emitPointer(FLUTTER_POINTER_PHASE.cancel, e.clientX, e.clientY)
    }
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      emitPointer(
        FLUTTER_POINTER_PHASE.hover,
        e.clientX,
        e.clientY,
        e.deltaX,
        e.deltaY,
        FLUTTER_POINTER_SIGNAL.scroll,
      )
    }

    this.canvas.addEventListener('pointerdown', onDown)
    this.canvas.addEventListener('pointermove', onMove)
    this.canvas.addEventListener('pointerup', onUp)
    this.canvas.addEventListener('pointercancel', onCancel)
    this.canvas.addEventListener('wheel', onWheel, { passive: false })

    const onCompStart = (): void => {
      this.imeController.onCompositionStart(this.imeTextarea.selectionStart ?? 0)
    }
    const onCompUpdate = (e: CompositionEvent): void => {
      this.imeController.onCompositionUpdate(
        this.imeTextarea.value,
        e.data ?? '',
        this.imeTextarea.selectionEnd ?? this.imeTextarea.value.length,
      )
    }
    const onCompEnd = (): void => {
      this.imeController.onCompositionEnd(
        this.imeTextarea.value,
        this.imeTextarea.selectionEnd ?? this.imeTextarea.value.length,
      )
    }
    const onInput = (): void => {
      this.imeController.onInput(
        this.imeTextarea.value,
        this.imeTextarea.selectionStart ?? this.imeTextarea.value.length,
        this.imeTextarea.selectionEnd ?? this.imeTextarea.value.length,
      )
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Enter') {
        this.imeController.onEnterKey(e.shiftKey)
      }
    }

    this.imeTextarea.addEventListener('compositionstart', onCompStart)
    this.imeTextarea.addEventListener('compositionupdate', onCompUpdate)
    this.imeTextarea.addEventListener('compositionend', onCompEnd)
    this.imeTextarea.addEventListener('input', onInput)
    this.imeTextarea.addEventListener('keydown', onKeyDown)

    this.cleanups.push(() => {
      this.canvas.removeEventListener('pointerdown', onDown)
      this.canvas.removeEventListener('pointermove', onMove)
      this.canvas.removeEventListener('pointerup', onUp)
      this.canvas.removeEventListener('pointercancel', onCancel)
      this.canvas.removeEventListener('wheel', onWheel)
      this.imeTextarea.removeEventListener('compositionstart', onCompStart)
      this.imeTextarea.removeEventListener('compositionupdate', onCompUpdate)
      this.imeTextarea.removeEventListener('compositionend', onCompEnd)
      this.imeTextarea.removeEventListener('input', onInput)
      this.imeTextarea.removeEventListener('keydown', onKeyDown)
    })
  }
}
