const probe = require('../../utils/probe')

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      ['getLocation', () => wx.getLocation({ type: 'wgs84' })],
      ['getFuzzyLocation', () => wx.getFuzzyLocation({ type: 'wgs84' })],
      ['startLocationUpdate', () => {
        wx.onLocationChange((payload) => this.report('locationChange', 'event', payload))
        wx.onLocationChangeError((payload) => this.report('locationChangeError', 'event', payload))
        return wx.startLocationUpdate()
      }],
      ['startLocationUpdateBackground', () => wx.startLocationUpdateBackground()],
      ['stopLocationUpdate', () => wx.stopLocationUpdate()],
      ['unwatch location change', () => {
        wx.offLocationChange()
        wx.offLocationChangeError()
        return 'removed'
      }],

      ['startAccelerometer', () => {
        wx.onAccelerometerChange((payload) => this.report('accelerometerChange', 'event', payload))
        return wx.startAccelerometer({ interval: 'normal' })
      }],
      ['stopAccelerometer', () => wx.stopAccelerometer()],
      ['unwatch accelerometer', () => wx.offAccelerometerChange()],

      ['startCompass', () => {
        wx.onCompassChange((payload) => this.report('compassChange', 'event', payload))
        return wx.startCompass()
      }],
      ['stopCompass', () => wx.stopCompass()],
      ['unwatch compass', () => wx.offCompassChange()],

      ['startGyroscope', () => {
        wx.onGyroscopeChange((payload) => this.report('gyroscopeChange', 'event', payload))
        return wx.startGyroscope({ interval: 'normal' })
      }],
      ['stopGyroscope', () => wx.stopGyroscope()],
      ['unwatch gyroscope', () => wx.offGyroscopeChange()],

      ['startDeviceMotionListening', () => {
        wx.onDeviceMotionChange((payload) => this.report('deviceMotionChange', 'event', payload))
        return wx.startDeviceMotionListening({ interval: 'normal' })
      }],
      ['stopDeviceMotionListening', () => wx.stopDeviceMotionListening()],
      ['unwatch device motion', () => wx.offDeviceMotionChange()],

      ['watch battery info change', () => {
        wx.onBatteryInfoChange((payload) => this.report('batteryInfoChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch battery info change', () => wx.offBatteryInfoChange()],

      ['getBatteryInfo', () => wx.getBatteryInfo()],
      ['getNetworkType', () => wx.getNetworkType()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
