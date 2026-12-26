const FITS = ['contain', 'fill', 'cover']
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    controls: true,
    muted: true,
    fitIdx: 0,
    objectFit: 'contain',
    statusText: 'ready (offline poster, controls=true, muted=true)',
  },
  methods: {
    onError() { this.setData({ statusText: 'video error (no src)' }) },
    onToggleControls() {
      const next = !this.data.controls
      this.setData({ controls: next, statusText: `controls=${next}` })
    },
    onToggleMuted() {
      const next = !this.data.muted
      this.setData({ muted: next, statusText: `muted=${next}` })
    },
    onCycleFit() {
      const nextIdx = (this.data.fitIdx + 1) % FITS.length
      const fit = FITS[nextIdx]
      this.setData({ fitIdx: nextIdx, objectFit: fit, statusText: `object-fit=${fit}` })
    },
  },
})
