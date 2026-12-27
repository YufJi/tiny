import { afterAll, describe, expect, test } from 'vitest'
import { TmplGroup } from '@tiny-devkit/template-compiler'
import {
  WECHAT_RUNTIME_COMPATIBILITY,
  type ComponentArtifact,
  type Manifest,
  type PageArtifact,
} from '@tiny-devkit/manifest'
import { createInMemoryTransportPair } from '@tiny-devkit/bridge'
import { createTestHost } from './support/host'
import { createHarnessRenderConnector } from './helpers/render-connector'
import { bootServiceThread } from './helpers/split-service'
import type { TreePayloadInfo } from '../src/service/render-bridge/bridge'
import type { TreeRenderer } from '../src/render/thread'
import type { NodeOperation } from '../src/tree-protocol/protocol'

const PAGE_PATH = 'pages/index/index'
const CARD_PATH = 'components/card/card'
const ITEM_COUNT = 2000

const PAGE_WXML = [
  '<view class="list">',
  '  <view wx:for="{{items}}" wx:key="id" class="row">{{item.text}}</view>',
  '  <view wx:if="{{showCard}}"><card label="{{label}}" /></view>',
  '</view>',
].join('')

const CARD_WXML = '<text class="card">{{label}}</text>'

const globalKeys = ['App', 'Page', 'Component', 'Behavior', 'getApp', 'wx'] as const
const originals = new Map<string, unknown>()
for (const key of globalKeys) {
  originals.set(key, (globalThis as unknown as Record<string, unknown>)[key])
}
afterAll(() => {
  for (const [key, value] of originals) {
    ;(globalThis as unknown as Record<string, unknown>)[key] = value
  }
})

function artifact(path: string, using?: Record<string, string>): PageArtifact | ComponentArtifact {
  return {
    path,
    template: { path, outputPath: 'templates.js', sourcePath: `${path}.wxml` },
    configuration: {
      path,
      sourcePath: `${path}.json`,
      effective: using ? { usingComponents: using } : { component: true },
    },
  }
}

function createManifest(): Manifest {
  return {
    schemaVersion: 2,
    runtimeCompatibility: WECHAT_RUNTIME_COMPATIBILITY,
    entries: { service: 'service.js', templates: 'templates.js' },
    pages: [artifact(PAGE_PATH, { card: `/${CARD_PATH}` })],
    components: [artifact(CARD_PATH)],
    styles: [],
    assets: [],
  }
}

function createTemplates() {
  const group = TmplGroup.newDev({
    directivePrefix: 'wx',
    templateExtension: '.wxml',
    templateScriptExtension: '.wxs',
  })
  group.addTmpl(PAGE_PATH, PAGE_WXML)
  group.addTmpl(CARD_PATH, CARD_WXML)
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

const noopRenderer: Partial<TreeRenderer> = {
  mountServicePage() {},
  applyNodeOperations() {},
  setComponentData() {},
}

type Telemetry = {
  mount?: TreePayloadInfo
  patches: TreePayloadInfo[]
  appliedOps: NodeOperation[][]
}

async function boot(): Promise<{
  page: { setData: (patch: Record<string, unknown>, callback?: () => void) => void }
  telemetry: Telemetry
  close: () => Promise<void>
}> {
  const manifest = createManifest()
  const telemetry: Telemetry = { patches: [], appliedOps: [] }
  const [hostService, serviceTransport] = createInMemoryTransportPair()
  const service = bootServiceThread({
    transport: serviceTransport,
    manifest,
    initialPath: PAGE_PATH,
    treeProtocol: {
      onPayload: (info) => {
        if (info.kind === 'flow' && !telemetry.mount) telemetry.mount = info
        else telemetry.patches.push(info)
      },
    },
  })
  const connector = createHarnessRenderConnector({
    manifest,
    artifacts: { templates: createTemplates() },
    initialPath: PAGE_PATH,
    renderer: {
      ...noopRenderer,
      applyNodeOperations: (ops) => telemetry.appliedOps.push(ops),
    },
  })
  const host = createTestHost({
    serviceTransport: hostService,
    renderConnector: connector,
    manifest,
    initialPath: PAGE_PATH,
  })
  const globalObject = globalThis as unknown as Record<string, unknown>
  ;(globalObject.App as (options: Record<string, unknown>) => unknown)({})
  ;(globalObject.Page as (options: Record<string, unknown>) => unknown)({
    data: {
      items: Array.from({ length: ITEM_COUNT }, (_, index) => ({
        id: index,
        text: `row ${index}`,
      })),
      showCard: false,
      label: 'card',
    },
  })
  ;(globalObject.Component as (options: Record<string, unknown>) => unknown)({
    properties: { label: { type: String, value: '' } },
    data: { label: '' },
  })
  await host.bootstrap()
  await tick()
  const page = service.activePage as unknown as {
    setData: (patch: Record<string, unknown>, callback?: () => void) => void
  }
  return {
    page,
    telemetry,
    close: () => host.close(),
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 30))

function lastPatch(telemetry: Telemetry): TreePayloadInfo {
  const patch = telemetry.patches.at(-1)
  if (!patch) throw new Error('no tree.patch was sent')
  return patch
}

function ratio(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole
}

describe('tree payload budget', () => {
  test('a single-row update and a component mount on a 2000-row page stay under 1% of the mount payload', async () => {
    const run = await boot()
    expect(run.telemetry.mount?.nodeOpsBytes ?? 0).toBeGreaterThan(100_000)

    run.page.setData({ 'items[1999].text': 'changed' })
    await tick()
    const dataPatch = lastPatch(run.telemetry)
    expect(dataPatch.nodeOpsBytes).toBeLessThan(200)
    expect(ratio(dataPatch.bytes, run.telemetry.mount!.bytes)).toBeLessThan(0.01)
    expect(run.telemetry.appliedOps.at(-1)).toEqual([
      expect.objectContaining({ op: 'setText', text: 'changed' }),
    ])

    run.page.setData({ showCard: true })
    await tick()
    const structuralPatch = lastPatch(run.telemetry)
    expect(structuralPatch.nodeOpsBytes).toBeLessThan(2_000)
    expect(ratio(structuralPatch.bytes, run.telemetry.mount!.bytes)).toBeLessThan(0.01)
    expect(run.telemetry.appliedOps.at(-1)).toContainEqual(
      expect.objectContaining({ op: 'setComponentPath', path: CARD_PATH }),
    )
    await run.close()
  })
})
