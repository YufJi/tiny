Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    loading: true,
    tapCount: 0,
    statusText: '点击任意启用按钮测试回调；禁用按钮不应触发计数',
  },
  methods: {
    onTapButton(e) {
      const label = e.currentTarget.dataset.label || 'button'
      const next = this.data.tapCount + 1
      this.setData({ tapCount: next, statusText: `tap(${label}) #${next}` })
    },
    onToggleLoading() {
      const next = !this.data.loading
      this.setData({ loading: next, statusText: `loading=${next}` })
    },
    onOpenTypeEvent(e) {
      const label = e.currentTarget.dataset.label || e.type
      this.setData({ statusText: `open-type event: ${label}` })
    },
  },
})
