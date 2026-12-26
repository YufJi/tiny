
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    content: '',
    focusFlag: false,
    statusText: '输入多行文本验证 auto-height 与字数统计',
  },
  methods: {
    onAutoInput(e) {
      const v = (e.detail && e.detail.value) || ''
      this.setData({ statusText: `auto-height len=${v.length}` })
    },
    onInput(e) {
      const value = (e.detail && e.detail.value) || ''
      this.setData({ content: value, statusText: `input len=${value.length}` })
    },
    onBlur(e) {
      this.setData({ statusText: `blur len=${((e.detail && e.detail.value) || '').length}` })
    },
    onLineChange(e) {
      this.setData({ statusText: `linechange count=${(e.detail && e.detail.lineCount) || 0}` })
    },
    onToggleFocus() {
      const next = !this.data.focusFlag
      this.setData({ focusFlag: next, statusText: `focus=${next}` })
    },
  },
})
