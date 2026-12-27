const { CASE_GROUPS } = require('../../common/cases')

Page({
  data: {
    filters: ['ALL', 'P0', 'P1', 'P2', 'P3'],
    activePriority: 'ALL',
    visibleGroups: CASE_GROUPS,
    sdkVersion: '-',
    platform: '-',
    windowSize: '-',
  },
  onLoad() {
    let sdkVersion = '-'
    let platform = '-'
    let windowSize = '-'
    try {
      const appBase = typeof wx.getAppBaseInfo === 'function' ? wx.getAppBaseInfo() : null
      const device = typeof wx.getDeviceInfo === 'function' ? wx.getDeviceInfo() : null
      const win = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : null
      if (appBase && appBase.SDKVersion) sdkVersion = appBase.SDKVersion
      if (device && device.platform) platform = device.platform
      if (win && win.windowWidth && win.windowHeight) {
        windowSize = `${win.windowWidth}x${win.windowHeight}`
      }
      if (sdkVersion === '-' && typeof wx.getSystemInfoSync === 'function') {
        const sys = wx.getSystemInfoSync()
        sdkVersion = sys.SDKVersion || '-'
        platform = sys.platform || '-'
        if (sys.windowWidth && sys.windowHeight) {
          windowSize = `${sys.windowWidth}x${sys.windowHeight}`
        }
      }
    } catch (err) {
      // Ignore unavailable environment APIs.
    }
    this.setData({ sdkVersion, platform, windowSize })
  },
  onSelectPriority(e) {
    const priority = e.currentTarget.dataset.priority || 'ALL'
    const visibleGroups = priority === 'ALL'
      ? CASE_GROUPS
      : CASE_GROUPS.filter((g) => g.priority === priority)
    this.setData({ activePriority: priority, visibleGroups })
  },
  onOpenCase(e) {
    const { id, renderer } = e.currentTarget.dataset
    if (!id || !renderer) return
    wx.navigateTo({
      url: `/pages/${renderer}/${id}/index`,
    })
  },
})
