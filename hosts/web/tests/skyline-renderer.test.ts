import { describe, expect, test, vi } from 'vitest'
import { createSkylineCanvasRenderer } from '../src/skyline/renderer'
import type { WasmSkylinePageLike } from '../src/skyline/types'

function createFakeDom() {
  const calls: string[] = []
  const ctx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    textAlign: 'left',
    textBaseline: 'top',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    setTransform: () => calls.push('setTransform'),
    transform: () => calls.push('transform'),
    clearRect: () => calls.push('clearRect'),
    fillRect: () => calls.push('fillRect'),
    beginPath: () => calls.push('beginPath'),
    rect: () => calls.push('rect'),
    moveTo: () => {},
    lineTo: () => {},
    arcTo: () => {},
    closePath: () => {},
    clip: () => calls.push('clip'),
    fill: () => calls.push('fill'),
    stroke: () => calls.push('stroke'),
    setLineDash: () => {},
    fillText: (text: string) => calls.push(`fillText:${text}`),
    measureText: (text: string) => ({ width: text.length * 8 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
  }

  const listeners = new Map<string, Array<(evt: unknown) => void>>()
  const canvas = {
    width: 0,
    height: 0,
    dataset: {} as Record<string, string>,
    style: {} as Record<string, string>,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 375, height: 667 }),
    addEventListener: (type: string, fn: (evt: unknown) => void) => {
      const list = listeners.get(type) ?? []
      list.push(fn)
      listeners.set(type, list)
    },
    removeEventListener: (type: string, fn: (evt: unknown) => void) => {
      const list = listeners.get(type) ?? []
      listeners.set(type, list.filter((item) => item !== fn))
    },
    dispatch: (type: string, evt: Record<string, unknown>) => {
      for (const fn of listeners.get(type) ?? []) fn(evt)
    },
    remove: () => {},
  }

  const container = {
    innerHTML: '',
    style: {} as Record<string, string>,
    appendChild: () => canvas,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 375, height: 667 }),
  }

  const fakeView = {
    innerWidth: 375,
    innerHeight: 667,
    devicePixelRatio: 2,
    addEventListener: () => {},
    removeEventListener: () => {},
  }

  const fakeDocument = {
    defaultView: fakeView,
    documentElement: { style: {} as Record<string, string> },
    body: { style: {} as Record<string, string> },
    createElement: () => canvas,
  }

  return {
    calls,
    canvas,
    container: container as unknown as HTMLElement,
    document: fakeDocument as unknown as Document,
  }
}

describe('SkylineCanvasRenderer', () => {
  test('mounts composed view ops into WasmSkylinePage, paints DisplayList and dispatches hit-tested tap', async () => {
    const dom = createFakeDom()
    const appliedOps: unknown[] = []
    const sheets: unknown[] = []
    const fakePage: WasmSkylinePageLike = {
      set_text_measurer: vi.fn(),
      set_viewport: vi.fn(),
      set_feature_flags: vi.fn(),
      set_scroll_top: vi.fn(),
      scroll_top: () => 0,
      append_style_sheet: (s) => sheets.push(JSON.parse(s)),
      clear_style_sheets: vi.fn(),
      apply_ops: (raw) => appliedOps.push(...(JSON.parse(raw) as unknown[])),
      set_hover_active: vi.fn(() => false),
      hover_config: () => 'null',
      layout_and_paint: () => JSON.stringify({
        width: 375,
        height: 667,
        contentHeight: 667,
        scrollTop: 0,
        commands: [
          {
            op: 'drawRect',
            nodeId: 'v1',
            x: 10,
            y: 10,
            width: 100,
            height: 40,
            radii: [8, 8, 8, 8],
            fill: { type: 'solid', color: [7, 193, 96, 255] },
          },
          {
            op: 'drawText',
            nodeId: 't1',
            text: 'Skyline',
            x: 20,
            y: 20,
            width: 80,
            height: 20,
            color: [255, 255, 255, 255],
            fontSize: 16,
            fontWeight: '700',
            fontStyle: 'normal',
            fontFamily: 'sans-serif',
            lineHeight: 20,
            textAlign: 'left',
            ellipsis: false,
            nowrap: false,
          },
        ],
      }),
      hit_test: () => JSON.stringify({
        targetId: 'v1',
        tag: 'view',
        domId: 'btn',
        dataset: { step: 1 },
        localX: 20,
        localY: 15,
        pageX: 30,
        pageY: 25,
        rect: { id: 'v1', left: 10, top: 10, right: 110, bottom: 50, width: 100, height: 40, scrollLeft: 0, scrollTop: 0 },
        path: ['v1', 'root'],
      }),
      measure: () => JSON.stringify({
        v1: { id: 'v1', left: 10, top: 10, right: 110, bottom: 50, width: 100, height: 40, scrollLeft: 0, scrollTop: 0 },
      }),
      get_computed_style: () => JSON.stringify({ display: 'flex' }),
      inspect_tree: () => JSON.stringify({
        id: 'root',
        nodeType: 'element',
        tag: 'page',
        rect: { id: 'root', left: 0, top: 0, right: 375, bottom: 667, width: 375, height: 667, scrollLeft: 0, scrollTop: 0 },
        display: 'flex',
        children: [],
      }),
    }

    const renderer = createSkylineCanvasRenderer({
      container: dom.container,
      document: dom.document,
      createPage: () => fakePage,
    })
    const emitted: Array<{ name: string; id: string }> = []
    renderer.setEventSink?.((evt) => emitted.push({ name: evt.name, id: evt.id }))
    renderer.applySkylineStyles?.([{ path: 'app.wxss', content: 'view { gap: 8px; }', scopeId: 0 }])
    renderer.mountServicePage({
      pageId: 'page-1',
      pagePath: 'pages/index/index',
      rootViewId: 'root',
      nodeOps: [
        { op: 'createElement', id: 'root', tag: 'page', stylingName: 'page' },
        { op: 'createElement', id: 'v1', tag: 'view', stylingName: 'view' },
        { op: 'appendChild', parent: 'root', child: 'v1' },
      ],
    })
    await renderer.whenRendered?.('page-1')

    expect(sheets).toHaveLength(1)
    expect(appliedOps).toContainEqual({ op: 'setRoot', id: 'root' })
    expect(dom.calls).toContain('fill')
    expect(dom.calls).toContain('fillText:Skyline')
    expect(renderer.measure?.(['v1'])).toHaveProperty('v1.width', 100)

    dom.canvas.dispatch('pointerdown', { button: 0, pointerType: 'mouse', pointerId: 1, clientX: 30, clientY: 25 })
    dom.canvas.dispatch('pointerup', { button: 0, pointerType: 'mouse', pointerId: 1, clientX: 30, clientY: 25 })
    expect(emitted.map((e) => e.name)).toEqual(['touchstart', 'touchend', 'tap'])
    expect(emitted[2]?.id).toBe('v1')

    renderer.dispose?.()
  })
})
