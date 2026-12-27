import { createApiHost } from '@tiny-devkit/api'
import type { ApiContext, ApiHost, SystemInfo } from '@tiny-devkit/api'
import { bootServiceEntry } from '@tiny-devkit/host-web'
import { createTinyArtifactLoader } from '../artifacts'
import { resolveSafeAreaCss } from './safe-area'
import {
  readThreadConfig,
  reportThreadError,
  tryReadThreadConfig,
} from './thread-config'
import type { TinyThreadConfig } from './thread-config'

function readSystemInfo(context: ApiContext): SystemInfo {
  const info = context.connection.callSync<SystemInfo>('api', 'system.info')
  if (!info || typeof info !== 'object') {
    throw new Error('the web host did not provide system info')
  }
  return info
}

function createHostExtensions(context: ApiContext, config: TinyThreadConfig): ApiHost {
  return {
    getDeviceInfo: () => {
      const info = readSystemInfo(context)
      return {
        brand: info.brand,
        model: info.model,
        system: info.system,
        platform: info.platform,
      }
    },
    getWindowInfo: () => {
      const info = readSystemInfo(context)
      return {
        pixelRatio: info.pixelRatio,
        screenWidth: info.screenWidth ?? info.windowWidth,
        screenHeight: info.screenHeight ?? info.windowHeight,
        windowWidth: info.windowWidth,
        windowHeight: info.windowHeight,
        statusBarHeight: info.statusBarHeight ?? 0,
        safeArea: info.safeArea,
        screenTop: 0,
      }
    },
    getAppBaseInfo: () => {
      const info = readSystemInfo(context)
      return {
        SDKVersion: info.SDKVersion,
        language: info.language,
        version: config.appBaseInfo.version,
        theme: config.appBaseInfo.theme,
        host: config.appBaseInfo.host,
        enableDebug: config.appBaseInfo.enableDebug,
      }
    },
    getMenuButtonBoundingClientRect: () => {
      if (config.menuButton) return { ...config.menuButton }
      const info = readSystemInfo(context)
      const windowWidth = info.windowWidth ?? 375
      const width = 87
      const height = 32
      const top = (info.statusBarHeight ?? 20) + 4
      const right = windowWidth - 10
      return {
        width,
        height,
        top,
        right,
        bottom: top + height,
        left: right - width,
      }
    },
    getPerformance: () => ({
      createObserver: () => ({
        observe() {},
        disconnect() {},
        connect() {},
      }),
      now: () => (typeof performance === 'undefined' ? Date.now() : performance.now()),
      mark() {},
      measure() {},
      clearMarks() {},
      clearMeasures() {},
      getEntries: () => [],
      getEntriesByName: () => [],
      getEntriesByType: () => [],
    }),
  }
}

async function main(): Promise<void> {
  const config = readThreadConfig()
  const loader = createTinyArtifactLoader(config.baseUrl)
  const manifest = await loader.loadManifest()
  // Templates rely on the WXS runtime that bootServiceThread installs, so they
  // stay lazy; styles are plain text and can fail fast here.
  const loadedStyles = await loader.loadStyles(manifest)
  const safeAreaInset = config.safeAreaInset
  const styles = safeAreaInset
    ? Object.fromEntries(Object.entries(loadedStyles).map(([stylePath, css]) => [
        stylePath,
        resolveSafeAreaCss(css, safeAreaInset),
      ]))
    : loadedStyles
  bootServiceEntry({
    manifest,
    initialPath: manifest.pages[0]?.path ?? '',
    apiHost: (context) => createApiHost(context, createHostExtensions(context, config)),
    // The API context receives app-root-normalized paths (the runtime resolves
    // relative WXSS/canvas references before asking the host for a URL).
    resolveAssetUrl: (assetPath) => loader.resolveArtifactUrl(assetPath),
    loadTemplates: () => loader.loadTemplates(manifest).catch((error: unknown) => {
      reportThreadError('service', config.programId, error)
      throw error
    }),
    loadStyle: (stylePath) => styles[stylePath] ?? '',
    loadArtifacts: () => loader.loadService(manifest).catch((error: unknown) => {
      reportThreadError('service', config.programId, error)
      throw error
    }),
    loadSubPackage: (root) => loader.loadSubPackage(root),
    apiCapabilities: config.apiCapabilities,
  })
}

void main().catch((error: unknown) => {
  reportThreadError('service', tryReadThreadConfig()?.programId ?? '', error)
})
