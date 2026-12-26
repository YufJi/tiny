import { describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny/template-compiler'
import { WECHAT_RUNTIME_COMPATIBILITY, type Manifest } from '@tiny/manifest'
import { bootServiceThread } from '@tiny/runtime'
import { connectHostBridge, installHostBridge } from '@tiny/bridge'
import type { TransportFrame } from '@tiny/bridge'
import { createSkylineBuiltinComponentProvider } from '../src/provider'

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

    const flowMsg = sent
      .flatMap((f) => f.messages)
      .find((m) => m.domain === 'tree' && m.method === 'flow')
    const flow = (flowMsg?.payload ?? {}) as {
      pageId: string
      skylineStyles?: Array<{ path: string; scopeId: number }>
      nodeOps?: Array<Record<string, unknown>>
    }
    expect(flow.skylineStyles?.[0]).toMatchObject({ path: '__tiny_skyline_builtin__.wxss', scopeId: 0 })
    const ops = flow.nodeOps ?? []
    const hasText = (expected: string) => ops.some(
      (op) => (op.op === 'createText' || op.op === 'setText') && op.text === expected,
    )
    expect(hasText('65%')).toBe(true)
    expect(hasText('✓')).toBe(true)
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
})
