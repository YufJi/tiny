/**
 * Minimal surface of `WasmSkylinePage` (`@tiny/skyline-wasm`).
 *
 * Kept decoupled from the generated wasm-bindgen module so `@tiny/host-web`
 * stays platform-glue and unit tests can substitute a fake or real WASM page.
 */
export interface WasmSkylinePageLike {
  set_text_measurer(callback: (requestJson: string) => string): void
  set_viewport(viewportJson: string): void
  set_feature_flags(flagsJson: string): void
  set_scroll_top(scrollTop: number): void
  scroll_top(): number
  append_style_sheet(sheetJson: string): void
  clear_style_sheets(): void
  apply_ops(opsJson: string): void
  set_hover_active(id: string, active: boolean): boolean
  hover_config(id: string): string
  layout_and_paint(): string
  hit_test(x: number, y: number): string
  measure(idsJson: string): string
  get_computed_style(id: string, propsJson: string): string
  inspect_tree(): string
  set_image_metrics?(id: string, naturalWidth: number, naturalHeight: number): boolean
  scroll_node_by?(id: string, deltaX: number, deltaY: number): string
  scroll_node_to?(id: string, scrollLeft: number | undefined, scrollTop: number | undefined): string
  find_scrollable_at?(x: number, y: number, allowX: boolean, allowY: boolean): string | undefined
  set_input_focused?(id: string | undefined): void
  set_input_value?(id: string, value: string): boolean
  free?: () => void
}

export type WasmSkylinePageFactory = (
  viewportJson: string,
  flagsJson: string,
) => Promise<WasmSkylinePageLike> | WasmSkylinePageLike

export type SkylineRgba = [number, number, number, number]

export type SkylineGradientStop = {
  color: SkylineRgba
  position: number | null
}

export type SkylinePaintFill =
  | { type: 'solid'; color: SkylineRgba }
  | { type: 'linearGradient'; angleDeg: number; stops: SkylineGradientStop[] }

export type SkylineBorderSide = {
  width: number
  style: string
  color: SkylineRgba
}

export type SkylinePaintBorders = {
  top: SkylineBorderSide
  right: SkylineBorderSide
  bottom: SkylineBorderSide
  left: SkylineBorderSide
}

export type SkylineRichTextRun = {
  text: string
  color: SkylineRgba
  fontSize: number
  fontWeight: string
  fontStyle: string
  fontFamily: string
}

export type SkylinePaintCommand =
  | { op: 'save' }
  | { op: 'restore' }
  | { op: 'setOpacity'; opacity: number }
  | { op: 'transform'; matrix: [number, number, number, number, number, number] }
  | { op: 'clipRect'; x: number; y: number; width: number; height: number; radii: [number, number, number, number] }
  | {
    op: 'drawBoxShadow'
    x: number
    y: number
    width: number
    height: number
    radii: [number, number, number, number]
    offsetX: number
    offsetY: number
    blur: number
    spread: number
    color: SkylineRgba
    inset: boolean
  }
  | {
    op: 'drawRect'
    nodeId: string
    x: number
    y: number
    width: number
    height: number
    radii: [number, number, number, number]
    fill?: SkylinePaintFill
    borders?: SkylinePaintBorders
  }
  | {
    op: 'drawText'
    nodeId: string
    text: string
    x: number
    y: number
    width: number
    height: number
    color: SkylineRgba
    fontSize: number
    fontWeight: string
    fontStyle: string
    fontFamily: string
    lineHeight: number
    textAlign: string
    ellipsis: boolean
    nowrap: boolean
  }
  | {
    op: 'drawRichText'
    nodeId: string
    runs: SkylineRichTextRun[]
    x: number
    y: number
    width: number
    height: number
    lineHeight: number
    textAlign: string
    maxLines: number | null
    ellipsis: boolean
    nowrap: boolean
  }
  | {
    op: 'drawImage'
    nodeId: string
    src: string
    mode: string
    x: number
    y: number
    width: number
    height: number
    radii: [number, number, number, number]
    srcRect: [number, number, number, number]
    dstRect: [number, number, number, number]
    naturalWidth: number
    naturalHeight: number
  }
  | {
    op: 'drawInput'
    nodeId: string
    value: string
    placeholder: string
    placeholderColor: SkylineRgba
    color: SkylineRgba
    fontSize: number
    fontWeight: string
    fontFamily: string
    textAlign: string
    password: boolean
    multiline: boolean
    disabled: boolean
    focused: boolean
    inputType: string
    x: number
    y: number
    width: number
    height: number
  }
  | {
    op: 'drawNativeSlot'
    nodeId: string
    tag: string
    x: number
    y: number
    width: number
    height: number
    radii: [number, number, number, number]
    canvasId: string
    src: string
  }

export type SkylineDisplayList = {
  width: number
  height: number
  contentHeight: number
  scrollTop: number
  commands: SkylinePaintCommand[]
}

export type SkylineNodeRect = {
  id: string
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
  scrollLeft: number
  scrollTop: number
  scrollWidth?: number
  scrollHeight?: number
}

export type SkylineGestureTarget = {
  id: string
  kind: string
  tag: string
  nativeView: string
  simultaneousHandlers: string[]
  waitFor: string[]
  maxDuration: number | null
  minDistance: number | null
  pointers: number | null
}

export type SkylineScrollChangeEvent = {
  id: string
  scrollLeft: number
  scrollTop: number
  scrollWidth: number
  scrollHeight: number
  deltaX: number
  deltaY: number
  hitUpper: boolean
  hitLower: boolean
}

export type SkylineHitTestResult = {
  targetId: string
  tag: string
  domId: string
  dataset: Record<string, unknown>
  localX: number
  localY: number
  pageX: number
  pageY: number
  rect: SkylineNodeRect
  path: string[]
  gestures?: SkylineGestureTarget[]
}

export type SkylineHoverConfig = {
  classes: string[]
  startTime: number
  stayTime: number
  stopPropagation: boolean
}

export type SkylineTextMeasureRequest = {
  text: string
  fontSize: number
  fontWeight: string
  fontStyle: string
  fontFamily: string
  lineHeight: number
  maxWidth: number | null
  nowrap: boolean
}

export type SkylineInspectNode = {
  id: string
  nodeType: 'element' | 'text' | 'fragment'
  tag: string
  domId?: string
  classes?: string[]
  text?: string
  rect: SkylineNodeRect
  display: string
  children?: SkylineInspectNode[]
}
