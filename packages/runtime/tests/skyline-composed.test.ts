import * as glassEasel from 'glass-easel'
import { describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import { WECHAT_RUNTIME_COMPATIBILITY, type Manifest } from '@tiny-devkit/manifest'
import type { NodeOperation } from '../src/tree-protocol/protocol'
import { LogicTreeAdapter } from '../src/service/logic-tree/adapter'
import { NodeOperationLedger } from '../src/service/logic-tree/node-operation-ledger'
import { ComposedLogicBackendElement } from '../src/service/logic-tree/composed-backend'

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

describe('Skyline Composed backend integration', () => {
  test('mounts Skyline page via BackendMode.Composed, emits Skyline ops, styles, animatedStyle and events', () => {
    const compiled = compileTemplates({
      'pages/sky/sky': [
        '<view id="card" class="card tiny-tag-view tiny-scope" data-role="hero" bindtap="onCardTap">',
        '  <view class="title">{{label}}</view>',
        '</view>',
      ].join(''),
    })

    const manifest: Manifest = {
      schemaVersion: 2,
      runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
      entries: { service: 'service.js', templates: 'templates.js' },
      app: {
        path: 'app',
        style: {
          path: 'app.wxss',
          sourcePath: 'app.wxss',
          outputPath: 'styles/app.css',
          rawOutputPath: 'styles/app.wxss.skyline.wxss',
        },
        configuration: {
          path: 'app.json',
          sourcePath: 'app.json',
          effective: {
            renderer: 'skyline',
            rendererOptions: { skyline: { defaultDisplayBlock: false } },
          },
        },
      },
      pages: [
        {
          path: 'pages/sky/sky',
          style: {
            path: 'pages/sky/sky.wxss',
            sourcePath: 'pages/sky/sky.wxss',
            outputPath: 'styles/pages/sky/sky.css',
            rawOutputPath: 'styles/pages/sky/sky.wxss.skyline.wxss',
            scope: 'tiny-pages-sky-sky',
          },
          configuration: {
            path: 'pages/sky/sky.json',
            sourcePath: 'pages/sky/sky.json',
            effective: { renderer: 'skyline' },
          },
        },
      ],
      components: [],
      styles: [
        {
          path: 'app.wxss',
          sourcePath: 'app.wxss',
          outputPath: 'styles/app.css',
          rawOutputPath: 'styles/app.wxss.skyline.wxss',
        },
        {
          path: 'pages/sky/sky.wxss',
          sourcePath: 'pages/sky/sky.wxss',
          outputPath: 'styles/pages/sky/sky.css',
          rawOutputPath: 'styles/pages/sky/sky.wxss.skyline.wxss',
          scope: 'tiny-pages-sky-sky',
        },
      ],
      assets: [],
    }

    const styles: Record<string, string> = {
      'styles/app.css': 'tiny-page { background: #fff; }',
      'styles/app.wxss.skyline.wxss': 'page { background-color: #fafafa; }',
      'styles/pages/sky/sky.css': '.tiny-pages-sky-sky--card { width: 100px; }',
      'styles/pages/sky/sky.wxss.skyline.wxss': '.card { width: 300rpx; background-color: #07c160; }',
    }

    const tapped: unknown[] = []
    const ledger = new NodeOperationLedger()
    const updates: string[] = []
    const adapter = new LogicTreeAdapter({
      manifest,
      templates: {
        groupList: compiled.groupList,
        content: (p) => compiled.content(p),
      },
      loadStyle: (p) => styles[p] ?? '',
      pageOptions: new Map([
        ['pages/sky/sky', {
          methods: {
            onCardTap(event: unknown) {
              tapped.push(event)
            },
          },
        }],
      ]),
      onDataChange: (pageId) => updates.push(pageId),
      nodeOperationLedger: ledger,
    })

    adapter.mountPage('pages/sky/sky', { label: 'Hello Skyline' }, 'page-1')
    expect(adapter.pageRenderer('page-1')).toBe('skyline')
    expect(adapter.pageBackend('page-1')?.mode).toBe(glassEasel.BackendMode.Composed)

    const initialOps: NodeOperation[] = ledger.take('page-1') ?? []
    expect(initialOps.some((op) => op.op === 'createElement' && op.tag === 'view')).toBe(true)
    expect(initialOps.some((op) => op.op === 'setStyleScope')).toBe(true)
    // WebView marker classes must be stripped for Skyline float-pigment-css.
    expect(initialOps.some((op) => op.op === 'addClass' && (op.value === 'tiny-scope' || op.value === 'tiny-tag-view'))).toBe(false)
    expect(initialOps.some((op) => op.op === 'addClass' && op.value === 'card')).toBe(true)

    // Raw Skyline WXSS delivered with exact integer scopes.
    const rawSheets = adapter.skylineStyles('page-1')
    expect(rawSheets).toHaveLength(2)
    expect(rawSheets[0]).toMatchObject({ path: 'app.wxss', scopeId: 0 })
    expect(rawSheets[1]?.scopeId).toBeGreaterThan(0)
    expect(rawSheets[1]?.content).toContain('300rpx')

    // Event dispatch resolves composed node by shared viewId.
    const cardOp = initialOps.find((op) => op.op === 'setId' && op.value === 'card')
    expect(cardOp && cardOp.op === 'setId').toBe(true)
    const cardId = cardOp && cardOp.op === 'setId' ? cardOp.id : ''
    expect(adapter.findNodeByViewId(cardId)).toBeInstanceOf(ComposedLogicBackendElement)
    expect(adapter.dispatchViewEvent({ viewId: cardId, name: 'tap', pageId: 'page-1' })).toBe(true)
    expect(tapped).toHaveLength(1)

    // applyAnimatedStyle emits setAnimatedStyle directly on composed node.
    expect(adapter.pageApplyAnimatedStyle('page-1', '#card', () => ({ opacity: 0.5, transform: 'translateX(20px)' }))).toBe(true)
    const animOps = ledger.take('page-1') ?? []
    expect(animOps).toContainEqual({
      op: 'setAnimatedStyle',
      id: cardId,
      value: 'opacity: 0.5; transform: translateX(20px);',
    })
    expect(updates).toContain('page-1')

    expect(adapter.pageClearAnimatedStyle('page-1', '#card')).toBe(true)
    const clearOps = ledger.take('page-1') ?? []
    expect(clearOps).toContainEqual({ op: 'clearAnimatedStyle', id: cardId })
  })
})
