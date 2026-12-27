Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    countries: ['中国', '美国', '巴西', '日本'],
    countryIndex: 0,
    objects: [
      { id: 1, name: 'WebView 渲染' },
      { id: 2, name: 'Skyline 渲染' },
      { id: 3, name: '双模式对拍' },
    ],
    objIndex: 0,
    time: '12:01',
    date: '2026-09-01',
    statusText: '点击任意项打开选择器',
  },
  methods: {
    onCountryChange(e) {
      const idx = Number(e.detail.value)
      this.setData({ countryIndex: idx, statusText: `selector=${this.data.countries[idx]}` })
    },
    onObjChange(e) {
      const idx = Number(e.detail.value)
      this.setData({ objIndex: idx, statusText: `range-key=${this.data.objects[idx].name}` })
    },
    onTimeChange(e) {
      this.setData({ time: e.detail.value, statusText: `time=${e.detail.value}` })
    },
    onDateChange(e) {
      this.setData({ date: e.detail.value, statusText: `date=${e.detail.value}` })
    },
    onCancel() {
      this.setData({ statusText: 'picker cancel' })
    },
  },
})
