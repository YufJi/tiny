Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    cols: 2,
    statusText: 'aligned(cols=2) + masonry(cols=2)',
    alignedTiles: [
      { id: 1, label: 'Tile 1', bg: '#07c160' },
      { id: 2, label: 'Tile 2', bg: '#1677ff' },
      { id: 3, label: 'Tile 3', bg: '#fa8c16' },
      { id: 4, label: 'Tile 4', bg: '#722ed1' },
      { id: 5, label: 'Tile 5', bg: '#13c2c2' },
      { id: 6, label: 'Tile 6', bg: '#eb2f96' },
    ],
    masonryTiles: [
      { id: 1, label: 'M1', h: 72, bg: '#1677ff' },
      { id: 2, label: 'M2', h: 112, bg: '#07c160' },
      { id: 3, label: 'M3', h: 104, bg: '#fa8c16' },
      { id: 4, label: 'M4', h: 68, bg: '#722ed1' },
      { id: 5, label: 'M5', h: 92, bg: '#13c2c2' },
      { id: 6, label: 'M6', h: 80, bg: '#eb2f96' },
    ],
  },
  methods: {
    onToggleCols() {
      const next = this.data.cols === 2 ? 3 : 2
      this.setData({ cols: next, statusText: `aligned cols=${next}` })
    },
  },
})
