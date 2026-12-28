import { describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import { WECHAT_RUNTIME_COMPATIBILITY, type Manifest, type PageArtifact } from '@tiny-devkit/manifest'
import { GlassEaselRuntimeAdapter } from '../src/service/logic-tree/glass/adapter'
import { LogicTreeAdapter } from '../src/service/logic-tree/adapter'
import { SpyComposedBackend, type SpyComposedElement } from './helpers/composed-backend-spike'

const PAGE_PATH = 'pages/index/index'
const TEMPLATE = '<view class="page">{{ label }}</view>'

function createTemplates() {
  const group = TmplGroup.newDev({
    directivePrefix: 'wx',
    templateExtension: '.wxml',
    templateScriptExtension: '.wxs',
  })
  group.addTmpl(PAGE_PATH, TEMPLATE)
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
      effective: {},
    },
  }
  return {
    schemaVersion: 2,
    runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
    entries: { service: 'service.js', templates: 'templates.js' },
    pages: [page],
    components: [],
    styles: [],
    assets: [],
  }
}

function textOf(node: SpyComposedElement): string {
  if (node.tagName === '#text') return node.text
  return node.children.map(textOf).join('')
}

describe('Composed backend seam', () => {
  test('evaluates the service page template against a mode-2 backend', () => {
    const backend = new SpyComposedBackend()
    const manifest = createManifest()
    const adapter = new GlassEaselRuntimeAdapter({
      backend,
      manifest,
      templates: createTemplates(),
    })
    adapter.registerPageArtifact(manifest.pages[0]!)
    adapter.registerPage(manifest.pages[0]!)
    adapter.mountPage(PAGE_PATH, { label: 'composed' }, 'page-1')

    const pageElement = backend.created.find((element) => element.classes.some((entry) => entry.name === 'page'))
    expect(pageElement).toBeDefined()
    expect(pageElement?.tagName).toBe('view')
    expect(textOf(pageElement!)).toBe('composed')
    expect(pageElement?.parentNode).toBeDefined()
    expect(backend.created.some((element) => element.tagName === '#text' && element.text === 'composed')).toBe(true)
  })

  test('selectBackend chooses Shadow (webview) vs Composed (skyline) per page in one LogicTreeAdapter', () => {
    const webviewPath = 'pages/webview/webview'
    const skylinePath = 'pages/skyline/skyline'
    const group = TmplGroup.newDev({
      directivePrefix: 'wx',
      templateExtension: '.wxml',
      templateScriptExtension: '.wxs',
    })
    group.addTmpl(webviewPath, '<view class="wv">{{label}}</view>')
    group.addTmpl(skylinePath, '<view class="sk">{{label}}</view>')
    const groupList = new Function(`return ${group.getTmplGenObjectGroups()}`)() as Record<string, unknown>
    const templates = {
      groupList,
      content(path: string, name = '') {
        return (groupList[path] as (inner?: string) => unknown)(name)
      },
    }
    const manifest: Manifest = {
      schemaVersion: 2,
      runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
      entries: { service: 'service.js', templates: 'templates.js' },
      pages: [
        {
          path: webviewPath,
          template: { path: webviewPath, outputPath: 'templates.js', sourcePath: `${webviewPath}.wxml` },
          configuration: { path: webviewPath, sourcePath: `${webviewPath}.json`, effective: { renderer: 'webview' } },
        },
        {
          path: skylinePath,
          template: { path: skylinePath, outputPath: 'templates.js', sourcePath: `${skylinePath}.wxml` },
          configuration: { path: skylinePath, sourcePath: `${skylinePath}.json`, effective: { renderer: 'skyline' } },
        },
      ],
      components: [],
      styles: [],
      assets: [],
    }

    const composedBackends = new Map<string, SpyComposedBackend>()
    const seenRequests: Array<{ pageId: string; path: string; renderer: string }> = []
    const tree = new LogicTreeAdapter({
      manifest,
      templates,
      selectBackend: (context) => {
        seenRequests.push(context)
        if (context.renderer !== 'skyline') return undefined
        const composed = new SpyComposedBackend()
        composedBackends.set(context.pageId, composed)
        return composed
      },
    })

    tree.mountPage(webviewPath, { label: 'shadow-page' }, 'page-1')
    tree.mountPage(skylinePath, { label: 'composed-page' }, 'page-2')

    expect(seenRequests).toEqual([
      { pageId: 'page-1', path: webviewPath, renderer: 'webview' },
      { pageId: 'page-2', path: skylinePath, renderer: 'skyline' },
    ])
    expect(tree.pageRenderer('page-1')).toBe('webview')
    expect(tree.pageRenderer('page-2')).toBe('skyline')
    const composed = composedBackends.get('page-2')
    expect(composed).toBeDefined()
    expect(tree.pageBackend('page-2')).toBe(composed)
    expect(tree.pageBackend('page-1')).not.toBe(composed)
    const skylineView = composed!.created.find((el) => el.classes.some((c) => c.name === 'sk'))
    expect(skylineView).toBeDefined()
    expect(textOf(skylineView!)).toBe('composed-page')

    tree.applyPageData('page-2', { label: 'composed-updated' })
    expect(textOf(skylineView!)).toBe('composed-updated')
  })
})
