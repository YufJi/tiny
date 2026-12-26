
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    v1: 60,
    v2: 50,
    v3: 100,
    statusText: '拖动滑块验证 changing 与 change 回调',
  },
  methods: {
    onChanging(e) {
      const id = e.currentTarget.dataset.id
      this.setData({ statusText: `changing(${id})=${e.detail.value}` })
    },
    onChange(e) {
      const id = e.currentTarget.dataset.id
      this.setData({ statusText: `change(${id})=${e.detail.value}` })
    },
  },
})
