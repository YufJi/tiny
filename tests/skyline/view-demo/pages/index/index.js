Page({
  data: {
    count: 0,
    renderer: '',
    rectSummary: 'pending',
    animated: false,
  },

  onLoad() {
    this.setData({ renderer: this.renderer || 'unknown' })
    const { shared } = wx.worklet
    this._tx = shared(0)
    this._opacity = shared(1)
  },

  onReady() {
    const tx = this._tx
    const opacity = this._opacity
    this.applyAnimatedStyle('#anim-box', () => {
      'worklet'
      return {
        transform: `translateX(${tx.value}px)`,
        opacity: opacity.value,
      }
    })
    this.measureCard()
  },

  measureCard() {
    this.createSelectorQuery()
      .select('#page-card')
      .boundingClientRect((rect) => {
        if (!rect) return
        this.setData({
          rectSummary: `${Math.round(rect.width)}x${Math.round(rect.height)}@${Math.round(rect.left)},${Math.round(rect.top)}`,
        })
      })
      .exec()
  },

  onIncrement(e) {
    const next = this.data.count + 1
    this.setData({
      count: next,
      lastAction: e?.currentTarget?.dataset?.action ?? '',
    })
  },

  onAnimate() {
    const next = !this.data.animated
    this.setData({ animated: next })
    this._tx.value = wx.worklet.timing(next ? 110 : 0, { duration: 60 })
    this._opacity.value = wx.worklet.timing(next ? 0.45 : 1, { duration: 60 })
  },

  onOpenWebview() {
    wx.navigateTo({ url: '/pages/webview/webview' })
  },
})
