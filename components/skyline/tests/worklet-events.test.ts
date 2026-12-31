import { describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import { connectHostBridge, installHostBridge, type Transport, type TransportFrame } from '@tiny-devkit/bridge'
import {
  WECHAT_RUNTIME_COMPATIBILITY,
  setGlobalNativeWorkletHost,
  setGlobalWorkletTrackReads,
  type CompiledWorkletFn,
  type Manifest,
  type NativeWorkletHost,
  type WorkletEventBindingParams,
  type WorkletStyleMapperParams,
  type WorkletTrackedDep,
} from '@tiny-devkit/manifest'
import { bootServiceThread } from '@tiny-devkit/runtime'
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

function createLoopbackHost() {
  let serviceListener: ((frame: TransportFrame) => void) | undefined
  const sent: TransportFrame[] = []
  const transport: Transport = {
    send(frame) {
      sent.push(frame)
    },
    close() {
      serviceListener = undefined
    },
    onFrame(cb) {
      serviceListener = cb
      return () => {
        if (serviceListener === cb) serviceListener = undefined
      }
    },
    sendSync() {
      throw new Error('no sync')
    },
  }
  return {
    transport,
    sent,
    deliver(frame: TransportFrame) {
      serviceListener?.(frame)
    },
  }
}

describe('Skyline native worklet event & style mapper registration', () => {
  test('registers worklet:onscrollupdate, worklet:ongesture, and applyAnimatedStyle mappers with live shared closures', async () => {
    const store = new Map<number, unknown>()
    let nextSharedId = 1
    let nextMapperId = 1
    const registeredMappers: WorkletStyleMapperParams[] = []
    const registeredEvents: WorkletEventBindingParams[] = []
    let activeTracker: Set<WorkletTrackedDep> | null = null

    setGlobalWorkletTrackReads(<T>(fn: () => T) => {
      const deps = new Set<WorkletTrackedDep>()
      const prev = activeTracker
      activeTracker = deps
      try {
        return { result: fn(), deps }
      } finally {
        activeTracker = prev
      }
    })

    const nativeHost: NativeWorkletHost = {
      createShared(initial) {
        const id = nextSharedId++
        store.set(id, initial)
        return id
      },
      getShared(id) {
        return store.get(id) ?? 0
      },
      setShared(id, value) {
        store.set(id, value)
      },
      startAnimation() {},
      cancelAnimation() {},
      registerStyleMapper(params) {
        registeredMappers.push(params)
        return nextMapperId++
      },
      unregisterStyleMapper() {},
      registerEventBinding(params) {
        registeredEvents.push(params)
      },
      unregisterEventBinding() {},
    }
    setGlobalNativeWorkletHost(nativeHost)

    const compiled = compileTemplates({
      'pages/worklet/index': [
        '<scroll-view id="sv" scroll-y worklet:onscrollupdate="handleScroll">',
        '  <vertical-drag-gesture-handler id="gh" worklet:ongesture="handleDrag">',
        '    <view id="box" class="box">Worklet</view>',
        '  </vertical-drag-gesture-handler>',
        '</scroll-view>',
      ].join('\n'),
    })

    const manifest: Manifest = {
      version: 1,
      appId: 'test-skyline-worklet',
      runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
      appConfig: {
        pages: ['pages/worklet/index'],
        renderer: 'skyline',
        componentFramework: 'glass-easel',
      },
      entries: { service: 'service.js', templates: 'templates.js' },
      pages: [{
        path: 'pages/worklet/index',
        isEntry: true,
        bodyType: 'page',
        configuration: {
          declared: { renderer: 'skyline' },
          effective: { renderer: 'skyline', componentFramework: 'glass-easel' },
        },
        template: { path: 'pages/worklet/index.wxml' },
        script: { path: 'pages/worklet/index.js' },
      }],
      components: [],
      styles: [],
      assets: [],
    }

    const loopback = createLoopbackHost()
    installHostBridge(loopback.transport)
    const connection = connectHostBridge({ localRole: 'service', peerRole: 'host' })

    const makeShared = (init: number) => {
      const id = nativeHost.createShared(init)
      const sv: WorkletTrackedDep & { value: number } = {
        __tinySharedId: id,
        get value() {
          activeTracker?.add(sv)
          return Number(nativeHost.getShared(id))
        },
        set value(next: number) {
          nativeHost.setShared(id, next)
        },
      }
      return sv
    }

    try {
      const runtime = bootServiceThread({
        connection,
        apiHost: { worklet: { shared: makeShared } },
        manifest,
        initialPath: 'pages/worklet/index',
        builtinComponents: createSkylineBuiltinComponentProvider(),
        loadTemplates: () => compiled,
        loadStyle: () => '',
        loadArtifacts: async () => {
          const g = globalThis as unknown as {
            App: (opts: Record<string, unknown>) => void
            Page: (opts: Record<string, unknown>) => void
            wx: { worklet: { shared: (init: number) => WorkletTrackedDep & { value: number } } }
          }
          g.App({})
          let offset: (WorkletTrackedDep & { value: number }) | undefined
          g.Page({
            onLoad(this: { applyAnimatedStyle: (sel: string, updater: CompiledWorkletFn) => void }) {
              offset = g.wx.worklet.shared(0)
              const updater = Object.assign(
                () => ({ transform: `translateY(${offset!.value}px)` }),
                {
                  __worklet: true,
                  __workletHash: 9001,
                  asString: 'function _f() { const { offset } = jsThis._closure; { return { transform: `translateY(${offset.value}px)` }; } }',
                  _closure: { offset },
                },
              ) as CompiledWorkletFn
              this.applyAnimatedStyle('.box', updater)
            },
            handleScroll(evt: { scrollTop: number }) {
              if (offset) offset.value = evt.scrollTop
            },
            _handleScroll_worklet_factory_() {
              return Object.assign(
                (evt: { scrollTop: number }) => { if (offset) offset.value = evt.scrollTop },
                {
                  __worklet: true,
                  __workletHash: 9002,
                  asString: 'function handleScroll(evt) { const { offset } = jsThis._closure; { offset.value = evt.scrollTop; } }',
                  _closure: { offset },
                },
              )
            },
            handleDrag(evt: { translationY: number }) {
              if (offset) offset.value = evt.translationY
            },
            _handleDrag_worklet_factory_() {
              return Object.assign(
                (evt: { translationY: number }) => { if (offset) offset.value = evt.translationY },
                {
                  __worklet: true,
                  __workletHash: 9003,
                  asString: 'function handleDrag(evt) { const { offset } = jsThis._closure; { offset.value = evt.translationY; } }',
                  _closure: { offset },
                },
              )
            },
          })
        },
      })

      loopback.deliver({
        protocolVersion: 1,
        messages: [{
          protocolVersion: 1,
          messageId: 'm-boot',
          kind: 'control',
          domain: 'runtime',
          method: 'bootstrap',
          source: 'host',
          target: 'service',
          payload: { initialPath: 'pages/worklet/index' },
          timestamp: Date.now(),
        }],
      })
      await new Promise((r) => setTimeout(r, 40))

      const scrollBinding = registeredEvents.find((b) => b.eventName === 'onscrollupdate')
      expect(scrollBinding).toBeDefined()
      expect(scrollBinding?.pageId).toMatch(/^page-/)
      expect(scrollBinding?.workletHash).toBe(9002)
      expect(scrollBinding?.asString).toContain('handleScroll')
      expect(JSON.parse(scrollBinding?.closureJson ?? '{}')).toEqual({
        offset: { __tinySharedId: 1 },
      })

      const dragBinding = registeredEvents.find((b) => b.eventName === 'ongesture')
      expect(dragBinding).toBeDefined()
      expect(dragBinding?.workletHash).toBe(9003)
      expect(dragBinding?.asString).toContain('handleDrag')
      expect(JSON.parse(dragBinding?.closureJson ?? '{}')).toEqual({
        offset: { __tinySharedId: 1 },
      })

      expect(registeredMappers.length).toBe(1)
      expect(registeredMappers[0]?.deps).toEqual([1])
      expect(registeredMappers[0]?.workletHash).toBe(9001)
      expect(registeredMappers[0]?.asString).toContain('translateY')
      expect(JSON.parse(registeredMappers[0]?.closureJson ?? '{}')).toEqual({
        offset: { __tinySharedId: 1 },
      })

      runtime.dispose?.()
    } finally {
      setGlobalNativeWorkletHost(undefined)
    }
  })
})
