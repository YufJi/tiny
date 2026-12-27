
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    s0: true,
    s1: false,
    s2: true,
    s3: true,
    s4: true,
    statusText: '切换开关观察 checked 与 change 回调',
  },
  methods: {
    onSwitchChange(e) {
      const key = e.currentTarget.dataset.key
      const value = !!(e.detail && e.detail.value)
      this.setData({ [key]: value, statusText: `change(${key})=${value}` })
    },
  },
})
