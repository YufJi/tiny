import { describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import { WECHAT_RUNTIME_COMPATIBILITY, type Manifest } from '@tiny-devkit/manifest'
import { bootServiceThread, decodeTsno } from '@tiny-devkit/runtime'
import { connectHostBridge, installHostBridge } from '@tiny-devkit/bridge'
import type { TransportFrame } from '@tiny-devkit/bridge'
import { createSkylineBuiltinComponentProvider } from '../src/provider'
import { SKYLINE_BUILTIN_COMPONENT_STYLES } from '../src/styles'

function compileTemplates(entries: Record<string, string>) {
  const group = TmplGroup.newDev({
    directivePrefix: 'wx',
    templateExtension: '.wxml',
    templateScriptExtension: '.wxs',
  })
  for (const [pagePath, source] of Object.entries(entries)) {
    group.addTmpl(pagePath, source)
  }
  const groupList = new Function(`return ${group.getTmplGenObjectGroups()}`)() as Record<string, unknown>
  return {
    groupList,
    content(pagePath: string, name = '') {
      const entry = groupList[pagePath]
      if (!entry) throw new Error(`template not found: ${pagePath}`)
      return (entry as (n?: string) => unknown)(name)
    },
  }
}

describe('Skyline built-in component provider (host glue layer)', () => {
  test('attaches pure glass-easel Skyline form controls, feedback widgets and submits live values', async () => {
    const compiled = compileTemplates({
      'pages/controls/controls': [
        '<form bindsubmit="onSubmit">',
        '  <switch id="sw" name="enabled" checked="{{true}}" bindchange="onSwitch" />',
        '  <checkbox-group name="tags">',
        '    <checkbox value="a" checked="{{true}}">A</checkbox>',
        '    <checkbox value="b">B</checkbox>',
        '  </checkbox-group>',
        '  <radio-group name="choice">',
        '    <radio value="one" checked="{{true}}">1</radio>',
        '    <radio value="two">2</radio>',
        '  </radio-group>',
        '  <input id="inp" name="title" value="init" />',
        '  <icon type="success" size="20" />',
        '  <progress percent="65" show-info="{{true}}" />',
        '  <rich-text nodes="<b>Bold</b> text" />',
        '  <swiper indicator-dots="{{true}}"><swiper-item><view>S1</view></swiper-item><swiper-item><view>S2</view></swiper-item></swiper>',
        '  <list-builder id="lb" child-count="{{50}}" child-height="{{64}}" binditemmount="onItemMount" binditemunmount="onItemUnmount" />',
        '  <button id="submit-btn" type="primary" form-type="submit">Save</button>',
        '</form>',
      ].join(''),
    })

    const manifest: Manifest = {
      schemaVersion: 2,
      runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
      entries: { service: 'service.js', templates: 'templates.js' },
      app: {
        path: 'app',
        configuration: {
          path: 'app.json',
          sourcePath: 'app.json',
          effective: { renderer: 'skyline' },
        },
      },
      pages: [
        {
          path: 'pages/controls/controls',
          configuration: {
            path: 'pages/controls/controls.json',
            sourcePath: 'pages/controls/controls.json',
            effective: { renderer: 'skyline' },
          },
        },
      ],
      components: [],
      styles: [],
      assets: [],
    }

    const sent: TransportFrame[] = []
    let onFrame: ((frame: TransportFrame) => void) | undefined
    installHostBridge({
      send(frame) { sent.push(frame) },
      close() {},
      onFrame(cb) {
        onFrame = cb
        return () => { onFrame = undefined }
      },
    })
    const connection = connectHostBridge({ localRole: 'service', peerRole: 'host' })

    const submitted: unknown[] = []
    const switches: unknown[] = []
    const mountedItems: unknown[] = []
    const unmountedItems: unknown[] = []
    const runtime = bootServiceThread({
      connection,
      apiHost: {},
      manifest,
      initialPath: 'pages/controls/controls',
      builtinComponents: createSkylineBuiltinComponentProvider(),
      loadTemplates: () => ({ groupList: compiled.groupList, content: compiled.content }),
      loadArtifacts: async () => {
        ;(globalThis as Record<string, (o: unknown) => void>).App?.({})
        ;(globalThis as Record<string, (o: unknown) => void>).Page?.({
          onSubmit(e: { detail: unknown }) { submitted.push(e.detail) },
          onSwitch(e: { detail: unknown }) { switches.push(e.detail) },
          onItemMount(e: { detail: unknown }) { mountedItems.push(e.detail) },
          onItemUnmount(e: { detail: unknown }) { unmountedItems.push(e.detail) },
        })
      },
    })

    onFrame?.({
      protocolVersion: 1,
      messages: [
        {
          protocolVersion: 1,
          messageId: 'm-boot',
          kind: 'control',
          domain: 'runtime',
          method: 'bootstrap',
          source: 'host',
          target: 'service',
          payload: { initialPath: 'pages/controls/controls' },
          timestamp: Date.now(),
        },
      ],
    })
    await new Promise((r) => setTimeout(r, 40))

    const flowFrame = sent.find((f) => f.messages.some((m) => m.domain === 'tree' && m.method === 'flow'))
    const flowMsg = flowFrame?.messages.find((m) => m.domain === 'tree' && m.method === 'flow')
    const flow = (flowMsg?.payload ?? {}) as {
      pageId: string
      skylineStyles?: Array<{ path: string; scopeId: number }>
      nodeOpsAttachment?: number
    }
    expect(flow.skylineStyles?.[0]).toMatchObject({ path: '__tiny_skyline_builtin__.wxss', scopeId: 0 })
    const ops: Array<Record<string, unknown>> = typeof flow.nodeOpsAttachment === 'number' && flowFrame?.attachments?.[flow.nodeOpsAttachment]
      ? decodeTsno(flowFrame.attachments[flow.nodeOpsAttachment]!) as Array<Record<string, unknown>>
      : []
    const hasText = (expected: string) => ops.some(
      (op) => (op.op === 'createText' || op.op === 'setText') && op.text === expected,
    )
    expect(hasText('65%')).toBe(true)
    expect(hasText('\uEA08')).toBe(true)
    expect(hasText('Bold')).toBe(true)
    expect(hasText(' text')).toBe(true)

    const sendEvent = (viewId: string, name: string, detail: Record<string, unknown> = {}) => {
      onFrame?.({
        protocolVersion: 1,
        messages: [
          {
            protocolVersion: 1,
            messageId: `ev-${Math.random()}`,
            kind: 'event',
            domain: 'tree',
            method: 'event',
            source: 'host',
            target: 'service',
            pageId: flow.pageId,
            payload: { id: viewId, targetId: viewId, name, pageId: flow.pageId, detail },
            timestamp: Date.now(),
          },
        ],
      })
    }

    const inpId = String(ops.find((op) => op.op === 'setId' && op.value === 'inp')?.id ?? '')
    const lbId = String(ops.find((op) => op.op === 'setId' && op.value === 'lb')?.id ?? '')
    const swTrackId = String(ops.find((op) => op.op === 'addClass' && op.value === 'sky-switch-input')?.id ?? '')
    const btnHostId = String(ops.find((op) => op.op === 'setId' && op.value === 'submit-btn')?.id ?? '')
    expect(ops.some((op) => op.op === 'addClass' && op.value === 'sky-btn-inner')).toBe(false)
    expect(btnHostId).not.toBe('')
    expect(lbId).not.toBe('')

    sendEvent(inpId, 'input', { value: 'Skyline Form' })
    sendEvent(lbId, 'slivermount', { index: 3 })
    sendEvent(lbId, 'sliverunmount', { index: 0 })
    sendEvent(swTrackId, 'tap')
    sendEvent(btnHostId, 'tap')
    await new Promise((r) => setTimeout(r, 20))

    expect(mountedItems).toEqual([{ index: 3 }])
    expect(unmountedItems).toEqual([{ index: 0 }])
    expect(switches).toEqual([{ value: false }])
    expect(submitted).toEqual([
      {
        value: {
          enabled: false,
          tags: ['a'],
          choice: 'one',
          title: 'Skyline Form',
        },
        formId: '',
      },
    ])
    void runtime
  })

  test('verifies end-to-end interactions for label, slider, swiper, movable-view, picker, picker-view, and nested text', async () => {
    const templateGroup = compileTemplates({
      'pages/interact/interact': [
        '<view>',
        '  <checkbox-group bindchange="onCb">',
        '    <label id="lbl-cb"><checkbox value="x" /><text>Option X</text></label>',
        '  </checkbox-group>',
        '  <radio-group bindchange="onRadio">',
        '    <radio id="r1" value="r1" checked="{{true}}" />',
        '    <radio id="r2" value="r2" />',
        '    <label id="lbl-for" for="r2"><text>Pick R2</text></label>',
        '  </radio-group>',
        '  <slider id="sl" min="0" max="100" value="20" bindchanging="onSlChanging" bindchange="onSlChange" />',
        '  <swiper id="sw" indicator-dots="{{true}}" bindchange="onSwiper">',
        '    <swiper-item><view>S0</view></swiper-item>',
        '    <swiper-item><view>S1</view></swiper-item>',
        '  </swiper>',
        '  <movable-area style="width: 200px; height: 200px;">',
        '    <movable-view id="mv" direction="all" x="10" y="10" bindchange="onMove"><text>Drag</text></movable-view>',
        '  </movable-area>',
        '  <picker id="pk-time" mode="time" value="09:30" start="09:00" end="12:00" bindchange="onTime"><text>Time</text></picker>',
        '  <picker id="pk-date" mode="date" value="2026-05-01" start="2025-01-01" end="2027-12-31" bindchange="onDate"><text>Date</text></picker>',
        '  <picker-view id="pv" value="{{[0, 0]}}" indicator-style="height: 44px;" bindchange="onPv">',
        '    <picker-view-column><view wx:for="{{pvA}}" wx:key="*this">{{item}}</view></picker-view-column>',
        '    <picker-view-column><view>B0</view><view>B1</view></picker-view-column>',
        '  </picker-view>',
        '  <root-portal id="rp-on" enable="{{true}}"><view>PortalOn</view></root-portal>',
        '  <root-portal id="rp-off" enable="{{false}}"><view>PortalOff</view></root-portal>',
        '  <text id="outer-txt">Prefix <text id="inner-link" bindtap="onLink">Link</text></text>',
        '</view>',
      ].join(''),
    })

    const manifest: Manifest = {
      schemaVersion: 2,
      runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
      entries: { service: 'service.js', templates: 'templates.js' },
      app: {
        path: 'app',
        configuration: { path: 'app.json', sourcePath: 'app.json', effective: { renderer: 'skyline' } },
      },
      pages: [
        {
          path: 'pages/interact/interact',
          configuration: { path: 'pages/interact/interact.json', sourcePath: 'pages/interact/interact.json', effective: { renderer: 'skyline' } },
        },
      ],
      components: [],
      styles: [],
      assets: [],
    }

    const sent: TransportFrame[] = []
    let onFrame: ((frame: TransportFrame) => void) | undefined
    installHostBridge({
      send(frame) { sent.push(frame) },
      close() {},
      onFrame(cb) { onFrame = cb; return () => { onFrame = undefined } },
    })
    const connection = connectHostBridge({ localRole: 'service', peerRole: 'host' })

    const events: Record<string, unknown[]> = {
      cb: [], radio: [], slChanging: [], slChange: [],
      swiper: [], move: [], time: [], date: [], pv: [], link: [],
    }

    const hostRequests: Array<{ method: string; payload: Record<string, unknown> }> = []
    const runtime = bootServiceThread({
      connection,
      manifest,
      initialPath: 'pages/interact/interact',
      builtinComponents: createSkylineBuiltinComponentProvider({
        hostRequest: async (method, payload) => {
          hostRequests.push({ method, payload })
          if (method === 'showPicker') {
            return { status: 'ok', value: payload.value }
          }
          return { status: 'ok', events: [] }
        },
      }),
      loadTemplates: () => Promise.resolve(templateGroup),
      loadArtifacts: async () => {
        ;(globalThis as Record<string, (o: unknown) => void>).App?.({})
        ;(globalThis as Record<string, (o: unknown) => void>).Page?.({
          data: { pvA: ['A0', 'A1', 'A2'] },
          onCb(e: { detail: unknown }) { events.cb!.push(e.detail) },
          onRadio(e: { detail: unknown }) { events.radio!.push(e.detail) },
          onSlChanging(e: { detail: unknown }) { events.slChanging!.push(e.detail) },
          onSlChange(e: { detail: unknown }) { events.slChange!.push(e.detail) },
          onSwiper(e: { detail: unknown }) { events.swiper!.push(e.detail) },
          onMove(e: { detail: unknown }) { events.move!.push(e.detail) },
          onTime(e: { detail: unknown }) { events.time!.push(e.detail) },
          onDate(e: { detail: unknown }) { events.date!.push(e.detail) },
          onPv(e: { detail: unknown }) { events.pv!.push(e.detail) },
          onLink() { events.link!.push('tapped') },
        })
      },
    })

    onFrame?.({
      protocolVersion: 1,
      messages: [
        {
          protocolVersion: 1,
          messageId: 'm-boot-2',
          kind: 'control',
          domain: 'runtime',
          method: 'bootstrap',
          source: 'host',
          target: 'service',
          payload: { initialPath: 'pages/interact/interact' },
          timestamp: Date.now(),
        },
      ],
    })
    await new Promise((r) => setTimeout(r, 40))

    const allOps = (): Array<Record<string, unknown>> => sent.flatMap((f) => (
      f.messages
        .filter((m) => m.domain === 'tree' && (m.method === 'flow' || m.method === 'patch'))
        .flatMap((m) => {
          const idx = (m.payload as { nodeOpsAttachment?: number } | undefined)?.nodeOpsAttachment
          if (typeof idx !== 'number' || !f.attachments?.[idx]) return []
          return decodeTsno(f.attachments[idx]!) as Array<Record<string, unknown>>
        })
    ))

    const flowMsg = sent.flatMap((f) => f.messages).find((m) => m.domain === 'tree' && m.method === 'flow')
    const pageId = String((flowMsg?.payload as { pageId?: string })?.pageId ?? '')

    const sendEvent = (viewId: string, name: string, detail: Record<string, unknown> = {}) => {
      onFrame?.({
        protocolVersion: 1,
        messages: [
          {
            protocolVersion: 1,
            messageId: `ev-${Math.random()}`,
            kind: 'event',
            domain: 'tree',
            method: 'event',
            source: 'host',
            target: 'service',
            pageId,
            payload: { id: viewId, targetId: viewId, name, pageId, detail },
            timestamp: Date.now(),
          },
        ],
      })
    }

    const ops = allOps()
    const childIdsOf = (list: Array<Record<string, unknown>>, parentId: string): string[] => {
      const out: string[] = []
      for (const op of list) {
        if (String(op.parent) !== parentId) continue
        if (op.op === 'appendChild' || op.op === 'insertBefore') out.push(String(op.child))
        else if (op.op === 'spliceChildren' && Array.isArray(op.children)) {
          for (const id of op.children) out.push(String(id))
        }
      }
      return out
    }
    const parentOf = (list: Array<Record<string, unknown>>, childId: string): string => {
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const op = list[i]!
        if ((op.op === 'appendChild' || op.op === 'insertBefore') && String(op.child) === childId) {
          return String(op.parent)
        }
        if (op.op === 'spliceChildren' && Array.isArray(op.children) && op.children.map(String).includes(childId)) {
          return String(op.parent)
        }
      }
      return ''
    }
    const findChildElement = (list: Array<Record<string, unknown>>, parentId: string, tag?: string): string => {
      const tagById = new Map<string, string>()
      for (const op of list) {
        if (op.op === 'createElement') tagById.set(String(op.id), String(op.tag ?? ''))
        else if (op.op === 'createFragment') tagById.set(String(op.id), '#fragment')
      }
      const queue = [parentId]
      const seen = new Set<string>()
      while (queue.length > 0) {
        const cur = queue.shift()!
        if (seen.has(cur)) continue
        seen.add(cur)
        for (const cid of childIdsOf(list, cur)) {
          const ctag = tagById.get(cid) ?? ''
          if (ctag && ctag !== '#fragment' && (!tag || ctag === tag)) return cid
          queue.push(cid)
        }
      }
      return ''
    }

    // 1. Checkbox inside <label>: tapping checkbox must toggle ONCE (not double-toggle)
    const cbWrapId = String(ops.find((op) => op.op === 'addClass' && op.value === 'sky-check-wrap')?.id ?? '')
    sendEvent(cbWrapId, 'tap')
    // 2. <label for="r2">: tapping text inside label selects r2
    const lblForHostId = String(ops.find((op) => op.op === 'setId' && op.value === 'lbl-for')?.id ?? '')
    sendEvent(findChildElement(ops, lblForHostId, 'text') || lblForHostId, 'tap')
    // 3. Slider horizontal drag
    const sliderGhId = String(ops.find((op) => op.op === 'setAttribute' && op.name === 'tag' && op.value === 'sky-slider-drag')?.id ?? '')
    sendEvent(sliderGhId, 'ongesture', { state: 1, translationX: 0 })
    sendEvent(sliderGhId, 'ongesture', { state: 2, translationX: 60 })
    sendEvent(sliderGhId, 'ongesture', { state: 3, translationX: 120 })
    // 4. Swiper native host: no competing horizontal-drag-gesture-handler, mirrors props & handles native change event
    expect(ops.some((op) => op.op === 'setAttribute' && op.name === 'tag' && op.value === 'sky-swiper-drag')).toBe(false)
    const swiperHostId = String(ops.find((op) => op.op === 'setId' && op.value === 'sw')?.id ?? '')
    expect(ops.some((op) => op.op === 'setAttribute' && op.id === swiperHostId && op.name === 'indicator-dots' && op.value === 'true')).toBe(true)
    sendEvent(swiperHostId, 'change', { current: 1, currentItemId: '', source: 'touch' })
    // 4b. Root-portal enable=true vs enable=false attributes & portal content container
    const rpOnId = String(ops.find((op) => op.op === 'setId' && op.value === 'rp-on')?.id ?? '')
    const rpOffId = String(ops.find((op) => op.op === 'setId' && op.value === 'rp-off')?.id ?? '')
    expect(ops.some((op) => op.op === 'setAttribute' && op.id === rpOnId && op.name === 'enable' && op.value === 'true')).toBe(true)
    expect(ops.some((op) => op.op === 'setAttribute' && op.id === rpOffId && op.name === 'enable' && op.value === 'false')).toBe(true)
    expect(ops.some((op) => op.op === 'setAttribute' && op.name === 'data-portal-content' && op.value === '1')).toBe(true)
    // 5. Movable-view pan
    const movableGhId = String(ops.find((op) => op.op === 'setAttribute' && op.name === 'tag' && op.value === 'sky-movable-pan')?.id ?? '')
    sendEvent(movableGhId, 'ongesture', { state: 1, translationX: 0, translationY: 0 })
    sendEvent(movableGhId, 'ongesture', { state: 2, translationX: 30, translationY: 40 })
    // 6. Picker-view column with wx:for VirtualNode unwrapping + snap-interval attribute
    const pvCols = ops.filter((op) => op.op === 'createElement' && op.tag === 'picker-view-column')
    const pvCol0Sv = findChildElement(ops, String(pvCols[0]?.id ?? ''), 'scroll-view')
    expect(ops.some((op) => op.op === 'setAttribute' && op.id === pvCol0Sv && op.name === 'snap-interval')).toBe(true)
    sendEvent(pvCol0Sv, 'scrollend', { scrollTop: 88 })
    // 7. Nested <text bindtap>
    const outerTxtId = String(ops.find((op) => op.op === 'setId' && op.value === 'outer-txt')?.id ?? '')
    sendEvent(outerTxtId, 'tap')

    // 8. Picker mode="time" delegates to shared host showPicker
    const pkTimeId = String(ops.find((op) => op.op === 'setId' && op.value === 'pk-time')?.id ?? '')
    expect(pkTimeId).not.toBe('')
    sendEvent(pkTimeId, 'tap')
    await new Promise((r) => setTimeout(r, 30))

    // 9. Picker mode="date" delegates to shared host showPicker
    const pkDateId = String(ops.find((op) => op.op === 'setId' && op.value === 'pk-date')?.id ?? '')
    expect(pkDateId).not.toBe('')
    sendEvent(pkDateId, 'tap')
    await new Promise((r) => setTimeout(r, 30))

    expect(hostRequests.map((r) => ({ method: r.method, mode: r.payload.mode, value: r.payload.value }))).toEqual([
      { method: 'showPicker', mode: 'time', value: '09:30' },
      { method: 'showPicker', mode: 'date', value: '2026-05-01' },
    ])

    expect(events).toEqual({
      cb: [{ value: ['x'] }],
      radio: [{ value: 'r2' }],
      slChanging: [{ value: 45 }],
      slChange: [{ value: 70 }],
      swiper: [{ current: 1, currentItemId: '', source: 'touch' }],
      move: [{ x: 40, y: 50, source: 'touch' }],
      time: [{ value: '09:30' }],
      date: [{ value: '2026-05-01' }],
      pv: [{ value: [2, 0] }],
      link: ['tapped'],
    })
    void runtime
  })

  test('built-in styles strictly follow WeChat 3.17.5 v1 WASkylineStyle without v2 overrides', () => {
    const buttonBaseMatch = SKYLINE_BUILTIN_COMPONENT_STYLES.match(/button\s*\{([^}]*)\}/)
    expect(buttonBaseMatch?.[1]).toBeTruthy()
    const buttonBase = buttonBaseMatch![1]!
    expect(buttonBase).not.toContain('width: 100%')
    expect(buttonBase).toContain('margin-left: auto;')
    expect(buttonBase).toContain('margin-right: auto;')
    expect(buttonBase).toContain('border-radius: 5px;')
    expect(buttonBase).toContain('font-size: 18px;')
    expect(buttonBase).toContain('line-height: 2.55555556;')

    expect(SKYLINE_BUILTIN_COMPONENT_STYLES).toContain('button.wx-button-type-primary { background-color: #1aad19; color: #ffffff; }')
    expect(SKYLINE_BUILTIN_COMPONENT_STYLES).toContain('button.wx-button-type-warn { background-color: #e64340; color: #ffffff; }')
    expect(SKYLINE_BUILTIN_COMPONENT_STYLES).not.toContain('#07c160')
    expect(SKYLINE_BUILTIN_COMPONENT_STYLES).toContain('.navigator-hover')

    const loadingBeforeMatch = SKYLINE_BUILTIN_COMPONENT_STYLES.match(/button\.wx-button-loading::before\s*\{([^}]*)\}/)
    expect(loadingBeforeMatch?.[1]).toBeTruthy()
    expect(loadingBeforeMatch![1]).not.toContain('margin-right')
  })

  test('Skyline progress animates progressively when active and emits activeend', async () => {
    const compiled = compileTemplates({
      'pages/prog/prog': [
        '<view>',
        '  <progress id="p1" percent="{{pct}}" show-info="{{true}}" active="{{true}}" active-mode="forwards" duration="4" bindactiveend="onEnd" />',
        '  <view id="btn-plus" bindtap="onPlus">plus</view>',
        '  <view id="btn-minus" bindtap="onMinus">minus</view>',
        '</view>',
      ].join(''),
    })

    const manifest: Manifest = {
      schemaVersion: 2,
      runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
      entries: { service: 'service.js', templates: 'templates.js' },
      app: {
        path: 'app',
        configuration: { path: 'app.json', sourcePath: 'app.json', effective: { renderer: 'skyline' } },
      },
      pages: [
        {
          path: 'pages/prog/prog',
          configuration: { path: 'pages/prog/prog.json', sourcePath: 'pages/prog/prog.json', effective: { renderer: 'skyline' } },
        },
      ],
      components: [],
      styles: [],
      assets: [],
    }

    const sent: TransportFrame[] = []
    let onFrame: ((frame: TransportFrame) => void) | undefined
    installHostBridge({
      send(frame) { sent.push(frame) },
      close() {},
      onFrame(cb) { onFrame = cb; return () => { onFrame = undefined } },
    })
    const connection = connectHostBridge({ localRole: 'service', peerRole: 'host' })

    const activeEnds: unknown[] = []
    const runtime = bootServiceThread({
      connection,
      apiHost: {},
      manifest,
      initialPath: 'pages/prog/prog',
      builtinComponents: createSkylineBuiltinComponentProvider(),
      loadTemplates: () => ({ groupList: compiled.groupList, content: compiled.content }),
      loadArtifacts: async () => {
        ;(globalThis as Record<string, (o: unknown) => void>).App?.({})
        ;(globalThis as Record<string, (o: unknown) => void>).Page?.({
          data: { pct: 10 },
          onEnd(e: { detail: unknown }) { activeEnds.push(e.detail) },
          onPlus(this: { setData: (d: Record<string, unknown>) => void }) { this.setData({ pct: 20 }) },
          onMinus(this: { setData: (d: Record<string, unknown>) => void }) { this.setData({ pct: 5 }) },
        })
      },
    })

    onFrame?.({
      protocolVersion: 1,
      messages: [
        {
          protocolVersion: 1,
          messageId: 'm-boot-prog',
          kind: 'control',
          domain: 'runtime',
          method: 'bootstrap',
          source: 'host',
          target: 'service',
          payload: { initialPath: 'pages/prog/prog' },
          timestamp: Date.now(),
        },
      ],
    })

    const collectPercentTexts = (): string[] => sent.flatMap((f) => (
      f.messages
        .filter((m) => m.domain === 'tree' && (m.method === 'flow' || m.method === 'patch'))
        .flatMap((m) => {
          const idx = (m.payload as { nodeOpsAttachment?: number } | undefined)?.nodeOpsAttachment
          if (typeof idx !== 'number' || !f.attachments?.[idx]) return []
          return (decodeTsno(f.attachments[idx]!) as Array<Record<string, unknown>>)
            .filter((op) => (op.op === 'createText' || op.op === 'setText') && typeof op.text === 'string' && op.text.endsWith('%'))
            .map((op) => String(op.text))
        })
    ))

    await new Promise((r) => setTimeout(r, 120))
    const initialTexts = collectPercentTexts()
    expect(initialTexts[0]).toBe('0%')
    expect(initialTexts).toContain('5%')
    expect(initialTexts).toContain('10%')
    expect(activeEnds).toEqual([{ curPercent: 10 }])

    const flowMsg = sent.flatMap((f) => f.messages).find((m) => m.domain === 'tree' && m.method === 'flow')
    const pageId = String((flowMsg?.payload as { pageId?: string })?.pageId ?? '')
    const allOps = sent.flatMap((f) => (
      f.messages
        .filter((m) => m.domain === 'tree' && (m.method === 'flow' || m.method === 'patch'))
        .flatMap((m) => {
          const idx = (m.payload as { nodeOpsAttachment?: number } | undefined)?.nodeOpsAttachment
          if (typeof idx !== 'number' || !f.attachments?.[idx]) return []
          return decodeTsno(f.attachments[idx]!) as Array<Record<string, unknown>>
        })
    ))
    const sendTap = (idValue: string) => {
      const nodeId = String(allOps.find((op) => op.op === 'setId' && op.value === idValue)?.id ?? '')
      onFrame?.({
        protocolVersion: 1,
        messages: [
          {
            protocolVersion: 1,
            messageId: `tap-${Math.random()}`,
            kind: 'event',
            domain: 'tree',
            method: 'event',
            source: 'host',
            target: 'service',
            pageId,
            payload: { id: nodeId, targetId: nodeId, name: 'tap', pageId, detail: {} },
            timestamp: Date.now(),
          },
        ],
      })
    }

    // Increase 10 -> 20 with active-mode="forwards" (must NOT restart at 0%)
    const beforePlus = sent.length
    sendTap('btn-plus')
    await new Promise((r) => setTimeout(r, 120))
    const plusTexts = sent.slice(beforePlus).flatMap((f) => (
      f.messages
        .filter((m) => m.domain === 'tree' && m.method === 'patch')
        .flatMap((m) => {
          const idx = (m.payload as { nodeOpsAttachment?: number } | undefined)?.nodeOpsAttachment
          if (typeof idx !== 'number' || !f.attachments?.[idx]) return []
          return (decodeTsno(f.attachments[idx]!) as Array<Record<string, unknown>>)
            .filter((op) => op.op === 'setText' && typeof op.text === 'string' && op.text.endsWith('%'))
            .map((op) => String(op.text))
        })
    ))
    expect(plusTexts).not.toContain('0%')
    expect(plusTexts).toContain('15%')
    expect(plusTexts).toContain('20%')
    expect(activeEnds).toEqual([{ curPercent: 10 }, { curPercent: 20 }])

    // Decrease 20 -> 5 smoothly in reverse direction
    const beforeMinus = sent.length
    sendTap('btn-minus')
    await new Promise((r) => setTimeout(r, 140))
    const minusTexts = sent.slice(beforeMinus).flatMap((f) => (
      f.messages
        .filter((m) => m.domain === 'tree' && m.method === 'patch')
        .flatMap((m) => {
          const idx = (m.payload as { nodeOpsAttachment?: number } | undefined)?.nodeOpsAttachment
          if (typeof idx !== 'number' || !f.attachments?.[idx]) return []
          return (decodeTsno(f.attachments[idx]!) as Array<Record<string, unknown>>)
            .filter((op) => op.op === 'setText' && typeof op.text === 'string' && op.text.endsWith('%'))
            .map((op) => String(op.text))
        })
    ))
    expect(minusTexts).toContain('12%')
    expect(minusTexts).toContain('5%')
    expect(activeEnds).toEqual([{ curPercent: 10 }, { curPercent: 20 }, { curPercent: 5 }])
    void runtime
  })

  test('Skyline movable-view clamps 2x and 3x scaled bounds inside movable-area without overflow', async () => {
    const compiled = compileTemplates({
      'pages/mv/mv': [
        '<view>',
        '  <movable-area style="width: 346px; height: 130px;" scale-area="{{true}}">',
        '    <movable-view id="mv" direction="all" scale="{{true}}" scale-min="0.5" scale-max="3" scale-value="{{scale}}" bindchange="onMove" bindscale="onScale"><text>BOX</text></movable-view>',
        '  </movable-area>',
        '  <view id="btn-2x" bindtap="onSet2x">2x</view>',
        '  <view id="btn-3x" bindtap="onSet3x">3x</view>',
        '</view>',
      ].join(''),
    })

    const manifest: Manifest = {
      schemaVersion: 2,
      runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
      entries: { service: 'service.js', templates: 'templates.js' },
      app: {
        path: 'app',
        configuration: { path: 'app.json', sourcePath: 'app.json', effective: { renderer: 'skyline' } },
      },
      pages: [
        {
          path: 'pages/mv/mv',
          configuration: { path: 'pages/mv/mv.json', sourcePath: 'pages/mv/mv.json', effective: { renderer: 'skyline' } },
        },
      ],
      components: [],
      styles: [],
      assets: [],
    }

    const sent: TransportFrame[] = []
    let onFrame: ((frame: TransportFrame) => void) | undefined
    const idToDomId = new Map<string, string>()

    installHostBridge({
      send(frame) {
        sent.push(frame)
        for (const msg of frame.messages) {
          if (msg.domain === 'tree' && (msg.method === 'flow' || msg.method === 'patch')) {
            const idx = (msg.payload as { nodeOpsAttachment?: number } | undefined)?.nodeOpsAttachment
            if (typeof idx === 'number' && frame.attachments?.[idx]) {
              const ops = decodeTsno(frame.attachments[idx]!) as Array<Record<string, unknown>>
              for (const op of ops) {
                if (op.op === 'setId') idToDomId.set(String(op.id), String(op.value))
              }
            }
          }
          if (msg.domain === 'tree' && msg.method === 'measure' && (msg.kind === 'call' || msg.kind === 'control')) {
            const ids = ((msg.payload as { ids?: string[] } | undefined)?.ids ?? [])
            const result: Record<string, { left: number; top: number; right: number; bottom: number; width: number; height: number }> = {}
            for (const nid of ids) {
              const domId = idToDomId.get(nid)
              if (domId === 'sky-movable-area-box') {
                result[nid] = { left: 0, top: 0, right: 346, bottom: 130, width: 346, height: 130 }
              } else if (domId === 'sky-movable-pan') {
                result[nid] = { left: 0, top: 0, right: 64, bottom: 48, width: 64, height: 48 }
              }
            }
            queueMicrotask(() => {
              onFrame?.({
                protocolVersion: 1,
                messages: [
                  {
                    protocolVersion: 1,
                    messageId: `reply-${Math.random()}`,
                    replyTo: msg.messageId,
                    kind: 'reply',
                    domain: 'tree',
                    method: 'measure',
                    source: 'host',
                    target: 'service',
                    payload: { ok: true, result },
                    timestamp: Date.now(),
                  },
                ],
              })
            })
          }
        }
      },
      close() {},
      onFrame(cb) { onFrame = cb; return () => { onFrame = undefined } },
    })
    const connection = connectHostBridge({ localRole: 'service', peerRole: 'host' })

    const moveEvents: Array<{ x: number; y: number; source: string }> = []
    const scaleEvents: Array<{ x: number; y: number; scale: number }> = []
    const runtime = bootServiceThread({
      connection,
      apiHost: {},
      manifest,
      initialPath: 'pages/mv/mv',
      builtinComponents: createSkylineBuiltinComponentProvider(),
      loadTemplates: () => ({ groupList: compiled.groupList, content: compiled.content }),
      loadArtifacts: async () => {
        ;(globalThis as Record<string, (o: unknown) => void>).App?.({})
        ;(globalThis as Record<string, (o: unknown) => void>).Page?.({
          data: { scale: 1 },
          onMove(e: { detail: { x: number; y: number; source: string } }) { moveEvents.push(e.detail) },
          onScale(e: { detail: { x: number; y: number; scale: number } }) { scaleEvents.push(e.detail) },
          onSet2x(this: { setData: (d: Record<string, unknown>) => void }) { this.setData({ scale: 2 }) },
          onSet3x(this: { setData: (d: Record<string, unknown>) => void }) { this.setData({ scale: 3 }) },
        })
      },
    })

    onFrame?.({
      protocolVersion: 1,
      messages: [
        {
          protocolVersion: 1,
          messageId: 'm-boot-mv',
          kind: 'control',
          domain: 'runtime',
          method: 'bootstrap',
          source: 'host',
          target: 'service',
          payload: { initialPath: 'pages/mv/mv' },
          timestamp: Date.now(),
        },
      ],
    })
    await new Promise((r) => setTimeout(r, 50))

    const allOps = () => sent.flatMap((f) => (
      f.messages
        .filter((m) => m.domain === 'tree' && (m.method === 'flow' || m.method === 'patch'))
        .flatMap((m) => {
          const idx = (m.payload as { nodeOpsAttachment?: number } | undefined)?.nodeOpsAttachment
          if (typeof idx !== 'number' || !f.attachments?.[idx]) return []
          return decodeTsno(f.attachments[idx]!) as Array<Record<string, unknown>>
        })
    ))
    const latestTransform = () => {
      const ops = allOps().filter((op) => op.op === 'setAnimatedStyle')
      return String(ops[ops.length - 1]?.value ?? '')
    }
    const flowMsg = sent.flatMap((f) => f.messages).find((m) => m.domain === 'tree' && m.method === 'flow')
    const pageId = String((flowMsg?.payload as { pageId?: string })?.pageId ?? '')
    const sendEvent = (viewId: string, name: string, detail: Record<string, unknown> = {}) => {
      onFrame?.({
        protocolVersion: 1,
        messages: [
          {
            protocolVersion: 1,
            messageId: `ev-${Math.random()}`,
            kind: 'event',
            domain: 'tree',
            method: 'event',
            source: 'host',
            target: 'service',
            pageId,
            payload: { id: viewId, targetId: viewId, name, pageId, detail },
            timestamp: Date.now(),
          },
        ],
      })
    }

    const ops = allOps()
    const btn2xId = String(ops.find((op) => op.op === 'setId' && op.value === 'btn-2x')?.id ?? '')
    const btn3xId = String(ops.find((op) => op.op === 'setId' && op.value === 'btn-3x')?.id ?? '')
    const panId = String(ops.find((op) => op.op === 'setAttribute' && op.name === 'tag' && op.value === 'sky-movable-pan')?.id ?? '')

    // Switching 1x -> 2x immediately shifts translate to (32, 24) so the 128x96 box starts at (0, 0) inside 346x130.
    sendEvent(btn2xId, 'tap')
    await new Promise((r) => setTimeout(r, 30))
    expect(latestTransform()).toBe('transform: translate(32px, 24px) scale(2);')
    expect(scaleEvents[scaleEvents.length - 1]).toEqual({ x: 0, y: 0, scale: 2 })

    // Dragging far top-left must clamp flush with left=0, top=0 (tx=32, ty=24).
    sendEvent(panId, 'ongesture', { state: 1, translationX: 0, translationY: 0 })
    sendEvent(panId, 'ongesture', { state: 2, translationX: -500, translationY: -500 })
    sendEvent(panId, 'ongesture', { state: 3, translationX: -500, translationY: -500 })
    await new Promise((r) => setTimeout(r, 20))
    expect(latestTransform()).toBe('transform: translate(32px, 24px) scale(2);')
    expect(moveEvents[moveEvents.length - 1]).toEqual({ x: 0, y: 0, source: 'touch' })

    // Dragging far bottom-right must clamp flush with right=346, bottom=130 (tx=250, ty=58 -> user x=218, y=34).
    sendEvent(panId, 'ongesture', { state: 1, translationX: 0, translationY: 0 })
    sendEvent(panId, 'ongesture', { state: 2, translationX: 500, translationY: 500 })
    sendEvent(panId, 'ongesture', { state: 3, translationX: 500, translationY: 500 })
    await new Promise((r) => setTimeout(r, 20))
    expect(latestTransform()).toBe('transform: translate(250px, 58px) scale(2);')
    expect(moveEvents[moveEvents.length - 1]).toEqual({ x: 218, y: 34, source: 'touch' })

    // Switching to 3x (192x144 > height 130): ty clamps within [34, 48] so box covers viewport cleanly.
    sendEvent(btn3xId, 'tap')
    await new Promise((r) => setTimeout(r, 30))
    expect(latestTransform()).toBe('transform: translate(218px, 48px) scale(3);')
    void runtime
  })
})
