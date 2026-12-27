
Component({
  properties: {
    renderer: { type: String, value: 'webview' },
    nbTitle: { type: String, value: '' },
    nbLoading: { type: Boolean, value: false },
  },
  data: {
    statusText: '点击上方按钮通知页面更新 navigation-bar',
  },
  methods: {
    onToggleTitle() {
      this.triggerEvent('toggletitle')
      this.setData({ statusText: 'toggled navigation-bar title' })
    },
    onToggleLoading() {
      this.triggerEvent('toggleloading')
      this.setData({ statusText: 'toggled navigation-bar loading' })
    },
  },
})
