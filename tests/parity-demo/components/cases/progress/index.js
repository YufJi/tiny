
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    percent: 40,
    statusText: 'percent=40%',
  },
  methods: {
    onMinus() {
      const next = Math.max(0, this.data.percent - 20)
      this.setData({ percent: next, statusText: `percent=${next}%` })
    },
    onPlus() {
      const next = Math.min(100, this.data.percent + 20)
      this.setData({ percent: next, statusText: `percent=${next}%` })
    },
  },
})
