
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    types: [
      'success', 'success_no_circle', 'info', 'info_circle',
      'warn', 'waiting', 'circle', 'cancel',
      'download', 'search', 'clear',
    ],
  },
})
