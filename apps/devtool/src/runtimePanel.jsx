import React, { PureComponent } from 'react';
import { connect } from 'react-redux';
import { DevtoolRuntimeClient } from './runtimeClient';
import { launchExitState, mergeSavedPageStack } from './pageStackState';
import './runtimePanel.css';
import {
  APPS_REGISTRY_URL,
  MAX_LIVE_APPS,
  MAX_PAGE_STACK,
} from './config';
import {
  DEFAULT_PREVIEW_DEVICE_ID,
  PREVIEW_DEVICES,
  resolvePreviewDevice,
  previewContentHeight,
  previewKeyboardHeight,
  previewMenuButtonRect,
  previewSystemInfo,
} from '@tiny-devkit/devtool-simulator';
import {
  fetchJson,
  generatedBaseFor,
  normalizeApps,
  resolveNavigationConfig,
  resolveTabBarPage,
} from './appRegistry';
import DebugPanel from './components/DebugPanel';
import DevtoolToolbar from './components/DevtoolToolbar';
import PreviewStage from './components/PreviewStage';

const EMPTY_RUNTIME_STATE = {
  status: 'idle',
  currentPage: '',
  pageStack: [],
  pages: [],
  lifecycle: [],
  tabBar: null,
  diagnostics: [],
  tree: null,
  error: '',
};

const STACK_KEY_PREFIX = 'tiny.devtool.stack.'
const DEVICE_KEY = 'tiny.devtool.device'
const ORIENTATION_KEY = 'tiny.devtool.orientation'

function readSavedStack(appId) {
  try {
    const value = window.sessionStorage.getItem(`${STACK_KEY_PREFIX}${appId}`)
    const parsed = value ? JSON.parse(value) : null
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((entry) => (typeof entry === 'string'
        ? { path: entry, query: {} }
        : entry && typeof entry === 'object' && typeof entry.path === 'string'
          ? {
              path: entry.path,
              query: entry.query && typeof entry.query === 'object' && !Array.isArray(entry.query)
                ? entry.query
                : {},
              ...(typeof entry.pageId === 'string' ? { pageId: entry.pageId } : {}),
              ...(entry.data && typeof entry.data === 'object' && !Array.isArray(entry.data)
                ? { data: entry.data }
                : {}),
              ...(Object.prototype.hasOwnProperty.call(entry, 'savedExitState')
                ? { savedExitState: entry.savedExitState }
                : {}),
              ...(Object.prototype.hasOwnProperty.call(entry, 'exitState')
                ? { exitState: entry.exitState }
                : {}),
            }
          : null))
      .filter(Boolean)
  } catch {
    return []
  }
}

function writeSavedStack(appId, entries) {
  try {
    window.sessionStorage.setItem(`${STACK_KEY_PREFIX}${appId}`, JSON.stringify(entries))
  } catch {
    // sessionStorage can be unavailable in privacy modes; the debugger should
    // still run without page-stack restore.
  }
}

function clearSavedStack(appId) {
  try {
    window.sessionStorage.removeItem(`${STACK_KEY_PREFIX}${appId}`)
  } catch {
    // Ignore storage failures.
  }
}

function readDeviceId(search) {
  const requested = new URLSearchParams(search).get('device')
  if (requested && PREVIEW_DEVICES.some((device) => device.id === requested)) return requested
  try {
    const stored = window.localStorage.getItem(DEVICE_KEY)
    if (stored && PREVIEW_DEVICES.some((device) => device.id === stored)) return stored
  } catch {
    // Storage is optional.
  }
  return DEFAULT_PREVIEW_DEVICE_ID
}

function readSingleApp(search) {
  return new URLSearchParams(search).get('single') === '1';
}

function writeDeviceId(deviceId) {
  try {
    window.localStorage.setItem(DEVICE_KEY, deviceId)
  } catch {
    // Storage is optional.
  }
}

function readOrientation(search) {
  const requested = new URLSearchParams(search).get('orientation')
  if (requested === 'landscape' || requested === 'portrait') return requested
  try {
    const stored = window.localStorage.getItem(ORIENTATION_KEY)
    if (stored === 'landscape' || stored === 'portrait') return stored
  } catch {
    // Storage is optional.
  }
  return 'portrait'
}

function writeOrientation(orientation) {
  try {
    window.localStorage.setItem(ORIENTATION_KEY, orientation)
  } catch {
    // Storage is optional.
  }
}

function applyNavigationOverride(navigation, override) {
  if (!override) return navigation;
  return {
    ...navigation,
    ...override,
    custom: navigation.custom,
  };
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

// Controller: owns the app registry and a small LRU pool of live mini programs.
class RuntimePanel extends PureComponent {
  constructor(props) {
    super(props);
    this.surfaceHostRef = React.createRef();
    this.sessions = new Map();
    this.manifestPromises = new Map();
    this.appRegistry = [];
    this.activeAppId = '';
    this.opening = false;
    this.switchingDevice = false;
    this.singleApp = readSingleApp(window.location.search);
    this.maxPageStack = MAX_PAGE_STACK;
    this.maxLiveApps = MAX_LIVE_APPS;
    this.orientation = readOrientation(window.location.search);
    this.deviceProfile = resolvePreviewDevice(
      readDeviceId(window.location.search),
      this.orientation,
    );
    this.state = {
      apps: [],
      loading: true,
      registryError: '',
      launcherError: '',
      actionError: '',
      shareSheetOpen: false,
      shareResult: null,
      activeAppId: '',
      launchingAppId: '',
      sessions: [],
      activeTab: 'console',
      navPath: '',
      manifestPath: '',
      maxLiveApps: MAX_LIVE_APPS,
      maxPageStack: MAX_PAGE_STACK,
      deviceId: this.deviceProfile.id,
      orientation: this.orientation,
      keyboard: null,
    };
  }

  get activeSession() {
    return this.activeAppId ? this.sessions.get(this.activeAppId) ?? null : null;
  }

  async componentDidMount() {
    try {
      const apps = normalizeApps(await fetchJson(APPS_REGISTRY_URL));
      if (apps.length === 0) {
        throw new Error(`no test apps are registered in ${APPS_REGISTRY_URL}`);
      }
      this.appRegistry = apps;
      const params = new URLSearchParams(window.location.search);
      const maxPageStack = positiveInteger(params.get('maxPageStack'), MAX_PAGE_STACK);
      this.maxPageStack = maxPageStack;
      this.setState({
        apps,
        loading: false,
        registryError: '',
        maxPageStack,
      });
      this.exposeManager();
      window.__tinyDevtool = null;

      const requestedAppId = params.get('app')
        || (this.singleApp && apps[0] ? apps[0].id : '');
      if (requestedAppId) {
        const requestedApp = apps.find((app) => app.id === requestedAppId);
        if (!requestedApp) {
          this.setState({ launcherError: `Unknown test app: ${requestedAppId}` });
          this.clearUrl();
          return;
        }
        const path = params.get('path') || undefined;
        const restore = params.get('restore') === '1';
        await this.openApp(requestedApp.id, {
          initialPath: path,
          updateUrl: false,
          restore: restore && !path,
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setState({ loading: false, registryError: message });
      console.error('[devtool] failed to load the app registry', error);
    }
  }

  componentDidUpdate(prevProps) {
    const session = this.activeSession;
    if (!session) return;
    const runtime = this.props.runtime;
    const page = runtime.currentPage;
    const tabBarVisible = Boolean(runtime.tabBar?.visible);
    const tabBarChanged = tabBarVisible !== Boolean(prevProps.runtime.tabBar?.visible);
    if (!page) return;
    if (page === prevProps.runtime.currentPage && !tabBarChanged) return;
    this.syncSessionLayout(session, runtime);
    if (this.state.navPath !== page || this.state.manifestPath !== page) {
      this.setState({ navPath: page, manifestPath: page });
    }
  }

  componentWillUnmount() {
    for (const session of this.sessions.values()) {
      session.unsubscribe?.();
      session.client.terminate().catch(() => {});
      session.surface.remove();
    }
    this.sessions.clear();
    window.__tinyDevtool = null;
    window.__tinyDevtoolApps = null;
  }

  exposeManager() {
    window.__tinyDevtoolApps = {
      getApps: () => this.state.apps,
      getActiveAppId: () => this.activeAppId || null,
      getActiveClient: () => this.activeSession?.client ?? null,
      getSessions: () => this.sessionSummaries(),
      getMaxLiveApps: () => this.state.maxLiveApps,
      getMaxPageStack: () => this.state.maxPageStack,
      getDeviceId: () => this.deviceProfile.id,
      selectDevice: (deviceId) => this.selectDevice(deviceId),
      getOrientation: () => this.orientation,
      rotateDevice: () => this.rotateDevice(),
      tapStatusBar: () => this.tapStatusBar(),
      getKeyboardState: () => this.state.keyboard,
      openApp: (appId, options) => this.openApp(appId, options),
      background: () => this.backgroundToLauncher(),
      closeApp: (appId) => this.closeApp(appId),
      reloadActiveApp: () => this.reloadActiveApp(),
      refreshCurrentApp: () => this.refreshCurrentApp(),
    };
  }

  openShareSheet = () => {
    this.setState({ shareSheetOpen: true, shareResult: null });
  };

  closeShareSheet = () => {
    this.setState({ shareSheetOpen: false, shareResult: null });
  };

  shareActivePage = async (type) => {
    const session = this.activeSession;
    if (!session) return;
    try {
      const result = await session.client.share(type);
      this.setState({ shareResult: result ?? { handled: false } });
    } catch (error) {
      this.setState({
        actionError: error instanceof Error ? error.message : String(error),
        shareSheetOpen: false,
      });
    }
  };

  run(action) {
    return Promise.resolve()
      .then(action)
      .catch((error) => console.error('[devtool-runtime]', error));
  }

  sessionSummaries() {
    return [...this.sessions.values()].map((session) => {
      const state = session.client.getState();
      return {
        appId: session.appId,
        status: state.status,
        currentPage: state.currentPage,
        lastUsed: session.lastUsed,
        active: session.appId === this.activeAppId,
      };
    });
  }

  syncSessionList() {
    this.setState({ sessions: this.sessionSummaries() });
  }

  onSessionState(session, state) {
    session.state = state;
    if (state.status === 'running' && state.pageStack.length > 0) {
      const pageById = new Map(state.pages.map((page) => [page.pageId, page]))
      const entries = state.pageStack
        .map((pageId) => pageById.get(pageId))
        .filter(Boolean)
        .map((page) => ({ pageId: page.pageId, path: page.path, query: page.query ?? {} }))
      if (entries.length > 0) {
        writeSavedStack(
          session.appId,
          mergeSavedPageStack(entries, readSavedStack(session.appId)),
        )
      }
    }
    const previousPage = session.lastCurrentPage;
    const previousDepth = session.lastPageDepth ?? 0;
    if (state.currentPage && state.currentPage !== previousPage && previousPage) {
      const transition = state.pageStack.length > previousDepth
        ? 'forward'
        : state.pageStack.length < previousDepth ? 'back' : 'replace';
      if (session.surface) session.surface.dataset.transition = transition;
    }
    session.lastCurrentPage = state.currentPage;
    session.lastPageDepth = state.pageStack.length;
    if (this.activeAppId === session.appId) {
      this.props.setRuntimeState(state);
    }
    if (session.reloadPending && this.activeAppId === session.appId && state.status === 'running') {
      session.reloadPending = false;
      this.syncSessionLayout(session, state, true);
    }
    const signature = [
      state.status,
      state.currentPage,
      state.pageStack.length,
      state.tabBar?.visible ? '1' : '0',
      state.error ?? '',
    ].join('|');
    if (session.signature !== signature) {
      session.signature = signature;
      this.syncSessionList();
    }
  }

  syncSessionLayout(session, state, force = false) {
    if (state.status !== 'running' || !state.currentPage) return;
    const navigation = resolveNavigationConfig(
      session.manifest,
      state.currentPage,
      session.app.title || '',
    );
    const height = previewContentHeight({
      customNavigation: navigation.custom,
      tabBarVisible: Boolean(state.tabBar?.visible),
      tabBarPosition: state.tabBar?.position,
    }, this.deviceProfile);
    if (force || height !== session.lastContentHeight) {
      session.lastContentHeight = height;
      this.run(() => session.client.resize(this.deviceProfile.screenWidth, height));
    }
  }

  async loadManifest(app) {
    if (!this.manifestPromises.has(app.id)) {
      const url = `${generatedBaseFor(app.id)}/manifest.json`;
      this.manifestPromises.set(app.id, fetchJson(url));
    }
    return this.manifestPromises.get(app.id);
  }

  initialContentHeight(app, manifest, initialPath) {
    const navigation = resolveNavigationConfig(manifest, initialPath, app.title || '');
    return previewContentHeight({
      customNavigation: navigation.custom,
      tabBarVisible: resolveTabBarPage(manifest, initialPath),
    }, this.deviceProfile);
  }

  createSurface(appId) {
    const surface = document.createElement('div');
    surface.className = 'td-app-surface';
    surface.dataset.appId = appId;
    surface.dataset.state = 'hidden';
    this.surfaceHostRef.current?.appendChild(surface);
    return surface;
  }

  updateSurfaces() {
    for (const [appId, session] of this.sessions) {
      const visible = appId === this.activeAppId;
      session.surface.dataset.state = visible ? 'active' : 'hidden';
      session.surface.style.visibility = visible ? 'visible' : 'hidden';
      session.surface.style.pointerEvents = visible ? 'auto' : 'none';
      session.surface.style.zIndex = visible ? '1' : '0';
    }
  }

  async openApp(appId, options = {}) {
    if (this.opening) return;
    const app = this.appRegistry.find((candidate) => candidate.id === appId);
    if (!app) {
      this.setState({ launcherError: `Unknown test app: ${appId}` });
      return;
    }
    if (this.activeAppId === appId) return;
    this.opening = true;
    const existing = this.sessions.get(appId);
    try {
      if (existing) {
        if (this.activeAppId) await this.backgroundActive({ toLauncher: false });
        await this.activateSession(existing);
        return;
      }

      if (this.activeAppId) await this.backgroundActive({ toLauncher: false });
      while (this.sessions.size >= this.state.maxLiveApps) {
        const victim = this.leastRecentlyUsedSession();
        if (!victim) break;
        await this.closeSession(victim);
      }

      this.setState({ launchingAppId: appId, launcherError: '', actionError: '' });
      const manifest = await this.loadManifest(app);
      const savedStack = options.restore ? readSavedStack(app.id) : [];
      const firstPage = Array.isArray(manifest.pages) ? manifest.pages[0]?.path : null;
      if (!firstPage) throw new Error(`${app.label} has no pages in its manifest`);
      const requestedPath = options.initialPath;
      const initialPath = requestedPath && manifest.pages.some((page) => page.path === requestedPath)
        ? requestedPath
        : firstPage;
      const contentHeight = this.initialContentHeight(app, manifest, initialPath);
      const surface = this.createSurface(app.id);
      const client = new DevtoolRuntimeClient({
        appId: app.id,
        generatedBase: generatedBaseFor(app.id),
        initialPath,
        container: surface,
        systemInfo: previewSystemInfo(contentHeight, this.deviceProfile),
        menuButton: previewMenuButtonRect(this.deviceProfile),
        maxPageStack: this.maxPageStack,
        onHostRequest: (method, payload, context) => (
          this.handleHostRequest(app.id, method, payload, context)
        ),
        ...(savedStack[0]
          ? { initialExitState: launchExitState(savedStack[0]) }
          : {}),
      });
      const session = {
        appId: app.id,
        app,
        manifest,
        client,
        surface,
        initialPath,
        lastUsed: Date.now(),
        lastContentHeight: contentHeight,
        backgrounded: false,
        reloadPending: false,
        state: client.getState(),
        signature: '',
        unsubscribe: null,
      };
      session.unsubscribe = client.subscribe((state) => this.onSessionState(session, state));
      this.sessions.set(app.id, session);
      this.syncSessionList();
      await client.launch();
      if (options.restore) await this.restorePageStack(session, manifest, initialPath, savedStack);
      await this.activateSession(session);
      if (options.updateUrl !== false) this.updateUrl(session);
      this.setState({ launchingAppId: '' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failed = this.sessions.get(appId);
      if (failed) await this.closeSession(failed);
      this.setState({ launchingAppId: '', launcherError: message });
      if (!this.activeAppId) this.clearUrl();
      console.error('[devtool] failed to launch app', appId, error);
    } finally {
      this.opening = false;
    }
  }

  leastRecentlyUsedSession() {
    return [...this.sessions.values()]
      .filter((session) => session.appId !== this.activeAppId)
      .sort((a, b) => a.lastUsed - b.lastUsed)[0];
  }

  async activateSession(session) {
    if (!this.sessions.has(session.appId)) return;
    const wasBackgrounded = session.backgrounded;
    this.activeAppId = session.appId;
    session.backgrounded = false;
    session.lastUsed = Date.now();
    this.updateSurfaces();
    window.__tinyDevtool = session.client;
    const state = session.client.getState();
    this.props.setRuntimeState(state);
    this.setState({
      activeAppId: session.appId,
      launchingAppId: '',
      launcherError: '',
      actionError: '',
      activeTab: 'console',
      navPath: state.currentPage || session.initialPath,
      manifestPath: state.currentPage || session.initialPath,
    });
    this.updateUrl(session);
    if (wasBackgrounded) {
      await session.client.foreground();
    }
    this.syncSessionList();
    this.syncSessionLayout(session, session.client.getState());
  }

  async backgroundActive({ toLauncher = true } = {}) {
    const session = this.activeSession;
    this.clearKeyboard();
    this.activeAppId = '';
    if (!session) {
      if (toLauncher) this.clearUrl();
      return;
    }
    session.backgrounded = true;
    session.lastUsed = Date.now();
    try {
      await session.client.background();
    } catch (error) {
      console.error('[devtool] failed to background app', error);
    }
    session.surface.dataset.state = 'hidden';
    session.surface.style.visibility = 'hidden';
    session.surface.style.pointerEvents = 'none';
    session.surface.style.zIndex = '0';
    this.props.setRuntimeState(EMPTY_RUNTIME_STATE);
    this.setState({
      activeAppId: '',
      launchingAppId: '',
      actionError: '',
      navPath: '',
      manifestPath: '',
      activeTab: 'console',
    });
    window.__tinyDevtool = null;
    if (toLauncher) this.clearUrl();
    this.syncSessionList();
  }

  async backgroundToLauncher() {
    await this.backgroundActive({ toLauncher: true });
  }

  async restorePageStack(session, manifest, initialPath, saved) {
    if (saved.length === 0 || saved[0].path !== initialPath) return;
    const initialPageId = session.client.getState().pageStack.at(-1);
    if (
      initialPageId
      && (saved[0].data || 'savedExitState' in saved[0] || 'exitState' in saved[0])
    ) {
      await session.client.restorePageState({
        ...saved[0],
        pageId: initialPageId,
      });
    }
    for (const entry of saved.slice(1)) {
      if (!manifest.pages.some((page) => page.path === entry.path)) break;
      const query = new URLSearchParams(entry.query ?? {}).toString();
      try {
        const pageId = await session.client.navigate(`/${entry.path}${query ? `?${query}` : ''}`);
        if (pageId && (entry.data || 'savedExitState' in entry || 'exitState' in entry)) {
          await session.client.restorePageState({
            ...entry,
            pageId,
          });
        }
      } catch {
        break;
      }
    }
    const restored = await session.client.snapshotPageState();
    if (restored.length > 0) writeSavedStack(session.appId, restored);
  }

  async closeSession(session, { preserveSavedStack = false } = {}) {
    if (!this.sessions.has(session.appId)) return;
    if (this.state.keyboard?.appId === session.appId) this.clearKeyboard();
    if (!preserveSavedStack) clearSavedStack(session.appId);
    this.sessions.delete(session.appId);
    session.unsubscribe?.();
    if (this.activeAppId === session.appId) {
      this.activeAppId = '';
      window.__tinyDevtool = null;
      this.props.setRuntimeState(EMPTY_RUNTIME_STATE);
      this.setState({
        activeAppId: '',
        launchingAppId: '',
        actionError: '',
        navPath: '',
        manifestPath: '',
        activeTab: 'console',
      });
      this.clearUrl();
    }
    try {
      await session.client.terminate();
    } catch {
      // The app may have failed before its threads were ready.
    }
    session.surface.remove();
    this.syncSessionList();
  }

  async closeApp(appId) {
    const session = this.sessions.get(appId);
    if (session) await this.closeSession(session);
  }

  async refreshCurrentApp() {
    while (this.opening) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    try {
      const apps = normalizeApps(await fetchJson(APPS_REGISTRY_URL));
      if (apps.length > 0) {
        this.appRegistry = apps;
        this.setState({ apps });
      }
    } catch (error) {
      console.error('[devtool] failed to refresh the app registry', error);
    }
    const activeSession = this.activeSession;
    const app = activeSession
      ? this.appRegistry.find((candidate) => candidate.id === activeSession.appId)
      : this.appRegistry[0];
    if (!app) return;
    this.manifestPromises.delete(app.id);
    if (activeSession) {
      const manifest = await this.loadManifest(app);
      if (Array.isArray(manifest.pages) && manifest.pages.length > 0) {
        activeSession.manifest = manifest;
        activeSession.app = app;
      }
      await this.reloadActiveApp();
      return;
    }
    await this.openApp(app.id);
  }

  async closeActiveApp() {
    const session = this.activeSession;
    if (session) await this.closeSession(session);
  }

  async selectDevice(deviceId) {
    await this.applyViewport(
      resolvePreviewDevice(deviceId, this.orientation),
      this.orientation,
    );
  }

  async rotateDevice() {
    const orientation = this.orientation === 'portrait' ? 'landscape' : 'portrait';
    await this.applyViewport(
      resolvePreviewDevice(this.deviceProfile.id, orientation),
      orientation,
    );
  }

  async applyViewport(nextDevice, orientation) {
    if (
      this.switchingDevice
      || (nextDevice.id === this.deviceProfile.id && orientation === this.orientation)
    ) return;
    this.switchingDevice = true;
    const active = this.activeSession;
    const appId = active?.appId ?? '';
    const initialPath = active?.initialPath;
    let snapshot = [];
    try {
      if (active) {
        snapshot = await active.client.snapshotPageState();
        const routeStack = snapshot.map(({ path, query }) => ({ path, query }));
        if (routeStack.length > 0) writeSavedStack(active.appId, routeStack);
      }
    } catch {
      // Device switching should still work when the runtime is unhealthy.
    }
    this.deviceProfile = nextDevice;
    this.orientation = orientation;
    writeDeviceId(nextDevice.id);
    writeOrientation(orientation);
    const url = new URL(window.location.href);
    url.searchParams.set('device', nextDevice.id);
    url.searchParams.set('orientation', orientation);
    window.history.replaceState(null, '', url);
    this.setState({ deviceId: nextDevice.id, orientation, actionError: '' });
    try {
      for (const session of [...this.sessions.values()]) {
        await this.closeSession(session, { preserveSavedStack: true });
      }
      if (active) {
        await this.openApp(appId, {
          initialPath: snapshot[0]?.path ?? initialPath,
          restore: snapshot.length > 1,
        });
      }
    } finally {
      this.switchingDevice = false;
    }
  }

  reloadActiveApp() {
    const session = this.activeSession;
    if (!session) return Promise.resolve();
    return this.run(async () => {
      const snapshot = await session.client.snapshotPageState();
      if (snapshot.length > 0) writeSavedStack(session.appId, snapshot);
      const initialPath = snapshot[0]?.path ?? session.initialPath;
      const initialExitState = launchExitState(snapshot[0]);
      session.initialPath = initialPath;
      session.reloadPending = true;
      await session.client.reload(initialPath, initialExitState);
      if (snapshot.length > 0) {
        await session.client.inspectTree();
        await this.restorePageStack(session, session.manifest, initialPath, snapshot);
      }
    });
  }

  reportActionError(error) {
    this.setState({ actionError: error instanceof Error ? error.message : String(error) });
  }

  navigateActive(path) {
    const session = this.activeSession;
    if (!session || !path) return;
    this.setState({ actionError: '' });
    this.run(() => session.client.navigate(path).catch((error) => this.reportActionError(error)));
  }

  backActive() {
    const session = this.activeSession;
    const message = this.props.runtime?.navigation?.alertBeforeUnload;
    if (message && typeof window !== 'undefined' && !window.confirm(message)) return;
    if (session) {
      this.setState({ actionError: '' });
      this.run(() => session.client.back().catch((error) => this.reportActionError(error)));
    }
  }

  inspectActive() {
    const session = this.activeSession;
    if (session) this.run(() => session.client.inspectTree());
  }

  tapTab(index) {
    const session = this.activeSession;
    if (session) this.run(() => session.client.tapTab(index));
  }

  tapStatusBar() {
    const session = this.activeSession;
    if (!session || this.props.runtime.status !== 'running') return false;
    return session.client.sendHostEvent('statusBarTap');
  }

  handleHostRequest(appId, method, payload, context) {
    if (method === 'showKeyboard') return this.showKeyboard(appId, payload, context);
    if (method === 'hideKeyboard') return this.hideKeyboardRequest(appId, payload);
    return undefined;
  }

  showKeyboard(appId, payload, context) {
    const session = this.sessions.get(appId);
    const request = (payload ?? {});
    const ownerId = typeof request.ownerId === 'string' ? request.ownerId : '';
    const pageId = context?.pageId ?? session?.client.getState().pageStack.at(-1);
    const activePageId = session?.client.getState().pageStack.at(-1);
    const active = session && pageId === activePageId && (!this.activeAppId || this.activeAppId === appId);
    if (!session || !ownerId || !active) {
      return Promise.resolve({ status: 'ok', height: 0, duration: 0 });
    }
    const current = this.state.keyboard;
    if (current?.visible
      && current.appId === appId
      && current.ownerId === ownerId
      && current.pageId === pageId) {
      return Promise.resolve({ status: 'ok', height: current.height, duration: 0 });
    }
    const height = previewKeyboardHeight(this.deviceProfile);
    this.setState({
      keyboard: {
        visible: true,
        appId,
        pageId,
        ownerId,
        height,
        source: request.source === 'textarea' ? 'textarea' : 'input',
        confirmType: String(request.confirmType ?? 'done'),
        confirmHold: Boolean(request.confirmHold),
      },
    });
    session.client.sendHostEvent(
      'keyboardHeightChange',
      { height, duration: 0, ownerId },
      pageId,
    );
    session.client.emitGlobalEvent('keyboardHeightChange', { height, duration: 0 });
    return Promise.resolve({ status: 'ok', height, duration: 0 });
  }

  hideKeyboardRequest(appId, payload) {
    const keyboard = this.state.keyboard;
    const request = (payload ?? {});
    if (!keyboard?.visible || keyboard.appId !== appId) {
      return Promise.resolve({ status: 'ok', height: 0, duration: 0 });
    }
    if (typeof request.ownerId === 'string'
      && keyboard.ownerId
      && request.ownerId !== keyboard.ownerId) {
      return Promise.resolve({ status: 'ok', height: 0, duration: 0 });
    }
    const session = this.sessions.get(appId);
    session?.client.sendHostEvent(
      'keyboardHeightChange',
      {
        height: 0,
        duration: 0,
        ownerId: keyboard.ownerId,
        reason: String(request.reason ?? 'blur'),
        blur: false,
      },
      keyboard.pageId,
    );
    this.setState({ keyboard: null });
    session?.client.emitGlobalEvent('keyboardHeightChange', { height: 0, duration: 0 });
    return Promise.resolve({ status: 'ok', height: 0, duration: 0 });
  }

  clearKeyboard() {
    const keyboard = this.state.keyboard;
    if (!keyboard?.visible) return;
    const session = this.sessions.get(keyboard.appId);
    session?.client.sendHostEvent(
      'keyboardHeightChange',
      {
        height: 0,
        duration: 0,
        ownerId: keyboard.ownerId,
        reason: 'background',
        blur: false,
      },
      keyboard.pageId,
    );
    session?.client.emitGlobalEvent('keyboardHeightChange', { height: 0, duration: 0 });
    this.setState({ keyboard: null });
  }

  updateUrl(session) {
    const url = new URL(window.location.href);
    url.searchParams.set('app', session.appId);
    url.searchParams.set('restore', '1');
    url.searchParams.set('device', this.deviceProfile.id);
    url.searchParams.set('orientation', this.orientation);
    const firstPage = session.manifest.pages[0]?.path;
    if (session.initialPath && session.initialPath !== firstPage) {
      url.searchParams.set('path', session.initialPath);
    } else {
      url.searchParams.delete('path');
    }
    window.history.replaceState(null, '', url);
  }

  clearUrl() {
    const url = new URL(window.location.href);
    url.searchParams.delete('app');
    url.searchParams.delete('path');
    url.searchParams.delete('restore');
    window.history.replaceState(null, '', url);
  }

  render() {
    const {
      status,
      currentPage,
      pageStack,
      pages,
      lifecycle: lifecycleEvents,
      diagnostics,
      tree,
      tabBar,
      navigation: navigationOverride,
      refreshing,
      shareMenuVisible,
      error: runtimeError,
    } = this.props.runtime;
    const {
      apps,
      loading,
      registryError,
      launcherError,
      actionError,
      activeAppId,
      launchingAppId,
      sessions,
      activeTab,
      navPath,
      manifestPath,
      maxLiveApps,
      maxPageStack,
      deviceId,
      orientation,
    } = this.state;
    const session = this.activeSession;
    const selectedApp = session?.app ?? null;
    const launcher = !activeAppId;
    const singleApp = this.singleApp;
    const showLauncherAction = singleApp
      ? undefined
      : () => this.run(() => this.backgroundToLauncher());
    const navigation = session
      ? applyNavigationOverride(
          resolveNavigationConfig(
            session.manifest,
            currentPage || session.initialPath,
            selectedApp?.title || '',
          ),
          navigationOverride,
        )
      : {
          title: 'Test apps',
          backgroundColor: '#f5f6f8',
          textStyle: 'black',
          custom: false,
        };
    const hostNavigation = launcher || !navigation.custom;
    const running = status === 'running';
    const ready = Boolean(session);
    const alert = registryError || actionError || runtimeError || launcherError;
    const device = resolvePreviewDevice(deviceId, orientation);

    return (
      <div className="tiny-devtool">
        <PreviewStage
          surfaceHostRef={this.surfaceHostRef}
          launcher={launcher}
          singleApp={singleApp}
          apps={apps}
          sessions={sessions}
          launchingAppId={launchingAppId}
          launcherError={launcherError}
          maxLiveApps={maxLiveApps}
          maxPageStack={maxPageStack}
          onOpenApp={(appId) => this.run(() => this.openApp(appId))}
          onCloseApp={(appId) => this.run(() => this.closeApp(appId))}
          loading={loading}
          status={status}
          error={registryError}
          hostNavigation={hostNavigation}
          navigation={navigation}
          tabBar={launcher ? null : tabBar}
          tabBarAssetBase={activeAppId ? generatedBaseFor(activeAppId) : ''}
          canGoBack={pageStack.length > 1}
          onBack={() => this.backActive()}
          onHome={showLauncherAction}
          onTabBarTap={(index) => this.tapTab(index)}
          onBackground={showLauncherAction}
          onReload={() => this.reloadActiveApp()}
          onShare={this.openShareSheet}
          shareEnabled={shareMenuVisible !== false}
          shareSheetOpen={this.state.shareSheetOpen}
          shareResult={this.state.shareResult}
          onShareSelect={this.shareActivePage}
          onCloseShare={this.closeShareSheet}
          refreshing={Boolean(refreshing)}
          device={device}
          onStatusBarTap={() => this.tapStatusBar()}
        />

        <aside className="td-side">
          <DevtoolToolbar
            selectedApp={selectedApp}
            singleApp={singleApp}
            sessionCount={sessions.length}
            maxLiveApps={maxLiveApps}
            maxPageStack={maxPageStack}
            loading={loading}
            alert={alert}
            manifestPath={manifestPath}
            currentPage={currentPage}
            pageStack={pageStack}
            pages={pages}
            status={launcher ? 'idle' : status}
            running={running}
            ready={ready}
            navPath={navPath}
            onOpenApps={showLauncherAction}
            onNavPathChange={(nextPath) => this.setState({ navPath: nextPath, actionError: '' })}
            onNavigate={() => this.navigateActive(navPath)}
            onReload={() => this.reloadActiveApp()}
            onInspect={() => this.inspectActive()}
            onBack={() => this.backActive()}
            onCloseApp={singleApp ? undefined : () => this.run(() => this.closeActiveApp())}
            devices={PREVIEW_DEVICES}
            deviceId={deviceId}
            onDeviceChange={(nextDeviceId) => this.run(() => this.selectDevice(nextDeviceId))}
            orientation={orientation}
            onRotate={() => this.run(() => this.rotateDevice())}
          />
          <DebugPanel
            activeTab={activeTab}
            onTabChange={(nextTab) => this.setState({ activeTab: nextTab })}
            diagnostics={launcher ? [] : diagnostics}
            lifecycleEvents={launcher ? [] : lifecycleEvents}
            pages={launcher ? [] : pages}
            tree={launcher ? null : tree}
          />
        </aside>
      </div>
    );
  }
}

const mapState = (state) => ({ runtime: state.runtime });
const mapDispatch = (dispatch) => ({
  setRuntimeState: (payload) => dispatch.runtime.setRuntimeState(payload),
});

export default connect(mapState, mapDispatch)(RuntimePanel);
