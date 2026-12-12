const probe = require('../../utils/probe')

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      ['getCurrentPages', () => {
        const pages = getCurrentPages()
        return { count: pages.length, last: pages[pages.length - 1] && pages[pages.length - 1].route }
      }],
      ['navigateTo device page', () => wx.navigateTo({ url: '/pages/device/device' })],
      ['navigateBack', () => wx.navigateBack({ delta: 1 })],
      ['redirectTo storage page', () => wx.redirectTo({ url: '/pages/storage/storage' })],
      ['reLaunch index', () => wx.reLaunch({ url: '/pages/index/index' })],
      ['switchTab (no tabBar)', () => wx.switchTab({ url: '/pages/index/index' })],
      ['restartMiniProgram', () => wx.restartMiniProgram()],
      ['exitMiniProgram', () => wx.exitMiniProgram()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
