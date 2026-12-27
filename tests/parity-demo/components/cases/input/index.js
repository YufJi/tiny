
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    syncValue: '',
    focusFlag: false,
    statusText: '输入或点击按钮验证 input 回调',
  },
  methods: {
    onSyncInput(e) {
      const value = (e.detail && e.detail.value) || ''
      this.setData({ syncValue: value, statusText: `sync="${value}" len=${value.length}` })
    },
    onReplaceInput(e) {
      const raw = (e.detail && e.detail.value) || ''
      const replaced = raw.replace(/11/g, '2')
      this.setData({ statusText: `replace: "${raw}" -> "${replaced}"` })
      if (replaced !== raw) return replaced
      return undefined
    },
    onHideKbInput(e) {
      const value = (e.detail && e.detail.value) || ''
      if (value === '123' && typeof wx.hideKeyboard === 'function') {
        wx.hideKeyboard()
        this.setData({ statusText: 'matched 123 -> hideKeyboard()' })
      } else {
        this.setData({ statusText: `hideKb="${value}"` })
      }
    },
    onTypedInput(e) {
      const kind = e.currentTarget.dataset.kind || 'text'
      const value = (e.detail && e.detail.value) || ''
      this.setData({ statusText: `${kind}="${value}"` })
    },
    onToggleFocus() {
      const next = !this.data.focusFlag
      this.setData({ focusFlag: next, statusText: `focus=${next}` })
    },
    onFocus() { this.setData({ statusText: 'focus' }) },
    onBlur() { this.setData({ statusText: 'blur' }) },
    onConfirm(e) { this.setData({ statusText: `confirm="${(e.detail && e.detail.value) || ''}"` }) },
  },
})
