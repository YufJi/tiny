#!/usr/bin/env node
/**
 * Browser smoke for `tiny dev`: boot the dev server on a temporary copy of the
 * demo fixture, verify it opens the full devtool in single-project mode, then
 * edit a WXML file and verify the server rebuilds and refreshes the session
 * without reloading the debugger page.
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
  throw new Error('Missing tools/cli/bin/tiny.js; run `pnpm --filter @tiny-devkit/cli build` first.')
}
if (!fs.existsSync(path.join(rootDir, 'tools/cli/dist/devtool-ui/index.html'))) {
  throw new Error(
    'Missing tools/cli/dist/devtool-ui; run `pnpm build:devtool-ui` (or `pnpm build`) first.',
  )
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
  await page.waitForFunction(
    () => window.__tinyDevSessionReady === true,
    null,
    { timeout: 30_000 },
  )
  await page.waitForFunction(
    () => {
      const manager = window.__tinyDevtoolApps
      return Boolean(manager?.getActiveAppId?.())
        && manager?.getActiveClient?.()?.getState?.().status === 'running'
    },
    null,
    { timeout: 30_000 },
  )
  const initial = await page.evaluate(() => {
    const manager = window.__tinyDevtoolApps
    const tabs = [...document.querySelectorAll('[role="tab"]')]
      .map((element) => element.textContent.trim())
    const buttons = [...document.querySelectorAll('button')]
      .map((element) => element.textContent.replace(/\s+/g, ' ').trim())
    return {
      url: window.location.href,
      activePage: manager.getActiveClient().getState().currentPage,
      apps: manager.getApps().map((app) => app.id),
      brand: document.querySelector('.td-brand-title')?.textContent ?? '',
      tabs,
      appListButton: buttons.includes('App list'),
      closeAppButton: buttons.includes('Close app'),
      warmCount: document.querySelectorAll('.td-warm-count').length,
      launcher: document.querySelectorAll('.td-launcher').length,
      homeButtons: document.querySelectorAll('.td-nav-home, [aria-label="Back to the app launcher"]').length,
      backgroundButtons: document.querySelectorAll('[aria-label="Background app"]').length,
      debugger: document.querySelectorAll('.tiny-devtool').length,
    }
  })
  const pageUrl = new URL(initial.url)
  if (pageUrl.searchParams.get('single') !== '1' || pageUrl.searchParams.get('dev') !== '1') {
    throw new Error(`tiny dev did not open the debugger in dev mode: ${initial.url}`)
  }
  if (initial.debugger !== 1 || initial.brand !== 'Tiny Runtime') {
    throw new Error(`the full devtool UI did not load: ${JSON.stringify(initial)}`)
  }
  for (const tab of ['Console', 'Lifecycle', 'Elements']) {
    if (!initial.tabs.some((label) => label.startsWith(tab))) {
      throw new Error(`the devtool panel is missing the ${tab} tab: ${JSON.stringify(initial.tabs)}`)
    }
  }
  if (initial.apps.length !== 1 || initial.appListButton || initial.closeAppButton) {
    throw new Error(`single-project controls were not hidden: ${JSON.stringify(initial)}`)
  }
  if (
    initial.warmCount !== 0
    || initial.launcher !== 0
    || initial.homeButtons !== 0
    || initial.backgroundButtons !== 0
  ) {
    throw new Error(`the app launcher is still visible: ${JSON.stringify(initial)}`)
  }

  const hostControls = page.getByRole('button', { name: 'Host controls' })
  if (await hostControls.count() > 0) {
    await hostControls.first().click()
    const menuItems = await page.getByRole('menuitem').allTextContents()
    if (menuItems.some((text) => text.trim() === 'App list')) {
      throw new Error('the capsule menu still exposes the app list')
    }
    await hostControls.first().click()
  }

  const initialFrame = await activeRenderFrame(page)
  await initialFrame.waitForFunction(
    () => (document.querySelector('#app')?.innerText ?? '').includes('Tiny Glass-easel P0'),
    null,
    { timeout: 15_000 },
  )

  await page.evaluate(() => {
    window.__tinyDevBeforeReload = true
    window.__tinyDevBeforeRecoveryFrame = document.querySelector(
      'iframe.tiny-runtime-render-frame[data-state="active"]',
    )?.src ?? ''
  })
  const appJsonPath = path.join(fixtureDir, 'app.json')
  const appJson = await fsp.readFile(appJsonPath, 'utf8')
  await fsp.writeFile(appJsonPath, '{')
  await page.waitForFunction(
    () => {
      const overlay = document.getElementById('tiny-dev-build-errors')
      return Boolean(overlay && !overlay.hidden && overlay.textContent.includes('Build failed'))
    },
    null,
    { timeout: 30_000 },
  )
  const failed = await page.evaluate(() => ({
    text: document.getElementById('tiny-dev-build-errors')?.textContent ?? '',
    beforeReload: window.__tinyDevBeforeReload,
  }))
  if (!failed.text.trim()) throw new Error('the build-error overlay is empty')
  if (!failed.beforeReload) throw new Error('a compile error reloaded the whole debugger page')
  await fsp.writeFile(appJsonPath, appJson)
  await page.waitForFunction(
    () => {
      const overlay = document.getElementById('tiny-dev-build-errors')
      const manager = window.__tinyDevtoolApps
      const frame = document.querySelector('iframe.tiny-runtime-render-frame[data-state="active"]')
      return (!overlay || overlay.hidden)
        && manager?.getActiveClient?.()?.getState?.().status === 'running'
        && Boolean(frame?.src)
        && frame.src !== window.__tinyDevBeforeRecoveryFrame
    },
    null,
    { timeout: 30_000 },
  )

  const wxmlPath = path.join(fixtureDir, 'pages/todos/todos.wxml')
  const wxml = await fsp.readFile(wxmlPath, 'utf8')
  await fsp.writeFile(
    wxmlPath,
    wxml.replace('Tiny Glass-easel P0', 'Tiny Glass-easel P0 (dev reload)'),
  )
  await page.waitForFunction(
    () => {
      const frame = document.querySelector('iframe.tiny-runtime-render-frame[data-state="active"]')
      const text = frame?.contentDocument?.body?.innerText ?? ''
      return text.includes('Tiny Glass-easel P0 (dev reload)')
    },
    null,
    { timeout: 30_000 },
  )
  const reloaded = await page.evaluate(() => ({
    activePage: window.__tinyDevtoolApps.getActiveClient().getState().currentPage,
    beforeReload: window.__tinyDevBeforeReload,
    managerActive: Boolean(window.__tinyDevtoolApps.getActiveAppId()),
    errorsVisible: (() => {
      const overlay = document.getElementById('tiny-dev-build-errors')
      return Boolean(overlay && !overlay.hidden)
    })(),
  }))
  if (!reloaded.beforeReload) throw new Error('tiny dev reloaded the whole debugger page')
  if (!reloaded.managerActive) throw new Error('the debugger session was not refreshed')
  if (reloaded.errorsVisible) throw new Error('the build-error overlay is still visible')
  if (errors.length > 0) {
    throw new Error(`Browser errors:\n${errors.join('\n')}`)
  }
  console.log(`✅ tiny dev devtool + rebuild/session refresh passed (${reloaded.activePage})`)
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
