import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const demoDir = path.join(rootDir, 'tests/parity-demo')
const require = createRequire(import.meta.url)

const errors = []
function fail(message) {
  errors.push(message)
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    fail(`${path.relative(rootDir, file)}: cannot parse JSON (${error instanceof Error ? error.message : String(error)})`)
    return null
  }
}

const appJson = readJson(path.join(demoDir, 'app.json'))
const projectJson = readJson(path.join(demoDir, 'project.config.json'))
const { CASE_GROUPS } = require(path.join(demoDir, 'common/cases.js'))

if (appJson) {
  if (appJson.lazyCodeLoading !== 'requiredComponents') fail('app.json: lazyCodeLoading must be "requiredComponents"')
  if (appJson.style !== 'v2') fail('app.json: style must be "v2"')
  if (appJson.componentFramework !== 'glass-easel') fail('app.json: componentFramework must be "glass-easel"')
  if (appJson.glassEaselWebview !== true) fail('app.json: glassEaselWebview must be true')
  if (appJson.renderer !== 'webview') fail('app.json: root renderer must be "webview"')
  if (!appJson.rendererOptions?.skyline) fail('app.json: missing rendererOptions.skyline')
}

if (projectJson) {
  if (projectJson.libVersion !== '3.17.5') fail(`project.config.json: libVersion must be "3.17.5" (got ${projectJson.libVersion})`)
  if (projectJson.setting?.useGlassEaselForWxml !== true) fail('project.config.json: setting.useGlassEaselForWxml must be true')
  if (projectJson.setting?.skylineRenderEnable !== true) fail('project.config.json: setting.skylineRenderEnable must be true')
}

const pagesSet = new Set(Array.isArray(appJson?.pages) ? appJson.pages : [])
const coveredTags = new Set()
let caseCount = 0

for (const group of CASE_GROUPS) {
  for (const item of group.items) {
    caseCount += 1
    for (const tag of item.tags) coveredTags.add(tag)

    const caseJsonPath = path.join(demoDir, `components/cases/${item.id}/index.json`)
    if (!fs.existsSync(caseJsonPath)) {
      fail(`missing case component: components/cases/${item.id}/index.json`)
    } else {
      const caseJson = readJson(caseJsonPath)
      if (caseJson?.styleIsolation !== 'isolated') {
        fail(`components/cases/${item.id}/index.json: styleIsolation must be "isolated"`)
      }
    }

    for (const renderer of ['webview', 'skyline']) {
      const pageRoute = `pages/${renderer}/${item.id}/index`
      if (!pagesSet.has(pageRoute)) fail(`app.json: missing page "${pageRoute}"`)
      const pageJsonPath = path.join(demoDir, `${pageRoute}.json`)
      if (!fs.existsSync(pageJsonPath)) {
        fail(`missing shell page: ${pageRoute}.json`)
      } else {
        const pageJson = readJson(pageJsonPath)
        if (pageJson?.renderer !== renderer) {
          fail(`${pageRoute}.json: renderer must be "${renderer}" (got ${JSON.stringify(pageJson?.renderer)})`)
        }
        if (renderer === 'skyline') {
          if (pageJson?.navigationStyle !== 'custom') fail(`${pageRoute}.json: navigationStyle must be "custom"`)
          if (pageJson?.disableScroll !== true) fail(`${pageRoute}.json: disableScroll must be true`)
        }
      }
    }
  }
}

// Verify coverage against packages/manifest/src/builtin.ts
const builtinSrc = fs.readFileSync(path.join(rootDir, 'packages/manifest/src/builtin.ts'), 'utf8')
const expectedTags = Array.from(builtinSrc.matchAll(/'([a-z0-9-]+)'/g), (m) => m[1])
const missingTags = expectedTags.filter((tag) => !coveredTags.has(tag))
if (missingTags.length > 0) {
  fail(`missing BUILTIN_COMPONENT_TAGS coverage: ${missingTags.join(', ')}`)
}

if (errors.length > 0) {
  console.error(`✗ Parity demo check failed (${errors.length} issue(s)):`)
  for (const error of errors) console.error(`  - ${error}`)
  process.exitCode = 1
} else {
  console.log(
    `✓ tests/parity-demo verified: ${caseCount} cases (${caseCount * 2} dual-renderer pages), ` +
      `${coveredTags.size}/${expectedTags.length} WebView built-in tags covered`,
  )
}
