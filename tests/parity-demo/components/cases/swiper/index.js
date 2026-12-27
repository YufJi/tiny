Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    indicatorDots: true,
    autoplay: false,
    circular: true,
    interval: 3000,
    duration: 400,
    current: 0,
    statusText: 'current=0, dots=true, autoplay=false',
  },
  methods: {
    onSwiperChange(e) {
      const idx = e.detail.current
      this.setData({ current: idx, statusText: `change: current=${idx} (source=${e.detail.source || 'programmatic'})` })
    },
    onToggleDots(e) {
      const next = !!e.detail.value
      this.setData({ indicatorDots: next, statusText: `indicator-dots=${next}` })
    },
    onToggleAutoplay(e) {
      const next = !!e.detail.value
      this.setData({ autoplay: next, statusText: `autoplay=${next}` })
    },
    onToggleCircular() {
      const next = !this.data.circular
      this.setData({ circular: next, statusText: `circular=${next}` })
    },
    onNextSlide() {
      const next = (this.data.current + 1) % 3
      this.setData({ current: next, statusText: `programmatic current=${next}` })
    },
  },
})
