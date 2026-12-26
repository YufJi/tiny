Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    x: 20,
    y: 20,
    scale: 1,
    statusText: 'x=20, y=20, scale=1',
  },
  methods: {
    onMoveChange(e) {
      const { x, y, source } = e.detail
      this.setData({ statusText: `x=${Math.round(x)}, y=${Math.round(y)} (${source || 'set'})` })
    },
    onReset() {
      this.setData({ x: 30, y: 30, statusText: 'move to (30, 30)' })
    },
    onJumpCenter() {
      this.setData({ x: 140, y: 50, statusText: 'move to (140, 50)' })
    },
    onScaleChange(e) {
      this.setData({ statusText: `scale=${Number(e.detail.scale).toFixed(2)}` })
    },
    onToggleScale() {
      const next = this.data.scale === 1 ? 2 : 1
      this.setData({ scale: next, statusText: `scale-value=${next}` })
    },
  },
})
