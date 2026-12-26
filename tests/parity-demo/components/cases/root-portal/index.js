Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    showPortal: false,
    enablePortal: true,
    statusText: 'portal=closed, enable=true',
  },
  methods: {
    onOpen() {
      this.setData({ showPortal: true, statusText: `portal=open, enable=${this.data.enablePortal}` })
    },
    onClose() {
      this.setData({ showPortal: false, statusText: 'portal=closed' })
    },
    onToggleEnable() {
      const next = !this.data.enablePortal
      this.setData({ enablePortal: next, statusText: `enable=${next}` })
    },
    onNoop() {},
  },
})
