#!/usr/bin/env node
/**
 * Skyline visual-alignment diff against the WeChat DevTools (Skyline) oracle.
 *
 * Captured reference pairs live under `.cache/skyline-oracle/shots/` as
 * `oracle-<slug>.png` (WeChat IDE simulator screenshot) and `tiny-<slug>.png`
 * (Tiny Skyline Canvas2D screenshot at the same 375 CSS width).
 *
 * The iOS status bar + native navigation capsule and the bottom home
 * indicator are engine chrome that Tiny intentionally does not paint, so the
 * diff mask skips the top/bottom chrome rows. A small per-page vertical shift
 * (0..16 device pixels) absorbs sub-pixel rounding from simulator scaling.
 *
 * Usage:
 *   node scripts/tests/parity/skyline-oracle-diff.mjs
 *   node scripts/tests/parity/skyline-oracle-diff.mjs --slugs button,form,input
 *   node scripts/tests/parity/skyline-oracle-diff.mjs --fail-above 6
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const argv = process.argv.slice(2)
const flag = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  if (index < 0) return fallback
  return argv[index + 1] ?? fallback
}
const shotsDir = path.resolve(repoRoot, flag('shots', '.cache/skyline-oracle/shots'))
const outDir = path.resolve(repoRoot, flag('out', shotsDir))
const onlySlugs = flag('slugs', '') ? String(flag('slugs', '')).split(',').filter(Boolean) : null
const failAbove = Number(flag('fail-above', '0'))
const chromeTop = Number(flag('chrome-top', '180'))
const chromeBottom = Number(flag('chrome-bottom', '64'))

fs.mkdirSync(outDir, { recursive: true })
const slugs = (onlySlugs ?? fs.readdirSync(shotsDir)
  .filter((name) => name.startsWith('oracle-') && name.endsWith('.png'))
  .map((name) => name.slice('oracle-'.length, -'.png'.length))
  .filter((slug) => fs.existsSync(path.join(shotsDir, `tiny-${slug}.png`))))
  .filter((slug) => fs.existsSync(path.join(shotsDir, `oracle-${slug}.png`))
    && fs.existsSync(path.join(shotsDir, `tiny-${slug}.png`)))

if (slugs.length === 0) {
  console.error(`No oracle/tiny screenshot pairs found in ${shotsDir}`)
  process.exit(1)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const results = []
try {
  for (const slug of slugs) {
    const oracleBase64 = fs.readFileSync(path.join(shotsDir, `oracle-${slug}.png`)).toString('base64')
    const tinyBase64 = fs.readFileSync(path.join(shotsDir, `tiny-${slug}.png`)).toString('base64')
    const result = await page.evaluate(async ({ oracleBase64, tinyBase64, chromeTop, chromeBottom }) => {
      const load = async (base64) => {
        const img = new Image()
        img.src = `data:image/png;base64,${base64}`
        await img.decode()
        return img
      }
      const [oracle, tiny] = await Promise.all([load(oracleBase64), load(tinyBase64)])
      const width = tiny.naturalWidth
      const height = tiny.naturalHeight
      const scaledOracleHeight = width * (oracle.naturalHeight / oracle.naturalWidth)
      const oracleCanvas = document.createElement('canvas')
      oracleCanvas.width = width
      oracleCanvas.height = height
      const oracleCtx = oracleCanvas.getContext('2d')
      const tinyCanvas = document.createElement('canvas')
      tinyCanvas.width = width
      tinyCanvas.height = height
      tinyCanvas.getContext('2d').drawImage(tiny, 0, 0, width, height)
      const tinyData = tinyCanvas.getContext('2d').getImageData(0, 0, width, height).data
      const top = Math.max(0, Math.min(height, Math.round(chromeTop)))
      const bottom = Math.max(top + 1, Math.min(height, height - Math.round(chromeBottom)))
      let best = { mae: Number.POSITIVE_INFINITY, diffPct: 100, shift: 0 }
      for (let shift = 0; shift <= 16; shift += 2) {
        oracleCtx.fillStyle = '#ffffff'
        oracleCtx.fillRect(0, 0, width, height)
        oracleCtx.drawImage(oracle, 0, -shift, width, scaledOracleHeight)
        const oracleData = oracleCtx.getImageData(0, 0, width, height).data
        let sum = 0
        let big = 0
        const start = top * width * 4
        const end = bottom * width * 4
        for (let i = start; i < end; i += 4) {
          const delta = Math.abs(oracleData[i] - tinyData[i])
            + Math.abs(oracleData[i + 1] - tinyData[i + 1])
            + Math.abs(oracleData[i + 2] - tinyData[i + 2])
          sum += delta
          if (delta > 60) big += 1
        }
        const pixels = (end - start) / 4
        const mae = sum / (pixels * 3)
        if (mae < best.mae) best = { mae, diffPct: (big / pixels) * 100, shift }
      }
      // composite board: oracle (left) | tiny (right)
      oracleCtx.fillStyle = '#ffffff'
      oracleCtx.fillRect(0, 0, width, height)
      oracleCtx.drawImage(oracle, 0, -best.shift, width, scaledOracleHeight)
      const board = document.createElement('canvas')
      board.id = 'board'
      board.width = width * 2 + 10
      board.height = height
      const ctx = board.getContext('2d')
      ctx.fillStyle = '#222222'
      ctx.fillRect(0, 0, board.width, board.height)
      ctx.fillStyle = '#9f9'
      ctx.font = '16px monospace'
      ctx.fillText('WeChat IDE Skyline (oracle)', 6, 18)
      ctx.fillStyle = '#9cf'
      ctx.fillText('Tiny Skyline', width + 16, 18)
      ctx.drawImage(oracleCanvas, 0, 0)
      ctx.drawImage(tinyCanvas, width + 10, 0)
      document.body.innerHTML = ''
      document.body.appendChild(board)
      return { mae: Number(best.mae.toFixed(2)), diffPct: Number(best.diffPct.toFixed(1)), shift: best.shift }
    }, { oracleBase64, tinyBase64, chromeTop, chromeBottom })
    await page.locator('#board').screenshot({ path: path.join(outDir, `compare-${slug}.png`) })
    results.push({ slug, ...result })
  }
} finally {
  await browser.close()
}

console.table(results.map((row) => ({ slug: row.slug, shift: row.shift, mae: row.mae, diffPct: row.diffPct })))
const mean = results.reduce((total, row) => total + row.mae, 0) / results.length
console.log(`mean MAE: ${mean.toFixed(2)}  (${results.length} pages)`)
fs.writeFileSync(path.join(outDir, 'oracle-metrics.json'), JSON.stringify({ generatedAt: new Date().toISOString(), mean, pages: results }, null, 2) + '\n')
if (failAbove > 0 && mean > failAbove) {
  console.error(`mean MAE ${mean.toFixed(2)} exceeds --fail-above ${failAbove}`)
  process.exit(1)
}
