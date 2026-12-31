import { describe, expect, test } from 'vitest'
import * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createGlassRenderTree } from '@tiny-devkit/renderer-webview'
import { createWebBuiltinComponentProvider } from '../src/index'

function element(id: string, tag: string, props: Record<string, unknown> = {}, children: any[] = []): any {
  return { type: 'element', id, tag, props, children }
}

describe('web built-in components in glass render tree', () => {
  test('composes built-ins into a real ancestor tree', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      builtinComponents: createWebBuiltinComponentProvider(),
    })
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

  test('resolves component-relative assets against the owning component path', () => {
    const resolved: Array<{ src: string; sourcePath?: string }> = []
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      builtinComponents: createWebBuiltinComponentProvider(),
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
      builtinComponents: createWebBuiltinComponentProvider(),
      resolveAssetUrl: (src, sourcePath) => `${sourcePath ?? ''}|${src}`,
    })
    tree.setPagePath?.('pages/index/index')
    tree.mount(element('root', 'page', {}, [
      element('image', 'image', { src: './icon.png' }),
    ]))

    const image = tree.getNode('image') as unknown as {
      resolveSrc: (value: string) => string
    }
    expect(image.resolveSrc('./icon.png')).toBe('pages/index/index|./icon.png')
    expect(image.resolveSrc('../shared/icon.png')).toBe('pages/index/index|../shared/icon.png')
  })

  test('form collects a page-level custom field whose name arrives as a prop', () => {
    const tree = createGlassRenderTree({
      backend: new glassEasel.EmptyBackendContext(),
      builtinComponents: createWebBuiltinComponentProvider(),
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
})
