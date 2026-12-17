const probe = require('../../utils/probe')

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      ['getSystemInfoAsync', () => wx.getSystemInfoAsync()],
      ['getAccountInfoSync', () => wx.getAccountInfoSync()],
      ['getApiCategory', () => wx.getApiCategory('showToast')],
      ['getRendererUserAgent', () => wx.getRendererUserAgent()],
      ['getUpdateManager', () => Promise.resolve(typeof wx.getUpdateManager())],
      ['setBackgroundFetchToken', () => wx.setBackgroundFetchToken({ token: 'tiny-gallery' })],
      ['getBackgroundFetchToken', () => wx.getBackgroundFetchToken()],
      ['getSystemInfoSync', () => wx.getSystemInfoSync()],
      ['getSystemInfo', () => wx.getSystemInfo()],
      ['getWindowInfo', () => wx.getWindowInfo()],
      ['getDeviceInfo', () => wx.getDeviceInfo()],
      ['getAppBaseInfo', () => wx.getAppBaseInfo()],
      ['getAppAuthorizeSetting', () => wx.getAppAuthorizeSetting()],
      ['getSystemSetting', () => wx.getSystemSetting()],
      ['getPerformance', () => wx.getPerformance()],
      ['getDeviceBenchmarkInfo', () => wx.getDeviceBenchmarkInfo()],
      ['getBatteryInfoSync', () => wx.getBatteryInfoSync()],
      ['getBatteryInfo', () => wx.getBatteryInfo()],
      ['getScreenBrightness', () => wx.getScreenBrightness()],
      ['setScreenBrightness 0.5', () => wx.setScreenBrightness({ value: 0.5 })],
      ['setKeepScreenOn true', () => wx.setKeepScreenOn({ keepScreenOn: true })],
      ['vibrateShort', () => wx.vibrateShort({ type: 'medium' })],
      ['vibrateLong', () => wx.vibrateLong()],
      ['checkDeviceSupportHevc', () => wx.checkDeviceSupportHevc({})],
      ['getAvailableAudioSources', () => wx.getAvailableAudioSources()],
      ['getNetworkType', () => wx.getNetworkType()],
      ['getUserCryptoManager', () => Promise.resolve(wx.getUserCryptoManager())],
      ['getMenuButtonBoundingClientRect', () => wx.getMenuButtonBoundingClientRect()],
      ['checkIsOpenAccessibility', () => wx.checkIsOpenAccessibility()],
      ['getScreenRecordingState', () => wx.getScreenRecordingState()],
      ['watch screen recording', () => {
        wx.onScreenRecordingStateChanged((payload) => this.report('screenRecordingStateChanged', 'event', payload))
        return 'listening'
      }],
      ['unwatch screen recording', () => {
        wx.offScreenRecordingStateChanged()
        return 'removed'
      }],
      ['watch memory warning', () => {
        wx.onMemoryWarning((payload) => this.report('memoryWarning', 'event', payload))
        return 'listening'
      }],
      ['unwatch memory warning', () => {
        wx.offMemoryWarning()
        return 'removed'
      }],
      ['watch network status', () => {
        wx.onNetworkStatusChange((payload) => this.report('networkStatusChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch network status', () => wx.offNetworkStatusChange()],
      ['setEnableDebug true', () => wx.setEnableDebug({ enableDebug: true })],
      ['startAccelerometer', () => {
        wx.onAccelerometerChange((payload) => this.report('accelerometerChange', 'event', payload))
        return wx.startAccelerometer({ interval: 'normal' })
      }],
      ['stopAccelerometer', () => wx.stopAccelerometer()],
      ['startCompass', () => {
        wx.onCompassChange((payload) => this.report('compassChange', 'event', payload))
        return wx.startCompass()
      }],
      ['stopCompass', () => wx.stopCompass()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
