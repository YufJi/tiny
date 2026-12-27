import { describe, expect, test } from 'vitest'
import * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import {
  applyClassProps,
  createGlassRenderTree,
  plainDataset,
} from '../src/render/tree'

function element(id: string, tag: string, props: Record<string, unknown> = {}, children: any[] = []): any {
  return { type: 'element', id, tag, props, children }
}

describe('glass render tree', () => {
  test('composes built-ins into a real ancestor tree', () => {
    const tree = createGlassRenderTree({ backend: new glassEasel.EmptyBackendContext() })
    tree.mount(element('root', 'view', { class: 'page' }, [
      element('group', 'checkbox-group', {}, [
        element('label', 'label', {}, [
          element('checked', 'checkbox', { value: 'a', checked: false }, [
            { type: 'text', id: 'checked-text', text: 'A' },
          ]),
        ]),
      ]),
    ]))

    const group = tree.getNode('group') as unknown as {
      data: { value: string[] }
    }
    const checkbox = tree.getNode('checked') as unknown as {
      is: string
      parentNode: unknown
    }
    expect(group).toBeDefined()
    expect(checkbox).toBeDefined()
    expect(group.data.value).toEqual([])
    const ancestors: string[] = []
    let current: any = checkbox
    while (current) {
      ancestors.push(String(current.is ?? ''))
      current = current.parentNode
    }
    expect(ancestors.some((tag) => tag.endsWith('checkbox-group'))).toBe(true)

    // A page-driven `checked` change flows one way into the group value.
    tree.applyPatches([{ type: 'props', target: 'root#0.0.0', props: { value: 'a', checked: true } }])
    expect(group.data.value).toEqual(['a'])
    expect((checkbox as unknown as { data: { checked: boolean } }).data.checked).toBe(true)
  })

  test('scopes external classes with both owner and page scopes', () => {
    let className = ''
    const element = {
      setAttribute: (name: string, value: string) => {
        if (name === 'class') className = value
      },
    } as unknown as HTMLElement
    applyClassProps(
      element,
      { class: 'custom-class' },
      ['owner-scope'],
      undefined,
      { 'custom-class': ['demo-home-nav__icon'] },
      ['page-scope'],
    )
    expect(className).toContain('demo-home-nav__icon')
    expect(className).toContain('owner-scope--demo-home-nav__icon')
    expect(className).toContain('page-scope--demo-home-nav__icon')
  })

  test('keeps custom render containers as parent hosts', () => {
    const tree = createGlassRenderTree({ backend: new glassEasel.EmptyBackendContext() })
    tree.mount(element('root', 'view', {}, [
      element('card', 'some-card', { class: 'card' }, [
        element('inner', 'view', { class: 'inner' }),
      ]),
    ]))
    const card = tree.getNode('card')
    const inner = tree.getNode('inner')
    expect(card).toBeDefined()
    expect(inner).toBeDefined()
  })

  test('drops undefined values from bridged datasets', () => {
    expect(plainDataset({ empty: undefined, role: 'tagged' })).toEqual({ role: 'tagged' })
    expect(plainDataset({ empty: undefined })).toBeUndefined()
  })

  test('registers a real component for a defined component path', () => {
    const tree = createGlassRenderTree({ backend: new glassEasel.EmptyBackendContext() })
    tree.setComponentDefinitions?.({
      'components/card/card': {
        path: 'components/card/card',
        properties: { label: { type: 'string', value: 'default' } },
      },
    })
    tree.mount({
      type: 'element',
      id: 'root',
      tag: 'view',
      children: [{
        type: 'element',
        id: 'card',
        tag: 'card',
        component: true,
        componentPath: 'components/card/card',
        children: [{ type: 'element', id: 'inner', tag: 'view' }],
      }],
    })

    const card = tree.getNode('card') as unknown as { is: string; data: Record<string, unknown> }
    // The render instance is registered under the artifact path, the same `is`
    // the service uses, so behavior/ancestor lookups can identify it.
    expect(card.is).toBe('components/card/card')
    expect(card.data.label).toBe('default')
    // Light children still render through the component host.
    expect(tree.getNode('inner')).toBeDefined()
  })

  test('binds a component projected through a slot without a false desync', async () => {
    const parentPath = 'components/parent/parent'
    const childPath = 'components/child/child'
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      componentDefinitions: {
        [parentPath]: {
          path: parentPath,
          using: { child: childPath },
        },
        [childPath]: {
          path: childPath,
          properties: { label: { type: String, value: '' } },
          data: { label: '' },
        },
      },
    })
    const diagnostics: Array<{ code: string }> = []
    tree.setDiagnosticSink?.((diagnostic) => diagnostics.push(diagnostic as never))
    tree.mount(element('root', 'view', {}, [{
      type: 'element',
      id: 'parent',
      tag: 'parent',
      component: true,
      componentPath: parentPath,
      componentInstances: [{ id: 'child', path: childPath }],
      children: [{
        type: 'element',
        id: 'child',
        tag: 'child',
        component: true,
        componentPath: childPath,
        props: { label: 'slot' },
      }],
    }]))

    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(diagnostics).toEqual([])
    expect((tree.getNode('child') as unknown as { data: { label: string } }).data.label)
      .toBe('slot')
  })

  test('keeps the path identity when the definition has not arrived', () => {
    const tree = createGlassRenderTree({ backend: new glassEasel.EmptyBackendContext() })
    tree.mount({
      type: 'element',
      id: 'root',
      tag: 'view',
      children: [{
        type: 'element',
        id: 'unknown',
        tag: 'some-card',
        component: true,
        componentPath: 'components/unknown/unknown',
      }],
    })
    const unknown = tree.getNode('unknown') as unknown as { is: string }
    expect(unknown.is).toBe('components/unknown/unknown')
  })

  test('falls back to a tag-keyed container when the node has no path', () => {
    const tree = createGlassRenderTree({ backend: new glassEasel.EmptyBackendContext() })
    tree.mount(element('root', 'view', {}, [element('legacy', 'some-card')]))
    const legacy = tree.getNode('legacy') as unknown as { is: string }
    expect(legacy.is).toContain('tiny-render-container:')
  })

  test('resolves wx:// behaviors and projects declared properties', () => {
    const tree = createGlassRenderTree({ backend: new glassEasel.EmptyBackendContext() })
    tree.setComponentDefinitions?.({
      'components/field/field': {
        path: 'components/field/field',
        properties: {
          name: { type: 'string', value: '' },
          value: { value: '' },
        },
        behaviors: ['wx://form-field'],
      },
    })
    tree.mount(element('root', 'view', {}, [{
      type: 'element',
      id: 'field',
      tag: 'field',
      component: true,
      componentPath: 'components/field/field',
      props: { name: 'email', value: 'a@b' },
    }]))

    const field = tree.getNode('field') as unknown as { data: Record<string, unknown> }
    // Declared properties are projected into the render instance so form and
    // label consumers can read `this.data` (the `wx://` alias chain itself is
    // covered in `builtin-behaviors.test.ts`).
    expect(field.data.name).toBe('email')
    expect(field.data.value).toBe('a@b')
  })

  test('updates declared custom component properties from parent patches', () => {
    const path = 'components/card/card'
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      componentDefinitions: {
        [path]: {
          path,
          properties: { label: { type: String, value: 'default' } },
        },
      },
    })
    tree.mount(element('root', 'view', {}, [{
      type: 'element',
      id: 'card',
      tag: 'card',
      component: true,
      componentPath: path,
      props: { label: 'first' },
    }]))

    const card = tree.getNode('card') as unknown as { data: Record<string, unknown> }
    expect(card.data.label).toBe('first')

    tree.applyPatches([{
      type: 'props',
      target: 'card',
      props: { label: 'second' },
    }])
    expect(card.data.label).toBe('second')
  })

  test('resolves component-relative assets against the owning component path', () => {
    const resolved: Array<{ src: string; sourcePath?: string }> = []
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      componentDefinitions: {
        'components/card/card': { path: 'components/card/card' },
      },
      resolveAssetUrl: (src, sourcePath) => {
        resolved.push({ src, sourcePath })
        return `${sourcePath ?? ''}/${src}`
      },
    })
    tree.mountServicePage({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: 'pages/index/index',
      nodeOps: [
        { op: 'createComponent', id: 'page-root', shadowId: 'page-shadow', tag: 'page' },
        { op: 'setComponentPath', id: 'page-root', path: 'pages/index/index' },
        { op: 'createComponent', id: 'card', shadowId: 'card-shadow', tag: 'card' },
        { op: 'setComponentPath', id: 'card', path: 'components/card/card' },
        { op: 'createElement', id: 'image', tag: 'image' },
        { op: 'setAttribute', id: 'image', name: 'src', value: './icon.png' },
        { op: 'appendChild', parent: 'card-shadow', child: 'image' },
        { op: 'appendChild', parent: 'page-shadow', child: 'card' },
      ],
    })

    const component = tree.getNode('image') as unknown as {
      resolveSrc: (value: string) => string
      setData: (value: Record<string, unknown>) => void
      data: { src: string }
    } | undefined
    expect(component).toBeDefined()
    expect(component!.resolveSrc('./icon.png')).toBe('components/card/card/./icon.png')
    expect(resolved).toContainEqual({ src: './icon.png', sourcePath: 'components/card/card' })
    component!.setData({ src: './updated.png' })
    expect(component!.resolveSrc(component!.data.src)).toBe('components/card/card/./updated.png')
  })

  test('resolves page-level assets against the active page path', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      resolveAssetUrl: (src, sourcePath) => `${sourcePath ?? ''}|${src}`,
    })
    tree.setPagePath('pages/index/index')
    tree.mount(element('root', 'page', {}, [
      element('image', 'image', { src: './icon.png' }),
    ]))

    const image = tree.getNode('image') as unknown as {
      resolveSrc: (value: string) => string
    }
    expect(image.resolveSrc('./icon.png')).toBe('pages/index/index|./icon.png')
    expect(image.resolveSrc('../shared/icon.png')).toBe('pages/index/index|../shared/icon.png')
  })

  test('removes non-JSON values from forwarded event details', () => {
    const events: Array<Record<string, unknown>> = []
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      onEvent: (event) => events.push(event as never),
    })
    tree.mountServicePage({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: 'pages/index/index',
      nodeOps: [
        { op: 'createComponent', id: 'page-root', shadowId: 'page-shadow', tag: 'page' },
        { op: 'setComponentPath', id: 'page-root', path: 'pages/index/index' },
        { op: 'createElement', id: 'inner', tag: 'view' },
        { op: 'setListenerStats', id: 'inner', event: 'tap', capture: false, mutLevel: 0 },
        { op: 'appendChild', parent: 'page-shadow', child: 'inner' },
      ],
    })

    const inner = tree.getNode('inner')
    // Glass copies a DOM event into the detail; `touches`/`targetTouches` stay
    // live `TouchList` instances there and the bridge rejects them.
    class TouchListLike { length = 1 }
    glassEasel.triggerEvent(inner as never, 'tap', {
      clientX: 1,
      touches: new TouchListLike(),
      handler: () => undefined,
    })

    expect(events[0]?.detail).toEqual({ clientX: 1 })
  })

  test('forwards a normalized touch projection only once', () => {
    const events: Array<Record<string, unknown>> = []
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      onEvent: (event) => events.push(event as never),
    })
    tree.mountServicePage({
      pageId: 'page-1',
      rootViewId: 'page-root',
      pagePath: 'pages/index/index',
      nodeOps: [
        { op: 'createComponent', id: 'page-root', shadowId: 'page-shadow', tag: 'page' },
        { op: 'setComponentPath', id: 'page-root', path: 'pages/index/index' },
        { op: 'createElement', id: 'inner', tag: 'view' },
        { op: 'setListenerStats', id: 'inner', event: 'touchstart', capture: false, mutLevel: 0 },
        { op: 'appendChild', parent: 'page-shadow', child: 'inner' },
      ],
    })

    const inner = tree.getNode('inner')
    const rawTouch = { [Symbol.for('tiny.handledNativeEvent')]: true }
    const touch = { identifier: 0, clientX: 5, clientY: 6, x: 5, y: 6 }
    // The raw DOM projection the canvas built-in already re-emitted.
    glassEasel.triggerEvent(inner as never, 'touchstart', {}, {
      originalEvent: rawTouch,
      extraFields: { touches: [touch], changedTouches: [touch] },
    } as never)
    expect(events).toHaveLength(0)

    // The built-in's normalized event has no original event and is forwarded.
    glassEasel.triggerEvent(inner as never, 'touchstart', {}, {
      extraFields: { touches: [touch], changedTouches: [touch] },
    } as never)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ id: 'inner', name: 'touchstart', touches: [touch] })
  })
  test('forwards virtualHost and multipleSlots to the render definition', () => {
    const tree = createGlassRenderTree({ backend: new glassEasel.EmptyBackendContext() })
    tree.setComponentDefinitions?.({
      'components/virtual/virtual': {
        path: 'components/virtual/virtual',
        options: { virtualHost: true, multipleSlots: true },
      },
    })
    tree.mount(element('root', 'view', {}, [{
      type: 'element',
      id: 'virtual',
      tag: 'virtual',
      component: true,
      componentPath: 'components/virtual/virtual',
    }]))

    const options = (tree.getNode('virtual') as unknown as {
      _$behavior?: { _$options?: Record<string, unknown> }
    })._$behavior?._$options ?? {}
    expect(options.virtualHost).toBe(true)
    expect(options.multipleSlots).toBe(true)
  })
  test('form collects a page-level custom field whose name arrives as a prop', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      componentDefinitions: {
        'components/field/field': {
          path: 'components/field/field',
          behaviors: ['wx://form-field'],
        },
      },
    })
    tree.mount(element('root', 'view', {}, [
      element('form', 'form', {}, [
        {
          type: 'element',
          id: 'field',
          tag: 'field',
          component: true,
          componentPath: 'components/field/field',
          props: { name: 'custom', value: 'v' },
        },
        element('submit', 'button', { 'form-type': 'submit' }),
      ]),
    ]))

    const submitted: unknown[] = []
    const form = tree.getNode('form') as unknown as {
      addListener: (name: string, listener: (event: { detail: unknown }) => void) => void
    }
    form.addListener('submit', (event) => submitted.push(event.detail))
    const button = tree.getNode('submit') as unknown as glassEasel.Element
    glassEasel.triggerEvent(button, 'tap', {})

    expect(submitted).toEqual([expect.objectContaining({ value: { custom: 'v' } })])
  })
  test('merges successive component data patches per instance', () => {
    const path = 'components/month/month'
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      componentDefinitions: {
        [path]: {
          path,
          properties: {},
          data: { days: [], label: '' },
          methods: [],
          using: {},
        },
      },
    })
    tree.mount(element('root', 'view', {}, [{
      type: 'element',
      id: 'month',
      tag: 'month',
      component: true,
      componentPath: path,
    }]))

    tree.setComponentData?.({ month: { days: [1, 2, 3] } })
    tree.setComponentData?.({ month: { label: 'late observer' } })

    const month = tree.getNode('month') as unknown as { data: Record<string, unknown> }
    expect(month.data).toMatchObject({
      days: [1, 2, 3],
      label: 'late observer',
    })
  })
})
