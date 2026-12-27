import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { compileMiniProgram } from '../../tools/cli/dist/index.js'
import { discoverTestApps } from '../../scripts/lib/devtool-apps.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const iosDir = path.resolve(scriptDir, '..')
const rootDir = path.resolve(iosDir, '..')
const generatedDir = path.join(iosDir, 'Generated')
const buildDir = path.join(iosDir, '.build')
const appsDir = path.join(generatedDir, 'apps')
const runtimeResourcesDir = path.join(iosDir, 'TinyKit/Sources/TinyKit/Resources/Runtime')
const packageDist = path.join(rootDir, 'hosts/ios/dist')
const webDist = path.join(packageDist, 'web')
const serviceDist = path.join(packageDist, 'service')

const APP_LABELS = {
  demo: 'Tiny Demo',
  mini: 'Mini Todo',
  todo: 'Taro Todos',
  'wechat-demo': 'WeChat Demo',
  echarts: 'ECharts Demo',
  vant: 'Vant Demo',
  weui: 'WeUI Demo',
}

const APP_DEFS = discoverTestApps().map((app) => {
  const label = APP_LABELS[app.id] ?? app.label ?? app.id
  return {
    id: app.id,
    source: app.sourceDir,
    label,
    title: app.title || label,
  }
})
const skylineDemoDir = path.join(rootDir, 'tests/skyline/view-demo')
if (fs.existsSync(path.join(skylineDemoDir, 'app.json'))) {
  APP_DEFS.unshift({
    id: 'skyline-demo',
    source: skylineDemoDir,
    label: 'Skyline Demo',
    title: 'Skyline Demo',
  })
}
const parityDemoDir = path.join(rootDir, 'tests/parity-demo')
if (fs.existsSync(path.join(parityDemoDir, 'app.json'))) {
  APP_DEFS.unshift({
    id: 'parity-demo',
    source: parityDemoDir,
    label: 'Parity Demo (Dual)',
    title: 'Tiny 双渲染对拍基准',
  })
}

// Skyline WeChat component-alignment demo: compile a Skyline copy of the
// official wechat-demo (the 10 pages used by the oracle parity checks) without
// touching the WebView fixture in `tests/apps/wechat-demo`.
const SKYLINE_WECHAT_PAGES = [
  'page/component/index',
  'packageComponent/pages/view/view/view',
  'packageComponent/pages/view/scroll-view/scroll-view',
  'packageComponent/pages/view/swiper/swiper',
  'packageComponent/pages/content/icon/icon',
  'packageComponent/pages/content/progress/progress',
  'packageComponent/pages/form/button/button',
  'packageComponent/pages/form/form/form',
  'packageComponent/pages/form/input/input',
  'packageComponent/pages/media/image/image',
]
const skylineWechatSource = path.join(rootDir, 'tests/apps/wechat-demo')
const skylineWechatSourceDir = path.join(buildDir, 'skyline-wechat-demo-src')
if (fs.existsSync(path.join(skylineWechatSource, 'app.json'))) {
  APP_DEFS.splice(1, 0, {
    id: 'skyline-wechat-demo',
    source: skylineWechatSourceDir,
    label: 'Skyline WeChat Demo',
    title: '微信官方组件 · Skyline 对齐',
  })
}

async function prepareSkylineWechatDemo() {
  await fsp.rm(skylineWechatSourceDir, { recursive: true, force: true })
  await fsp.cp(skylineWechatSource, skylineWechatSourceDir, { recursive: true })
  const appJsonPath = path.join(skylineWechatSourceDir, 'app.json')
  const appJson = JSON.parse(await fsp.readFile(appJsonPath, 'utf8'))
  appJson.pages = SKYLINE_WECHAT_PAGES
  delete appJson.subpackages
  delete appJson.tabBar
  delete appJson.appBar
  delete appJson.frameset
  delete appJson.workers
  delete appJson.preloadRule
  delete appJson.themeLocation
  delete appJson.glassEaselWebview
  appJson.renderer = 'skyline'
  appJson.componentFramework = 'glass-easel'
  appJson.lazyCodeLoading = 'requiredComponents'
  appJson.window = { ...(appJson.window ?? {}), navigationStyle: 'custom' }
  appJson.rendererOptions = {
    ...(appJson.rendererOptions ?? {}),
    skyline: {
      defaultDisplayBlock: true,
      defaultContentBox: false,
      tagNameStyleIsolation: 'isolated',
      disableABTest: true,
    },
  }
  await fsp.writeFile(appJsonPath, JSON.stringify(appJson, null, 2))
  for (const page of SKYLINE_WECHAT_PAGES) {
    const pageJsonPath = path.join(skylineWechatSourceDir, `${page}.json`)
    if (!fs.existsSync(pageJsonPath)) continue
    const pageJson = JSON.parse(await fsp.readFile(pageJsonPath, 'utf8'))
    pageJson.navigationStyle = 'custom'
    pageJson.componentFramework = 'glass-easel'
    delete pageJson.renderer
    await fsp.writeFile(pageJsonPath, JSON.stringify(pageJson, null, 2))
  }
}

const requiredBuilds = [
  'packages/manifest/dist/index.js',
  'packages/runtime/dist/index.js',
  'packages/api/dist/index.js',
  'packages/bridge/dist/index.js',
  'hosts/web/dist/index.js',
  'components/web/dist/index.js',
  'tools/cli/dist/index.js',
]

const requestedApps = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const skipCompile = process.argv.includes('--skip-compile')
const skipPackages = process.argv.includes('--skip-packages')
const apps = requestedApps.length > 0
  ? APP_DEFS.filter((app) => requestedApps.includes(app.id))
  : APP_DEFS

if (apps.length === 0) {
  console.error(`Unknown app id. Available: ${APP_DEFS.map((app) => app.id).join(', ')}`)
  process.exit(1)
}

for (const relativePath of requiredBuilds) {
  if (!fs.existsSync(path.join(rootDir, relativePath))) {
    console.error(
      `Missing ${relativePath}. Run "pnpm build:glass-easel" before building the iOS host.`,
    )
    process.exit(1)
  }
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    stdio: 'inherit',
  })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed`)
  }
}

async function buildHostCoreFfi() {
  console.log('Building UniFFI HostCore and XCFramework...')
  run('node', [path.join(iosDir, 'scripts/build-host-core-ffi.mjs')])
}

async function buildPackages() {
  console.log('Building @tiny/host-ios (service engine + WebView entries)...')
  run('pnpm', ['--filter', '@tiny/host-ios', 'build'])

  for (const file of [
    path.join(webDist, 'render.html'),
    path.join(serviceDist, 'service-engine.js'),
  ]) {
    if (!fs.existsSync(file)) {
      throw new Error(`Package build did not produce ${path.relative(rootDir, file)}`)
    }
  }
}

async function readStyles(manifest, compiledDir) {
  const styles = {}
  for (const style of manifest.styles ?? []) {
    for (const stylePath of [style.outputPath, style.lowPriorityPath, style.rawOutputPath]) {
      if (!stylePath || styles[stylePath] !== undefined) continue
      const file = path.join(compiledDir, stylePath)
      if (fs.existsSync(file)) styles[stylePath] = await fsp.readFile(file, 'utf8')
    }
  }
  return styles
}

async function copyAssets(manifest, compiledDir, appOutputDir) {
  const assetsRoot = path.join(appOutputDir, 'assets')
  for (const asset of manifest.assets ?? []) {
    const source = path.join(compiledDir, asset.path)
    if (!fs.existsSync(source)) continue
    const target = path.join(assetsRoot, asset.path)
    await fsp.mkdir(path.dirname(target), { recursive: true })
    await fsp.copyFile(source, target)
  }
}

async function buildApp(appDef) {
  const workDir = path.join(buildDir, appDef.id)
  const compiledDir = path.join(workDir, 'compiled')
  await fsp.mkdir(workDir, { recursive: true })

  if (!skipCompile || !fs.existsSync(path.join(compiledDir, 'manifest.json'))) {
    await compileMiniProgram({
      sourceDir: appDef.source,
      outputDir: compiledDir,
      clean: true,
      dev: true,
    })
  }

  const manifest = JSON.parse(
    await fsp.readFile(path.join(compiledDir, 'manifest.json'), 'utf8'),
  )
  const firstPage = manifest.pages.find((page) => page.bodyType !== 'component')?.path
    ?? manifest.pages[0]?.path
    ?? ''

  const templatesSource = await fsp.readFile(path.join(compiledDir, 'templates.js'), 'utf8')
  // JSCore has no native ESM loader. Use the compiler's eager bundle so shared
  // modules keep one instance; subpackages are already evaluated at boot.
  const serviceEntry = manifest.entries.serviceBundle ?? manifest.entries.service
  const serviceSource = await fsp.readFile(path.join(compiledDir, serviceEntry), 'utf8')
  const subPackageSources = {}
  const styles = await readStyles(manifest, compiledDir)

  const appOutputDir = path.join(appsDir, appDef.id)
  await fsp.mkdir(appOutputDir, { recursive: true })

  const appData = {
    appId: appDef.id,
    label: appDef.label,
    manifest,
    templatesSource,
    serviceSource,
    subPackageSources,
    styles,
    assetsBase: `tinyapp://app/apps/${appDef.id}/assets/`,
  }
  await fsp.writeFile(
    path.join(appOutputDir, 'app-data.json'),
    JSON.stringify(appData),
  )

  await copyAssets(manifest, compiledDir, appOutputDir)
  // The render WebView evaluates component templates itself, so it needs the
  // same compiled template bundle the service evaluates from app-data.json.
  await fsp.mkdir(path.join(appOutputDir, 'assets'), { recursive: true })
  await fsp.copyFile(
    path.join(compiledDir, 'templates.js'),
    path.join(appOutputDir, 'assets', 'templates.js'),
  )

  const meta = {
    id: appDef.id,
    label: appDef.label,
    title: appDef.title,
    pages: manifest.pages.length,
    firstPage,
    manifest,
  }
  await fsp.writeFile(
    path.join(appOutputDir, 'meta.json'),
    JSON.stringify(meta),
  )

  const appDataBytes = fs.statSync(path.join(appOutputDir, 'app-data.json')).size
  console.log(
    `  ${appDef.id.padEnd(6)} ${String(manifest.pages.length).padStart(3)} pages  ` +
    `app-data ${(appDataBytes / 1024 / 1024).toFixed(2)} MB`,
  )
  return {
    id: appDef.id,
    label: appDef.label,
    title: appDef.title,
    pages: manifest.pages.length,
    firstPage,
  }
}

function newestMtimeIn(dirOrFile) {
  if (!fs.existsSync(dirOrFile)) return 0
  const stat = fs.statSync(dirOrFile)
  if (!stat.isDirectory()) return stat.mtimeMs
  let newest = stat.mtimeMs
  for (const entry of fs.readdirSync(dirOrFile, { withFileTypes: true })) {
    const child = newestMtimeIn(path.join(dirOrFile, entry.name))
    if (child > newest) newest = child
  }
  return newest
}

async function ensureFlutterFrameworks() {
  const markers = ['Debug', 'Release'].map((mode) => path.join(iosDir, `Vendor/Flutter/${mode}/App.xcframework`))
  const newestSource = Math.max(
    newestMtimeIn(path.join(rootDir, 'sdks/flutter/skyline_flutter/lib')),
    newestMtimeIn(path.join(rootDir, 'sdks/flutter/skyline_flutter/pubspec.yaml')),
  )
  const stale = markers.some((marker) => !fs.existsSync(marker) || newestSource > fs.statSync(marker).mtimeMs)
  if (!stale) return
  console.log('Building Flutter xcframeworks for the iOS Skyline renderer...')
  run('node', [path.join(iosDir, 'scripts/build-flutter-framework.mjs')])
}

console.log('Assembling iOS host artifacts...')
if (!skipPackages) {
  await buildPackages()
  await buildHostCoreFfi()
} else {
  console.log('  reusing package dist outputs')
}

await ensureFlutterFrameworks()

await fsp.rm(generatedDir, { recursive: true, force: true })
await fsp.mkdir(appsDir, { recursive: true })
await fsp.mkdir(runtimeResourcesDir, { recursive: true })

await fsp.rm(path.join(runtimeResourcesDir, 'www'), { recursive: true, force: true })
await fsp.rm(path.join(runtimeResourcesDir, 'service-engine.js'), { force: true })
await fsp.cp(webDist, path.join(runtimeResourcesDir, 'www'), { recursive: true })
await fsp.copyFile(
  path.join(serviceDist, 'service-engine.js'),
  path.join(runtimeResourcesDir, 'service-engine.js'),
)
console.log('  web dist + service engine copied to TinyKit resources')

if (apps.some((app) => app.id === 'skyline-wechat-demo')) {
  console.log('Preparing Skyline WeChat demo sources...')
  await prepareSkylineWechatDemo()
}

const registry = []
for (const appDef of apps) {
  registry.push(await buildApp(appDef))
}

await fsp.writeFile(
  path.join(generatedDir, 'apps.json'),
  JSON.stringify({ apps: registry }),
)

console.log(`\nWrote ${path.relative(rootDir, generatedDir)}`)
console.log(`Wrote ${path.relative(rootDir, runtimeResourcesDir)}`)
console.log(`  apps: ${registry.map((app) => app.id).join(', ')}`)
console.log('Done. Open ios/TinyHost.xcodeproj or run "pnpm ios:sim".')
