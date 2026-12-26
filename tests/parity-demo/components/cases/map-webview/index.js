Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    scale: 14,
    showCompass: false,
    enableZoom: true,
    enableSatellite: false,
    enableTraffic: false,
    markers: [{ id: 1, latitude: 39.9042, longitude: 116.4074, title: 'Beijing' }],
    showWebView: false,
    statusText: 'map mounted (scale=14); web-view standby',
  },
  methods: {
    onZoomIn() {
      const next = Math.min(20, this.data.scale + 1)
      this.setData({ scale: next, statusText: `map scale=${next}` })
    },
    onZoomOut() {
      const next = Math.max(5, this.data.scale - 1)
      this.setData({ scale: next, statusText: `map scale=${next}` })
    },
    onToggleCompass() {
      const next = !this.data.showCompass
      this.setData({ showCompass: next, statusText: `show-compass=${next}` })
    },
    onToggleSatellite() {
      const next = !this.data.enableSatellite
      this.setData({ enableSatellite: next, statusText: `enable-satellite=${next}` })
    },
    onToggleWebView() {
      const next = !this.data.showWebView
      this.setData({ showWebView: next, statusText: `web-view mounted=${next}` })
    },
  },
})
