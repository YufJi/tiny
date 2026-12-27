import { describe, expect, test } from 'vitest'
import * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createGlassRenderTree } from '../src/render/tree'
import type { NodeOperation } from '@tiny-devkit/runtime'

function glassText(node: any): string {
  if (!node) return ''
  if (typeof node.data === 'string') return node.data
  if (typeof node.textContent === 'string') return node.textContent
  return [
    ...(node.childNodes ?? []).map((child: any) => glassText(child)),
    ...(node.shadowRoot?.childNodes ?? []).map((child: any) => glassText(child)),
  ].join('')
}

const PAGE_PATH = 'pages/service-node/service-node'
const CHILD_PATH = 'components/service-child/service-child'

const pageOperations: NodeOperation[] = [
  {
    op: 'createComponent',
    id: 'page-root',
    shadowId: 'page-shadow',
    tag: 'page',
    slotMode: 2,
    writeIdToDOM: true,
    scopes: ['page-service-node'],
  },
  { op: 'setComponentPath', id: 'page-root', path: PAGE_PATH },
  {
    op: 'createElement',
    id: 'view-1',
    tag: 'view',
    stylingName: 'view',
    scopes: ['page-service-node'],
  },
  { op: 'addClass', id: 'view-1', value: 'state' },
  { op: 'setListenerStats', id: 'view-1', event: 'tap', capture: false, mutLevel: 0 },
  { op: 'createText', id: 'text-1', text: 'hello service tree' },
  { op: 'appendChild', parent: 'view-1', child: 'text-1' },
  { op: 'appendChild', parent: 'page-shadow', child: 'view-1' },
]

describe('service-owned node operations render path', () => {
  test('mounts a page without evaluating a page template and applies updates', () => {
    const events: Array<{ id: string; name: string }> = []
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      onEvent: (event) => events.push(event),
    })
    tree.mountServicePage?.({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: PAGE_PATH,
      data: {},
      scope: 'page-service-node',
      nodeOps: pageOperations,
    })

    expect(glassText(tree.root.shadowRoot)).toContain('hello service tree')
    expect(tree.getNode?.('view-1')).toBeDefined()
    expect(tree.getNode?.('text-1')).toBeDefined()
    glassEasel.Event.triggerEvent(tree.getNode?.('view-1') as never, 'tap', { x: 1 }, {
      bubbles: true,
    })
    expect(events).toContainEqual(expect.objectContaining({ id: 'view-1', name: 'tap' }))

    const viewBefore = tree.getNode?.('view-1')
    const textBefore = tree.getNode?.('text-1')
    tree.applyNodeOperations?.([
      { op: 'setText', id: 'text-1', text: 'updated service tree' },
    ])
    expect(glassText(tree.root.shadowRoot)).toContain('updated service tree')
    expect(glassText(tree.root.shadowRoot)).not.toContain('hello service tree')
    expect(tree.getNode?.('view-1')).toBe(viewBefore)
    expect(tree.getNode?.('text-1')).toBe(textBefore)

    tree.applyNodeOperations?.([
      { op: 'addClass', id: 'view-1', value: 'updated' },
      { op: 'setDataset', id: 'view-1', name: 'phase', value: 'incremental' },
    ])
    expect(tree.getNode?.('view-1')).toBe(viewBefore)

    tree.applyNodeOperations?.([
      { op: 'createText', id: 'text-2', text: ' appended' },
      { op: 'appendChild', parent: 'view-1', child: 'text-2' },
    ])
    expect(glassText(tree.root.shadowRoot)).toContain('appended')
  })

  test('creates a template-less custom component shell with service shadow children', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
    })
    const ops: NodeOperation[] = [
      ...pageOperations.filter((operation) => operation.op !== 'createElement'
        && operation.op !== 'addClass'
        && operation.op !== 'setListenerStats'
        && operation.op !== 'createText'
        && operation.op !== 'appendChild'),
      {
        op: 'createComponent',
        id: 'child-1',
        shadowId: 'child-shadow',
        tag: 'service-child',
        slotMode: 2,
        writeIdToDOM: true,
      },
      { op: 'setComponentPath', id: 'child-1', path: CHILD_PATH },
      { op: 'createElement', id: 'child-view', tag: 'view' },
      { op: 'createText', id: 'child-text', text: 'from service child' },
      { op: 'appendChild', parent: 'child-view', child: 'child-text' },
      { op: 'appendChild', parent: 'child-shadow', child: 'child-view' },
      { op: 'appendChild', parent: 'page-shadow', child: 'child-1' },
    ]
    tree.mountServicePage?.({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: PAGE_PATH,
      data: {},
      scope: 'page-service-node',
      nodeOps: ops,
    })

    expect(tree.getNode?.('child-1')).toBeDefined()
    expect(tree.getNode?.('child-view')).toBeDefined()
    expect(glassText(tree.root.shadowRoot)).toContain('from service child')
    expect(glassText(tree.root.shadowRoot)).not.toContain('TEMPLATE SHOULD NOT RUN')
  })

  test('places service light children into a slot node in the shadow tree', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
    })
    const pageRootOps = pageOperations.filter((operation) => operation.op !== 'createElement'
      && operation.op !== 'addClass'
      && operation.op !== 'setListenerStats'
      && operation.op !== 'createText'
      && operation.op !== 'appendChild')
    const ops: NodeOperation[] = [
      ...pageRootOps,
      {
        op: 'createComponent',
        id: 'slotted-component',
        shadowId: 'slotted-shadow',
        tag: 'service-child',
        slotMode: 2,
        writeIdToDOM: true,
      },
      { op: 'setComponentPath', id: 'slotted-component', path: CHILD_PATH },
      { op: 'createElement', id: 'child-view', tag: 'view' },
      { op: 'createText', id: 'child-label', text: 'child label' },
      { op: 'appendChild', parent: 'child-view', child: 'child-label' },
      { op: 'createVirtual', id: 'slot-1', name: 'slot' },
      { op: 'setSlotName', id: 'slot-1', value: '' },
      { op: 'appendChild', parent: 'child-view', child: 'slot-1' },
      { op: 'createVirtual', id: 'slot-footer', name: 'slot' },
      { op: 'setSlotName', id: 'slot-footer', value: 'footer' },
      { op: 'appendChild', parent: 'child-view', child: 'slot-footer' },
      { op: 'appendChild', parent: 'slotted-shadow', child: 'child-view' },
      { op: 'createElement', id: 'slotted-view', tag: 'view' },
      { op: 'addClass', id: 'slotted-view', value: 'slotted' },
      { op: 'createText', id: 'slotted-text', text: 'slotted content' },
      { op: 'appendChild', parent: 'slotted-view', child: 'slotted-text' },
      { op: 'appendChild', parent: 'slotted-component', child: 'slotted-view' },
      { op: 'createElement', id: 'footer-view', tag: 'view' },
      { op: 'setSlot', id: 'footer-view', value: 'footer' },
      { op: 'createText', id: 'footer-text', text: 'footer content' },
      { op: 'appendChild', parent: 'footer-view', child: 'footer-text' },
      { op: 'appendChild', parent: 'slotted-component', child: 'footer-view' },
      { op: 'appendChild', parent: 'page-shadow', child: 'slotted-component' },
    ]
    tree.mountServicePage?.({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: PAGE_PATH,
      data: {},
      scope: 'page-service-node',
      nodeOps: ops,
    })

    const text = glassText(tree.root.shadowRoot)
    expect(text).toContain('child label')
    expect(text.match(/slotted content/g)).toHaveLength(1)
    expect(text.match(/footer content/g)).toHaveLength(1)
    expect(tree.getNode?.('slotted-view')).toBeDefined()
    expect(tree.getNode?.('footer-view')).toBeDefined()
  })

  test('attaches service WXS handler metadata to the host WXS runtime', () => {
    const globals = globalThis as unknown as Record<string, unknown>
    const calls: unknown[] = []
    globals.__tinyServiceWxsCalls = calls
    try {
      const tree = createGlassRenderTree({
        backend: new glassEasel.EmptyBackendContext(),
      })
      tree.setWxsModules?.({
        modules: [{
          id: 'pages/service-node/service-node.wxs',
          code: 'module.exports = { tap: function (event) { globalThis.__tinyServiceWxsCalls.push(event.name) } }',
        }],
      })
      tree.mountServicePage?.({
        pageId: 'page-1',
        rootViewId: 'page-root',
        pagePath: PAGE_PATH,
        data: {},
        scope: 'page-service-node',
        nodeOps: [
          ...pageOperations,
          {
            op: 'addWxsBinding',
            id: 'view-1',
            event: 'tap',
            moduleId: 'pages/service-node/service-node.wxs',
            exportPath: ['tap'],
            catch: false,
            capture: false,
            mutated: false,
          },
        ],
      })
      glassEasel.Event.triggerEvent(tree.getNode?.('view-1') as never, 'tap', {}, {
        bubbles: true,
      })
      expect(calls).toEqual(['tap'])
    } finally {
      delete globals.__tinyServiceWxsCalls
    }
  })

  test('reorders, appends and removes service children without remounting the page', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
    })
    const rootOps = pageOperations.filter((operation) => operation.op !== 'createElement'
      && operation.op !== 'addClass'
      && operation.op !== 'setListenerStats'
      && operation.op !== 'createText'
      && operation.op !== 'appendChild')
    tree.mountServicePage?.({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: PAGE_PATH,
      data: {},
      scope: 'page-service-node',
      nodeOps: [
        ...rootOps,
        { op: 'createElement', id: 'list-view', tag: 'view' },
        { op: 'createElement', id: 'item-a', tag: 'view' },
        { op: 'createText', id: 'text-a', text: 'A' },
        { op: 'appendChild', parent: 'item-a', child: 'text-a' },
        { op: 'createElement', id: 'item-b', tag: 'view' },
        { op: 'createText', id: 'text-b', text: 'B' },
        { op: 'appendChild', parent: 'item-b', child: 'text-b' },
        { op: 'appendChild', parent: 'list-view', child: 'item-a' },
        { op: 'appendChild', parent: 'list-view', child: 'item-b' },
        { op: 'appendChild', parent: 'page-shadow', child: 'list-view' },
      ],
    })
    const listBefore = tree.getNode?.('list-view')
    const aBefore = tree.getNode?.('item-a')
    const bBefore = tree.getNode?.('item-b')
    expect(glassText(tree.root.shadowRoot)).toBe('AB')

    tree.applyNodeOperations?.([
      { op: 'createVirtual', id: 'for-item-c', name: 'wx:for-item' },
      { op: 'setInheritSlots', id: 'for-item-c' },
      { op: 'createElement', id: 'item-c', tag: 'view' },
      { op: 'addClass', id: 'item-c', value: 'item' },
      { op: 'createText', id: 'text-c', text: 'C' },
      { op: 'appendChild', parent: 'item-c', child: 'text-c' },
      { op: 'appendChild', parent: 'for-item-c', child: 'item-c' },
      { op: 'removeChild', parent: 'list-view', child: 'item-b' },
      { op: 'insertBefore', parent: 'list-view', child: 'item-b', before: 'item-a' },
      { op: 'appendChild', parent: 'list-view', child: 'for-item-c' },
    ])
    expect(glassText(tree.root.shadowRoot)).toBe('BAC')
    expect(tree.getNode?.('list-view')).toBe(listBefore)
    expect(tree.getNode?.('item-a')).toBe(aBefore)
    expect(tree.getNode?.('item-b')).toBe(bBefore)
    expect(tree.getNode?.('item-c')).toBeDefined()

    tree.applyNodeOperations?.([
      { op: 'removeChild', parent: 'list-view', child: 'item-b' },
      { op: 'release', id: 'text-b' },
      { op: 'release', id: 'item-b' },
    ])
    expect(glassText(tree.root.shadowRoot)).toBe('AC')
    expect(tree.getNode?.('item-b')).toBeUndefined()
    expect(tree.getNode?.('item-a')).toBe(aBefore)
  })

  test('updates component light-child slot content incrementally without remounting', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
    })
    const rootOps = pageOperations.filter((operation) => operation.op !== 'createElement'
      && operation.op !== 'addClass'
      && operation.op !== 'setListenerStats'
      && operation.op !== 'createText'
      && operation.op !== 'appendChild')
    tree.mountServicePage?.({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: PAGE_PATH,
      data: {},
      scope: 'page-service-node',
      nodeOps: [
        ...rootOps,
        {
          op: 'createComponent',
          id: 'card-1',
          shadowId: 'card-shadow',
          tag: 'service-child',
          slotMode: 2,
          writeIdToDOM: true,
        },
        { op: 'setComponentPath', id: 'card-1', path: CHILD_PATH },
        { op: 'createElement', id: 'card-wrap', tag: 'view' },
        { op: 'createVirtual', id: 'card-slot', name: 'slot' },
        { op: 'setSlotName', id: 'card-slot', value: '' },
        { op: 'appendChild', parent: 'card-wrap', child: 'card-slot' },
        { op: 'appendChild', parent: 'card-shadow', child: 'card-wrap' },
        { op: 'createElement', id: 'slot-a', tag: 'view' },
        { op: 'createText', id: 'slot-a-text', text: 'first' },
        { op: 'appendChild', parent: 'slot-a', child: 'slot-a-text' },
        { op: 'appendChild', parent: 'card-1', child: 'slot-a' },
        { op: 'appendChild', parent: 'page-shadow', child: 'card-1' },
      ],
    })
    const cardBefore = tree.getNode?.('card-1')
    const wrapBefore = tree.getNode?.('card-wrap')
    const slotABefore = tree.getNode?.('slot-a')
    expect(glassText(tree.root.shadowRoot)).toBe('first')

    tree.applyNodeOperations?.([
      { op: 'createElement', id: 'slot-b', tag: 'view' },
      { op: 'createText', id: 'slot-b-text', text: 'second' },
      { op: 'appendChild', parent: 'slot-b', child: 'slot-b-text' },
      { op: 'appendChild', parent: 'card-1', child: 'slot-b' },
    ])
    expect(glassText(tree.root.shadowRoot)).toBe('firstsecond')
    expect(tree.getNode?.('card-1')).toBe(cardBefore)
    expect(tree.getNode?.('card-wrap')).toBe(wrapBefore)
    expect(tree.getNode?.('slot-a')).toBe(slotABefore)
    expect(tree.getNode?.('slot-b')).toBeDefined()
  })

  test('toggles dynamic WXS bindings between render WXS and service events in place', () => {
    const globals = globalThis as unknown as Record<string, unknown>
    const wxsCalls: unknown[] = []
    const serviceCalls: Array<{ id: string; name: string }> = []
    globals.__tinyToggleWxsCalls = wxsCalls
    try {
      const tree = createGlassRenderTree({
        backend: new glassEasel.EmptyBackendContext(),
        onEvent: (event) => serviceCalls.push(event),
      })
      tree.setWxsModules?.({
        modules: [{
          id: 'pages/service-node/service-node.wxs',
          code: 'module.exports = { tap: function (event) { globalThis.__tinyToggleWxsCalls.push(event.name) } }',
        }],
      })
      tree.mountServicePage?.({
        pageId: 'page-1',
        rootViewId: 'page-root',
        pagePath: PAGE_PATH,
        data: {},
        scope: 'page-service-node',
        nodeOps: [
          ...pageOperations,
          {
            op: 'addWxsBinding',
            id: 'view-1',
            event: 'tap',
            moduleId: 'pages/service-node/service-node.wxs',
            exportPath: ['tap'],
            catch: false,
            capture: false,
            mutated: false,
          },
        ],
      })
      const viewBefore = tree.getNode?.('view-1')
      glassEasel.Event.triggerEvent(viewBefore as never, 'tap', {}, { bubbles: true })
      expect(wxsCalls).toEqual(['tap'])
      expect(serviceCalls).toEqual([])

      tree.applyNodeOperations?.([
        { op: 'removeWxsBinding', id: 'view-1', event: 'tap', capture: false },
      ])
      expect(tree.getNode?.('view-1')).toBe(viewBefore)
      glassEasel.Event.triggerEvent(viewBefore as never, 'tap', {}, { bubbles: true })
      expect(wxsCalls).toEqual(['tap'])
      expect(serviceCalls).toHaveLength(1)
      expect(serviceCalls[0]).toMatchObject({ id: 'view-1', name: 'tap' })

      tree.applyNodeOperations?.([
        {
          op: 'addWxsBinding',
          id: 'view-1',
          event: 'tap',
          moduleId: 'pages/service-node/service-node.wxs',
          exportPath: ['tap'],
          catch: false,
          capture: false,
          mutated: false,
        },
      ])
      expect(tree.getNode?.('view-1')).toBe(viewBefore)
      glassEasel.Event.triggerEvent(viewBefore as never, 'tap', {}, { bubbles: true })
      expect(wxsCalls).toEqual(['tap', 'tap'])
      expect(serviceCalls).toHaveLength(1)
    } finally {
      delete globals.__tinyToggleWxsCalls
    }
  })

  test('mounts and incrementally updates a template-less custom tabBar from service node ops', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
    })
    tree.mountServicePage?.({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: PAGE_PATH,
      data: {},
      scope: 'page-service-node',
      nodeOps: [
        ...pageOperations,
        {
          op: 'createComponent',
          id: 'tab-root',
          shadowId: 'tab-shadow',
          tag: 'custom-tab-bar',
          slotMode: 2,
          writeIdToDOM: true,
        },
        { op: 'setComponentPath', id: 'tab-root', path: 'custom-tab-bar/index' },
        { op: 'createElement', id: 'tab-view', tag: 'view' },
        { op: 'createText', id: 'tab-text', text: 'Tab 0' },
        { op: 'appendChild', parent: 'tab-view', child: 'tab-text' },
        { op: 'appendChild', parent: 'tab-shadow', child: 'tab-view' },
      ],
    })
    tree.mountTabBarPage?.({
      pageId: 'page-1',
      rootViewId: 'tab-root',
      pagePath: 'custom-tab-bar/index',
      data: {},
    })
    const tabNode = tree.getNode?.('tab-root')
    expect(tabNode).toBeDefined()
    expect(glassText(tabNode)).toBe('Tab 0')

    tree.applyNodeOperations?.([
      { op: 'setText', id: 'tab-text', text: 'Tab 1' },
    ])
    expect(tree.getNode?.('tab-root')).toBe(tabNode)
    expect(glassText(tabNode)).toBe('Tab 1')
  })

  test('preserves user-selected radio state when unrelated attributes update', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
    })
    tree.mountServicePage({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: PAGE_PATH,
      scope: 'page-service-node',
      nodeOps: [
        {
          op: 'createComponent',
          id: 'page-root',
          shadowId: 'page-shadow',
          tag: 'page',
          slotMode: 2,
          writeIdToDOM: true,
        },
        { op: 'setComponentPath', id: 'page-root', path: PAGE_PATH },
        { op: 'createElement', id: 'group', tag: 'radio-group' },
        { op: 'createElement', id: 'radio-usa', tag: 'radio' },
        { op: 'setAttribute', id: 'radio-usa', name: 'value', value: 'USA' },
        { op: 'setAttribute', id: 'radio-usa', name: 'checked', value: 'true' },
        { op: 'createElement', id: 'radio-fra', tag: 'radio' },
        { op: 'setAttribute', id: 'radio-fra', name: 'value', value: 'FRA' },
        { op: 'setAttribute', id: 'radio-fra', name: 'checked', value: 'true' },
        { op: 'appendChild', parent: 'group', child: 'radio-usa' },
        { op: 'appendChild', parent: 'group', child: 'radio-fra' },
        { op: 'appendChild', parent: 'page-shadow', child: 'group' },
      ],
    })
    const usa = tree.getNode('radio-usa') as unknown as {
      data: { checked: boolean }
      _inputTap: () => boolean
    }
    const fra = tree.getNode('radio-fra') as unknown as {
      data: { checked: boolean }
    }
    expect(usa.data.checked).toBe(false)
    expect(fra.data.checked).toBe(true)

    // User selects USA; radio-group unchecks FRA.
    usa._inputTap()
    expect(usa.data.checked).toBe(true)
    expect(fra.data.checked).toBe(false)

    // Page handles bindchange with setData({ items }), re-emitting only `value`
    // attributes while static `checked="true"` was not touched.
    tree.applyNodeOperations?.([
      { op: 'setAttribute', id: 'radio-usa', name: 'value', value: 'USA' },
      { op: 'setAttribute', id: 'radio-fra', name: 'value', value: 'FRA' },
    ])
    expect(usa.data.checked).toBe(true)
    expect(fra.data.checked).toBe(false)
  })

  test('label for= resolves target created with setId node-op in split-tree mode', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
    })
    tree.mountServicePage({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: PAGE_PATH,
      scope: 'page-service-node',
      nodeOps: [
        {
          op: 'createComponent',
          id: 'page-root',
          shadowId: 'page-shadow',
          tag: 'page',
          slotMode: 2,
          writeIdToDOM: true,
        },
        { op: 'setComponentPath', id: 'page-root', path: PAGE_PATH },
        { op: 'createElement', id: 'group', tag: 'radio-group' },
        { op: 'createElement', id: 'radio-usa', tag: 'radio' },
        { op: 'setId', id: 'radio-usa', value: 'lbl-r1' },
        { op: 'setAttribute', id: 'radio-usa', name: 'value', value: 'USA' },
        { op: 'createElement', id: 'radio-chn', tag: 'radio' },
        { op: 'setId', id: 'radio-chn', value: 'lbl-r2' },
        { op: 'setAttribute', id: 'radio-chn', name: 'value', value: 'CHN' },
        { op: 'setAttribute', id: 'radio-chn', name: 'checked', value: 'true' },
        { op: 'createElement', id: 'label-usa', tag: 'label' },
        { op: 'setAttribute', id: 'label-usa', name: 'for', value: 'lbl-r1' },
        { op: 'appendChild', parent: 'group', child: 'radio-usa' },
        { op: 'appendChild', parent: 'group', child: 'label-usa' },
        { op: 'appendChild', parent: 'group', child: 'radio-chn' },
        { op: 'appendChild', parent: 'page-shadow', child: 'group' },
      ],
    })
    const usa = tree.getNode('radio-usa') as unknown as { data: { checked: boolean } }
    const chn = tree.getNode('radio-chn') as unknown as { data: { checked: boolean } }
    const labelUsa = tree.getNode('label-usa') as unknown as { onTap: (evt: unknown) => void }
    expect(usa.data.checked).toBe(false)
    expect(chn.data.checked).toBe(true)

    labelUsa.onTap({ target: labelUsa, detail: {} })
    expect(usa.data.checked).toBe(true)
    expect(chn.data.checked).toBe(false)
  })
})
