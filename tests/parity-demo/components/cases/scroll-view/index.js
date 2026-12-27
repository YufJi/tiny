Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    toView: '',
    scrollTop: 0,
    scrollLeft: 0,
    triggered: false,
    customTriggered: false,
    refresherStyle: 'white',
    statusText: '滑动、点击定位或下拉触发事件',
  },
  lifetimes: {
    ready() {
      if (typeof this.animate !== 'function') return
      try {
        this.animate(
          '#sv-anim-1',
          [
            { borderRadius: '0', offset: 0 },
            { borderRadius: '25%', offset: 0.5 },
            { borderRadius: '50%', offset: 1 },
          ],
          2000,
          { scrollSource: '#sv-anim', timeRange: 2000, startScrollOffset: 0, endScrollOffset: 150 },
        )
        this.animate(
          '#sv-anim-2',
          [
            { opacity: 1, offset: 0 },
            { opacity: 0.5, offset: 0.5 },
            { opacity: 0.3, offset: 1 },
          ],
          2000,
          { scrollSource: '#sv-anim', timeRange: 2000, startScrollOffset: 150, endScrollOffset: 300 },
        )
        this.animate(
          '#sv-anim-3',
          [
            { background: '#f1f1f1', offset: 0 },
            { background: '#ffd43b', offset: 1 },
          ],
          2000,
          { scrollSource: '#sv-anim', timeRange: 2000, startScrollOffset: 240, endScrollOffset: 300 },
        )
      } catch (err) {
        // Ignore on hosts without scroll-driven animation support.
      }
    },
  },
  methods: {
    onUpper(e) {
      const dir = (e.detail && e.detail.direction) || 'top'
      this.setData({ statusText: `scrolltoupper (${dir})` })
    },
    onLower(e) {
      const dir = (e.detail && e.detail.direction) || 'bottom'
      this.setData({ statusText: `scrolltolower (${dir})` })
    },
    onScroll(e) {
      const d = e.detail || {}
      this.setData({ statusText: `scroll x=${Math.round(d.scrollLeft || 0)}, y=${Math.round(d.scrollTop || 0)}` })
    },
    onJumpView(e) {
      const target = e.currentTarget.dataset.target
      this.setData({ toView: target, statusText: `scroll-into-view=${target}` })
    },
    onScrollTopStep() {
      const next = (this.data.scrollTop + 60) % 240
      this.setData({ scrollTop: next, statusText: `scrollTop=${next}` })
    },
    onScrollLeft(e) {
      const left = Number(e.currentTarget.dataset.left) || 0
      this.setData({ scrollLeft: left, statusText: `scrollLeft=${left}` })
    },
    onToggleRefresherStyle() {
      const next = this.data.refresherStyle === 'white' ? 'black' : 'white'
      this.setData({ refresherStyle: next, statusText: `refresherStyle=${next}` })
    },
    onPulling(e) {
      this.setData({ statusText: `refresherpulling dy=${Math.round((e.detail && e.detail.dy) || 0)}` })
    },
    onCustomPulling(e) {
      this.setData({ statusText: `custom pulling dy=${Math.round((e.detail && e.detail.dy) || 0)}` })
    },
    onRefresh() {
      if (this._refreshing) return
      this._refreshing = true
      this.setData({ triggered: true, statusText: `refresherrefresh (${this.data.refresherStyle})` })
      setTimeout(() => {
        this._refreshing = false
        this.setData({ triggered: false, statusText: 'refresher done -> restore' })
      }, 1200)
    },
    onRestore() {
      this.setData({ statusText: 'refresherrestore' })
    },
    onAbort() {
      this.setData({ statusText: 'refresherabort' })
    },
    onCustomRefresh() {
      if (this._customRefreshing) return
      this._customRefreshing = true
      this.setData({ customTriggered: true, statusText: 'refresherrefresh (custom)' })
      setTimeout(() => {
        this._customRefreshing = false
        this.setData({ customTriggered: false, statusText: 'custom refresher restored' })
      }, 1200)
    },
  },
})
