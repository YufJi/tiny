import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { compileMiniProgram } from '../src/compile'

async function write(root: string, rel: string, content: string): Promise<void> {
  const full = path.join(root, rel)
  await fs.mkdir(path.dirname(full), { recursive: true })
  await fs.writeFile(full, content, 'utf8')
}

describe('Skyline compilation and worklet AST transform', () => {
  test('transforms worklet directive functions and emits raw Skyline WXSS', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cli-skyline-worklet-'))
    try {
      await write(root, 'app.json', JSON.stringify({
        renderer: 'skyline',
        componentFramework: 'glass-easel',
        rendererOptions: { skyline: { defaultDisplayBlock: false, defaultContentBox: false } },
        pages: ['pages/index/index'],
      }))
      await write(root, 'app.js', 'App({})\n')
      await write(root, 'app.wxss', 'page { background-color: #f5f5f5; }\n')
      await write(root, 'pages/index/index.json', JSON.stringify({}))
      await write(root, 'pages/index/index.wxml', '<view class="box">hi</view>\n')
      await write(root, 'pages/index/index.wxss', '.box { width: 300rpx; height: 120rpx; }\n')
      await write(root, 'pages/index/index.js', [
        'const offset = { value: 10 }',
        'function calcStyle() {',
        "  'worklet'",
        '  return { opacity: offset.value / 100 }',
        '}',
        'Page({',
        '  onLoad() {',
        '    const updater = () => {',
        "      'worklet'",
        '      return { transform: `translateX(${offset.value}px)` }',
        '    }',
        '    this._updater = updater',
        '  },',
        '  handleMove(evt) {',
        "    'worklet'",
        '    return evt.deltaY + offset.value',
        '  },',
        '})',
      ].join('\n'))

      const outDir = path.join(root, 'dist')
      const result = await compileMiniProgram({ sourceDir: root, outputDir: outDir, clean: true })
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([])

      const compiledJs = await fs.readFile(path.join(outDir, 'scripts/pages/index/index.js'), 'utf8')
      expect(compiledJs).toContain('__worklet: true')
      expect(compiledJs).toContain('__workletHash:')
      expect(compiledJs).toContain('_closure: { offset }')
      expect(compiledJs).toContain('jsThis._closure')
      expect(compiledJs).toContain('_handleMove_worklet_factory_')
      expect(compiledJs).not.toContain("'worklet'")

      const rawWxss = await fs.readFile(
        path.join(outDir, 'styles/pages/index/index.wxss.skyline.wxss'),
        'utf8',
      )
      expect(rawWxss).toContain('300rpx')
      expect(rawWxss).not.toContain('tiny-pages-index-index--box')
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })
})
