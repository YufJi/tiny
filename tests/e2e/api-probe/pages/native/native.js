const probe = require('../../utils/probe')

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    const now = Date.now()
    this.entries = [
      ['makePhoneCall 10086', () => wx.makePhoneCall({ phoneNumber: '10086' })],
      ['sendSms 10086', () => wx.sendSms({ phoneNumber: '10086', content: 'tiny gallery' })],
      ['addPhoneContact', () => wx.addPhoneContact({
        firstName: 'Tiny',
        lastName: 'Gallery',
        mobilePhoneNumber: '13800000000',
        email: 'tiny@example.com',
      })],
      ['addPhoneCalendar', () => wx.addPhoneCalendar({
        title: 'Tiny gallery',
        description: 'created by api-probe',
        startTime: now + 3600 * 1000,
        endTime: now + 7200 * 1000,
        allDay: false,
      })],
      ['addPhoneRepeatCalendar', () => wx.addPhoneRepeatCalendar({
        title: 'Tiny gallery (daily)',
        description: 'created by api-probe',
        startTime: now + 3600 * 1000,
        endTime: now + 7200 * 1000,
        repeatInterval: 'day',
      })],

      ['getScreenRecordingState', () => wx.getScreenRecordingState()],
      ['watch screen recording', () => {
        wx.onScreenRecordingStateChanged((payload) => this.report('screenRecordingStateChanged', 'event', payload))
        return 'listening'
      }],
      ['unwatch screen recording', () => wx.offScreenRecordingStateChanged()],
      ['checkIsOpenAccessibility', () => wx.checkIsOpenAccessibility()],
      ['setEnableDebug true', () => wx.setEnableDebug({ enableDebug: true })],

      ['setInnerAudioOption', () => wx.setInnerAudioOption({ mixWithOther: true, obeyMuteSwitch: false })],
      ['watch audio interruption begin', () => {
        wx.onAudioInterruptionBegin((payload) => this.report('audioInterruptionBegin', 'event', payload))
        return 'listening'
      }],
      ['unwatch audio interruption begin', () => wx.offAudioInterruptionBegin()],
      ['watch audio interruption end', () => {
        wx.onAudioInterruptionEnd((payload) => this.report('audioInterruptionEnd', 'event', payload))
        return 'listening'
      }],
      ['unwatch audio interruption end', () => wx.offAudioInterruptionEnd()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
