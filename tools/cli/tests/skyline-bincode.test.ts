import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { compileMiniProgram } from '../src/compile'

describe('Skyline compile-time .fpcssb bincode emission (ADR-0036 P1-5)', () => {
  test('emits .fpcssb binary stylesheets and records bincodeOutputPath in manifest for Skyline apps', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tiny-fpcssb-cli-'))
    const srcDir = path.join(tmpRoot, 'src')
    const outDir = path.join(tmpRoot, 'out')
    fs.mkdirSync(path.join(srcDir, 'pages/index'), { recursive: true })

    fs.writeFileSync(
      path.join(srcDir, 'app.json'),
      JSON.stringify({
        pages: ['pages/index/index'],
        renderer: 'skyline',
        componentFramework: 'glass-easel',
      }),
    )
    fs.writeFileSync(path.join(srcDir, 'app.js'), 'App({})')
    fs.writeFileSync(path.join(srcDir, 'app.wxss'), 'page { background: #ffffff; }')
    fs.writeFileSync(path.join(srcDir, 'pages/index/index.json'), JSON.stringify({ renderer: 'skyline' }))
    fs.writeFileSync(path.join(srcDir, 'pages/index/index.js'), 'Page({ data: { title: "hi" } })')
    fs.writeFileSync(path.join(srcDir, 'pages/index/index.wxml'), '<view class="hero">{{title}}</view>')
    fs.writeFileSync(
      path.join(srcDir, 'pages/index/index.wxss'),
      '.hero { width: 200rpx; height: 80rpx; background-color: #07c160; }',
    )

    try {
      const result = await compileMiniProgram({ sourceDir: srcDir, outputDir: outDir })
      const pageStyle = result.manifest.styles.find((s) => s.sourcePath === 'pages/index/index.wxss')
      expect(pageStyle).toBeDefined()
      expect(pageStyle?.rawOutputPath).toBe('styles/pages/index/index.wxss.skyline.wxss')
      expect(pageStyle?.bincodeOutputPath).toBe('styles/pages/index/index.wxss.fpcssb')

      const bincodeFile = path.join(outDir, pageStyle!.bincodeOutputPath!)
      expect(fs.existsSync(bincodeFile)).toBe(true)
      expect(fs.statSync(bincodeFile).size).toBeGreaterThan(20)
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  })
})
