Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    years: [2024, 2025, 2026, 2027, 2028],
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    days: [1, 5, 10, 15, 20, 25, 28],
    periods: ['白天', '夜晚'],
    value: [2, 0, 0, 0],
    statusText: '2026年1月1日 白天',
  },
  methods: {
    onChange(e) {
      const val = e.detail.value
      const text = `${this.data.years[val[0]]}年${this.data.months[val[1]]}月${this.data.days[val[2]]}日 ${this.data.periods[val[3]]}`
      this.setData({ value: val, statusText: `change: ${text}` })
    },
    onJumpPreset() {
      const val = [3, 5, 3, 1]
      this.setData({ value: val, statusText: 'preset: 2027年6月15日 夜晚' })
    },
    onReset() {
      const val = [2, 0, 0, 0]
      this.setData({ value: val, statusText: 'reset: 2026年1月1日 白天' })
    },
  },
})
