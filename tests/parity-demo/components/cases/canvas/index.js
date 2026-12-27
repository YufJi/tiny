Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    drawCount: 0,
    statusText: '初始化 Canvas 2D...',
  },
  lifetimes: {
    ready() {
      this.drawCanvas()
    },
  },
  methods: {
    onRedraw() {
      this.drawCanvas()
    },
    onClear() {
      const query = this.createSelectorQuery()
      query.select('#parity-canvas').fields({ node: true, size: true }).exec((res) => {
        const item = res && res[0]
        if (!item || !item.node) {
          this.setData({ statusText: 'canvas node unavailable on this host' })
          return
        }
        const ctx = item.node.getContext('2d')
        ctx.clearRect(0, 0, item.width || 300, item.height || 160)
        this.setData({ statusText: 'canvas cleared' })
      })
    },
    drawCanvas() {
      const query = this.createSelectorQuery()
      query
        .select('#parity-canvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const item = res && res[0]
          if (!item || !item.node) {
            this.setData({ statusText: 'canvas node unavailable on this host' })
            return
          }
          const canvas = item.node
          const ctx = canvas.getContext('2d')
          const dpr = (typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo().pixelRatio : 1) || 1
          const w = item.width || 300
          const h = item.height || 160
          canvas.width = w * dpr
          canvas.height = h * dpr
          ctx.scale(dpr, dpr)
          ctx.clearRect(0, 0, w, h)
          ctx.fillStyle = '#eef6ff'
          ctx.fillRect(0, 0, w, h)
          ctx.fillStyle = '#07c160'
          ctx.fillRect(18, 22, 92, 62)
          ctx.fillStyle = '#1677ff'
          ctx.beginPath()
          ctx.arc(178, 54, 32, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = '#fa8c16'
          ctx.lineWidth = 3
          ctx.beginPath()
          ctx.moveTo(226, 82)
          ctx.lineTo(254, 24)
          ctx.lineTo(282, 82)
          ctx.closePath()
          ctx.stroke()
          ctx.fillStyle = '#1f2329'
          ctx.font = 'bold 14px sans-serif'
          const count = this.data.drawCount + 1
          ctx.fillText(`Canvas 2D #${count} (${w}x${h})`, 18, 130)
          this.setData({ drawCount: count, statusText: `drawn #${count} (${w}x${h} @${dpr}x)` })
        })
    },
  },
})
