import { describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import { WECHAT_RUNTIME_COMPATIBILITY, type Manifest } from '@tiny-devkit/manifest'
import { LogicTreeAdapter } from '../src/service/logic-tree/adapter'
import { normalizeComponentDefinition } from '../src/component/component-definition'
import { buildComponentSchemas } from '../src/service/render-bridge/component-schema'
import type { NodeOperation } from '../src/tree-protocol/protocol'
import { NodeOperationMirror } from './helpers/node-op-mirror'

const PAGE = 'pages/index/index'
const CARD = 'components/card/card'
const BADGE = 'components/badge/badge'

const PAGE_WXML = [
  '<view id="root" class="page">',
  '  <card id="card" label="{{label}}" bindtap="onCardTap">',
  '    <text class="slot-text">slot</text>',
  '  </card>',
  '  <text class="footer">done</text>',
  '</view>',
].join('')

const CARD_WXML = '<view id="card-body" class="card" bindtap="onTap"><badge /><slot /></view>'
const BADGE_WXML = '<text class="badge">ok</text>'

function createTemplates() {
  const group = TmplGroup.newDev({
    directivePrefix: 'wx',
    templateExtension: '.wxml',
    templateScriptExtension: '.wxs',
  })
  group.addTmpl(PAGE, PAGE_WXML)
  group.addTmpl(CARD, CARD_WXML)
  group.addTmpl(BADGE, BADGE_WXML)
  const groupList = new Function(`return ${group.getTmplGenObjectGroups()}`)() as Record<string, unknown>
  return {
    groupList,
    content(path: string, name = '') {
      const entry = groupList[path]
      if (!entry) throw new Error(`template not found: ${path}`)
      return (entry as (inner: string) => unknown)(name)
    },
  }
}

function createManifest(): Manifest {
  return {
    schemaVersion: 2,
    runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
    entries: { service: 'service.js', templates: 'templates.js' },
    pages: [{
      path: PAGE,
      template: { path: PAGE, outputPath: 'templates.js', sourcePath: `${PAGE}.wxml` },
      configuration: {
        path: PAGE,
        sourcePath: `${PAGE}.json`,
        effective: { usingComponents: { card: `/${CARD}` } },
      },
    }],
    components: [
      {
        path: CARD,
        template: { path: CARD, outputPath: 'templates.js', sourcePath: `${CARD}.wxml` },
        configuration: {
          path: CARD,
          sourcePath: `${CARD}.json`,
          effective: { component: true, usingComponents: { badge: `/${BADGE}` } },
        },
      },
      {
        path: BADGE,
        template: { path: BADGE, outputPath: 'templates.js', sourcePath: `${BADGE}.wxml` },
        configuration: {
          path: BADGE,
          sourcePath: `${BADGE}.json`,
          effective: { component: true },
        },
      },
    ],
    styles: [
      { path: `${PAGE}.wxss`, outputPath: 'pages/index/index.css', scope: 'tiny-pages-index-index' },
      { path: `${CARD}.wxss`, outputPath: 'components/card/card.css', scope: 'tiny-components-card-card' },
    ],
    assets: [],
  }
}

describe('service-owned identity parity', () => {
  test('service node operations assign shared IDs to page, nested components and shadow elements', async () => {
    const manifest = createManifest()
    const operations: NodeOperation[] = []
    const definitions = new Map([
      [CARD, normalizeComponentDefinition({ properties: { label: { type: String, value: '' } } }, CARD)],
      [BADGE, normalizeComponentDefinition({}, BADGE)],
    ])
    const tree = new LogicTreeAdapter({
      manifest,
      templates: createTemplates(),
      componentDefinitions: definitions,
      nodeOperations: (operation) => operations.push(operation),
    })
    tree.registerComponentSchemas(buildComponentSchemas(manifest.components, definitions))
    tree.mountPage(PAGE, { label: 'hello' }, 'page-1')
    await tree.glass.whenRendered()

    const mirror = new NodeOperationMirror()
    mirror.applyAll(operations)
    const page = mirror.findComponent(PAGE)
    const card = mirror.findComponent(CARD)
    const badge = mirror.findComponent(BADGE)
    expect(page?.id).toBe(tree.pageRootId('page-1'))
    expect(card?.id).toBeTruthy()
    expect(badge?.id).toBeTruthy()
    expect(tree.findNodeByViewId(card!.id)).toBeDefined()
    expect(tree.findNodeByViewId(badge!.id)).toBeDefined()
  })

  test('dispatches view events through shared service IDs inside component shadow trees', async () => {
    const manifest = createManifest()
    const operations: NodeOperation[] = []
    const handled: unknown[] = []
    const definitions = new Map([
      [CARD, normalizeComponentDefinition({
        properties: { label: { type: String, value: '' } },
        methods: {
          onTap(event: unknown) {
            handled.push(event)
          },
        },
      }, CARD)],
      [BADGE, normalizeComponentDefinition({}, BADGE)],
    ])
    const tree = new LogicTreeAdapter({
      manifest,
      templates: createTemplates(),
      componentDefinitions: definitions,
      nodeOperations: (operation) => operations.push(operation),
    })
    tree.registerComponentSchemas(buildComponentSchemas(manifest.components, definitions))
    tree.mountPage(PAGE, { label: 'hello' }, 'page-2')
    await tree.glass.whenRendered()

    const mirror = new NodeOperationMirror()
    mirror.applyAll(operations)
    const card = mirror.findComponent(CARD)
    const cardBody = card?.shadowRoot?.children[0]
    expect(cardBody?.id).toBeTruthy()

    const ran = tree.dispatchViewEvent({
      viewId: cardBody!.id,
      name: 'tap',
      pageId: 'page-2',
      detail: { x: 3 },
      currentTarget: { viewId: cardBody!.id, offsetLeft: 10, offsetTop: 20, offsetWidth: 30, offsetHeight: 40 },
    })
    expect(ran).toBe(true)
    expect(handled).toHaveLength(1)
    expect(handled[0]).toMatchObject({
      type: 'tap',
      detail: { x: 3 },
    })
  })

  test('component data is sent as a per-component patch', async () => {
    const manifest = createManifest()
    const operations: NodeOperation[] = []
    const definitions = new Map([
      [CARD, normalizeComponentDefinition({
        properties: { label: { type: String, value: '' } },
        methods: {
          onTap(this: { setData: (patch: Record<string, unknown>) => void }, event: unknown) {
            this.setData({ label: (event as { detail?: { label?: string } }).detail?.label ?? '' })
          },
        },
      }, CARD)],
      [BADGE, normalizeComponentDefinition({}, BADGE)],
    ])
    const tree = new LogicTreeAdapter({
      manifest,
      templates: createTemplates(),
      componentDefinitions: definitions,
      nodeOperations: (operation) => operations.push(operation),
    })
    tree.registerComponentSchemas(buildComponentSchemas(manifest.components, definitions))
    tree.mountPage(PAGE, { label: 'first' }, 'page-3')
    await tree.glass.whenRendered()
    tree.seedComponentData('page-3')

    expect(tree.updateComponentData('page-3')).toEqual({})

    const mirror = new NodeOperationMirror()
    mirror.applyAll(operations)
    const card = mirror.findComponent(CARD)!
    const cardBody = card.shadowRoot!.children[0]!
    tree.dispatchViewEvent({
      viewId: cardBody.id,
      name: 'tap',
      pageId: 'page-3',
      detail: { label: 'second' },
    })
    await tree.glass.whenRendered()

    const patch = tree.updateComponentData('page-3')
    const ids = Object.keys(patch)
    expect(ids).toHaveLength(1)
    expect(ids[0]).toBe(card.id)
    expect(patch[ids[0]!]).toMatchObject({ label: 'second' })
    expect(tree.updateComponentData('page-3')).toEqual({})
  })
})
