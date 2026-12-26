Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    modes: ['scaleToFill', 'aspectFit', 'aspectFill', 'top', 'bottom', 'center', 'left', 'right'],
    errorCount: 0,
    statusText: '等待图片 bindload / binderror 回调',
  },
  methods: {
    onImageLoad(e) {
      const mode = e.currentTarget.dataset.mode || ''
      const d = e.detail || {}
      this.setData({ statusText: `load(${mode}) natural=${d.width || 0}x${d.height || 0}` })
    },
    onImageError(e) {
      const mode = e.currentTarget.dataset.mode || ''
      const next = this.data.errorCount + 1
      this.setData({ errorCount: next, statusText: `error(${mode}) #${next}` })
    },
  },
})
