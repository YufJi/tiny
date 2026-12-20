import type { SkylineImageCache } from './image-cache'
import type {
  SkylineDisplayList,
  SkylinePaintBorders,
  SkylinePaintCommand,
  SkylinePaintFill,
  SkylineRgba,
  SkylineRichTextRun,
  SkylineTextMeasureRequest,
} from './types'

function rgbaCss([r, g, b, a]: SkylineRgba): string {
  if (a >= 255) return `rgb(${r}, ${g}, ${b})`
  return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(4)})`
}

function buildFontString(
  fontStyle: string,
  fontWeight: string,
  fontSize: number,
  fontFamily: string,
): string {
  const style = fontStyle && fontStyle !== 'normal' ? `${fontStyle} ` : ''
  const weight = fontWeight && fontWeight !== '400' ? `${fontWeight} ` : ''
  const family = fontFamily || '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
  return `${style}${weight}${fontSize}px ${family}`
}

/** Wrap text into visual lines using real Canvas2D `measureText` widths. */
export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number | null,
  nowrap: boolean,
): { lines: string[]; maxLineWidth: number } {
  if (!text) return { lines: [], maxLineWidth: 0 }
  const limit = !nowrap && maxWidth !== null && Number.isFinite(maxWidth) && maxWidth > 0
    ? maxWidth
    : null
  const lines: string[] = []
  let maxLineWidth = 0

  for (const paragraph of text.split('\n')) {
    if (limit === null) {
      lines.push(paragraph)
      maxLineWidth = Math.max(maxLineWidth, ctx.measureText(paragraph).width)
      continue
    }
    if (paragraph.length === 0) {
      lines.push('')
      continue
    }
    let current = ''
    let currentW = 0
    for (const ch of paragraph) {
      const next = current + ch
      const nextW = ctx.measureText(next).width
      if (current.length > 0 && nextW > limit + 0.25) {
        lines.push(current)
        maxLineWidth = Math.max(maxLineWidth, currentW)
        current = ch
        currentW = ctx.measureText(ch).width
      } else {
        current = next
        currentW = nextW
      }
    }
    lines.push(current)
    maxLineWidth = Math.max(maxLineWidth, currentW)
  }
  return { lines, maxLineWidth }
}

/** Create the host text measurer callback registered into `WasmSkylinePage`. */
export function createCanvasTextMeasurer(
  ctx: CanvasRenderingContext2D,
): (requestJson: string) => string {
  return (requestJson: string): string => {
    try {
      const req = JSON.parse(requestJson) as SkylineTextMeasureRequest
      if (!req.text) return JSON.stringify({ width: 0, height: 0 })
      const fontSize = Math.max(1, req.fontSize || 16)
      const lineHeight = Math.max(fontSize, req.lineHeight || fontSize * 1.35)
      ctx.font = buildFontString(req.fontStyle, req.fontWeight, fontSize, req.fontFamily)
      const { lines, maxLineWidth } = wrapTextLines(ctx, req.text, req.maxWidth, req.nowrap)
      return JSON.stringify({
        width: Math.ceil(maxLineWidth * 100) / 100,
        height: Math.ceil(Math.max(1, lines.length) * lineHeight * 100) / 100,
      })
    } catch {
      return JSON.stringify({ width: 0, height: 0 })
    }
  }
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: [number, number, number, number],
): void {
  const [tl, tr, br, bl] = radii
  ctx.beginPath()
  if (tl === 0 && tr === 0 && br === 0 && bl === 0) {
    ctx.rect(x, y, w, h)
    return
  }
  ctx.moveTo(x + tl, y)
  ctx.lineTo(x + w - tr, y)
  if (tr > 0) ctx.arcTo(x + w, y, x + w, y + tr, tr)
  ctx.lineTo(x + w, y + h - br)
  if (br > 0) ctx.arcTo(x + w, y + h, x + w - br, y + h, br)
  ctx.lineTo(x + bl, y + h)
  if (bl > 0) ctx.arcTo(x, y + h, x, y + h - bl, bl)
  ctx.lineTo(x, y + tl)
  if (tl > 0) ctx.arcTo(x, y, x + tl, y, tl)
  ctx.closePath()
}

function resolveCanvasFill(
  ctx: CanvasRenderingContext2D,
  fill: SkylinePaintFill,
  x: number,
  y: number,
  w: number,
  h: number,
): string | CanvasGradient {
  if (fill.type === 'solid') return rgbaCss(fill.color)
  // CSS angle: 0deg = bottom-to-top, 90deg = left-to-right, 180deg = top-to-bottom.
  const rad = ((fill.angleDeg - 90) * Math.PI) / 180
  const dx = Math.cos(rad)
  const dy = Math.sin(rad)
  const halfLen = (Math.abs(w * dx) + Math.abs(h * dy)) * 0.5
  const cx = x + w * 0.5
  const cy = y + h * 0.5
  const grad = ctx.createLinearGradient(
    cx - dx * halfLen,
    cy - dy * halfLen,
    cx + dx * halfLen,
    cy + dy * halfLen,
  )
  const count = fill.stops.length
  fill.stops.forEach((stop, index) => {
    const offset = stop.position !== null && Number.isFinite(stop.position)
      ? Math.max(0, Math.min(1, stop.position))
      : (count <= 1 ? 0 : index / (count - 1))
    grad.addColorStop(offset, rgbaCss(stop.color))
  })
  return grad
}

function applyDashStyle(ctx: CanvasRenderingContext2D, style: string, width: number): void {
  if (style === 'dashed') ctx.setLineDash([Math.max(4, width * 3), Math.max(3, width * 2)])
  else if (style === 'dotted') ctx.setLineDash([Math.max(1, width), Math.max(2, width * 1.5)])
  else ctx.setLineDash([])
}

function drawBorders(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: [number, number, number, number],
  borders: SkylinePaintBorders,
): void {
  const { top, right, bottom, left } = borders
  const uniform = (
    top.width === right.width
    && right.width === bottom.width
    && bottom.width === left.width
    && top.style === right.style
    && right.style === bottom.style
    && bottom.style === left.style
    && rgbaCss(top.color) === rgbaCss(right.color)
    && rgbaCss(right.color) === rgbaCss(bottom.color)
    && rgbaCss(bottom.color) === rgbaCss(left.color)
  )
  if (uniform && top.width > 0) {
    const inset = top.width * 0.5
    const innerRadii: [number, number, number, number] = [
      Math.max(0, radii[0] - inset),
      Math.max(0, radii[1] - inset),
      Math.max(0, radii[2] - inset),
      Math.max(0, radii[3] - inset),
    ]
    ctx.save()
    traceRoundedRect(ctx, x + inset, y + inset, Math.max(0, w - top.width), Math.max(0, h - top.width), innerRadii)
    ctx.strokeStyle = rgbaCss(top.color)
    ctx.lineWidth = top.width
    applyDashStyle(ctx, top.style, top.width)
    ctx.stroke()
    ctx.restore()
    return
  }

  // Per-side border strokes.
  const strokeSide = (
    side: SkylinePaintBorders['top'],
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): void => {
    if (side.width <= 0) return
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.strokeStyle = rgbaCss(side.color)
    ctx.lineWidth = side.width
    applyDashStyle(ctx, side.style, side.width)
    ctx.stroke()
    ctx.restore()
  }
  strokeSide(top, x, y + top.width * 0.5, x + w, y + top.width * 0.5)
  strokeSide(right, x + w - right.width * 0.5, y, x + w - right.width * 0.5, y + h)
  strokeSide(bottom, x, y + h - bottom.width * 0.5, x + w, y + h - bottom.width * 0.5)
  strokeSide(left, x + left.width * 0.5, y, x + left.width * 0.5, y + h)
}

function drawTextCommand(
  ctx: CanvasRenderingContext2D,
  cmd: Extract<SkylinePaintCommand, { op: 'drawText' }>,
): void {
  if (!cmd.text) return
  const fontSize = Math.max(1, cmd.fontSize || 16)
  const lineHeight = Math.max(fontSize, cmd.lineHeight || fontSize * 1.35)
  ctx.save()
  ctx.font = buildFontString(cmd.fontStyle, cmd.fontWeight, fontSize, cmd.fontFamily)
  ctx.fillStyle = rgbaCss(cmd.color)
  ctx.textBaseline = 'top'
  const align = cmd.textAlign === 'center' || cmd.textAlign === 'right' ? cmd.textAlign : 'left'
  ctx.textAlign = align
  const { lines } = wrapTextLines(ctx, cmd.text, cmd.width > 0 ? cmd.width : null, cmd.nowrap)
  const drawX = align === 'center'
    ? cmd.x + cmd.width * 0.5
    : (align === 'right' ? cmd.x + cmd.width : cmd.x)
  const verticalPad = Math.max(0, (lineHeight - fontSize) * 0.5)

  lines.forEach((rawLine, index) => {
    let line = rawLine
    if (cmd.ellipsis && cmd.width > 0 && ctx.measureText(line).width > cmd.width) {
      const suffix = '…'
      let end = line.length
      while (end > 0 && ctx.measureText(line.slice(0, end) + suffix).width > cmd.width) {
        end -= 1
      }
      line = line.slice(0, end) + suffix
    }
    ctx.fillText(line, drawX, cmd.y + index * lineHeight + verticalPad)
  })
  ctx.restore()
}

type PlacedSegment = {
  run: SkylineRichTextRun
  text: string
  width: number
}

function drawRichTextCommand(
  ctx: CanvasRenderingContext2D,
  cmd: Extract<SkylinePaintCommand, { op: 'drawRichText' }>,
): void {
  if (!cmd.runs || cmd.runs.length === 0) return
  const limit = !cmd.nowrap && cmd.width > 0 ? cmd.width : Infinity
  const lineHeight = Math.max(12, cmd.lineHeight || 20)
  const lines: PlacedSegment[][] = [[]]
  let currentWidth = 0

  for (const run of cmd.runs) {
    const fontSize = Math.max(1, run.fontSize || 16)
    ctx.font = buildFontString(run.fontStyle, run.fontWeight, fontSize, run.fontFamily)
    const paragraphs = run.text.split('\n')
    paragraphs.forEach((para, pIdx) => {
      if (pIdx > 0) {
        lines.push([])
        currentWidth = 0
      }
      let buf = ''
      let bufW = 0
      for (const ch of para) {
        const chW = ctx.measureText(ch).width
        if (currentWidth + bufW + chW > limit + 0.25 && (lines[lines.length - 1]!.length > 0 || buf.length > 0)) {
          if (buf.length > 0) {
            lines[lines.length - 1]!.push({ run, text: buf, width: bufW })
          }
          lines.push([])
          currentWidth = 0
          buf = ch
          bufW = chW
        } else {
          buf += ch
          bufW += chW
        }
      }
      if (buf.length > 0) {
        lines[lines.length - 1]!.push({ run, text: buf, width: bufW })
        currentWidth += bufW
      }
    })
  }

  const maxLines = cmd.maxLines && cmd.maxLines > 0 ? cmd.maxLines : lines.length
  const truncated = lines.length > maxLines
  const visibleLines = lines.slice(0, maxLines)
  const align = cmd.textAlign === 'center' || cmd.textAlign === 'right' ? cmd.textAlign : 'left'

  ctx.save()
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  visibleLines.forEach((segments, lineIndex) => {
    const lineWidth = segments.reduce((sum, seg) => sum + seg.width, 0)
    let cursorX = cmd.x
    if (align === 'center' && cmd.width > 0) cursorX = cmd.x + Math.max(0, (cmd.width - lineWidth) * 0.5)
    else if (align === 'right' && cmd.width > 0) cursorX = cmd.x + Math.max(0, cmd.width - lineWidth)

    const isLastTruncated = truncated && cmd.ellipsis && lineIndex === visibleLines.length - 1
    segments.forEach((seg, segIdx) => {
      const fontSize = Math.max(1, seg.run.fontSize || 16)
      ctx.font = buildFontString(seg.run.fontStyle, seg.run.fontWeight, fontSize, seg.run.fontFamily)
      ctx.fillStyle = rgbaCss(seg.run.color)
      let text = seg.text
      if (isLastTruncated && segIdx === segments.length - 1) {
        text = `${text.slice(0, Math.max(0, text.length - 1))}…`
      }
      const verticalPad = Math.max(0, (lineHeight - fontSize) * 0.5)
      ctx.fillText(text, cursorX, cmd.y + lineIndex * lineHeight + verticalPad)
      cursorX += seg.width
    })
  })
  ctx.restore()
}

function drawImageCommand(
  ctx: CanvasRenderingContext2D,
  cmd: Extract<SkylinePaintCommand, { op: 'drawImage' }>,
  imageCache?: SkylineImageCache,
): void {
  if (!imageCache || !cmd.src) return
  const img = imageCache.request(cmd.nodeId, cmd.src)
  if (!img) return
  const [sx, sy, sw, sh] = cmd.srcRect
  const [dx, dy, dw, dh] = cmd.dstRect
  if (dw <= 0 || dh <= 0) return
  ctx.save()
  traceRoundedRect(ctx, cmd.x, cmd.y, cmd.width, cmd.height, cmd.radii)
  ctx.clip()
  if (sw > 0 && sh > 0) {
    ctx.drawImage(img, sx, sy, sw, sh, cmd.x + dx, cmd.y + dy, dw, dh)
  } else {
    ctx.drawImage(img, cmd.x + dx, cmd.y + dy, dw, dh)
  }
  ctx.restore()
}

function drawInputCommand(
  ctx: CanvasRenderingContext2D,
  cmd: Extract<SkylinePaintCommand, { op: 'drawInput' }>,
): void {
  // When the host input overlay is actively focused on top of this rect, skip double-painting text.
  if (cmd.focused) return
  const displayValue = cmd.value
    ? (cmd.password ? '•'.repeat(cmd.value.length) : cmd.value)
    : cmd.placeholder
  if (!displayValue) return
  const fontSize = Math.max(10, cmd.fontSize || 15)
  const padX = 3
  const padY = cmd.multiline ? 6 : Math.max(0, (cmd.height - fontSize) * 0.5) + 1
  ctx.save()
  ctx.beginPath()
  ctx.rect(cmd.x, cmd.y, cmd.width, cmd.height)
  ctx.clip()
  ctx.font = buildFontString('normal', cmd.fontWeight || '400', fontSize, cmd.fontFamily)
  ctx.fillStyle = cmd.value ? rgbaCss(cmd.color) : rgbaCss(cmd.placeholderColor)
  ctx.textBaseline = 'top'
  const align = cmd.textAlign === 'center' || cmd.textAlign === 'right' ? cmd.textAlign : 'left'
  ctx.textAlign = align
  const drawX = align === 'center'
    ? cmd.x + cmd.width * 0.5
    : (align === 'right' ? cmd.x + cmd.width - padX : cmd.x + padX)
  if (cmd.multiline) {
    const lineHeight = fontSize * 1.35
    const { lines } = wrapTextLines(ctx, displayValue, Math.max(1, cmd.width - padX * 2), false)
    lines.forEach((line, idx) => {
      ctx.fillText(line, drawX, cmd.y + padY + idx * lineHeight)
    })
  } else {
    ctx.fillText(displayValue, drawX, cmd.y + padY)
  }
  ctx.restore()
}

function drawNativeSlotCommand(
  ctx: CanvasRenderingContext2D,
  cmd: Extract<SkylinePaintCommand, { op: 'drawNativeSlot' }>,
): void {
  if (cmd.width <= 0 || cmd.height <= 0) return
  ctx.save()
  traceRoundedRect(ctx, cmd.x, cmd.y, cmd.width, cmd.height, cmd.radii)
  ctx.fillStyle = '#f2f3f5'
  ctx.fill()
  ctx.strokeStyle = '#d0d7de'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = '#646a73'
  ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(`<${cmd.tag}>`, cmd.x + cmd.width * 0.5, cmd.y + cmd.height * 0.5)
  ctx.restore()
}

/** Paint a complete Rust `SkylineDisplayList` onto a Canvas2D context. */
export function paintSkylineDisplayList(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  displayList: SkylineDisplayList,
  dpr: number,
  imageCache?: SkylineImageCache,
): void {
  const safeDpr = Math.max(1, Number.isFinite(dpr) ? dpr : 1)
  const width = Math.max(1, displayList.width)
  const height = Math.max(1, displayList.height)
  const pixelWidth = Math.max(1, Math.round(width * safeDpr))
  const pixelHeight = Math.max(1, Math.round(height * safeDpr))

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth
    canvas.height = pixelHeight
  }
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  ctx.save()
  ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  // Default white page backdrop matching WeChat Skyline page ground.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  for (const cmd of displayList.commands) {
    switch (cmd.op) {
      case 'save':
        ctx.save()
        break
      case 'restore':
        ctx.restore()
        break
      case 'setOpacity':
        ctx.globalAlpha *= Math.max(0, Math.min(1, cmd.opacity))
        break
      case 'transform': {
        const [a, b, c, d, e, f] = cmd.matrix
        ctx.transform(a, b, c, d, e, f)
        break
      }
      case 'clipRect':
        traceRoundedRect(ctx, cmd.x, cmd.y, cmd.width, cmd.height, cmd.radii)
        ctx.clip()
        break
      case 'drawBoxShadow': {
        ctx.save()
        if (!cmd.inset) {
          const sx = cmd.x - cmd.spread
          const sy = cmd.y - cmd.spread
          const sw = Math.max(0, cmd.width + cmd.spread * 2)
          const sh = Math.max(0, cmd.height + cmd.spread * 2)
          const sr: [number, number, number, number] = [
            Math.max(0, cmd.radii[0] + cmd.spread),
            Math.max(0, cmd.radii[1] + cmd.spread),
            Math.max(0, cmd.radii[2] + cmd.spread),
            Math.max(0, cmd.radii[3] + cmd.spread),
          ]
          ctx.shadowColor = rgbaCss(cmd.color)
          ctx.shadowBlur = cmd.blur
          ctx.shadowOffsetX = cmd.offsetX
          ctx.shadowOffsetY = cmd.offsetY
          ctx.fillStyle = rgbaCss(cmd.color)
          traceRoundedRect(ctx, sx, sy, sw, sh, sr)
          ctx.fill()
        }
        ctx.restore()
        break
      }
      case 'drawRect': {
        if (cmd.fill) {
          ctx.save()
          traceRoundedRect(ctx, cmd.x, cmd.y, cmd.width, cmd.height, cmd.radii)
          ctx.fillStyle = resolveCanvasFill(ctx, cmd.fill, cmd.x, cmd.y, cmd.width, cmd.height)
          ctx.fill()
          ctx.restore()
        }
        if (cmd.borders) {
          drawBorders(ctx, cmd.x, cmd.y, cmd.width, cmd.height, cmd.radii, cmd.borders)
        }
        break
      }
      case 'drawText':
        drawTextCommand(ctx, cmd)
        break
      case 'drawRichText':
        drawRichTextCommand(ctx, cmd)
        break
      case 'drawImage':
        drawImageCommand(ctx, cmd, imageCache)
        break
      case 'drawInput':
        drawInputCommand(ctx, cmd)
        break
      case 'drawNativeSlot':
        drawNativeSlotCommand(ctx, cmd)
        break
    }
  }

  ctx.restore()
}
