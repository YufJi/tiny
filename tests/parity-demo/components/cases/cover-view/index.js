Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: { count: 0, statusText: '点击黑色半透覆盖层' },
  methods: {
    onTapCover() {
      const next = this.data.count + 1
      this.setData({ count: next, statusText: `cover-view tap #${next}` })
    },
  },
})
