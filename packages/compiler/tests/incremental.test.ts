import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createIncrementalCompiler } from '../src/index'

describe('createIncrementalCompiler (ADR-0037 Phase 4A)', () => {
  it('classifies style, template, script, and topology changes into tiered HMR updates', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'tiny-inc-hmr-'))
    const src = path.join(tmp, 'src')
    const out = path.join(tmp, 'out')
    await fs.mkdir(path.join(src, 'pages/index'), { recursive: true })
    await fs.writeFile(path.join(src, 'app.json'), JSON.stringify({ pages: ['pages/index/index'] }))
    await fs.writeFile(path.join(src, 'app.js'), 'App({})')
    await fs.writeFile(path.join(src, 'pages/index/index.json'), '{}')
    await fs.writeFile(path.join(src, 'pages/index/index.js'), 'Page({ data: { title: "v1" } })')
    await fs.writeFile(path.join(src, 'pages/index/index.wxml'), '<view class="box">{{title}}</view>')
    await fs.writeFile(path.join(src, 'pages/index/index.wxss'), '.box { color: red; }')

    const session = createIncrementalCompiler({ sourceDir: src, outputDir: out, typecheck: false })
    const initial = await session.initialBuild()
    expect(initial.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0)

    // Tier 1: .wxss edit -> style HMR payload with updated scoped CSS
    await fs.writeFile(path.join(src, 'pages/index/index.wxss'), '.box { color: green; }')
    const styleUpdate = await session.handleChange(path.join(src, 'pages/index/index.wxss'))
    expect(styleUpdate.ok).toBe(true)
    expect(styleUpdate.kind).toBe('style')
    expect(styleUpdate.ownerPath).toBe('pages/index/index')
    expect(styleUpdate.stylePatch?.css).toContain('green')

    // Tier 2: .wxml edit -> template HMR payload
    await fs.writeFile(path.join(src, 'pages/index/index.wxml'), '<view class="box">Updated {{title}}</view>')
    const tmplUpdate = await session.handleChange(path.join(src, 'pages/index/index.wxml'))
    expect(tmplUpdate.ok).toBe(true)
    expect(tmplUpdate.kind).toBe('template')
    expect(tmplUpdate.ownerPath).toBe('pages/index/index')
    expect(tmplUpdate.templatesSource).toContain('Updated')

    // Tier 3: .js edit -> script HMR payload
    await fs.writeFile(path.join(src, 'pages/index/index.js'), 'Page({ data: { title: "v2" } })')
    const scriptUpdate = await session.handleChange(path.join(src, 'pages/index/index.js'))
    expect(scriptUpdate.ok).toBe(true)
    expect(scriptUpdate.kind).toBe('script')
    expect(scriptUpdate.ownerPath).toBe('pages/index/index')

    // Config / topology edit -> explicit full-reload
    await fs.mkdir(path.join(src, 'pages/other'), { recursive: true })
    await fs.writeFile(path.join(src, 'pages/other/other.json'), '{}')
    await fs.writeFile(path.join(src, 'pages/other/other.js'), 'Page({})')
    await fs.writeFile(path.join(src, 'pages/other/other.wxml'), '<view>Other</view>')
    await fs.writeFile(
      path.join(src, 'app.json'),
      JSON.stringify({ pages: ['pages/index/index', 'pages/other/other'] }),
    )
    const configUpdate = await session.handleChange(path.join(src, 'app.json'))
    expect(configUpdate.ok).toBe(true)
    expect(configUpdate.kind).toBe('full-reload')
    expect(configUpdate.reason).toBe('topology-changed')

    await fs.rm(tmp, { recursive: true, force: true })
  })
})
