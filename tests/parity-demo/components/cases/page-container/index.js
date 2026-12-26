Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    show: false,
    position: 'bottom',
    round: true,
    overlay: true,
    overlayStyle: 'background-color: rgba(0, 0, 0, 0.55);',
    statusText: '未打开',
  },
  methods: {
    onOpen(e) {
      const pos = e.currentTarget.dataset.pos
      this.setData({ show: true, position: pos, statusText: `open position=${pos}` })
    },
    onClose() {
      this.setData({ show: false, statusText: 'closing...' })
    },
    onToggleRound() {
      const next = !this.data.round
      this.setData({ round: next, statusText: `round=${next}` })
    },
    onToggleOverlay() {
      const next = !this.data.overlay
      this.setData({ overlay: next, statusText: `overlay=${next}` })
    },
    onOverlayTheme(e) {
      const mode = e.currentTarget.dataset.style
      const style = mode === 'light'
        ? 'background-color: rgba(255, 255, 255, 0.72);'
        : 'background-color: rgba(0, 0, 0, 0.55);'
      this.setData({ overlayStyle: style, statusText: `overlay-style=${mode}` })
    },
    onAfterEnter() {
      this.setData({ statusText: `afterenter (${this.data.position})` })
    },
    onAfterLeave() {
      this.setData({ show: false, statusText: 'afterleave' })
    },
    onClickOverlay() {
      this.setData({ show: false, statusText: 'clickoverlay -> closed' })
    },
  },
})
