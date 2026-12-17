Page({
  data: {
    count: 0,
  },

  increase() {
    this.setData({ count: this.data.count + 1 })
  },

  openDetail() {
    wx.navigateTo({ url: '/pages/detail/detail?from=miniprogram' })
  },
})
