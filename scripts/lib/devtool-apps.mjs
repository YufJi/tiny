import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export const devtoolStaticRoot = path.join(rootDir, 'apps/devtool/static')
export const devtoolRuntimeRoot = path.join(devtoolStaticRoot, 'runtime')
export const devtoolAppsRoot = path.join(devtoolRuntimeRoot, 'apps')
export const devtoolRegistryPath = path.join(devtoolRuntimeRoot, 'apps.json')

/** Fixture roots scanned in order; ids must stay unique across them. */
export const FIXTURE_ROOTS = ['tests/apps', 'tests/e2e']
// Keep the fixtures that the acceptance gate exercises first; any new fixture
// is appended alphabetically without touching this list.
const preferredOrder = ['demo', 'mini', 'todo', 'wechat-demo', 'echarts']

/** `<root>/apps` holds one `<id>/generated` tree per compiled fixture. */
export function appsRootFor(outputRoot) {
  return path.join(outputRoot, 'apps')
}

/** `<root>/apps.json` is the registry both the debugger and the test host read. */
export function registryPathFor(outputRoot) {
  return path.join(outputRoot, 'apps.json')
}

/**
 * Discover every mini-program fixture under the fixture roots (`tests/apps` and
 * `tests/e2e`).
 *
 * The devtool serves `/runtime/apps/<id>/generated` and advertises the same
 * list through `/runtime/apps.json`, so adding a fixture directory only
 * requires restarting `pnpm dev:devtool` or re-running `pnpm compile:devtool:all`.
 */
export function discoverTestApps() {
  const apps = []
  const seen = new Map()
  for (const root of FIXTURE_ROOTS) {
    const rootDirPath = path.join(rootDir, root)
    if (!fs.existsSync(rootDirPath)) continue
    for (const entry of fs.readdirSync(rootDirPath, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const previous = seen.get(entry.name)
      if (previous) {
        throw new Error(
          `fixture id "${entry.name}" exists in both ${previous} and ${root}; ids must be unique`,
        )
      }
      seen.set(entry.name, root)
      const sourceDir = path.join(rootDirPath, entry.name)
      const configPath = resolveAppConfigPath(sourceDir)
      if (!fs.existsSync(configPath)) continue

      let config
      try {
        config = JSON.parse(fs.readFileSync(configPath, 'utf8'))
      } catch (error) {
        throw new Error(
          `Failed to parse ${path.relative(rootDir, configPath)}: ` +
            (error instanceof Error ? error.message : String(error)),
        )
      }

      const pages = Array.isArray(config.pages)
        ? config.pages.filter((page) => typeof page === 'string' && page.length > 0)
        : []
      if (pages.length === 0) {
        throw new Error(`${path.relative(rootDir, configPath)} must declare at least one page`)
      }

      const subPackages = Array.isArray(config.subPackages)
        ? config.subPackages
        : Array.isArray(config.subpackages) ? config.subpackages : []
      const subPackagePages = subPackages.reduce(
        (count, subPackage) => count + (Array.isArray(subPackage?.pages) ? subPackage.pages.length : 0),
        0,
      )

      const outputDir = path.join(devtoolAppsRoot, entry.name, 'generated')
      apps.push({
        id: entry.name,
        label: `${root}/${entry.name}`,
        title: typeof config.window?.navigationBarTitleText === 'string'
          ? config.window.navigationBarTitleText
          : '',
        pages: pages.length + subPackagePages,
        firstPage: pages[0],
        sourceDir,
        outputDir,
        source: relativeToRoot(sourceDir),
        output: relativeToRoot(outputDir),
      })
    }
  }
  return apps.sort(compareApps)
}

export function toRegistryEntry(app) {
  return {
    id: app.id,
    label: app.label,
    title: app.title,
    pages: app.pages,
    firstPage: app.firstPage,
  }
}

export function writeAppsRegistry(outputRoot, apps) {
  const registryPath = registryPathFor(outputRoot)
  fs.mkdirSync(path.dirname(registryPath), { recursive: true })
  const payload = {
    schemaVersion: 1,
    apps: apps.map(toRegistryEntry),
  }
  fs.writeFileSync(registryPath, `${JSON.stringify(payload, null, 2)}\n`)
  return registryPath
}

export function writeDevtoolAppsRegistry(apps) {
  return writeAppsRegistry(devtoolRuntimeRoot, apps)
}

function resolveAppConfigPath(sourceDir) {
  const tinyConfigPath = path.join(sourceDir, 'tiny.config.json')
  if (!fs.existsSync(tinyConfigPath)) return path.join(sourceDir, 'app.json')
  try {
    const config = JSON.parse(fs.readFileSync(tinyConfigPath, 'utf8'))
    const appConfig = config?.compatibility?.files?.appConfig
    if (typeof appConfig === 'string' && appConfig.trim().length > 0) {
      return path.resolve(sourceDir, appConfig.trim())
    }
  } catch (error) {
    throw new Error(
      `Failed to parse ${path.relative(rootDir, tinyConfigPath)}: ` +
        (error instanceof Error ? error.message : String(error)),
    )
  }
  return path.join(sourceDir, 'app.json')
}

function relativeToRoot(target) {
  return path.relative(rootDir, target).split(path.sep).join('/')
}

function compareApps(left, right) {
  const leftIndex = preferredOrder.indexOf(left.id)
  const rightIndex = preferredOrder.indexOf(right.id)
  if (leftIndex !== rightIndex) {
    if (leftIndex === -1) return 1
    if (rightIndex === -1) return -1
    return leftIndex - rightIndex
  }
  return left.id.localeCompare(right.id)
}
