import { describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import {
  WECHAT_RUNTIME_COMPATIBILITY,
  type ComponentArtifact,
  type Manifest,
  type PageArtifact,
} from '@tiny-devkit/manifest'
import { LogicTreeAdapter } from '../src/service/logic-tree/adapter'
import { buildComponentSchemas } from '../src/service/render-bridge/component-schema'
import { normalizeComponentDefinition } from '../src/component/component-definition'
import type { NodeOperation } from '../src/tree-protocol/protocol'
import { NodeOperationLedger } from '../src/service/logic-tree/node-operation-ledger'
import { NodeOperationMirror, mirrorTagPath } from './helpers/node-op-mirror'

const PAGE_PATH = 'pages/index/index'
const CHILD_PATH = 'components/child/index'
const PAGE_WXML = [
  '<view id="page-view" class="page" style="color: red" data-label="{{ label }}">{{ label }}</view>',
  '<child id="child" bindtap="onChildTap"><view class="slotted">slotted</view></child>',
].join('')
const CHILD_WXML = '<view class="child"><text>{{ label }}</text><slot /></view>'

function createTemplates() {
  const group = TmplGroup.newDev({
    directivePrefix: 'wx',
    templateExtension: '.wxml',
    templateScriptExtension: '.wxs',
  })
  group.addTmpl(PAGE_PATH, PAGE_WXML)
  group.addTmpl(CHILD_PATH, CHILD_WXML)
  const groupList = new Function(`return ${group.getTmplGenObjectGroups()}`)() as Record<string, unknown>
  return {
    groupList,
    content(path: string, name = '') {
      const entry = groupList[path]
      if (!entry) throw new Error(`template not found: ${path}`)
      return (entry as (name?: string) => unknown)(name)
    },
  }
}

function createManifest(): Manifest {
  const page: PageArtifact = {
    path: PAGE_PATH,
    template: { path: PAGE_PATH, outputPath: 'templates.js', sourcePath: `${PAGE_PATH}.wxml` },
    configuration: {
      path: PAGE_PATH,
      sourcePath: `${PAGE_PATH}.json`,
      effective: { usingComponents: { child: `/${CHILD_PATH}` } },
    },
  }
  const component: ComponentArtifact = {
    path: CHILD_PATH,
    template: { path: CHILD_PATH, outputPath: 'templates.js', sourcePath: `${CHILD_PATH}.wxml` },
    configuration: {
      path: CHILD_PATH,
      sourcePath: `${CHILD_PATH}.json`,
      effective: { component: true, usingComponents: {} },
    },
  }
  return {
    schemaVersion: 2,
    runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
    entries: { service: 'service.js', templates: 'templates.js' },
    pages: [page],
    components: [component],
    styles: [],
    assets: [],
  }
}

function createTree(operations: NodeOperation[], ledger?: NodeOperationLedger) {
  const manifest = createManifest()
  const tree = new LogicTreeAdapter({
    manifest,
    templates: createTemplates(),
    nodeOperations: (operation) => operations.push(operation),
    ...(ledger ? { nodeOperationLedger: ledger } : {}),
  })
  const definition = normalizeComponentDefinition({
    data: { label: 'child' },
  }, CHILD_PATH)
  tree.registerComponentSchemas(buildComponentSchemas(manifest.components, new Map([[CHILD_PATH, definition]])))
  return tree
}

describe('node operation projection', () => {
  test('projects the service page tree into client shells and nodes', () => {
    const operations: NodeOperation[] = []
    const tree = createTree(operations)
    tree.mountPage(PAGE_PATH, { label: 'hello' }, 'page-1')

    const mirror = new NodeOperationMirror()
    mirror.applyAll(operations)

    const page = mirror.findComponent(PAGE_PATH)
    expect(page).toBeDefined()
    expect(page?.tag).toBe('page')
    expect(page?.shadowRoot).toBeDefined()
    expect(page?.componentOptions?.slotMode).toBe(2)
    expect(page?.componentOptions?.styleScope).toBe('page-pages-index-index')
    expect(page?.classes).toEqual(['tiny-scope'])

    const pageChildren = page?.shadowRoot?.children ?? []
    expect(pageChildren.map((node) => node.tag)).toEqual(['view', 'child'])
    const pageView = pageChildren[0]
    expect(pageView?.domId).toBe('page-view')
    expect(pageView?.classes).toEqual(['page'])
    expect(pageView?.styleText).toBe('color: red')
    expect(pageView?.dataset.label).toBe('hello')
    expect(pageView?.children[0]?.text).toBe('hello')

    const child = pageChildren[1]
    expect(child?.kind).toBe('component')
    expect(child?.componentPath).toBe(CHILD_PATH)
    expect(child?.domId).toBe('child')
    expect(child?.componentOptions?.slotMode).toBe(1)
    expect(child?.children.map((node) => node.tag)).toEqual(['view'])
    expect(child?.children[0]?.classes).toEqual(['slotted'])
    expect(child?.shadowRoot?.children.map((node) => node.tag)).toEqual(['view'])

    const childView = child?.shadowRoot?.children[0]
    expect(childView?.classes).toEqual(['child'])
    expect(childView?.children[0]?.tag).toBe('text')
    expect(childView?.children[0]?.children[0]?.text).toBe('child')
    const slot = childView?.children[1]
    expect(slot?.kind).toBe('virtual')
    expect(slot?.slotName).toBe('')

    // The parent-to-child listener on the component tag is emitted as
    // listener metadata; the actual handler stays in the service realm.
    expect(child?.listeners).toEqual([
      { event: 'tap', capture: false, mutLevel: 0 },
    ])

    expect(mirrorTagPath(page!)).toMatchObject({
      tag: 'page',
      shadow: [
        { tag: 'view', children: ['hello'] },
        { tag: 'child', path: CHILD_PATH, light: [{ tag: 'view' }], shadow: [{ tag: 'view' }] },
      ],
    })
  })

  test('emits incremental operations for setData text updates', () => {
    const operations: NodeOperation[] = []
    const tree = createTree(operations)
    tree.mountPage(PAGE_PATH, { label: 'hello' }, 'page-1')
    const mirror = new NodeOperationMirror()
    mirror.applyAll(operations)

    const initialPage = mirror.findComponent(PAGE_PATH)
    const pageView = initialPage?.shadowRoot?.children[0]
    const textNode = pageView?.children[0]
    expect(textNode?.text).toBe('hello')

    operations.length = 0
    tree.applyPageData('page-1', { label: 'updated' })
    mirror.applyAll(operations)

    expect(operations).toContainEqual({
      op: 'setDataset',
      id: pageView?.id,
      name: 'label',
      value: 'updated',
    })
    expect(operations).toContainEqual({
      op: 'setAttribute',
      id: pageView?.id,
      name: 'data-label',
      value: 'updated',
    })
    expect(operations).toContainEqual({
      op: 'setText',
      id: textNode?.id,
      text: 'updated',
    })
    expect(pageView?.dataset.label).toBe('updated')
    expect(textNode?.text).toBe('updated')
  })

  test('attributes node operations to the page across mount and setData', () => {
    const operations: NodeOperation[] = []
    const ledger = new NodeOperationLedger()
    const tree = createTree(operations, ledger)
    tree.mountPage(PAGE_PATH, { label: 'hello' }, 'page-1')

    const mountOperations = tree.takeNodeOperations('page-1')
    expect(mountOperations?.length).toBeGreaterThan(0)
    expect(mountOperations).toContainEqual(expect.objectContaining({
      op: 'createComponent',
      tag: 'page',
    }))
    expect(tree.takeNodeOperations('page-1')).toBeUndefined()

    tree.applyPageData('page-1', { label: 'ledgered' })
    const updateOperations = tree.takeNodeOperations('page-1')
    expect(updateOperations).toContainEqual(expect.objectContaining({
      op: 'setText',
      text: 'ledgered',
    }))
  })

  test('isolates nested page attributions in the ledger', () => {
    const ledger = new NodeOperationLedger()
    ledger.begin('page-a')
    ledger.record({ op: 'release', id: 'a1' })
    ledger.begin('page-b')
    ledger.record({ op: 'release', id: 'b1' })
    ledger.end('page-b')
    ledger.record({ op: 'release', id: 'a2' })
    ledger.end('page-a')

    expect(ledger.take('page-a')).toEqual([
      { op: 'release', id: 'a1' },
      { op: 'release', id: 'a2' },
    ])
    expect(ledger.take('page-b')).toEqual([{ op: 'release', id: 'b1' }])
    expect(ledger.unattributedCount).toBe(0)
  })

  test('emits setClassAlias for component externalClasses', () => {
    const manifest = createManifest()
    const group = TmplGroup.newDev({
      directivePrefix: 'wx',
      templateExtension: '.wxml',
      templateScriptExtension: '.wxs',
    })
    group.addTmpl(PAGE_PATH, '<child id="child" ext-class="{{ext}}" />')
    group.addTmpl(CHILD_PATH, '<text class="ext-class">external</text>')
    const groupList = new Function(`return ${group.getTmplGenObjectGroups()}`)() as Record<string, unknown>
    const templates = {
      groupList,
      content(path: string, name = '') {
        return (groupList[path] as (inner?: string) => unknown)(name)
      },
    }
    const operations: NodeOperation[] = []
    const tree = new LogicTreeAdapter({
      manifest,
      templates,
      nodeOperations: (operation) => operations.push(operation),
    })
    const definition = normalizeComponentDefinition({
      externalClasses: ['ext-class'],
    }, CHILD_PATH)
    tree.registerComponentSchemas(
      buildComponentSchemas(manifest.components, new Map([[CHILD_PATH, definition]])),
    )

    tree.mountPage(PAGE_PATH, { ext: 'page-red' }, 'page-1')
    const mirror = new NodeOperationMirror()
    mirror.applyAll(operations)
    const child = mirror.findComponent(CHILD_PATH)
    expect(child?.classAliases).toEqual({ 'ext-class': ['page-red'] })

    operations.length = 0
    tree.applyPageData('page-1', { ext: 'page-blue' })
    mirror.applyAll(operations)
    expect(operations).toContainEqual({
      op: 'setClassAlias',
      id: child?.id,
      name: 'ext-class',
      targets: ['page-blue'],
    })
    expect(child?.classAliases).toEqual({ 'ext-class': ['page-blue'] })
  })
})
