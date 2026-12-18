import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const project = path.join(repoRoot, 'tests/e2e/wechat-parity')
const clientName = process.env.WECHATIDE_CLIENT ?? 'Codex'
const wechatide = process.env.WECHATIDE_BIN ?? 'wechatide'
const settleMs = Number(process.env.WECHAT_PARITY_SETTLE_MS ?? 800)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function parseToolOutput(output, tool) {
  const start = output.indexOf('{')
  if (start < 0) throw new Error(`${tool} returned no JSON:\n${output}`)
  const parsed = JSON.parse(output.slice(start))
  if (parsed.ok !== true) {
    throw new Error(`${tool} failed:\n${output}`)
  }
  return parsed.result
}

function runTool(tool, args = []) {
  const result = spawnSync(
    wechatide,
    ['-c', clientName, tool, '--project', project, ...args],
    { encoding: 'utf8' },
  )
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(
      `${tool} exited with ${result.status}\n${result.stdout}\n${result.stderr}`,
    )
  }
  return parseToolOutput(
    result.stdout.includes('{') ? result.stdout : result.stderr,
    tool,
  )
}

function readText(selector) {
  return runTool('automation_element_action', [
    '--action', 'text',
    '--selector', selector,
    '--wait-for-selector', selector,
  ])
}

/**
 * automation_evaluate returns the function result, but different WeChatIDE
 * versions wrap it in a small result envelope. Unwrap only known envelopes so
 * a changed tool shape fails loudly instead of silently accepting a null
 * framework probe.
 */
function unwrapFrameworkProbe(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return null
  if (typeof value === 'string') {
    try {
      return unwrapFrameworkProbe(JSON.parse(value), depth + 1)
    } catch {
      return null
    }
  }
  if (typeof value !== 'object' || Array.isArray(value)) return null
  if ('componentFramework' in value || 'renderer' in value) return value
  for (const key of ['value', 'result', 'returnValue', 'data']) {
    if (key in value) {
      const unwrapped = unwrapFrameworkProbe(value[key], depth + 1)
      if (unwrapped) return unwrapped
    }
  }
  return null
}

async function tap(selector) {
  runTool('automation_element_action', [
    '--action', 'tap',
    '--selector', selector,
    '--wait-for-selector', selector,
  ])
  await sleep(settleMs)
}

async function snapshot(label, pageKind) {
  const page = await readText('.page-state')
  if (pageKind === 'b') {
    return {
      label,
      page,
      event: null,
      lifecycle: null,
      components: [await readText('.probe-b')],
    }
  }
  if (pageKind === 'flow') {
    return {
      label,
      page,
      event: null,
      lifecycle: await readText('.flow-state'),
      components: [],
    }
  }
  if (pageKind === 'move') {
    return {
      label,
      page,
      event: null,
      lifecycle: await readText('.move-state'),
      components: [],
    }
  }
  return {
    label,
    page,
    event: await readText('.event-state'),
    lifecycle: null,
    components: [
      await readText('.probe-one'),
      await readText('.probe-two'),
    ],
  }
}

async function main() {
  runTool('automation_navigate', [
    '--action', 'reLaunch',
    '--url', '/pages/a/a',
    '--wait-for-selector', '.page-state',
  ])
  await sleep(settleMs)

  const frameworkProbeRaw = runTool('automation_evaluate', [
    '--fn-source',
    'function(){ var app = getApp(); return app && app.globalData && app.globalData.frameworkProbe ? app.globalData.frameworkProbe : null }',
  ])
  const frameworkProbe = unwrapFrameworkProbe(frameworkProbeRaw)
  if (!frameworkProbe || frameworkProbe.componentFramework !== 'glass-easel') {
    throw new Error(
      `wechat parity fixture did not run in the glass-easel component framework: ${JSON.stringify(frameworkProbeRaw)}`,
    )
  }
  if (frameworkProbe.renderer && frameworkProbe.renderer !== 'webview') {
    throw new Error(
      `wechat parity fixture did not run in the webview renderer: ${JSON.stringify(frameworkProbeRaw)}`,
    )
  }

  const trace = []
  trace.push(await snapshot('A-initial', 'a'))
  await tap('.bump-key')
  trace.push(await snapshot('A-after-props', 'a'))
  await tap('.hit-wxs')
  trace.push(await snapshot('A-after-event', 'a'))
  await tap('.to-b')
  trace.push(await snapshot('B-initial', 'b'))
  await tap('.back')
  trace.push(await snapshot('A-back', 'a'))
  await tap('.relaunch')
  trace.push(await snapshot('A-relaunch', 'a'))
  runTool('automation_evaluate', [
    '--fn-source',
    'function(){ getCurrentPages()[getCurrentPages().length - 1].toFlow(); return true }',
  ])
  await sleep(settleMs)
  trace.push(await snapshot('Flow-initial', 'flow'))
  await tap('.toggle-child')
  trace.push(await snapshot('Flow-slot-hidden', 'flow'))
  await tap('.toggle-child')
  trace.push(await snapshot('Flow-slot-shown', 'flow'))
  await tap('.toggle-inner')
  trace.push(await snapshot('Flow-inner-hidden', 'flow'))
  await tap('.toggle-inner')
  trace.push(await snapshot('Flow-inner-shown', 'flow'))
  await tap('.toggle-host')
  trace.push(await snapshot('Flow-host-hidden', 'flow'))
  await tap('.toggle-host')
  trace.push(await snapshot('Flow-host-shown', 'flow'))
  runTool('automation_evaluate', [
    '--fn-source',
    'function(){ getCurrentPages()[getCurrentPages().length - 1].toMove(); return true }',
  ])
  await sleep(settleMs)
  trace.push(await snapshot('Move-initial', 'move'))
  await tap('.reverse')
  trace.push(await snapshot('Move-reversed', 'move'))
  await tap('.rotate')
  trace.push(await snapshot('Move-rotated', 'move'))
  console.log(JSON.stringify({
    oracle: 'wechat',
    frameworkProbe,
    trace,
  }, null, 2))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
