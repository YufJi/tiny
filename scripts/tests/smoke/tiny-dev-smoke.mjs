#!/usr/bin/env node
/**
 * Browser smoke for `tiny dev`: boot the preview server on a temporary copy of
 * the demo fixture, verify the SDK browser bundle renders it, then edit a WXML
 * file and verify the server rebuilds and reloads the page.
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const cliBin = path.join(rootDir, 'tools/cli/bin/tiny.js')
const fixtureSource = path.join(rootDir, 'tests/e2e/demo')
const workDir = path.join(rootDir, '.cache/tiny-dev-smoke')
const fixtureDir = path.join(workDir, 'fixture')

if (!fs.existsSync(cliBin)) {
  throw new Error('Missing tools/cli/bin/tiny.js; run `pnpm --filter @tiny/cli build` first.')
}

await fsp.rm(workDir, { recursive: true, force: true })
await fsp.mkdir(workDir, { recursive: true })
await fsp.cp(fixtureSource, fixtureDir, { recursive: true })

const dev = spawn(process.execPath, [cliBin, 'dev', fixtureDir, '--port', '0'], {
  cwd: rootDir,
  env: { ...process.env },
  stdio: ['ignore', 'pipe', 'pipe'],
})

let output = ''
let serverUrl
const ready = new Promise((resolve, reject) => {
  const timer = setTimeout(() => {
    reject(new Error(`tiny dev did not start within 30s:\n${output}`))
  }, 30_000)
  const onData = (chunk) => {
    const text = chunk.toString()
    output += text
    const match = output.match(/Tiny dev server: (http:\/\/\S+)/)
    if (match) {
      clearTimeout(timer)
      serverUrl = match[1]
      resolve()
    }
  }
  dev.stdout.on('data', onData)
  dev.stderr.on('data', onData)
  dev.once('error', (error) => {
    clearTimeout(timer)
    reject(error)
  })
  dev.once('exit', (code) => {
    if (!serverUrl) {
      clearTimeout(timer)
      reject(new Error(`tiny dev exited before listening (code ${code}):\n${output}`))
    }
  })
})

function stopDev() {
  if (dev.exitCode !== null) return
  dev.kill('SIGTERM')
  setTimeout(() => {
    if (dev.exitCode === null) dev.kill('SIGKILL')
  }, 5_000).unref()
}

let browser
try {
  await ready
  console.log(`tiny dev: ${serverUrl}`)
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto(serverUrl, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__tinyDevProgram?.activePage, null, { timeout: 30_000 })
  const initial = await page.evaluate(() => ({
    activePage: window.__tinyDevProgram.activePage,
    status: window.__TINY_DEV_STATUS__,
    frames: [...document.querySelectorAll('iframe')].map((iframe) => iframe.src),
  }))
  if (!initial.status?.ok) {
    throw new Error(`tiny dev initial build failed: ${JSON.stringify(initial.status)}`)
  }
  if (
    initial.frames.some((src) => src.startsWith('blob:'))
    || !initial.frames.some((src) => src.includes('/tiny-threads/service.html'))
  ) {
    throw new Error(`tiny dev did not use static thread documents: ${JSON.stringify(initial.frames)}`)
  }

  const initialFrame = await activeRenderFrame(page)
  await initialFrame.waitForFunction(
    () => (document.querySelector('#app')?.innerText ?? '').includes('Tiny Glass-easel P0'),
    null,
    { timeout: 15_000 },
  )

  await page.evaluate(() => { window.__tinyDevBeforeReload = true })
  const wxmlPath = path.join(fixtureDir, 'pages/todos/todos.wxml')
  const wxml = await fsp.readFile(wxmlPath, 'utf8')
  const loaded = page.waitForEvent('load', { timeout: 30_000 })
  await fsp.writeFile(
    wxmlPath,
    wxml.replace('Tiny Glass-easel P0', 'Tiny Glass-easel P0 (dev reload)'),
  )
  await loaded
  await page.waitForFunction(() => window.__tinyDevProgram?.activePage, null, { timeout: 30_000 })
  const reloaded = await page.evaluate(() => ({
    activePage: window.__tinyDevProgram.activePage,
    beforeReload: window.__tinyDevBeforeReload,
  }))
  if (reloaded.beforeReload) throw new Error('tiny dev did not reload the preview page')
  const reloadedFrame = await activeRenderFrame(page)
  await reloadedFrame.waitForFunction(
    () => (document.querySelector('#app')?.innerText ?? '').includes('Tiny Glass-easel P0 (dev reload)'),
    null,
    { timeout: 15_000 },
  )
  if (errors.length > 0) {
    throw new Error(`Browser errors:\n${errors.join('\n')}`)
  }
  console.log(`✅ tiny dev preview + rebuild/reload passed (${reloaded.activePage})`)
} catch (error) {
  if (output) console.error(`--- tiny dev output ---\n${output}`)
  throw error
} finally {
  await browser?.close().catch(() => undefined)
  stopDev()
  await new Promise((resolve) => {
    if (dev.exitCode !== null) return resolve()
    dev.once('exit', resolve)
    setTimeout(resolve, 6_000).unref()
  })
}

async function activeRenderFrame(page) {
  const frame = await page.locator('iframe.tiny-runtime-render-frame[data-state="active"]')
    .elementHandle()
    .then(async (handle) => handle?.contentFrame() ?? null)
  if (!frame) throw new Error('No active render frame found')
  await frame.waitForSelector('#app', { timeout: 15_000 })
  return frame
}
