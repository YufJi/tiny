Page({
  data: {
    from: '',
  },

  onLoad(options) {
    this.setData({ from: options.from || 'direct' })
  },

  back() {
    wx.navigateBack()
  },
})
