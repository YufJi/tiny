/**
 * Declarative catalog of the `wx.*` table.
 *
 * One entry per name the core table installs. The runtime table is still built
 * by the per-domain modules; this file is the **contract** those modules must
 * satisfy, and the input of `pnpm api:coverage`:
 *
 * - a test asserts the catalog and `createApiHost()` expose exactly the same
 *   names, so adding an API without declaring it fails CI;
 * - `host` names the `api` domain handler the entry calls, or is absent when the
 *   API runs entirely in the service realm;
 * - `status` grades the best available end-to-end behavior, not the call shape:
 *   `real` works, `partial` answers with canned/minimal data, `stub` is a
 *   registered shape that does nothing (or always fails).
 *
 * The WeChat 3.17.5 name list, its document category and the in/out-of-scope
 * decision live in `data/wechat-3.17.5.tsv`. Keeping them apart lets this file
 * describe what Tiny *has* while the data file describes what WeChat *expects*.
 */

export type ApiStatus = 'real' | 'partial' | 'stub'

export type ApiDescriptor = {
  /** Best available behavior on the browser/acceptance host. */
  status: ApiStatus
  /** Host `api` domain handler key; absent for service-realm-only APIs. */
  host?: string
  /**
   * Values come from a host-owned mock rather than a real platform. The call
   * shape, `errMsg` and fields still match WeChat, so flows are not blocked;
   * see the mock boundary in `docs/api-roadmap.md` §0.
   */
  mock?: true
}

export const API_CATALOG = {
  // --- system.ts: host facts and service utilities -------------------------
  getSystemInfoSync: { status: 'real', host: 'system.info' },
  getSystemInfo: { status: 'real', host: 'system.info' },
  getSystemInfoAsync: { status: 'real', host: 'system.info' },
  getSystemSetting: { status: 'real', host: 'system.setting' },
  getAccountInfoSync: { status: 'real', host: 'account.info' },
  getEnterOptionsSync: { status: 'real' },
  getExtConfig: { status: 'real', host: 'account.extConfig' },
  getExtConfigSync: { status: 'real', host: 'account.extConfig' },
  getApiCategory: { status: 'real' },
  getRendererUserAgent: { status: 'real', host: 'env.userAgent' },
  getAppAuthorizeSetting: { status: 'real', host: 'permissions.setting' },
  setBackgroundFetchToken: { status: 'real', host: 'backgroundFetch.setToken' },
  getBackgroundFetchToken: { status: 'real', host: 'backgroundFetch.getToken' },
  getDeviceBenchmarkInfo: { status: 'partial', host: 'device.benchmark' },
  // Random bytes work; the account key pair does not exist without a login.
  getUserCryptoManager: { status: 'partial' },
  canIUse: { status: 'real' },
  nextTick: { status: 'real' },
  getLaunchOptionsSync: { status: 'real' },
  hideKeyboard: { status: 'partial', host: 'keyboard.hide' },

  // --- basics.ts: service utilities, no platform backend -------------------
  getRandomValues: { status: 'real' },
  createBufferURL: { status: 'real' },
  revokeBufferURL: { status: 'real' },
  requestIdleCallback: { status: 'real' },
  cancelIdleCallback: { status: 'real' },
  getUpdateManager: { status: 'real', host: 'update.check' },

  // --- global-events.ts: service-owned event hub ---------------------------
  onAppShow: { status: 'partial' },
  offAppShow: { status: 'partial' },
  onAppHide: { status: 'real' },
  offAppHide: { status: 'real' },
  onError: { status: 'partial' },
  offError: { status: 'partial' },
  onThemeChange: { status: 'stub' },
  offThemeChange: { status: 'stub' },
  onKeyboardHeightChange: { status: 'partial' },
  offKeyboardHeightChange: { status: 'partial' },
  onWindowResize: { status: 'partial' },
  offWindowResize: { status: 'partial' },
  onNetworkStatusChange: { status: 'real' },
  offNetworkStatusChange: { status: 'real' },
  onMemoryWarning: { status: 'stub' },
  offMemoryWarning: { status: 'stub' },
  onUserCaptureScreen: { status: 'stub' },
  offUserCaptureScreen: { status: 'stub' },
  onPageNotFound: { status: 'real' },
  offPageNotFound: { status: 'real' },
  onUnhandledRejection: { status: 'real' },
  offUnhandledRejection: { status: 'real' },

  // --- storage.ts: every call goes through the host -----------------------
  getStorageSync: { status: 'real', host: 'storage.get' },
  setStorageSync: { status: 'real', host: 'storage.set' },
  getStorage: { status: 'real', host: 'storage.get' },
  setStorage: { status: 'real', host: 'storage.set' },
  removeStorage: { status: 'real', host: 'storage.remove' },
  removeStorageSync: { status: 'real', host: 'storage.remove' },
  clearStorage: { status: 'real', host: 'storage.clear' },
  clearStorageSync: { status: 'real', host: 'storage.clear' },
  getStorageInfo: { status: 'real', host: 'storage.info' },
  getStorageInfoSync: { status: 'real', host: 'storage.info' },
  batchGetStorage: { status: 'real', host: 'storage.batchGet' },
  batchGetStorageSync: { status: 'real', host: 'storage.batchGet' },
  batchSetStorage: { status: 'real', host: 'storage.batchSet' },
  batchSetStorageSync: { status: 'real', host: 'storage.batchSet' },

  // --- navigation.ts: routes go through host-core, chrome through the host -
  navigateTo: { status: 'real', host: 'navigate.to' },
  navigateBack: { status: 'real', host: 'navigate.back' },
  redirectTo: { status: 'real', host: 'navigate.redirectTo' },
  reLaunch: { status: 'real', host: 'navigate.reLaunch' },
  switchTab: { status: 'real', host: 'navigate.switchTab' },
  startPullDownRefresh: { status: 'partial', host: 'page.pullDownRefresh' },
  stopPullDownRefresh: { status: 'stub', host: 'page.stopPullDownRefresh' },
  setNavigationBarTitle: { status: 'partial', host: 'navigation.title' },
  setNavigationBarColor: { status: 'stub', host: 'navigation.color' },
  showNavigationBarLoading: { status: 'stub', host: 'navigation.loading' },
  hideNavigationBarLoading: { status: 'stub', host: 'navigation.loading' },
  pageScrollTo: { status: 'stub', host: 'page.scrollTo' },

  // --- ui.ts: host overlays ------------------------------------------------
  showToast: { status: 'real', host: 'toast.show' },
  hideToast: { status: 'real', host: 'ui.hideToast' },
  showModal: { status: 'real', host: 'ui.modal' },
  showLoading: { status: 'real', host: 'ui.loading' },
  hideLoading: { status: 'real', host: 'ui.hideLoading' },
  showActionSheet: { status: 'real', host: 'ui.actionSheet' },
  loadFontFace: { status: 'real', host: 'font.load' },
  // Both read the render iframe: same-origin only, so partial.
  getSelectedTextRange: { status: 'partial', host: 'page.selectedTextRange' },
  // Chrome only the devtool renders; the browser host fails honestly.
  setWindowSize: { status: 'partial', host: 'page.setWindowSize' },
  hideHomeButton: { status: 'partial', host: 'page.hideHomeButton' },
  onKeyDown: { status: 'real' },
  offKeyDown: { status: 'real' },
  onKeyUp: { status: 'real' },
  offKeyUp: { status: 'real' },
  setTopBarText: { status: 'partial', host: 'navigation.topBarText' },
  setBackgroundColor: { status: 'partial', host: 'page.backgroundColor' },
  setBackgroundTextStyle: { status: 'partial', host: 'page.backgroundTextStyle' },
  enableAlertBeforeUnload: { status: 'partial', host: 'page.alertBeforeUnload' },
  disableAlertBeforeUnload: { status: 'partial', host: 'page.disableAlertBeforeUnload' },
  checkIsPictureInPictureActive: { status: 'partial', host: 'page.pipActive' },

  // --- tabbar.ts: runtime tabBar, no host round-trip ----------------------
  setTabBarStyle: { status: 'real' },
  setTabBarItem: { status: 'real' },
  setTabBarBadge: { status: 'real' },
  removeTabBarBadge: { status: 'real' },
  showTabBarRedDot: { status: 'real' },
  hideTabBarRedDot: { status: 'real' },
  showTabBar: { status: 'real' },
  hideTabBar: { status: 'real' },

  // --- network.ts ---------------------------------------------------------
  getNetworkType: { status: 'real', host: 'network.type' },
  onBatteryInfoChange: { status: 'real' },
  offBatteryInfoChange: { status: 'real' },
  onNetworkWeakChange: { status: 'real' },
  offNetworkWeakChange: { status: 'real' },
  getBatteryInfo: { status: 'partial', host: 'battery.get' },
  // Synchronous variant serves the last reading from the battery watcher.
  getBatteryInfoSync: { status: 'partial', host: 'battery.infoSync' },
  request: { status: 'partial', host: 'network.request' },
  uploadFile: { status: 'real', host: 'network.uploadFile' },
  // A browser WebSocket cannot set handshake headers; everything else works.
  connectSocket: { status: 'partial', host: 'socket.connect' },
  sendSocketMessage: { status: 'real', host: 'socket.send' },
  closeSocket: { status: 'real', host: 'socket.close' },
  onSocketOpen: { status: 'real' },
  offSocketOpen: { status: 'real' },
  onSocketClose: { status: 'real' },
  offSocketClose: { status: 'real' },
  onSocketError: { status: 'real' },
  offSocketError: { status: 'real' },
  onSocketMessage: { status: 'real' },
  offSocketMessage: { status: 'real' },
  // `filePath` (moving into the saved-file area) waits for W4; the temp path works.
  downloadFile: { status: 'real', host: 'network.downloadFile' },

  // --- location.ts / sensors.ts: host geolocation and motion --------------
  getLocation: { status: 'real', host: 'location.get' },
  getFuzzyLocation: { status: 'real', host: 'location.fuzzy' },
  startLocationUpdate: { status: 'real', host: 'location.start' },
  startLocationUpdateBackground: { status: 'partial', host: 'location.startBackground' },
  stopLocationUpdate: { status: 'real', host: 'location.stop' },
  onLocationChange: { status: 'real' },
  offLocationChange: { status: 'real' },
  onLocationChangeError: { status: 'real' },
  offLocationChangeError: { status: 'real' },
  startAccelerometer: { status: 'real', host: 'sensor.start' },
  stopAccelerometer: { status: 'real', host: 'sensor.stop' },
  onAccelerometerChange: { status: 'real' },
  offAccelerometerChange: { status: 'real' },
  startCompass: { status: 'real', host: 'sensor.start' },
  stopCompass: { status: 'real', host: 'sensor.stop' },
  onCompassChange: { status: 'real' },
  offCompassChange: { status: 'real' },
  startGyroscope: { status: 'real', host: 'sensor.start' },
  stopGyroscope: { status: 'real', host: 'sensor.stop' },
  onGyroscopeChange: { status: 'real' },
  offGyroscopeChange: { status: 'real' },
  startDeviceMotionListening: { status: 'real', host: 'sensor.start' },
  stopDeviceMotionListening: { status: 'real', host: 'sensor.stop' },
  onDeviceMotionChange: { status: 'real' },
  offDeviceMotionChange: { status: 'real' },

  // --- device.ts: clipboard, vibration, identity --------------------------
  // Works where BarcodeDetector exists (Chromium); other engines fail honestly.
  scanCode: { status: 'partial', host: 'device.scanCode' },
  setKeepScreenOn: { status: 'real', host: 'device.keepScreenOn' },
  setClipboardData: { status: 'real', host: 'clipboard.set' },
  getClipboardData: { status: 'real', host: 'clipboard.get' },
  vibrateShort: { status: 'partial', host: 'device.vibrate' },
  vibrateLong: { status: 'partial', host: 'device.vibrate' },
  // Identity is host-owned and mockable: the host answers with a code / profile
  // so prototype flows keep moving. Not stubs — `canIUse` must say true.
  getSetting: { status: 'real', host: 'settings.get', mock: true },
  openSetting: { status: 'real', host: 'settings.open', mock: true },
  authorize: { status: 'real', host: 'identity.authorize', mock: true },
  checkSession: { status: 'real', host: 'identity.checkSession', mock: true },
  login: { status: 'real', host: 'login', mock: true },
  getUserProfile: { status: 'real', host: 'profile.get', mock: true },
  getUserInfo: { status: 'real', host: 'profile.get', mock: true },

  // --- encoding.ts: pure service, no host ---------------------------------
  base64ToArrayBuffer: { status: 'real' },
  arrayBufferToBase64: { status: 'real' },

  // --- share.ts -----------------------------------------------------------
  showShareMenu: { status: 'stub', host: 'share.menu' },
  hideShareMenu: { status: 'stub', host: 'share.menu' },
  updateShareMenu: { status: 'stub', host: 'share.menu' },

  // --- canvas.ts ----------------------------------------------------------
  createAnimation: { status: 'real' },
  createCanvasContext: { status: 'real' },
  // Only the canvas-node form can be exported; `canvasId` fails honestly.
  canvasToTempFilePath: { status: 'partial', host: 'media.dataUrlToTempFile' },
  // The canvas node is a transferred OffscreenCanvas that lives in the service
  // realm, so pixel reads/writes need no host round-trip.
  // Host capability: the browser adapter creates a real OffscreenCanvas, iOS
  // returns null (JSCore has none), so the entry counts as partial.
  createOffscreenCanvas: { status: 'partial' },
  // Component command channel (ADR-0023); the map whitelist is the first cut.
  createMapContext: { status: 'partial' },
  // Component command channel; video only (camera/live-player have no component).
  createVideoContext: { status: 'partial' },
  canvasGetImageData: { status: 'real' },
  canvasPutImageData: { status: 'real' },
  // Legacy alias kept for pre-1.9 bundles; not a WeChat 3.17.5 name.
  createContext: { status: 'stub' },

  // --- worklet.ts: Skyline-only namespace, out of the WebView target ------
  worklet: { status: 'stub' },

  // --- analytics.ts -------------------------------------------------------
  reportAnalytics: { status: 'stub' },

  // --- media-picker.ts: host-owned chooser, temp files and preview --------
  chooseImage: { status: 'real', host: 'media.chooseImage' },
  chooseMedia: { status: 'real', host: 'media.chooseMedia' },
  // A browser cannot capture a thumbnail, the rest of the shape is real.
  chooseVideo: { status: 'partial', host: 'media.chooseVideo' },
  chooseMessageFile: { status: 'real', host: 'media.chooseMessageFile' },
  compressImage: { status: 'real', host: 'media.compressImage' },
  checkDeviceSupportHevc: { status: 'real', host: 'media.hevcSupport' },
  previewImage: { status: 'partial', host: 'media.previewImage' },
  previewMedia: { status: 'partial', host: 'media.previewMedia' },
  getImageInfo: { status: 'real', host: 'media.getImageInfo' },
  getVideoInfo: { status: 'partial', host: 'media.getVideoInfo' },
  cropImage: { status: 'real', host: 'media.cropImage' },
  getAvailableAudioSources: { status: 'real', host: 'audio.sources' },
  // No photo album in a browser: the host saves the file as a download.
  saveImageToPhotosAlbum: { status: 'partial', host: 'media.saveImageToPhotosAlbum' },
  saveVideoToPhotosAlbum: { status: 'partial', host: 'media.saveVideoToPhotosAlbum' },
  saveMediaToPhotosAlbum: { status: 'partial', host: 'media.saveMediaToPhotosAlbum' },

  // --- media.ts: manager shapes exist, no audio backend -------------------
  getRecorderManager: { status: 'partial', host: 'recorder.start' },
  getBackgroundAudioManager: { status: 'partial', host: 'backgroundAudio.play' },
  playBackgroundAudio: { status: 'partial', host: 'backgroundAudio.play' },
  pauseBackgroundAudio: { status: 'partial', host: 'backgroundAudio.pause' },
  stopBackgroundAudio: { status: 'partial', host: 'backgroundAudio.stop' },
  seekBackgroundAudio: { status: 'partial', host: 'backgroundAudio.seek' },
  getBackgroundAudioPlayerState: { status: 'partial', host: 'backgroundAudio.state' },
  playVoice: { status: 'partial', host: 'voice.play' },
  pauseVoice: { status: 'partial', host: 'voice.pause' },
  stopVoice: { status: 'partial', host: 'voice.stop' },
  startRecord: { status: 'partial', host: 'voice.startRecord' },
  stopRecord: { status: 'partial', host: 'voice.stopRecord' },
  onBackgroundAudioPlay: { status: 'real' },
  onBackgroundAudioPause: { status: 'real' },
  onBackgroundAudioStop: { status: 'real' },

  createInnerAudioContext: { status: 'partial', host: 'audio.create' },

  // --- compat-stubs.ts: platform surface with no backend ------------------
  // Native-only: the iOS host writes UIScreen.brightness; browsers fail.
  // Bluetooth adapter + discovery: CoreBluetooth on iOS only.
  openBluetoothAdapter: { status: 'partial', host: 'bluetooth.openAdapter' },
  closeBluetoothAdapter: { status: 'partial', host: 'bluetooth.closeAdapter' },
  getBluetoothAdapterState: { status: 'partial', host: 'bluetooth.adapterState' },
  startBluetoothDevicesDiscovery: { status: 'partial', host: 'bluetooth.startDiscovery' },
  stopBluetoothDevicesDiscovery: { status: 'partial', host: 'bluetooth.stopDiscovery' },
  getBluetoothDevices: { status: 'partial', host: 'bluetooth.devices' },
  getConnectedBluetoothDevices: { status: 'partial', host: 'bluetooth.connectedDevices' },
  openSystemBluetoothSetting: { status: 'partial', host: 'bluetooth.openSettings' },
  // BLE connections + GATT: CoreBluetooth on iOS only.
  createBLEConnection: { status: 'partial', host: 'bluetooth.bleConnect' },
  closeBLEConnection: { status: 'partial', host: 'bluetooth.bleDisconnect' },
  getBLEDeviceServices: { status: 'partial', host: 'bluetooth.bleServices' },
  getBLEDeviceCharacteristics: { status: 'partial', host: 'bluetooth.bleCharacteristics' },
  getBLEDeviceRSSI: { status: 'partial', host: 'bluetooth.bleRssi' },
  readBLECharacteristicValue: { status: 'partial', host: 'bluetooth.bleRead' },
  writeBLECharacteristicValue: { status: 'partial', host: 'bluetooth.bleWrite' },
  notifyBLECharacteristicValueChange: { status: 'partial', host: 'bluetooth.bleNotify' },
  getBLEMTU: { status: 'partial', host: 'bluetooth.bleMtu' },
  // iBeacon discovery: CoreLocation ranging on iOS only.
  startBeaconDiscovery: { status: 'partial', host: 'beacon.start' },
  stopBeaconDiscovery: { status: 'partial', host: 'beacon.stop' },
  getBeacons: { status: 'partial', host: 'beacon.list' },
  // Native communication: iOS host only.
  makePhoneCall: { status: 'partial', host: 'device.phoneCall' },
  sendSms: { status: 'partial', host: 'device.sms' },
  addPhoneContact: { status: 'partial', host: 'device.addContact' },
  addPhoneCalendar: { status: 'partial', host: 'device.addCalendar' },
  addPhoneRepeatCalendar: { status: 'partial', host: 'device.addCalendar' },
  // Raw sockets and the local address: iOS host only.
  createTCPSocket: { status: 'partial', host: 'tcp.connect' },
  createUDPSocket: { status: 'partial', host: 'udp.bind' },
  getLocalIPAddress: { status: 'partial', host: 'device.localIP' },
  // AVFoundation edit + Maps hand-off: iOS host only.
  compressVideo: { status: 'partial', host: 'media.compressVideo' },
  openVideoEditor: { status: 'partial', host: 'media.openVideoEditor' },
  openLocation: { status: 'partial', host: 'location.open' },
  // Native lifecycle: back to the launcher / relaunch the app.
  exitMiniProgram: { status: 'partial', host: 'device.exitMiniProgram' },
  restartMiniProgram: { status: 'partial', host: 'device.restartMiniProgram' },
  // Native screen/accessibility probes and the debug flag: iOS host only.
  getScreenRecordingState: { status: 'partial', host: 'device.screenRecording' },
  onScreenRecordingStateChanged: { status: 'partial', host: 'device.screenRecording' },
  offScreenRecordingStateChanged: { status: 'partial', host: 'device.screenRecording' },
  checkIsOpenAccessibility: { status: 'partial', host: 'device.accessibility' },
  setEnableDebug: { status: 'partial', host: 'device.debugMode' },
  // Interruption events ride the audio session; setInnerAudioOption stores flags.
  setInnerAudioOption: { status: 'partial', host: 'audio.setOption' },
  onAudioInterruptionBegin: { status: 'partial', host: 'audio.setOption' },
  offAudioInterruptionBegin: { status: 'partial', host: 'audio.setOption' },
  onAudioInterruptionEnd: { status: 'partial', host: 'audio.setOption' },
  offAudioInterruptionEnd: { status: 'partial', host: 'audio.setOption' },
  onBeaconUpdate: { status: 'partial', host: 'beacon.start' },
  offBeaconUpdate: { status: 'partial', host: 'beacon.start' },
  onBeaconServiceChange: { status: 'partial', host: 'beacon.start' },
  offBeaconServiceChange: { status: 'partial', host: 'beacon.start' },
  onBLEConnectionStateChange: { status: 'partial', host: 'bluetooth.bleConnect' },
  offBLEConnectionStateChange: { status: 'partial', host: 'bluetooth.bleConnect' },
  onBLECharacteristicValueChange: { status: 'partial', host: 'bluetooth.bleRead' },
  offBLECharacteristicValueChange: { status: 'partial', host: 'bluetooth.bleRead' },
  onBLEMTUChange: { status: 'partial', host: 'bluetooth.bleMtu' },
  offBLEMTUChange: { status: 'partial', host: 'bluetooth.bleMtu' },
  onBluetoothAdapterStateChange: { status: 'partial', host: 'bluetooth.openAdapter' },
  offBluetoothAdapterStateChange: { status: 'partial', host: 'bluetooth.openAdapter' },
  onBluetoothDeviceFound: { status: 'partial', host: 'bluetooth.openAdapter' },
  offBluetoothDeviceFound: { status: 'partial', host: 'bluetooth.openAdapter' },
  getScreenBrightness: { status: 'partial', host: 'screen.getBrightness' },
  setScreenBrightness: { status: 'partial', host: 'screen.setBrightness' },
  createBLEPeripheralServer: { status: 'stub' },
  onBLEPeripheralConnectionStateChanged: { status: 'stub' },
  offBLEPeripheralConnectionStateChanged: { status: 'stub' },
  onLocalServiceFound: { status: 'stub' },
  offLocalServiceFound: { status: 'stub' },
  onLocalServiceLost: { status: 'stub' },
  offLocalServiceLost: { status: 'stub' },
  onLocalServiceResolveFail: { status: 'stub' },
  offLocalServiceResolveFail: { status: 'stub' },
  onLocalServiceDiscoveryStop: { status: 'stub' },
  offLocalServiceDiscoveryStop: { status: 'stub' },
  startLocalServiceDiscovery: { status: 'stub' },
  stopLocalServiceDiscovery: { status: 'stub' },
  createWorker: { status: 'real', host: 'worker.create' },

  // --- query.ts -----------------------------------------------------------
  // Selector/intersection queries run over the render tree, not the host `api` domain.
  createSelectorQuery: { status: 'real' },
  createIntersectionObserver: { status: 'real' },

  // --- filesystem.ts ------------------------------------------------------
  getFileSystemManager: { status: 'real' },
  openDocument: { status: 'real', host: 'file.openDocument' },
  saveFileToDisk: { status: 'real', host: 'file.saveToDisk' },
} as const satisfies Record<string, ApiDescriptor>

export type ApiCatalog = typeof API_CATALOG
export type ApiName = keyof ApiCatalog

/** Names the runtime exposes but WeChat 3.17.5 does not. */
export const TINY_ONLY_APIS: ReadonlySet<string> = new Set(['createContext', 'worklet'])

/**
 * Documented WeChat APIs that are absent from the 3.17.5 `canIUse` matrix, so
 * they cannot appear in `data/wechat-3.17.5.tsv`. They are still real APIs and
 * stay in the table; coverage does not count them because WeChat's own matrix
 * does not.
 */
export const EXTRA_WECHAT_APIS: ReadonlySet<string> = new Set([
  'offSocketOpen',
  'offSocketClose',
  'offSocketError',
  'offSocketMessage',
])

/** Host-composed APIs (not part of `createApiHost`), counted by coverage. */
export const HOST_EXTENSION_APIS = [
  'getAppBaseInfo',
  'getDeviceInfo',
  'getMenuButtonBoundingClientRect',
  'getPerformance',
  'getWindowInfo',
] as const

/** Every name the core table installs, in declaration order. */
export const API_NAMES = Object.keys(API_CATALOG) as ApiName[]

/** Distinct host handler keys the catalog depends on. */
export function apiHostKeys(): string[] {
  return [...new Set(
    Object.values(API_CATALOG)
      .map((descriptor) => (descriptor as ApiDescriptor).host)
      .filter((host): host is string => typeof host === 'string'),
  )].sort()
}

/** Look up a descriptor without widening the key type at call sites. */
export function describeApi(name: string): ApiDescriptor | undefined {
  return (API_CATALOG as Record<string, ApiDescriptor>)[name]
}
