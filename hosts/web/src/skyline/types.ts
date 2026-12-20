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
