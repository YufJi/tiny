import { describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import {
  TINY_ENGINE_NAMING,
  WECHAT_RUNTIME_COMPATIBILITY,
  type Manifest,
  type PageArtifact,
} from '@tiny-devkit/manifest'
import {
  createDefaultWxsCompiler,
  createPageScopedWxsRuntime,
} from '@tiny-devkit/wxs-runtime'
import { LogicTreeAdapter } from '../src/service/logic-tree/adapter'
import { installWxsEventHost } from '../src/service/render-bridge/wxs-host'
import type { NodeOperation } from '../src/tree-protocol/protocol'
import { NodeOperationMirror } from './helpers/node-op-mirror'

const PAGE_PATH = 'pages/index/index'
const TEMPLATE = `
<wxs module="h">
exports.tap = function () {}
</wxs>
<view class="hit" bindtap="{{h.tap}}">x</view>
`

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

describe('WXS node operations', () => {
  test('ships static WXS listener origins with the service tree', () => {
    const globals = globalThis as unknown as Record<string, unknown>
    const previousRuntime = globals[TINY_ENGINE_NAMING.wxsRuntimeGlobal]
    const wxsRuntime = createPageScopedWxsRuntime({
      compile: createDefaultWxsCompiler(),
    })
    globals[TINY_ENGINE_NAMING.wxsRuntimeGlobal] = wxsRuntime

    const operations: NodeOperation[] = []
    const tree = new LogicTreeAdapter({
      manifest: createManifest(),
      templates: createTemplates(),
      wxsRuntime,
      nodeOperations: (operation) => operations.push(operation),
    })
    const uninstall = installWxsEventHost({
      getLogicTree: () => tree,
      getPage: () => undefined,
      requestRenderUpdate: () => {},
    })

    try {
      tree.mountPage(PAGE_PATH, {}, 'page-1')
      const mirror = new NodeOperationMirror()
      mirror.applyAll(operations)
      const page = mirror.findComponent(PAGE_PATH)
      const hit = page?.shadowRoot?.children.find((node) => node.classes.includes('hit'))
      expect(hit).toBeDefined()
      expect(hit?.listeners).toContainEqual({
        event: 'tap',
        capture: false,
        mutLevel: 0,
      })
      expect(hit?.wxsBindings).toEqual([
        expect.objectContaining({
          event: 'tap',
          exportPath: ['tap'],
          catch: false,
          capture: false,
          mutated: false,
        }),
      ])
      expect(hit?.wxsBindings[0]?.moduleId.length).toBeGreaterThan(0)

      operations.length = 0
      tree.applyPageData('page-1', { tick: 1 })
      mirror.applyAll(operations)
      const afterPage = mirror.findComponent(PAGE_PATH)
      const afterHit = afterPage?.shadowRoot?.children.find((node) => node.classes.includes('hit'))
      expect(afterHit?.wxsBindings).toHaveLength(1)
      expect(operations.filter((operation) => operation.op === 'addWxsBinding')).toHaveLength(0)
    } finally {
      uninstall()
      wxsRuntime.dispose()
      if (previousRuntime === undefined) delete globals[TINY_ENGINE_NAMING.wxsRuntimeGlobal]
      else globals[TINY_ENGINE_NAMING.wxsRuntimeGlobal] = previousRuntime
    }
  })
})
