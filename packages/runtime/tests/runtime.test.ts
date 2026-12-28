import { afterAll, describe, expect, test } from 'vitest'
import * as glassEasel from 'glass-easel'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import { WECHAT_RUNTIME_COMPATIBILITY, type Manifest, type PageArtifact } from '@tiny-devkit/manifest'
import { createInMemoryTransportPair } from '@tiny-devkit/bridge'
import { decodeTsno } from '../src/tree-protocol/protocol'
import { createTestHost } from './support/host'
import { createHarnessRenderConnector, harnessRenderView } from './helpers/render-connector'
import { bootServiceThread } from './helpers/split-service'

const PAGE_PATH = 'pages/index/index'
const WXML =
  '<scroll-view class="page"><view wx:if="{{visible}}" class="card {{className}}" style="color: red" data-id="card"><block wx:for="{{items}}" wx:key="*this"><text>{{item}}</text></block><text class="message">{{message}}</text><image src="/logo.png" /><view id="outer" data-phase="outer" capture-bind:tap="captureOuter" bindtap="bubbleOuter"><view id="middle" data-phase="middle" catchtap="catchMiddle"><view id="inner" data-item="hello" bindtap="tapInner" /></view></view><input id="input" value="{{inputValue}}" bindinput="onInput" /><view id="dynamic" bindtap="{{dynamicHandler}}" /></view></scroll-view>'
const WXSS = '.page { width: 100rpx; } .card { color: red; }'

const globalKeys = ['App', 'Page', 'Component', 'Behavior', 'getApp', 'wx'] as const
const originalGlobals = new Map<string, unknown>()
for (const key of globalKeys) {
  originalGlobals.set(key, (globalThis as unknown as Record<string, unknown>)[key])
}

afterAll(() => {
  for (const [key, value] of originalGlobals) {
    (globalThis as unknown as Record<string, unknown>)[key] = value
  }
})

function createTemplateRegistry() {
  const group = TmplGroup.newDev({ directivePrefix: 'wx', templateExtension: '.wxml', templateScriptExtension: '.wxs' })
  group.addTmpl(PAGE_PATH, WXML)
  const generated = group.getTmplGenObjectGroups()
  const groupList = new Function(`return ${generated}`)() as Record<string, unknown>
  return {
    groupList,
    content(path: string, name = '') {
      const group = groupList[path]
      if (!group) throw new Error(`template not found: ${path}`)
      return group(name)
    },
  }
}

function createManifest(): Manifest {
  const pageStyle = {
    path: `${PAGE_PATH}.wxss`,
    sourcePath: `${PAGE_PATH}.wxss`,
    outputPath: `styles/${PAGE_PATH}.wxss.css`,
    sourceMapPath: `styles/${PAGE_PATH}.wxss.css.map`,
    lowPriorityPath: `styles/${PAGE_PATH}.wxss.low.css`,
    lowPrioritySourceMapPath: `styles/${PAGE_PATH}.wxss.low.css.map`,
    scope: 'tiny-page',
  }
  const page: PageArtifact = {
    path: PAGE_PATH,
    template: {
      path: PAGE_PATH,
      outputPath: 'templates.js',
      sourcePath: `${PAGE_PATH}.wxml`,
    },
    style: { ...pageStyle },
    configuration: {
      path: PAGE_PATH,
      sourcePath: `${PAGE_PATH}.json`,
      effective: {},
    },
  }
  return {
    schemaVersion: 2,
    runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
    entries: {
      service: 'service.js',
      templates: 'templates.js',
    },
    pages: [page],
    components: [],
    styles: [{ ...pageStyle }],
    assets: [],
  }
}

describe('tiny runtime', () => {
  test('installs mini-program globals and captures page definitions', () => {
    const manifest = createManifest()
    const [hostServiceTransport, serviceTransport] = createInMemoryTransportPair()
    const service = bootServiceThread({
      transport: serviceTransport,
      manifest,
      initialPath: PAGE_PATH,
      syncHost: () => ({ pixelRatio: 2, windowWidth: 320, windowHeight: 640 }),
    })
    const globalObject = globalThis as unknown as Record<string, unknown>
    const pageOptions = { data: { message: 'static' } }
    ;(globalObject.Page as (options: typeof pageOptions) => unknown)(pageOptions)
    expect(service.registry.pages.get(PAGE_PATH)).toBe(pageOptions)
    expect((globalObject.wx as Record<string, () => unknown>).getSystemInfoSync()).toMatchObject({
      pixelRatio: 2,
      windowWidth: 320,
    })
    void hostServiceTransport
  })

  test('boots a static page across host, service, and render connections', async () => {
    const manifest = createManifest()
    const [hostServiceTransport, serviceTransport] = createInMemoryTransportPair()
    const service = bootServiceThread({
      transport: serviceTransport,
      manifest,
      initialPath: PAGE_PATH,
    })
    const globalObject = globalThis as unknown as Record<string, unknown>
    const appEvents: string[] = []
    const pageEvents: string[] = []
    const eventOrder: string[] = []
    ;(globalObject.App as (options: Record<string, unknown>) => unknown)({
      onLaunch: () => appEvents.push('launch'),
      onShow: () => appEvents.push('show'),
      onHide: () => appEvents.push('hide'),
    })
    ;(globalObject.Page as (options: Record<string, unknown>) => unknown)({
      data: {
        message: 'initial',
        visible: false,
        items: [] as string[],
        className: '',
        inputValue: '',
        dynamicHandler: 'dynamicTap',
      },
      onLoad() {
        pageEvents.push('load')
        this.setData({
          visible: true,
          message: 'loaded',
          items: ['one', 'two'],
          className: 'active',
        })
      },
      onShow() {
        pageEvents.push('show')
      },
      onReady() {
        pageEvents.push('ready')
      },
      captureOuter(event) {
        eventOrder.push(`capture:${event.currentTarget.id}:${event.currentTarget.dataset.phase}:${event.capture}`)
      },
      tapInner(event) {
        eventOrder.push(`tap:${event.target.id}:${event.target.dataset.item}`)
        this.setData({ tapCount: (this.data.tapCount ?? 0) + 1 })
      },
      catchMiddle(event) {
        eventOrder.push(`catch:${event.currentTarget.id}:${event.currentTarget.dataset.phase}`)
        this.setData({ middleCaught: true })
      },
      bubbleOuter(event) {
        eventOrder.push(`bubble:${event.currentTarget.id}`)
      },
      onInput(event) {
        this.setData({ inputValue: event.detail.value })
      },
      dynamicTap() {
        eventOrder.push('dynamic:initial')
      },
      updatedDynamicTap() {
        eventOrder.push('dynamic:updated')
      },
    })
    const renderConnector = createHarnessRenderConnector({
      manifest,
      artifacts: { templates: createTemplateRegistry() },
      initialPath: PAGE_PATH,
      loadStyle: (path) => (path.endsWith('.css') ? WXSS : ''),
    })
    const render = harnessRenderView(renderConnector)
    const host = createTestHost({
      serviceTransport: hostServiceTransport,
      renderConnector,
      manifest,
      initialPath: PAGE_PATH,
      initialData: { message: 'Hello glass-easel' },
    })

    // The render thread is created per page by the connector during bootstrap.
    await host.service.handshake()
    const result = await host.bootstrap()
    expect(result.service).toMatchObject({ status: 'ready', currentPath: PAGE_PATH })
    expect(result.render).toMatchObject({ status: 'ready', currentPath: PAGE_PATH })
    expect(appEvents).toEqual(['launch', 'show'])
    expect(pageEvents).toEqual(['load', 'show', 'ready'])
    expect(service.activePage?.lifecycleEvents).toEqual(['onLoad', 'onShow', 'onReady'])

    const component = render.adapter.getMountedComponent(PAGE_PATH)
    expect(component).toBeDefined()
    // Pages keep their scoped class names but also expose the unscoped ones so
    // global `app.wxss` class selectors can match page elements.
    const pageOptions = component!.getComponentOptions()
    expect(pageOptions.styleScope).toBeGreaterThan(0)
    expect(pageOptions.extraStyleScope).toBe(glassEasel.StyleScopeManager.globalScope())
    const rendered = glassEasel.dumpElementToString(component!, true)
    expect(rendered).toContain('scroll-view')
    expect(rendered).toContain('view')
    expect(rendered).toContain('loaded')
    expect(rendered).toContain('image')

    const componentBeforeUpdate = component
    service.activePage?.setData({
      message: 'updated',
      'meta.count': 2,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(render.adapter.getMountedComponent(PAGE_PATH)).toBe(componentBeforeUpdate)
    expect(componentBeforeUpdate?.data.message).toBe('updated')
    expect(componentBeforeUpdate?.data.meta).toEqual({ count: 2 })
    expect(glassEasel.dumpElementToString(componentBeforeUpdate!, true)).toContain('updated')

    const inner = componentBeforeUpdate?.getShadowRoot()?.getElementById('inner')
    const input = componentBeforeUpdate?.getShadowRoot()?.getElementById('input')
    const dynamic = componentBeforeUpdate?.getShadowRoot()?.getElementById('dynamic')
    expect(inner).toBeDefined()
    inner?.triggerEvent('tap', null, { bubbles: true, capturePhase: true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(eventOrder).toEqual([
      'capture:outer:outer:undefined',
      'tap:inner:hello',
      'catch:middle:middle',
    ])
    expect(componentBeforeUpdate?.data.tapCount).toBe(1)
    expect(componentBeforeUpdate?.data.middleCaught).toBe(true)

    input?.triggerEvent('input', { value: 'typed' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(componentBeforeUpdate?.data.inputValue).toBe('typed')

    dynamic?.triggerEvent('tap')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(eventOrder).toContain('dynamic:initial')
    service.activePage?.setData({ dynamicHandler: 'updatedDynamicTap' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    dynamic?.triggerEvent('tap')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(eventOrder).toContain('dynamic:updated')

    await host.close()
    void service
  })

  test('batches synchronous setData calls into one tree.patch', async () => {
    const manifest = createManifest()
    const [hostServiceTransport, serviceTransport] = createInMemoryTransportPair()
    const service = bootServiceThread({
      transport: serviceTransport,
      manifest,
      initialPath: PAGE_PATH,
    })
    const globalObject = globalThis as unknown as Record<string, unknown>
    ;(globalObject.Page as (options: Record<string, unknown>) => unknown)({
      data: { visible: true, message: 'hello', items: [] },
    })
    const renderConnector = createHarnessRenderConnector({
      manifest,
      artifacts: { templates: createTemplateRegistry() },
      initialPath: PAGE_PATH,
    })
    const render = harnessRenderView(renderConnector)
    const host = createTestHost({
      serviceTransport: hostServiceTransport,
      renderConnector,
      manifest,
      initialPath: PAGE_PATH,
    })
    const patches: Array<{ payload: Record<string, unknown>; attachments?: Uint8Array[] }> = []
    hostServiceTransport.onFrame((frame) => {
      for (const message of frame.messages) {
        if (message.kind !== 'event' || message.domain !== 'tree' || message.method !== 'patch') continue
        patches.push({
          payload: message.payload as Record<string, unknown>,
          attachments: frame.attachments,
        })
      }
    })
    await host.service.handshake()
    await host.bootstrap()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const baseline = patches.length

    service.activePage!.setData({ message: 'first' })
    service.activePage!.setData({ message: 'second' })
    await new Promise((resolve) => setTimeout(resolve, 10))

    // One microtask, one patch: the second setData wins and nothing else ships.
    expect(patches).toHaveLength(baseline + 1)
    const entry = patches[baseline]!
    expect(entry.payload).toMatchObject({
      pageId: 'page-1',
      nodeOpsAttachment: 0,
    })
    expect(decodeTsno(entry.attachments![0]!)).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: 'setText', text: 'second' }),
    ]))
    expect(entry.payload).not.toHaveProperty('patches')
    expect(entry.payload).not.toHaveProperty('pageData')
    await host.close()
    void render
  })
})
